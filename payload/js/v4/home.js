/*
 * Web1 V4 desktop home.
 *
 * One list request feeds the whole page: the rack (recent play, recent
 * updates, recently followed), the week timeline and search. Everything else
 * (per-work details for the badge, the dossier and playback) is fetched on
 * demand through the shared MediaAvailability queue.
 */
(function () {
    'use strict';

    if (!window.Web1UiVersion || !window.Web1UiVersion.isV4Desktop() || !window.Web1V4Rack || !window.Web1V4Boot) return;

    var boot = window.Web1V4Boot;
    var Calendar = window.MediaCalendar;
    var Availability = window.MediaAvailability;
    var Recent = window.RecentPlayRefresh;
    var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    var SHELF_SIZE = 36;
    var state = { items: [], byId: Object.create(null), api: null, pending: Promise.resolve(), run: 0, mode: 'browse', touched: false, details: Object.create(null), detail: null, live: false, weekTimer: 0 };

    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; });
    }
    function pad2(n) { return n < 10 ? '0' + n : String(n); }
    function mark(name) { document.dispatchEvent(new CustomEvent('web1v4:' + name)); }

    var ICON = {
        library: '<svg viewBox="0 0 24 24"><path d="M4 5h4v14H4zM10 5h4v14h-4zM16.5 6.2l3.6 1 -3.2 11.6 -3.6 -1z"/></svg>',
        search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
        layers: '<svg viewBox="0 0 24 24"><path d="M12 4l8 4 -8 4 -8 -4zM4 12l8 4 8 -4M4 16l8 4 8 -4"/></svg>',
        user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1-4 4-5.5 7-5.5s6 1.500 7 5.5"/></svg>',
        up: '<svg viewBox="0 0 24 24"><path d="M12 20V4M6 10l6-6 6 6"/></svg>',
        down: '<svg viewBox="0 0 24 24"><path d="M12 4v16M6 14l6 6 6-6"/></svg>',
        left: '<svg viewBox="0 0 24 24"><path d="M20 12H4M10 6l-6 6 6 6"/></svg>',
        right: '<svg viewBox="0 0 24 24"><path d="M4 12h16M14 6l6 6-6 6"/></svg>',
        open: '<svg viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg>',
        play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>',
        folder: '<svg viewBox="0 0 24 24"><path d="M3.5 7.5h6l2 2h9v9h-17z"/></svg>',
        grid: '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg>',
        tool: '<svg viewBox="0 0 24 24"><path d="M14 6a4 4 0 0 0 5 5l-8.500 8.500 -3 -3zM5 5l3 3"/></svg>'
    };

    /* The server prints the site name, folders and tools into the page; they are read from that markup. */
    function readPage() {
        var name = document.querySelector('.idx-nav__name');
        var server = document.querySelector('footer.app-footer p');
        var seen = Object.create(null);
        var routes = [];
        Array.prototype.forEach.call(document.querySelectorAll('.idx-body a.tool-item[href]'), function (link) {
            var href = link.getAttribute('href');
            if (seen[href]) return;
            seen[href] = true;
            var label = link.querySelector('.tool-item__name');
            routes.push({ href: href, label: (label || link).textContent.trim(), kind: /type=(local|remote)/.test(href) ? 'folder' : /^(download|remote-)/.test(href) ? 'tool' : 'route' });
        });
        return {
            site: name ? name.textContent.trim() : document.title,
            logout: document.getElementById('userAvatar') ? '/web1/logout' : '',
            server: server ? server.textContent.trim() : '',
            routes: routes
        };
    }

    var page = readPage();
    var root = document.createElement('div');
    root.className = 'v4-root';
    root.setAttribute('data-v4-root', '');
    root.setAttribute('data-v4-state', 'loading');
    root.setAttribute('data-v4-mode', 'browse');
    root.innerHTML =
        '<header class="v4-top">' +
            '<div><a class="v4-brand" href="index.html"><span class="v4-brand__name">' + escapeHtml(page.site) + '</span><span class="v4-brand__tag">Media Archive</span></a>' +
            '<p class="v4-brand__stat" data-v4-stat hidden></p></div>' +
            '<nav class="v4-nav" aria-label="导航">' +
                '<a class="v4-icon" href="bangumi.html?nav=name" title="媒体库" aria-label="媒体库">' + ICON.library + '</a>' +
                '<button class="v4-icon" type="button" data-v4-search-open title="搜索 ( / )" aria-label="搜索">' + ICON.search + '</button>' +
                '<div class="v4-menu"><button class="v4-icon v4-icon--text" type="button" data-v4-version aria-haspopup="true" aria-expanded="false" title="界面版本" aria-label="界面版本，当前 V4">' + ICON.layers + '<span>V4</span></button>' +
                    '<div class="v4-menu__list" data-v4-version-list hidden><button type="button" data-ui-version-set="v3">3.0</button><button type="button" data-ui-version-set="stable">稳定版</button></div></div>' +
                (page.logout ? '<a class="v4-icon" href="' + page.logout + '" title="退出登录" aria-label="退出登录">' + ICON.user + '</a>' : '') +
            '</nav>' +
        '</header>' +
        '<main>' +
        '<section class="v4-hero" data-v4-hero aria-label="收藏架">' +
            '<div class="v4-backdrop" data-v4-backdrop></div>' +
            '<canvas class="v4-hero__canvas" data-v4-canvas aria-hidden="true"></canvas>' +
            '<div class="v4-info" data-v4-info>' +
                '<p class="v4-info__path"><span data-v4-shelf></span><i></i><span data-v4-kind></span></p>' +
                '<div class="v4-info__rule"><span data-v4-code></span><small data-v4-files></small></div>' +
                '<h1 class="v4-info__title" data-v4-title aria-live="polite"></h1>' +
                '<p class="v4-info__meta" data-v4-meta></p>' +
                '<div class="v4-progress" data-v4-progress data-empty="1"><i></i></div>' +
                '<a class="v4-play" data-v4-play href="#"><span data-v4-play-label>播放</span>' + ICON.open + '</a>' +
            '</div>' +
            '<button class="v4-badge" type="button" data-v4-badge aria-label="打开剧集"></button>' +
            '<div class="v4-select" aria-hidden="true"><span class="v4-select__label">SELECT</span><div class="v4-select__value"><b data-v4-index>00</b><span data-v4-count></span></div></div>' +
            '<div class="v4-ruler"><button class="v4-arrow" type="button" data-v4-step="-1" aria-label="上一部">' + ICON.up + '</button><div class="v4-ruler__ticks" data-v4-ticks aria-hidden="true"></div><button class="v4-arrow" type="button" data-v4-step="1" aria-label="下一部">' + ICON.down + '</button></div>' +
            '<div class="v4-shelves"><button class="v4-arrow" type="button" data-v4-shelf-step="-1" aria-label="上一组">' + ICON.left + '</button><div class="v4-shelves__name"><small data-v4-shelf-count></small><b data-v4-shelf-name></b></div><button class="v4-arrow" type="button" data-v4-shelf-step="1" aria-label="下一组">' + ICON.right + '</button></div>' +
            '<div class="v4-keys" aria-hidden="true"><span><kbd>← →</kbd>组</span><span><kbd>↑ ↓</kbd>选</span><span><kbd>ENTER</kbd>开</span></div>' +
            '<div class="v4-status" data-v4-status role="status"></div>' +
            '<button class="v4-back" type="button" data-v4-back>' + ICON.left + '<span>ESC</span></button>' +
            '<div class="v4-detail" data-v4-detail aria-hidden="true">' +
                '<h2 class="v4-detail__title" data-v4-detail-title></h2>' +
                '<dl class="v4-facts" data-v4-facts></dl>' +
                '<div class="v4-seasons" data-v4-seasons role="tablist"></div>' +
                '<ul class="v4-episodes" data-v4-episodes tabindex="-1"></ul>' +
            '</div>' +
        '</section>' +
        '<section class="v4-week" data-v4-week aria-label="最近更新">' +
            '<div class="v4-head"><h2>最近更新</h2><small data-v4-week-count></small><a href="bangumi.html?nav=lastupdate">ALL ↗</a></div>' +
            '<div class="v4-week__stage" data-v4-week-stage><canvas class="v4-week__canvas" data-v4-week-canvas aria-hidden="true"></canvas><p class="v4-week__note" data-v4-week-note hidden></p></div>' +
        '</section>' +
        '<section class="v4-routes" aria-label="所有分区"><div class="v4-routes__grid" data-v4-routes></div></section>' +
        '</main>' +
        '<footer class="v4-foot">' + escapeHtml(page.server) + '</footer>' +
        '<div class="v4-search" data-v4-search hidden><div class="v4-search__box" role="dialog" aria-label="搜索"><label class="v4-search__field">' + ICON.search + '<input type="search" data-v4-search-input placeholder="搜索" autocomplete="off" spellcheck="false" aria-label="搜索番剧"></label><ul class="v4-search__list" data-v4-search-list></ul><a class="v4-search__more" href="bangumi.html?nav=name&amp;search=1">媒体库搜索 ↗</a></div></div>';
    document.body.appendChild(root);

    function $(selector) { return root.querySelector(selector); }
    var el = {
        info: $('[data-v4-info]'), ruler: $('.v4-ruler'), shelfBox: $('.v4-shelves'),
        hero: $('[data-v4-hero]'), canvas: $('[data-v4-canvas]'), backdrop: $('[data-v4-backdrop]'), stat: $('[data-v4-stat]'),
        shelf: $('[data-v4-shelf]'), kind: $('[data-v4-kind]'), code: $('[data-v4-code]'), files: $('[data-v4-files]'), title: $('[data-v4-title]'),
        meta: $('[data-v4-meta]'), progress: $('[data-v4-progress]'), play: $('[data-v4-play]'), playLabel: $('[data-v4-play-label]'), badge: $('[data-v4-badge]'),
        index: $('[data-v4-index]'), count: $('[data-v4-count]'), ticks: $('[data-v4-ticks]'), shelfName: $('[data-v4-shelf-name]'), shelfCount: $('[data-v4-shelf-count]'),
        status: $('[data-v4-status]'), detail: $('[data-v4-detail]'), detailTitle: $('[data-v4-detail-title]'), facts: $('[data-v4-facts]'), seasons: $('[data-v4-seasons]'),
        episodes: $('[data-v4-episodes]'), back: $('[data-v4-back]'), routes: $('[data-v4-routes]'), search: $('[data-v4-search]'), searchInput: $('[data-v4-search-input]'),
        searchList: $('[data-v4-search-list]'), weekStage: $('[data-v4-week-stage]'), weekCanvas: $('[data-v4-week-canvas]'), weekCount: $('[data-v4-week-count]'), weekNote: $('[data-v4-week-note]'),
        version: $('[data-v4-version]'), versionList: $('[data-v4-version-list]')
    };

    el.routes.innerHTML = page.routes.map(function (route) {
        return '<a class="v4-route" href="' + escapeHtml(route.href) + '">' + (route.kind === 'folder' ? ICON.folder : route.kind === 'tool' ? ICON.tool : ICON.grid) + '<span>' + escapeHtml(route.label) + '</span></a>';
    }).join('');

    /* ------------------------------------------------------------ data */
    function time(value) { var date = Calendar.parse(value); return date ? date.getTime() : 0; }

    function badgeOf(raw) {
        var info = raw.__v4Summary;
        if (!info) return null;
        if (info.latest !== null && info.latestLocal !== null) return { text: String(info.latest), state: info.state };
        return info.state === 'empty' ? { text: '—', state: 'empty' } : null;
    }

    function toCase(raw) {
        return { id: raw.AnimeId, title: raw.Title, cover: raw.Cover, watched: Number(raw.EpisodeWatched) || 0, total: Number(raw.EpisodeTotal) || 0, badge: badgeOf(raw), raw: raw };
    }

    function buildShelves(items) {
        var now = Date.now();
        var recent = items.filter(function (item) { return item.LastPlay; }).slice(0, SHELF_SIZE);
        var updates = items.filter(function (item) { var at = time(item.LastUpdate); return at && at <= now; })
            .sort(function (a, b) { return time(b.LastUpdate) - time(a.LastUpdate); }).slice(0, SHELF_SIZE);
        var follows = items.slice().sort(function (a, b) { return time(b.Created) - time(a.Created); }).slice(0, SHELF_SIZE);
        var shelves = [
            { id: 'recent', label: '最近播放', items: recent.map(toCase) },
            { id: 'updates', label: '最近更新', items: updates.map(toCase) },
            { id: 'follows', label: '最近关注', items: follows.map(toCase) }
        ].filter(function (shelf) { return shelf.items.length; });
        if (state.searchShelf) shelves.push(state.searchShelf);
        return shelves;
    }

    /* Details are requested once per work and shared by the badge, playback and the dossier. */
    function ensureDetails(raw) {
        var id = raw.AnimeId;
        if (state.details[id]) return state.details[id];
        if (!state.api) {
            /* Painted from the last visit's list: the API address arrives with the live one. */
            return state.pending.then(function () { return ensureDetails(state.byId[id] || raw); });
        }
        var run = state.run;
        var request = Availability.requestDetails(state.api.details, id, { timeout: 12000 }).then(function (response) {
            if (!response || !Array.isArray(response.Episodes)) throw new Error('details unavailable');
            if (run !== state.run) return response;
            Recent.applyDetails(raw, response);
            raw.__v4Summary = Availability.summarize(raw, response, Date.now());
            raw.__v4Details = response;
            rack.updateItem(id, { badge: badgeOf(raw), watched: Number(raw.EpisodeWatched) || 0, total: Number(raw.EpisodeTotal) || 0 });
            if (weekRack) weekRack.updateItem(id, { badge: badgeOf(raw) });
            return response;
        });
        state.details[id] = request;
        request.catch(function () { if (state.details[id] === request) delete state.details[id]; });
        return request;
    }

    function episodeNumber(episode) { var n = parseFloat(episode.EpisodeNumber); return Number.isFinite(n) ? n : Infinity; }
    function watchedAt(episode) { return Math.max(time(episode.LastWatched), time(episode.LastWatchedCloud)); }

    function groupSeasons(response) {
        var groups = Object.create(null);
        (response.Episodes || []).forEach(function (episode) {
            var key = episode.SeasonId == null || episode.SeasonId === '' ? 'special' : String(episode.SeasonId);
            (groups[key] || (groups[key] = [])).push(episode);
        });
        var keys = Object.keys(groups).sort(function (a, b) {
            if (a === 'special') return 1;
            if (b === 'special') return -1;
            return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b);
        });
        return keys.map(function (key) {
            var episodes = groups[key].slice().sort(function (a, b) { return episodeNumber(a) - episodeNumber(b) || String(a.EpisodeId).localeCompare(String(b.EpisodeId)); });
            return { id: key, label: keys.length === 1 ? '' : key === 'special' ? '其他' : '第 ' + key + ' 季', episodes: episodes };
        });
    }

    function lastWatched(response) {
        var best = null;
        (response.Episodes || []).forEach(function (episode) {
            var at = watchedAt(episode);
            if (at && (!best || at > watchedAt(best))) best = episode;
        });
        return best;
    }

    /* Same choice as 3.x: the episode watched last, otherwise the first one with a local file. */
    function playableFile(response) {
        var hasFile = function (episode) { return episode && Array.isArray(episode.LocalMatchedFiles) && episode.LocalMatchedFiles[0] && episode.LocalMatchedFiles[0].Id; };
        var last = lastWatched(response);
        if (hasFile(last)) return { episode: last, file: last.LocalMatchedFiles[0] };
        var seasons = groupSeasons(response);
        for (var s = 0; s < seasons.length; s++) {
            for (var e = 0; e < seasons[s].episodes.length; e++) {
                if (hasFile(seasons[s].episodes[e])) return { episode: seasons[s].episodes[e], file: seasons[s].episodes[e].LocalMatchedFiles[0] };
            }
        }
        return null;
    }

    function videoHref(file) { return 'video.html?id=' + encodeURIComponent(file.Id); }

    /* ------------------------------------------------------------ rack */
    var rack = window.Web1V4Rack.create(el.canvas, {
        reducedMotion: reducedQuery.matches,
        onSelect: function (current) { renderSelection(current); },
        onFrame: function (anchor) {
            var x = Math.round(anchor.badgeX * 2) / 2, y = Math.round(anchor.badgeY * 2) / 2;
            if (x !== badgePos.x || y !== badgePos.y) { badgePos.x = x; badgePos.y = y; el.badge.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'; }
        },
        onFirstCover: function () {
            root.setAttribute('data-v4-cover-ready', '1');
            requestAnimationFrame(function () { requestAnimationFrame(function () { mark('content-visible'); mark('interactive'); }); });
        },
        onTier: function (tier) { root.setAttribute('data-v4-tier', String(tier)); }
    });
    var badgePos = { x: -1, y: -1 };
    var weekRack = null;
    var selectionTimer = 0;

    function renderSelection(current) {
        var raw = current.item.raw;
        var count = current.shelf.items.length;
        el.shelf.textContent = current.shelf.label;
        el.kind.textContent = raw.TypeDescription || '';
        el.code.textContent = 'ID ' + raw.AnimeId;
        el.files.textContent = raw.VideoFileCount ? raw.VideoFileCount + ' FILES' : 'NO LOCAL';
        el.title.textContent = raw.Title;
        el.title.setAttribute('data-v4-title', '');
        el.index.textContent = pad2(current.row + 1);
        el.count.textContent = '/ ' + count;
        el.shelfName.textContent = current.shelf.label;
        el.shelfCount.textContent = 'SHELF ' + (current.shelfIndex + 1) + ' / ' + rack.shelves.length;
        renderTicks(current.row, count);
        renderMeta(raw);
        el.play.setAttribute('href', '#');
        el.play.removeAttribute('data-ready');
        el.play.removeAttribute('aria-disabled');
        el.badge.setAttribute('data-on', '1');
        el.badge.setAttribute('aria-label', '打开《' + raw.Title + '》的剧集');
        clearTimeout(selectionTimer);
        /* Wait until the selection rests before asking the server about it. */
        selectionTimer = setTimeout(function () { hydrateSelection(raw); }, state.touched ? 180 : 0);
    }

    function renderTicks(row, count) {
        var slots = Math.min(count, 13), html = '';
        var active = count <= 13 ? row : Math.round(row / (count - 1) * 12);
        for (var i = 0; i < slots; i++) html += '<i' + (i === active ? ' data-on="1"' : '') + '></i>';
        el.ticks.innerHTML = html;
    }

    function renderMeta(raw) {
        var parts = [];
        var watched = Number(raw.EpisodeWatched) || 0, total = Number(raw.EpisodeTotal) || 0;
        if (raw.LastPlay) parts.push(Calendar.formatDate(raw.__recentPlayAt || raw.LastPlay));
        else if (raw.LastUpdate) parts.push(Calendar.formatDate(raw.LastUpdate));
        if (total) parts.push((watched ? 'EP ' + pad2(watched) + ' / ' : '') + total + ' 话');
        var info = raw.__v4Summary;
        if (info && info.latest !== null && info.latestLocal !== null) parts.push('最新 ' + info.latest + (info.latestLocal ? ' ✓' : ' ↓'));
        el.meta.innerHTML = parts.map(function (part) { return '<span>' + escapeHtml(part) + '</span>'; }).join('');
        var ratio = watched > 0 && total > 0 ? Math.max(0, Math.min(1, watched / total)) : 0;
        el.progress.setAttribute('data-empty', ratio ? '0' : '1');
        el.progress.firstChild.style.width = Math.round(ratio * 100) + '%';
        el.progress.setAttribute('aria-label', ratio ? '观看进度 ' + watched + ' / ' + total : '');
        el.playLabel.textContent = watched ? '继续 · 第 ' + watched + ' 话' : '播放';
    }

    function isSelected(raw) { var current = rack.current(); return Boolean(current && current.item.raw === raw); }

    function hydrateSelection(raw) {
        if (!state.live) return;
        ensureDetails(raw).then(function (response) {
            if (!isSelected(raw)) return;
            renderMeta(raw);
            var target = playableFile(response);
            if (target) {
                el.play.setAttribute('href', videoHref(target.file));
                el.play.setAttribute('data-ready', '1');
                el.playLabel.textContent = (watchedAt(target.episode) ? '继续 · ' : '播放 · ') + '第 ' + target.episode.EpisodeNumber + ' 话';
            } else {
                el.play.setAttribute('aria-disabled', 'true');
                el.playLabel.textContent = '查看剧集';
            }
        }, function () { /* the badge stays neutral; the play control asks again when used */ });
    }

    /* ------------------------------------------------------------ dossier */
    function openDetail() {
        var current = rack.current();
        if (!current || state.mode === 'detail') return;
        var raw = current.item.raw;
        state.mode = 'detail';
        state.detail = { raw: raw, season: null };
        root.setAttribute('data-v4-mode', 'detail');
        el.detail.setAttribute('aria-hidden', 'false');
        rack.setMode(true);
        el.detailTitle.textContent = raw.Title;
        el.facts.innerHTML = [
            ['Type', raw.TypeDescription || '—'], ['Aired', raw.OnAirDate ? Calendar.formatDate(raw.OnAirDate) : '—'],
            ['Episodes', raw.EpisodeTotal ? raw.EpisodeTotal + ' 话' : '—'], ['Local', (raw.VideoFileCount || 0) + ' 文件'],
            ['Rating', raw.Rating ? Number(raw.Rating).toFixed(1) : '—'], ['Last Play', raw.LastPlay ? Calendar.formatDate(raw.__recentPlayAt || raw.LastPlay) : '—']
        ].map(function (fact) { return '<div><dt>' + fact[0] + '</dt><dd>' + escapeHtml(fact[1]) + '</dd></div>'; }).join('');
        el.seasons.innerHTML = '';
        el.episodes.innerHTML = '<li class="v4-detail__note" data-local="0"><span>读取剧集…</span></li>';
        /* A hand-picked backdrop is stored by 3.x as a candidate object ({ url, width, height }). */
        var choice = window.HeroArtwork ? window.HeroArtwork.readChoice(null, raw.AnimeId) : null;
        var picked = choice && choice.backdrop ? (typeof choice.backdrop === 'string' ? choice.backdrop : choice.backdrop.url) : '';
        var wide = Boolean(picked) && Number(choice.backdrop.width) / Math.max(1, Number(choice.backdrop.height)) >= 1.2;
        el.backdrop.setAttribute('data-kind', wide ? 'wide' : 'poster');
        el.backdrop.style.backgroundImage = 'url("' + String(picked || raw.Cover).replace(/"/g, '%22') + '")';
        setBrowseControls(false);
        el.back.focus({ preventScroll: true });
        loadDetail(raw);
    }

    function loadDetail(raw) {
        ensureDetails(raw).then(function (response) {
            if (!state.detail || state.detail.raw !== raw) return;
            var seasons = groupSeasons(response);
            if (!seasons.length) { el.episodes.innerHTML = '<li class="v4-detail__note" data-local="0"><span>暂无剧集信息</span><a href="bangumi.html?nav=name">媒体库 ↗</a></li>'; return; }
            var last = lastWatched(response);
            var initial = seasons[0];
            seasons.forEach(function (season) { if (last && season.episodes.indexOf(last) !== -1) initial = season; });
            state.detail.seasons = seasons;
            state.detail.last = last;
            el.seasons.innerHTML = seasons.length > 1 ? seasons.map(function (season) {
                return '<button type="button" role="tab" data-v4-season="' + escapeHtml(season.id) + '" aria-selected="false">' + escapeHtml(season.label) + '</button>';
            }).join('') : '';
            showSeason(initial.id);
        }, function () {
            if (!state.detail || state.detail.raw !== raw) return;
            el.episodes.innerHTML = '<li class="v4-detail__note" data-local="0"><span>剧集没有读到</span><button type="button" data-v4-detail-retry>重试</button></li>';
        });
    }

    function showSeason(id) {
        var detail = state.detail;
        var season = detail.seasons.filter(function (item) { return item.id === id; })[0];
        if (!season) return;
        detail.season = id;
        Array.prototype.forEach.call(el.seasons.children, function (tab) { tab.setAttribute('aria-selected', tab.getAttribute('data-v4-season') === id ? 'true' : 'false'); });
        el.episodes.innerHTML = season.episodes.map(function (episode) {
            var files = Array.isArray(episode.LocalMatchedFiles) ? episode.LocalMatchedFiles : [];
            var watched = watchedAt(episode) > 0 || episode.AirStatus === 1;
            var aired = Calendar.parse(episode.AirDate);
            var stateName = watched ? 'watched' : episode.AirStatus === 2 ? 'unaired' : 'open';
            return '<li data-local="' + (files.length ? 1 : 0) + '" data-last="' + (episode === detail.last ? 1 : 0) + '">' +
                '<span class="v4-ep__no">' + escapeHtml(episode.EpisodeNumber || '·') + '</span>' +
                '<span class="v4-ep__name">' + escapeHtml(String(episode.EpisodeTitle || '').replace(/^第\s*\d+\s*话\s*/, '') || episode.EpisodeTitle || '') + '</span>' +
                '<span class="v4-ep__aside">' + (aired ? '<span>' + escapeHtml(Calendar.formatDate(aired)) + '</span>' : '') + '<i class="v4-ep__dot" data-state="' + stateName + '" title="' + (watched ? '已看' : stateName === 'unaired' ? '未播出' : '未看') + '"></i></span>' +
                (files.length ? '<span class="v4-ep__files">' + files.map(function (file) {
                    return '<a class="v4-file" href="' + videoHref(file) + '" title="' + escapeHtml(file.Name || '') + '">' + ICON.play + '<span>' + escapeHtml(file.Name || '播放') + '</span></a>';
                }).join('') + '</span>' : '') +
            '</li>';
        }).join('');
        var marked = el.episodes.querySelector('li[data-last="1"]');
        /* Position inside the list only; the page behind it does not move. */
        el.episodes.scrollTop = marked ? Math.max(0, marked.offsetTop - el.episodes.clientHeight / 2 + marked.offsetHeight / 2) : 0;
    }

    /* While the dossier is open the browse controls are invisible; they must not take focus either. */
    function setBrowseControls(enabled) {
        [el.info, el.ruler, el.shelfBox, el.badge].forEach(function (node) { node.inert = !enabled; });
    }

    function closeDetail() {
        if (state.mode !== 'detail') return;
        state.mode = 'browse';
        state.detail = null;
        root.setAttribute('data-v4-mode', 'browse');
        el.detail.setAttribute('aria-hidden', 'true');
        rack.setMode(false);
        setBrowseControls(true);
        el.badge.focus({ preventScroll: true });
    }

    /* ------------------------------------------------------------ search */
    function openSearch() {
        el.search.hidden = false;
        el.searchInput.value = '';
        renderSearch('');
        el.searchInput.focus();
    }
    function closeSearch() { el.search.hidden = true; }
    function renderSearch(query) {
        var needle = query.trim().toLowerCase();
        var hits = !needle ? [] : state.items.filter(function (item) { return String(item.Title).toLowerCase().indexOf(needle) !== -1; }).slice(0, 24);
        state.searchHits = hits;
        el.searchList.innerHTML = hits.map(function (item, index) {
            return '<li><button type="button" data-v4-hit="' + index + '" aria-selected="' + (index === 0) + '"><img alt="" loading="lazy" decoding="async" src="' + escapeHtml(item.Cover) + '"><span>' + escapeHtml(item.Title) + '</span><small>' + escapeHtml(item.TypeDescription || '') + (item.EpisodeTotal ? ' · ' + item.EpisodeTotal + ' 话' : '') + '</small></button></li>';
        }).join('');
    }
    function chooseHit(index) {
        var hit = state.searchHits && state.searchHits[index];
        if (!hit) return;
        closeSearch();
        focusWork(hit, true);
    }

    /* Bring a work to the front of the rack, wherever it was found, and optionally open it. */
    function focusWork(raw, open) {
        state.touched = true;
        var found = null;
        rack.shelves.forEach(function (shelf, shelfIndex) {
            if (found) return;
            var row = shelf.items.findIndex(function (item) { return item.id === raw.AnimeId; });
            if (row !== -1) found = { shelfIndex: shelfIndex, row: row };
        });
        if (!found) {
            state.searchShelf = { id: 'search', label: '搜索', items: (state.searchHits && state.searchHits.indexOf(raw) !== -1 ? state.searchHits : [raw]).map(toCase) };
            rack.setShelves(buildShelves(state.items), true);
            found = { shelfIndex: rack.shelves.length - 1, row: state.searchShelf.items.findIndex(function (item) { return item.id === raw.AnimeId; }) };
        }
        if (state.mode === 'detail') closeDetail();
        rack.select(found.shelfIndex, found.row, false);
        window.scrollTo({ top: 0, behavior: reducedQuery.matches ? 'auto' : 'smooth' });
        /* Open only if this work is still the selected one when the rack has turned to it. */
        if (open) setTimeout(function () { if (isSelected(raw) && state.mode === 'browse') openDetail(); }, reducedQuery.matches ? 0 : 420);
    }

    /* ------------------------------------------------------------ week */
    function buildWeek() {
        if (!window.Web1V4Rack.createWeek || !state.live) return;
        clearTimeout(state.weekTimer);
        var now = new Date();
        var run = state.run;
        var days = [];
        for (var age = 0; age < 7; age++) {
            var date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - age);
            days.push({ age: age, label: age === 0 ? '今天' : age === 1 ? '昨天' : '周' + '日一二三四五六'.charAt(date.getDay()), date: (date.getMonth() + 1) + '.' + pad2(date.getDate()), items: [] });
        }
        var candidates = state.items.filter(function (item) { return Calendar.needsAiringDetails(item, now); });
        var pending = candidates.length, dated = [];
        if (!weekRack) {
            weekRack = window.Web1V4Rack.createWeek(el.weekCanvas, { reducedMotion: reducedQuery.matches, onLayout: layoutWeek });
            weekRack.setActive(weekVisible && !document.hidden);
            weekRack.resize(el.weekStage.clientWidth, el.weekStage.clientHeight);
        }
        var refresh = function () {
            if (run !== state.run) return;
            weekRack.setDays(days.map(function (day) { return { label: day.label, items: day.items.map(toCase) }; }));
            renderWeekLabels(days);
            var total = days.reduce(function (sum, day) { return sum + day.items.length; }, 0);
            el.weekCount.textContent = pending ? 'SYNC ' + (candidates.length - pending) + ' / ' + candidates.length : pad2(total) + ' / 7D';
            el.weekNote.hidden = Boolean(total) || pending > 0;
            el.weekNote.textContent = '本周暂无更新';
        };
        refresh();
        /* A work enters its day only once its airing dates are known; placed works never move. */
        candidates.forEach(function (raw) {
            ensureDetails(raw).then(function (response) {
                var withDates = Calendar.withAiringDates(raw, response, 'china-calendar');
                dated.push(withDates);
                var at = Calendar.airingAt(withDates, now);
                var age = at && at.getTime() <= now.getTime() ? Calendar.relativeDay(at, now) : null;
                if (age !== null && age >= 0 && age < 7 && run === state.run) days[age].items.push(raw);
            }, function () { /* an unreadable work is simply not placed */ }).then(function () {
                pending--;
                refresh();
                if (!pending && run === state.run) {
                    var wait = Calendar.msUntilNextAiringChange(dated, new Date());
                    if (wait !== null && wait > 0) state.weekTimer = setTimeout(buildWeek, Math.min(wait + 20, 2147000000));
                }
            });
        });
        if (!pending) refresh();
    }

    var weekLabels = [];
    function renderWeekLabels(days) {
        weekLabels.forEach(function (node) { node.remove(); });
        weekLabels = days.map(function (day, index) {
            var slot = document.createElement('div');
            slot.className = 'v4-day__slot';
            slot.setAttribute('data-v4-day', String(index));
            slot.setAttribute('data-side', index >= 4 ? 'end' : 'start');
            slot.innerHTML = '<button class="v4-day" type="button" data-count="' + day.items.length + '" data-today="' + (index === 0 ? 1 : 0) + '" aria-label="' + day.label + '，' + day.items.length + ' 部"><b>' + day.label + '</b><small>' + day.date + (day.items.length ? ' · ' + pad2(day.items.length) : '') + '</small></button>' +
                (day.items.length ? '<ul class="v4-day__list">' + day.items.map(function (raw) {
                    var badge = badgeOf(raw);
                    return '<li><button type="button" data-v4-work="' + raw.AnimeId + '"><span>' + escapeHtml(raw.Title) + '</span>' + (badge ? '<em data-state="' + badge.state + '">' + escapeHtml(badge.text) + (badge.state === 'available' ? ' ✓' : ' ↓') + '</em>' : '') + '</button></li>';
                }).join('') + '</ul>' : '');
            slot.addEventListener('pointerenter', function () { weekRack.setHoverDay(index); });
            slot.addEventListener('pointerleave', function () { if (!slot.contains(document.activeElement)) weekRack.setHoverDay(-1); });
            slot.addEventListener('focusin', function () { weekRack.setHoverDay(index); });
            slot.addEventListener('focusout', function () { weekRack.setHoverDay(-1); });
            el.weekStage.appendChild(slot);
            return slot;
        });
        if (weekRack) layoutWeek(weekRack.layout);
    }
    function layoutWeek(layout) {
        if (!layout) return;
        weekLabels.forEach(function (slot, index) {
            var box = layout[index];
            if (!box) return;
            slot.style.left = Math.round(box.left) + 'px';
            slot.style.width = Math.round(box.width) + 'px';
            slot.style.top = Math.round(box.top) + 'px';
            slot.style.height = Math.round(box.height) + 'px';
        });
    }

    /* ------------------------------------------------------------ states */
    function setStatus(kind, title, detail, retry) {
        root.setAttribute('data-v4-state', kind);
        el.status.innerHTML = kind === 'ready' ? '' : (title ? '<b>' + escapeHtml(title) + '</b>' : '') + (detail ? '<span>' + escapeHtml(detail) + '</span>' : '') + (retry ? '<button type="button" data-v4-retry>重试</button>' : '');
    }

    function applyItems(items, live) {
        state.items = items;
        state.live = live;
        state.byId = Object.create(null);
        items.forEach(function (item) { state.byId[item.AnimeId] = item; });
        if (!items.length) { setStatus('empty', '媒体库还是空的', '在弹弹play 里收录番剧后，这里会出现收藏架。', false); return; }
        setStatus('ready');
        var first = rack.shelves.length === 0;
        rack.setShelves(buildShelves(items), !first);
        if (state.mode === 'detail') {
            /* The open dossier must keep describing the selected case; if that work is gone, it closes. */
            var open = rack.current();
            if (!open || !state.detail || open.item.id !== state.detail.raw.AnimeId) closeDetail();
            else { state.detail.raw = open.item.raw; if (live) loadDetail(open.item.raw); }
        }
        if (!state.touched && state.mode === 'browse') rack.select(0, 0, first);
        var current = rack.current();
        if (current) renderSelection(current);
        var files = items.reduce(function (sum, item) { return sum + (Number(item.VideoFileCount) || 0); }, 0);
        el.stat.hidden = false;
        el.stat.textContent = items.length + ' 部 · ' + files + ' 文件 · 本地索引';
    }

    function trim(item) {
        var out = {};
        ['AnimeId', 'Title', 'Cover', 'LastPlay', 'Created', 'LastUpdate', 'OnAirDate', 'EpisodeTotal', 'EpisodeWatched', 'VideoFileCount', 'TypeDescription', 'Rating'].forEach(function (key) { out[key] = item[key]; });
        return out;
    }

    /* The list is trusted for the first paint; the last locally played work is then confirmed the way 3.x does
       (whole-library file index, compared with the list head), off the main thread and without blocking anything. */
    function confirmRecentPlay(run) {
        var template = state.api.details;
        var at = template.indexOf('/api/v1/library/v2/bangumi/details/');
        if (at === -1 || !window.Worker || !Recent.resolveInitial) return;
        var token = /[?&]token=([^&]+)/.exec(template);
        var url = new URL(template.slice(0, at) + '/api/v1/library' + (token ? '?token=' + token[1] : ''), window.location.href).href;
        var source = 'onmessage=function(e){fetch(e.data,{credentials:"same-origin",cache:"no-store"}).then(function(r){return r.json()}).then(function(files){var best={};' +
            'for(var i=0;i<files.length;i++){var f=files[i];if(!f||!f.AnimeId||!f.LastPlay)continue;var t=Date.parse(f.LastPlay);if(t&&(!best[f.AnimeId]||t>best[f.AnimeId].t))best[f.AnimeId]={t:t,v:f.LastPlay};}' +
            'postMessage(Object.keys(best).map(function(id){return{AnimeId:Number(id),LastPlay:best[id].v}}));}).catch(function(){postMessage(null)})}';
        var worker;
        try { worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))); } catch (error) { return; }
        worker.onmessage = function (event) {
            worker.terminate();
            if (run !== state.run || !Array.isArray(event.data) || !event.data.length) return;
            var recent = state.items.filter(function (item) { return item.LastPlay; });
            Recent.resolveInitial(recent, template, { libraryFiles: event.data, limit: 16, concurrency: 3, timeout: 3500, isCurrent: function () { return run === state.run; } }).then(function (ordered) {
                if (run !== state.run || !Array.isArray(ordered) || !ordered.length || ordered[0] === recent[0]) return;
                var rest = state.items.filter(function (item) { return ordered.indexOf(item) === -1; });
                state.items = ordered.concat(rest);
                rack.setShelves(buildShelves(state.items), true);
                if (!state.touched && state.mode === 'browse') rack.select(0, 0, false);
                else { var current = rack.current(); if (current) renderSelection(current); }
            }, function () { /* the list order stands */ });
        };
        worker.postMessage(url);
    }

    function start(promise) {
        var run = ++state.run;
        state.details = Object.create(null);
        state.pending = promise.then(function (result) {
            if (run !== state.run) throw new Error('superseded');
            state.api = result.api;
            applyItems(result.items, true);
            boot.saveSnapshot({ at: Date.now(), items: result.items.filter(function (item) { return item.LastPlay; }).slice(0, 48).map(trim) });
            var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 300); };
            idle(function () { if (run === state.run) { buildWeek(); confirmRecentPlay(run); } });
            idle(function () { if (run === state.run) boot.refreshApi().catch(function () {}); });
        });
        state.pending.catch(function () {
            if (run !== state.run) return;
            if (state.items.length) {
                var note = document.createElement('p');
                note.className = 'v4-note';
                note.setAttribute('role', 'status');
                note.innerHTML = '媒体库暂时连不上，显示的是上次的内容。 <button type="button" data-v4-retry>重试</button>';
                el.hero.appendChild(note);
            } else setStatus('error', '无法连接媒体库', '确认弹弹play 正在运行，并且已经登录。', true);
        });
    }

    /* ------------------------------------------------------------ input */
    function sizeRack() {
        rack.resize(el.hero.clientWidth, el.hero.clientHeight);
        if (weekRack) weekRack.resize(el.weekStage.clientWidth, el.weekStage.clientHeight);
    }
    window.addEventListener('resize', function () { requestAnimationFrame(sizeRack); });

    var pointerFrame = 0, pointerEvent = null;
    el.hero.addEventListener('pointermove', function (event) {
        pointerEvent = event;
        if (pointerFrame) return;
        pointerFrame = requestAnimationFrame(function () {
            pointerFrame = 0;
            var x = pointerEvent.clientX, y = pointerEvent.clientY + window.scrollY;
            rack.setPointer(x / rack.width * 2 - 1, y / rack.height * 2 - 1);
            var hit = pointerEvent.target === el.canvas && state.mode === 'browse' ? rack.hitTest(x, y) : null;
            rack.setHover(hit);
            el.canvas.style.cursor = hit && !hit.current ? 'pointer' : '';
        });
    });
    el.hero.addEventListener('pointerleave', function () { rack.setPointer(0, 0); rack.setHover(null); });
    el.canvas.addEventListener('click', function (event) {
        if (state.mode !== 'browse') return;
        var hit = rack.hitTest(event.clientX, event.clientY + window.scrollY);
        /* A click only selects. Opening takes the corner tab, the play control or Enter. */
        if (hit && !hit.current) { state.touched = true; rack.select(hit.shelfIndex, hit.rowIndex, false); }
    });
    el.hero.addEventListener('wheel', function (event) {
        /* Plain wheel keeps scrolling the page; Shift + wheel walks the shelf. */
        if (!event.shiftKey || state.mode !== 'browse') return;
        event.preventDefault();
        var delta = event.deltaY || event.deltaX;
        if (Math.abs(delta) < 4) return;
        state.touched = true;
        rack.step(delta > 0 ? 1 : -1);
    }, { passive: false });

    root.addEventListener('click', function (event) {
        var target = event.target.closest('button, a');
        if (!target) { if (!el.versionList.hidden) toggleVersionMenu(false); return; }
        if (target.hasAttribute('data-v4-step')) { state.touched = true; rack.step(Number(target.getAttribute('data-v4-step'))); }
        else if (target.hasAttribute('data-v4-shelf-step')) { state.touched = true; rack.stepShelf(Number(target.getAttribute('data-v4-shelf-step'))); }
        else if (target === el.badge) openDetail();
        else if (target === el.back) closeDetail();
        else if (target.hasAttribute('data-v4-season')) showSeason(target.getAttribute('data-v4-season'));
        else if (target.hasAttribute('data-v4-detail-retry')) loadDetail(state.detail.raw);
        else if (target.hasAttribute('data-v4-retry')) { var stale = root.querySelector('.v4-note'); if (stale) stale.remove(); if (!state.items.length) setStatus('loading'); start(boot.reload()); }
        else if (target.hasAttribute('data-v4-search-open')) openSearch();
        else if (target.hasAttribute('data-v4-hit')) chooseHit(Number(target.getAttribute('data-v4-hit')));
        else if (target.hasAttribute('data-v4-work')) { var raw = state.byId[target.getAttribute('data-v4-work')]; if (raw) focusWork(raw, true); }
        else if (target === el.version) toggleVersionMenu(el.versionList.hidden);
        else if (target === el.play) handlePlay(event);
        if (target !== el.version && !el.versionList.hidden && !target.hasAttribute('data-ui-version-set')) toggleVersionMenu(false);
    });
    el.search.addEventListener('click', function (event) { if (event.target === el.search) closeSearch(); });
    el.searchInput.addEventListener('input', function () { renderSearch(el.searchInput.value); });

    function toggleVersionMenu(open) {
        el.versionList.hidden = !open;
        el.version.setAttribute('aria-expanded', String(open));
    }

    /* The play control is a real link once the file is known. Before that, a click waits for the
       server's answer (never a timer) and then follows the same link; with no local file it opens the dossier. */
    function handlePlay(event) {
        if (el.play.getAttribute('data-ready') === '1') return;
        event.preventDefault();
        /* A modified click asks for a new tab or window; it never navigates this one. It only
           resolves the link, so the next modified click is handled natively by the browser. */
        var modified = event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
        var current = rack.current();
        if (!current || el.play.getAttribute('aria-busy') === 'true') return;
        var raw = current.item.raw;
        if (el.play.getAttribute('aria-disabled') === 'true') { if (!modified) openDetail(); return; }
        el.play.setAttribute('aria-busy', 'true');
        ensureDetails(raw).then(function (response) {
            el.play.removeAttribute('aria-busy');
            if (!isSelected(raw) && !isSelected(state.byId[raw.AnimeId])) return;
            var target = playableFile(response);
            if (!target) { if (!modified) openDetail(); return; }
            el.play.setAttribute('href', videoHref(target.file));
            el.play.setAttribute('data-ready', '1');
            if (!modified) window.location.assign(videoHref(target.file));
        }, function () {
            el.play.removeAttribute('aria-busy');
            if (!modified && (isSelected(raw) || isSelected(state.byId[raw.AnimeId]))) openDetail();
        });
    }

    document.addEventListener('keydown', function (event) {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
        var key = event.key;
        if (!el.search.hidden) {
            if (key === 'Escape') { closeSearch(); event.preventDefault(); }
            else if (key === 'Enter') { chooseHit(0); event.preventDefault(); }
            return;
        }
        var tag = event.target && event.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (key === '/') { openSearch(); event.preventDefault(); return; }
        if (state.mode === 'detail') {
            if (key === 'Escape') { closeDetail(); event.preventDefault(); }
            return;
        }
        if (key === 'Escape' && !el.versionList.hidden) { toggleVersionMenu(false); return; }
        /* The rack owns the arrow keys only while it is the thing on screen. */
        if (window.scrollY > el.hero.offsetHeight * 0.5) return;
        var onControl = tag === 'A' || (tag === 'BUTTON' && event.target !== el.badge && !event.target.hasAttribute('data-v4-step') && !event.target.hasAttribute('data-v4-shelf-step'));
        if (key === 'ArrowUp' || key === 'ArrowDown') { state.touched = true; rack.step(key === 'ArrowDown' ? 1 : -1); event.preventDefault(); }
        else if (key === 'ArrowLeft' || key === 'ArrowRight') { state.touched = true; rack.stepShelf(key === 'ArrowRight' ? 1 : -1); event.preventDefault(); }
        else if (key === 'Home') { var first = rack.current(); if (first) { state.touched = true; rack.select(first.shelfIndex, 0, false); event.preventDefault(); } }
        else if (key === 'Enter' && !onControl) { openDetail(); event.preventDefault(); }
    });

    /* Draw only what can be seen. */
    var weekVisible = false;
    if (window.IntersectionObserver) {
        var watcher = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.target === el.hero) rack.setActive(entry.isIntersecting && !document.hidden);
                else { weekVisible = entry.isIntersecting; if (weekRack) weekRack.setActive(weekVisible && !document.hidden); }
            });
        }, { threshold: 0.02 });
        watcher.observe(el.hero);
        watcher.observe(el.weekStage);
    } else weekVisible = true;
    document.addEventListener('visibilitychange', function () {
        rack.setActive(!document.hidden && window.scrollY < el.hero.offsetHeight);
        if (weekRack) weekRack.setActive(weekVisible && !document.hidden);
    });
    window.addEventListener('pagehide', function () { state.run++; clearTimeout(state.weekTimer); clearTimeout(selectionTimer); });
    window.addEventListener('pageshow', function (event) { if (event.persisted) start(boot.reload()); });

    sizeRack();
    if (boot.snapshot) applyItems(boot.snapshot.items, false);
    else setStatus('loading');
    start(boot.live);
})();
