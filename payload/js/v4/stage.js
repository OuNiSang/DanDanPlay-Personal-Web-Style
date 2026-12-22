/*
 * Web1 V4 stage: the page.
 *
 * Owns the data, the selection, the address and every piece of text. It paints
 * real content as DOM first (title, facts, the selected cover in the pose the
 * 3D case will take), accepts input from the first frame, and then lets the
 * WebGL stage (stage-gl.js) take over the picture. Without WebGL the same DOM
 * stays as a complete, simpler presentation.
 *
 * Identity is always the committed AnimeId / EpisodeId / File.Id: text follows
 * the selection at once, a playback link only exists once that work's own
 * details have arrived.
 */
(function () {
    'use strict';

    if (!window.Web1UiVersion || !window.Web1UiVersion.isV4Desktop() || !window.Web1V4Boot || window.Web1V4Stage) return;

    var M = window.Web1V4Motion, D = window.Web1V4StageData, boot = window.Web1V4Boot;
    var Calendar = window.MediaCalendar, Availability = window.MediaAvailability;
    var script = document.currentScript;
    var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    var CASE_W = 390, CASE_H = 445;
    /* Recent updates is the week on a turntable; ?updates=b shows it as an ordinary shelf with a date tab per day instead. */
    var updatesMode = /[?&]updates=b(?:&|$)/i.test(window.location.search) ? 'b' : 'a';

    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; });
    }
    function pad2(n) { return n < 10 ? '0' + n : String(n); }
    function mark(name) {
        try { performance.mark('v4stage:' + name); } catch (error) { /* timing is optional */ }
        document.dispatchEvent(new CustomEvent('web1v4:' + name));
    }
    function svg(path) { return '<svg class="v4s-i" viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>'; }
    var ICON = {
        up: svg('<path d="M12 20V4M6 10l6-6 6 6"/>'), down: svg('<path d="M12 4v16M6 14l6 6 6-6"/>'),
        left: svg('<path d="M20 12H4M10 6l-6 6 6 6"/>'), right: svg('<path d="M4 12h16M14 6l6 6-6 6"/>'),
        play: svg('<path d="M7 4.5v15l12-7.5z"/>'), check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
        disk: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/>'),
        user: svg('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1-4 4-5.5 7-5.5s6 1.500 7 5.5"/>')
    };

    /* The server prints the site name and the account link into the page. */
    var siteName = (function () {
        var node = document.querySelector('.idx-nav__name');
        return node ? node.textContent.trim() : document.title;
    })();
    var canLogout = Boolean(document.getElementById('userAvatar'));

    var root = document.createElement('div');
    root.className = 'v4s';
    root.setAttribute('data-v4-stage', '');
    root.setAttribute('data-v4-root', '');
    root.setAttribute('data-state', 'loading');
    root.setAttribute('data-view', 'browse');
    root.innerHTML =
        '<canvas class="v4s-gl" data-gl aria-hidden="true"></canvas>' +
        '<div class="v4s-ghost" data-ghost aria-hidden="true"></div>' +
        '<div class="v4s-case" data-case aria-hidden="true"><i class="v4s-case__lamp"></i><i class="v4s-case__rail"></i><img class="v4s-case__art" data-case-art alt="" decoding="async"><span class="v4s-chip v4s-case__chip" data-case-chip hidden></span></div>' +
        '<header class="v4s-top">' +
            '<a class="v4s-brand" href="index.html">' + escapeHtml(siteName) + '</a>' +
            '<p class="v4s-stat" data-stat hidden></p>' +
            '<p class="v4s-where" data-where></p>' +
            '<button class="v4s-back" type="button" data-back tabindex="-1">' + ICON.left + '<span>收藏架</span><kbd>ESC</kbd></button>' +
        '</header>' +
        '<nav class="v4s-tools" aria-label="页面">' +
            '<div class="v4s-menu"><button class="v4s-ver" type="button" data-version aria-haspopup="true" aria-expanded="false" aria-label="界面版本，当前 V4">V4</button>' +
            '<div class="v4s-menu__list" data-version-list hidden><button type="button" data-ui-version-set="studio">A · Studio</button><button type="button" data-ui-version-set="rhine">B · Rhine</button><button type="button" data-ui-version-set="v3">3.0</button><button type="button" data-ui-version-set="stable">稳定版</button></div></div>' +
            (canLogout ? '<a class="v4s-tool" href="/web1/logout" title="退出登录" aria-label="退出登录">' + ICON.user + '</a>' : '') +
        '</nav>' +
        '<section class="v4s-info" data-info aria-label="当前作品">' +
            '<div class="v4s-eyebrow"><span data-group></span><span data-type></span></div>' +
            '<h1 class="v4s-title" data-title data-v4-title aria-live="polite"></h1>' +
            '<div class="v4s-meta"><span class="v4s-chip" data-chip hidden></span><span data-total></span><i data-sep></i><span data-files></span><i data-sep></i><span data-rating></span></div>' +
            '<div class="v4s-progress"><div class="v4s-progress__bar"><i data-bar></i></div><span data-watched></span></div>' +
            '<a class="v4s-action" data-action hidden><span data-action-label></span><span data-action-icon></span></a>' +
        '</section>' +
        '<div class="v4s-count" aria-hidden="true"><span class="v4s-count__big" data-index></span><span class="v4s-count__of" data-count></span></div>' +
        '<div class="v4s-ruler"><button type="button" data-step="-1" aria-label="上一部">' + ICON.up + '</button><div class="v4s-ticks" data-ticks aria-hidden="true"></div><button type="button" data-step="1" aria-label="下一部">' + ICON.down + '</button></div>' +
        '<div class="v4s-lane"><button type="button" data-lane-step="-1" aria-label="上一个书架">' + ICON.left + '</button><div class="v4s-lane__mid"><span class="v4s-lane__of" data-lane-of></span><span class="v4s-lane__name" data-lane-name></span></div><button type="button" data-lane-step="1" aria-label="下一个书架">' + ICON.right + '</button></div>' +
        '<button class="v4s-lamp" type="button" data-lamp hidden aria-label="打开档案" title="打开档案 (Enter)"></button>' +
        '<section class="v4s-dossier" data-dossier aria-label="档案" aria-hidden="true" inert>' +
            '<h2 class="v4s-dossier__title" data-d-title></h2>' +
            '<dl class="v4s-facts" data-d-facts></dl>' +
            '<div class="v4s-tabs" data-d-tabs role="tablist"></div>' +
            '<ol class="v4s-eps" data-d-eps tabindex="0" aria-label="剧集"></ol>' +
        '</section>' +
        '<p class="v4s-status" data-status role="status"></p>';
    document.body.appendChild(root);

    function $(name) { return root.querySelector('[data-' + name + ']'); }
    var el = {
        gl: $('gl'), ghost: $('ghost'), box: $('case'), art: $('case-art'), caseChip: $('case-chip'), stat: $('stat'), where: $('where'), back: $('back'),
        version: $('version'), versionList: $('version-list'), info: $('info'), group: $('group'), type: $('type'), title: $('title'), chip: $('chip'),
        total: $('total'), files: $('files'), rating: $('rating'), bar: $('bar'), watched: $('watched'), action: $('action'), actionLabel: $('action-label'),
        actionIcon: $('action-icon'), index: $('index'), count: $('count'), ticks: $('ticks'), laneOf: $('lane-of'), laneName: $('lane-name'), lamp: $('lamp'),
        dossier: $('dossier'), dTitle: $('d-title'), dFacts: $('d-facts'), dTabs: $('d-tabs'), dEps: $('d-eps'), status: $('status')
    };
    el.ticks.innerHTML = new Array(13).join('<i></i>');

    var state = {
        lanes: [], lane: 0, rows: [], view: 'browse', api: null, signature: '',
        details: Object.create(null), failed: Object.create(null), badges: Object.create(null), latest: Object.create(null),
        gl: null, glState: 'idle', dossierTab: 'regular', pushed: false, restore: null, touched: Object.create(null), items: null
    };

    /* ------------------------------------------------------------ helpers */
    function shelf() { return state.lanes[state.lane]; }
    function current() { var s = shelf(); return s ? s.items[state.rows[state.lane]] : null; }
    function setStatus(text, retry) {
        el.status.innerHTML = text ? escapeHtml(text) + (retry ? ' <button type="button" data-retry>重试</button>' : '') : '';
    }
    function formatDay(value) {
        var date = Calendar ? Calendar.parse(value) : null;
        return date ? (date.getMonth() + 1) + '.' + pad2(date.getDate()) : '';
    }
    function chipHtml(node, badge) {
        node.hidden = !badge;
        if (!badge) return;
        node.textContent = badge.ep + (badge.local ? '✓' : '↓');
        node.setAttribute('data-local', badge.local ? '1' : '0');
        node.setAttribute('aria-label', '最新第 ' + badge.ep + ' 话' + (badge.local ? '，本地已有' : '，本地没有'));
    }

    /* ------------------------------------------------------------ DOM case (first paint and fallback) */
    var viewTmp = {}, baseTmp = {}, frameTmp = {};
    var domOpen = new M.Quintic(1.38), domRaf = 0, domLast = 0;
    function stageSize() { return { w: root.clientWidth || window.innerWidth, h: root.clientHeight || window.innerHeight }; }
    function placeCase(p) {
        var size = stageSize(), aspect = size.w / size.h;
        M.mixView(M.viewFor('browse', aspect), M.viewFor('fan', aspect), shelf() && shelf().fan ? 1 : 0, baseTmp);
        M.mixView(baseTmp, M.viewFor('detail', aspect), p, viewTmp);
        M.cameraFrame(viewTmp, aspect, frameTmp);
        var turn = M.POSE.turn * (1 - p);
        el.box.style.transform = M.quadMatrix(CASE_W, CASE_H, M.heroQuad(frameTmp, turn, size.w, size.h));
        if (!state.gl) {
            var quad = M.heroQuad(frameTmp, turn, size.w, size.h, { x0: -M.CASE.w / 2 + 0.2, x1: -M.CASE.w / 2 + 0.2, y0: M.CASE.h - 0.24, y1: M.CASE.h - 0.24 });
            placeLamp(p < 0.02 && state.view === 'browse' && current() ? { x: quad[0][0], y: quad[0][1], r: Math.max(14, 0.3 * size.h / viewTmp.span) } : null);
        }
    }
    function domTick(now) {
        domRaf = 0;
        var target = state.view === 'detail' ? 1 : 0;
        if (reducedQuery.matches || state.gl) domOpen.snap(target);
        else domOpen.update(target, Math.min(0.05, (now - domLast) / 1000));
        domLast = now;
        placeCase(domOpen.value);
        if (!domOpen.isSettled()) domRaf = requestAnimationFrame(domTick);
    }
    function animateCase() {
        if (domRaf) return;
        domLast = performance.now();
        domRaf = requestAnimationFrame(domTick);
    }
    function placeLamp(at) {
        el.lamp.hidden = !at;
        if (!at) return;
        el.lamp.style.width = el.lamp.style.height = (at.r * 2).toFixed(1) + 'px';
        el.lamp.style.transform = 'translate(' + (at.x - at.r).toFixed(1) + 'px,' + (at.y - at.r).toFixed(1) + 'px)';
    }

    /* ------------------------------------------------------------ rendering text */
    function renderAction(item) {
        var details = state.details[item.id];
        var action = details ? D.action(details, state.latest[item.id]) : null;
        el.action.hidden = !action;
        if (!action) { el.action.removeAttribute('href'); return; }
        var playable = action.kind === 'continue' || action.kind === 'rewatch';
        el.action.setAttribute('data-kind', action.kind);
        if (playable) {
            el.action.setAttribute('href', 'video.html?id=' + encodeURIComponent(action.fileId));
            el.action.removeAttribute('aria-disabled');
        } else {
            el.action.removeAttribute('href');
            el.action.setAttribute('aria-disabled', 'true');
        }
        el.actionLabel.textContent = action.kind === 'continue' ? '继续 · 第 ' + action.ep + ' 话' : action.kind === 'rewatch' ? '重看 · 第 ' + action.ep + ' 话'
            : action.kind === 'caughtup' ? '已看到最新 · 第 ' + action.ep + ' 话' : '第 ' + action.ep + ' 话 · 尚未入库';
        el.actionIcon.innerHTML = playable ? ICON.play : action.kind === 'caughtup' ? ICON.check : ICON.down;
    }
    function renderInfo() {
        var s = shelf(), item = current();
        if (!item) return;
        var index = state.rows[state.lane], count = s.items.length;
        el.group.textContent = D.groupLabel(s, index);
        el.type.textContent = item.type;
        el.title.textContent = item.title;
        chipHtml(el.chip, state.badges[item.id]);
        chipHtml(el.caseChip, state.badges[item.id]);
        el.total.textContent = (item.total || '?') + ' 话';
        el.files.textContent = '本地 ' + item.files;
        el.rating.textContent = item.rating ? '★ ' + item.rating : '';
        el.rating.previousElementSibling.hidden = !item.rating;
        el.bar.style.width = (item.total ? Math.min(1, item.watched / item.total) * 100 : 0) + '%';
        el.watched.textContent = item.watched + ' / ' + (item.total || '?');
        renderAction(item);
        el.index.textContent = pad2(index + 1);
        el.count.textContent = '/ ' + count;
        var on = count > 1 ? Math.round(index / (count - 1) * 11) : 0;
        for (var i = 0; i < el.ticks.children.length; i++) el.ticks.children[i].className = i === on ? 'on' : '';
        el.where.textContent = s.name;
        el.laneOf.textContent = (state.lane + 1) + ' / ' + state.lanes.length;
        el.laneName.textContent = s.name;
        if (el.art.getAttribute('data-id') !== String(item.id)) {
            el.art.setAttribute('data-id', String(item.id));
            if (item.cover) el.art.src = item.cover; else el.art.removeAttribute('src');
            el.art.hidden = !item.cover;
        }
    }
    function renderDossier() {
        var item = current();
        if (!item) return;
        var details = state.details[item.id];
        var onAir = Calendar ? Calendar.parse(item.onAir) : null;
        el.dTitle.textContent = item.title;
        var badge = state.badges[item.id];
        el.dFacts.innerHTML =
            '<div><dt>类型</dt><dd>' + escapeHtml(item.type || '—') + '</dd></div>' +
            '<div><dt>开播</dt><dd class="n">' + (onAir ? onAir.getFullYear() + '.' + pad2(onAir.getMonth() + 1) : '—') + '</dd></div>' +
            '<div><dt>评分</dt><dd class="n">' + (item.rating ? '★ ' + item.rating : '—') + '</dd></div>' +
            '<div><dt>最新</dt><dd>' + (badge ? '<span class="v4s-chip" data-local="' + (badge.local ? 1 : 0) + '">' + escapeHtml(badge.ep) + (badge.local ? '✓' : '↓') + '</span>' : '—') + '</dd></div>' +
            '<div><dt>本地</dt><dd>' + item.files + ' 文件</dd></div>' +
            '<div><dt>看到</dt><dd class="n">' + item.watched + ' / ' + (item.total || '?') + '</dd></div>';
        el.ghost.style.backgroundImage = item.cover ? 'url("' + String(item.cover).replace(/["\\]/g, '') + '")' : '';
        if (!details) {
            el.dTabs.innerHTML = '';
            el.dEps.innerHTML = state.failed[item.id]
                ? '<li class="v4s-eps__note">剧集读取失败 <button type="button" data-retry-details>重试</button></li>'
                : '<li class="v4s-eps__note" data-pending>读取剧集…</li>';
            return;
        }
        var rows = D.dossier(details, formatDay, state.latest[item.id]);
        if (state.dossierTab === 'extras' && !rows.extras.length) state.dossierTab = 'regular';
        el.dTabs.innerHTML =
            '<button type="button" role="tab" data-tab="regular" aria-selected="' + (state.dossierTab === 'regular') + '">正片<small>' + rows.regular.length + '</small></button>' +
            (rows.extras.length ? '<button type="button" role="tab" data-tab="extras" aria-selected="' + (state.dossierTab === 'extras') + '">其他<small>' + rows.extras.length + '</small></button>' : '');
        var list = rows[state.dossierTab];
        el.dEps.innerHTML = list.length ? list.map(function (row) {
            var inner = '<span class="no">' + escapeHtml(/^\d+$/.test(row.no) ? pad2(Number(row.no)) : row.no) + '</span><span class="t">' + escapeHtml(row.title) + '</span>' +
                '<span class="d">' + escapeHtml(row.air) + '</span><span class="s">' + (row.seen ? ICON.check : row.fileId ? ICON.disk : '') + '</span>';
            var cls = 'v4s-ep' + (row.seen ? ' is-seen' : '') + (row.next ? ' is-next' : '') + (row.fileId ? '' : ' is-missing') + (row.future ? ' is-future' : '');
            return '<li>' + (row.fileId
                ? '<a class="' + cls + '" href="video.html?id=' + encodeURIComponent(row.fileId) + '">' + inner + '</a>'
                : '<div class="' + cls + '" aria-disabled="true" title="' + (row.future ? '还没有播出' : '本地没有这一话') + '">' + inner + '</div>') + '</li>';
        }).join('') : '<li class="v4s-eps__note">没有剧集信息</li>';
    }

    /* ------------------------------------------------------------ details and badges */
    function requestDetails(item) {
        if (!state.api || !Availability || state.details[item.id]) return Promise.resolve(state.details[item.id] || null);
        return Availability.requestDetails(state.api.details, item.id, { timeout: 8000 }).then(function (response) {
            if (!response) { state.failed[item.id] = true; return null; }
            delete state.failed[item.id];
            state.details[item.id] = response;
            var summary = Availability.summarize(item.raw, response, Date.now());
            var badge = D.badge(summary);
            state.latest[item.id] = summary.latest;
            state.badges[item.id] = badge;
            if (state.gl) state.gl.setBadge(item.id, badge);
            return response;
        }).then(function (response) {
            var now = current();
            if (now && now.id === item.id) { renderInfo(); if (state.view === 'detail') renderDossier(); }
            return response;
        });
    }
    var detailTimer = 0;
    function scheduleDetails() {
        window.clearTimeout(detailTimer);
        detailTimer = window.setTimeout(function () {
            var s = shelf(), item = current();
            if (!item) return;
            requestDetails(item);
            /* Badges for the cases around the pickup slot, nearest first. */
            for (var d = 1; d <= 6; d++) {
                [state.rows[state.lane] + d, state.rows[state.lane] - d].forEach(function (index) { requestDetails(s.items[D.wrap(index, s.items.length)]); });
            }
        }, 160);
    }

    /* ------------------------------------------------------------ address */
    function path() { return window.location.pathname + window.location.search; }
    function writeRoute(push) {
        var s = shelf();
        if (!s) return;
        var item = current();
        var hash = D.formatRoute({ lane: s.key, work: state.view === 'detail' && item ? item.id : '' });
        if (!push && window.location.hash === hash) return;
        try { window.history[push ? 'pushState' : 'replaceState'](push ? { v4: 'detail' } : window.history.state, '', path() + hash); } catch (error) { /* the stage still works */ }
    }
    function findRoute(route) {
        if (!route) return null;
        var laneIndex = -1;
        state.lanes.forEach(function (s, i) { if (s.key === route.lane) laneIndex = i; });
        if (laneIndex === -1) return null;
        var row = -1;
        if (route.work) state.lanes[laneIndex].items.forEach(function (item, i) { if (row === -1 && String(item.id) === route.work) row = i; });
        return { lane: laneIndex, row: row, work: route.work };
    }

    /* ------------------------------------------------------------ selection and views */
    function select(laneIndex, rowIndex, silent) {
        if (!state.lanes.length) return;
        laneIndex = D.wrap(laneIndex, state.lanes.length);
        rowIndex = D.wrap(rowIndex, state.lanes[laneIndex].items.length);
        if (laneIndex === state.lane && rowIndex === state.rows[laneIndex]) return;
        if (rowIndex !== state.rows[laneIndex]) state.touched[state.lanes[laneIndex].key] = true;
        state.lane = laneIndex;
        state.rows[laneIndex] = rowIndex;
        renderInfo();
        if (state.gl) state.gl.select(laneIndex, rowIndex);
        /* An open dossier always describes the selected work, also when an address changes it. */
        if (state.view === 'detail') { state.dossierTab = 'regular'; renderDossier(); requestDetails(current()); }
        if (!silent) writeRoute(false);
        scheduleDetails();
    }
    function setView(view, fromHistory) {
        if (state.view === view || !current()) return;
        state.view = view;
        root.setAttribute('data-view', view);
        var open = view === 'detail';
        el.dossier.setAttribute('aria-hidden', String(!open));
        if (open) el.dossier.removeAttribute('inert'); else el.dossier.setAttribute('inert', '');
        el.back.tabIndex = open ? 0 : -1;
        el.info.toggleAttribute('inert', open);
        if (open) { state.dossierTab = 'regular'; renderDossier(); requestDetails(current()); }
        if (state.gl) state.gl.setView(open);
        animateCase();
        /* Focus leaves the dossier before it is hidden, so the next Enter opens it again. */
        if (!open && document.activeElement && (document.activeElement === el.back || el.dossier.contains(document.activeElement))) root.focus({ preventScroll: true });
        if (!fromHistory) {
            if (open) { writeRoute(true); state.pushed = true; }
            else if (state.pushed) { state.pushed = false; window.history.back(); return; }
            else writeRoute(false);
        }
        if (open) el.back.focus({ preventScroll: true });
    }
    function step(delta) { if (state.view === 'browse' && shelf()) select(state.lane, state.rows[state.lane] + delta); }
    function stepLane(delta) { if (state.view === 'browse' && shelf()) select(state.lane + delta, state.rows[D.wrap(state.lane + delta, state.lanes.length)]); }

    /* ------------------------------------------------------------ data */
    function trim(raw) {
        return {
            AnimeId: raw.AnimeId, Title: raw.Title, TypeDescription: raw.TypeDescription, EpisodeTotal: raw.EpisodeTotal, EpisodeWatched: raw.EpisodeWatched,
            VideoFileCount: raw.VideoFileCount, Rating: raw.Rating, Cover: raw.Cover, IsFavorited: raw.IsFavorited, LastPlay: raw.LastPlay,
            Created: raw.Created, LastUpdate: raw.LastUpdate, OnAirDate: raw.OnAirDate
        };
    }
    function adopt(items, live) {
        state.items = items;
        var lanes = D.buildLanes(items, { calendar: Calendar, now: new Date(), details: state.details, updates: updatesMode });
        if (!lanes.length) {
            if (live) { root.setAttribute('data-state', 'empty'); setStatus('片库里还没有作品'); }
            return;
        }
        var signature = lanes.map(function (s) { return s.key + ':' + s.items.map(function (item) { return item.id; }).join(','); }).join('|');
        var keep = current(), keepLane = shelf() ? shelf().key : '';
        var rows = lanes.map(function () { return 0; });
        var laneIndex = 0;
        lanes.forEach(function (s, i) {
            var previous = null;
            state.lanes.forEach(function (old, j) { if (old.key === s.key) previous = old.items[state.rows[j]]; });
            /* A shelf the visitor has not walked yet starts at its first work, also after its order is refined. */
            if (previous && state.touched[s.key]) s.items.forEach(function (item, k) { if (item.id === previous.id) rows[i] = k; });
            if (s.key === keepLane) laneIndex = i;
        });
        var changed = signature !== state.signature;
        state.lanes = lanes; state.rows = rows; state.lane = laneIndex; state.signature = signature;
        if (state.restore) {
            var target = findRoute(state.restore);
            if (target) { state.lane = target.lane; if (target.row >= 0) { state.rows[target.lane] = target.row; state.touched[lanes[target.lane].key] = true; } }
        }
        var totals = D.totals(lanes);
        el.stat.hidden = false;
        el.stat.innerHTML = '<i></i>' + totals.works + ' 部 · ' + totals.files + ' 文件';
        if (root.getAttribute('data-state') === 'loading' || root.getAttribute('data-state') === 'empty') root.setAttribute('data-state', 'content');
        setStatus('');
        renderInfo();
        placeCase(domOpen.value);
        if (state.gl && (changed || !keep)) {
            state.gl.setLanes(state.lanes, state.lane, state.rows.slice());
            Object.keys(state.badges).forEach(function (id) { if (state.badges[id]) state.gl.setBadge(Number(id), state.badges[id]); });
        }
        if (state.restore) {
            var route = findRoute(state.restore);
            if (route || live) state.restore = null;
            if (route && route.work && route.row >= 0) setView('detail', true);
        }
        if (live) {
            boot.saveSnapshot({ items: items.map(trim), at: Date.now() });
            writeRoute(false);
        }
        scheduleDetails();
        startGl();
        /* After the picture is up: these requests must not compete with the first covers. */
        if (!state.announced) { state.announced = true; mark('interactive'); if (!current().cover) mark('content-visible'); }
        if (live) window.setTimeout(function () { settleAiring(items); }, 900);
        mark(live ? 'live' : 'content');
    }
    /*
     * Works airing this week need their details before their day on the recent-updates shelf is
     * final (the list only carries an aggregate date). Once they are in, the shelves are rebuilt once.
     */
    function settleAiring(items) {
        if (!Calendar || !state.api) return;
        var byId = Object.create(null);
        state.lanes.forEach(function (s) { s.items.forEach(function (item) { byId[item.id] = item; }); });
        var wanted = D.airingDetailIds(items, Calendar, new Date()).map(function (id) { return byId[id]; }).filter(Boolean);
        if (!wanted.length) return;
        Promise.all(wanted.map(requestDetails)).then(function () {
            if (state.items === items) adopt(items, false);
            mark('airing');
        });
    }
    function loadLive(promise) {
        promise.then(function (result) {
            state.api = result.api;
            adopt(result.items, true);
        }).catch(function () {
            setStatus(state.lanes.length ? '片库没有刷新，显示的是上次的内容' : '片库读取失败', true);
            if (!state.lanes.length) root.setAttribute('data-state', 'empty');
        });
    }

    /* ------------------------------------------------------------ WebGL takeover */
    function fallback() {
        state.gl = null;
        state.glState = 'failed';
        root.setAttribute('data-state', state.lanes.length ? 'fallback' : root.getAttribute('data-state'));
        placeCase(domOpen.value);
    }
    function startGl() {
        if (state.glState !== 'idle' || !state.lanes.length) return;
        if (!window.WebGL2RenderingContext || /[?&]v4gl=off/.test(window.location.search)) { fallback(); return; }
        state.glState = 'loading';
        var base = script && script.src ? script.src : window.location.href;
        var url = new URL('stage-gl.js' + (script && script.src ? new URL(script.src).search : ''), base).href;
        var begin = function () {
            var started = { lanes: state.lanes, lane: state.lane, rows: state.rows.slice() };
            import(url).then(function (mod) {
                return mod.createStage({ canvas: el.gl, lanes: started.lanes, lane: started.lane, rows: started.rows, onLamp: placeLamp, onLost: fallback });
            }).then(function (gl) {
                state.gl = gl;
                state.glState = 'ready';
                /* Whatever was chosen while the scene was loading is what the first visible frame shows. */
                if (started.lanes !== state.lanes || started.lane !== state.lane || started.rows.join() !== state.rows.join()) {
                    gl.setLanes(state.lanes, state.lane, state.rows.slice());
                }
                Object.keys(state.badges).forEach(function (id) { if (state.badges[id]) gl.setBadge(Number(id), state.badges[id]); });
                if (state.view === 'detail') gl.setView(true);
                window.Web1V4Stage.gl = gl;
                requestAnimationFrame(function () {
                    root.setAttribute('data-state', 'live');
                    mark('takeover');
                    mark('scene-ready');
                });
            }).catch(function (error) {
                if (window.console) console.warn('V4 stage: WebGL unavailable, staying on the DOM presentation.', error && error.message);
                fallback();
            });
        };
        if ('requestIdleCallback' in window) window.requestIdleCallback(begin, { timeout: 400 }); else window.setTimeout(begin, 60);
    }

    /* ------------------------------------------------------------ input */
    function isEditable(node) { return node && /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName); }
    document.addEventListener('keydown', function (event) {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isEditable(event.target)) return;
        var key = event.key;
        if (!el.versionList.hidden && key === 'Escape') { toggleVersion(false); event.preventDefault(); return; }
        if (state.view === 'detail') {
            if (key === 'Escape' || (key === 'Backspace' && !event.shiftKey)) { event.preventDefault(); setView('browse'); }
            return;
        }
        if (key === 'ArrowUp') { event.preventDefault(); step(-1); }
        else if (key === 'ArrowDown') { event.preventDefault(); step(1); }
        else if (key === 'ArrowLeft') { event.preventDefault(); stepLane(-1); }
        else if (key === 'ArrowRight') { event.preventDefault(); stepLane(1); }
        else if (key === 'Enter') {
            var focused = document.activeElement;
            if (focused && focused !== document.body && focused !== root && focused !== el.lamp && /^(A|BUTTON)$/.test(focused.tagName)) return;
            event.preventDefault();
            setView('detail');
        }
    });

    var wheelSum = 0, wheelAt = 0, wheelStepAt = 0;
    root.addEventListener('wheel', function (event) {
        if (state.view !== 'browse') { if (!el.dossier.contains(event.target)) event.preventDefault(); return; }
        event.preventDefault();
        if (event.ctrlKey) return;
        var now = performance.now();
        if (now - wheelAt > 240) wheelSum = 0;
        wheelAt = now;
        wheelSum += event.deltaY * (event.deltaMode === 1 ? 32 : 1);
        if (Math.abs(wheelSum) >= 60 && now - wheelStepAt > 70) {
            step(wheelSum > 0 ? 1 : -1);
            wheelSum = 0;
            wheelStepAt = now;
        }
    }, { passive: false });

    var hoverQueued = false, hoverX = 0, hoverY = 0;
    el.gl.addEventListener('pointermove', function (event) {
        hoverX = event.clientX; hoverY = event.clientY;
        if (hoverQueued || !state.gl) return;
        hoverQueued = true;
        requestAnimationFrame(function () {
            hoverQueued = false;
            if (state.gl) el.gl.style.cursor = state.gl.hover(hoverX, hoverY) ? 'pointer' : '';
        });
    });
    el.gl.addEventListener('pointerleave', function () { if (state.gl) state.gl.hover(null); el.gl.style.cursor = ''; });
    el.gl.addEventListener('click', function (event) {
        if (!state.gl || state.view !== 'browse') return;
        var hit = state.gl.pick(event.clientX, event.clientY);
        if (hit && !hit.selected) select(hit.lane, hit.row);
    });

    function lampGlow(on) { if (state.gl) state.gl.setLamp(on); }
    el.lamp.addEventListener('pointerenter', function () { lampGlow(true); });
    el.lamp.addEventListener('pointerleave', function () { lampGlow(document.activeElement === el.lamp); });
    el.lamp.addEventListener('focus', function () { lampGlow(true); });
    el.lamp.addEventListener('blur', function () { lampGlow(false); });

    function toggleVersion(open) {
        el.versionList.hidden = !open;
        el.version.setAttribute('aria-expanded', String(open));
    }
    root.addEventListener('click', function (event) {
        var target = event.target.closest ? event.target.closest('button, a') : null;
        if (!target || !root.contains(target)) { if (!el.versionList.hidden) toggleVersion(false); return; }
        if (target === el.version) { toggleVersion(el.versionList.hidden); return; }
        if (!el.versionList.hidden && !el.versionList.contains(target)) toggleVersion(false);
        if (target.hasAttribute('data-step')) step(Number(target.getAttribute('data-step')));
        else if (target.hasAttribute('data-lane-step')) stepLane(Number(target.getAttribute('data-lane-step')));
        else if (target === el.lamp) setView('detail');
        else if (target === el.back) setView('browse');
        else if (target.hasAttribute('data-tab')) { state.dossierTab = target.getAttribute('data-tab'); renderDossier(); }
        else if (target.hasAttribute('data-retry')) { setStatus('读取中…'); loadLive(boot.reload()); }
        else if (target.hasAttribute('data-retry-details')) { var item = current(); delete state.failed[item.id]; renderDossier(); requestDetails(item); }
        else if (target === el.action && target.getAttribute('aria-disabled') === 'true') event.preventDefault();
    });

    window.addEventListener('popstate', function () {
        var route = findRoute(D.parseRoute(window.location.hash));
        state.pushed = false;
        if (route && route.work && route.row >= 0) {
            select(route.lane, route.row, true);
            setView('detail', true);
        } else {
            if (route) select(route.lane, state.rows[route.lane], true);
            setView('browse', true);
        }
    });
    window.addEventListener('resize', function () {
        var size = stageSize();
        root.setAttribute('data-layout', size.w / size.h < 1.05 ? 'portrait' : 'wide');
        placeCase(domOpen.value);
    });
    reducedQuery.addEventListener('change', function () { placeCase(domOpen.value); });

    /* Signals the gate measures: real title and cover on screen, input ready, 3D picture up. */
    el.art.addEventListener('load', function () { el.art.setAttribute('data-v4-cover-ready', '1'); mark('cover'); mark('content-visible'); }, { once: true });

    /* ------------------------------------------------------------ start */
    root.tabIndex = -1;
    root.setAttribute('data-layout', stageSize().w / stageSize().h < 1.05 ? 'portrait' : 'wide');
    state.restore = D.parseRoute(window.location.hash);
    window.Web1V4Stage = { state: state, gl: null, select: select, setView: setView };
    if (boot.snapshot && Array.isArray(boot.snapshot.items)) adopt(boot.snapshot.items, false);
    loadLive(boot.live);
})();
