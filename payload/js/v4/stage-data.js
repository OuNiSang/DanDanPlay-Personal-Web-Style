/*
 * Web1 V4 stage: shelves, dossier rows and addresses built from the library
 * list and the per-work details. No DOM, no network.
 *
 * One list request feeds every shelf. Dates are read as instants and grouped
 * in the visitor's own time zone; identity is always AnimeId / EpisodeId / File.Id.
 */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.Web1V4StageData = api;
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function wrap(v, n) { return ((v % n) + n) % n; }

    function time(value) {
        if (!value) return 0;
        var raw = String(value);
        if (raw.slice(0, 4) < '1900') return 0;
        var stamp = new Date(raw).getTime();
        return isFinite(stamp) ? stamp : 0;
    }

    function record(raw) {
        return {
            id: raw.AnimeId,
            title: String(raw.Title || ''),
            type: String(raw.TypeDescription || ''),
            total: Number(raw.EpisodeTotal) || 0,
            watched: Number(raw.EpisodeWatched) || 0,
            files: Number(raw.VideoFileCount) || 0,
            rating: Number(raw.Rating) || 0,
            cover: raw.Cover || '',
            favorite: Boolean(raw.IsFavorited),
            lastPlay: time(raw.LastPlay),
            created: time(raw.Created),
            lastUpdate: raw.LastUpdate || '',
            onAir: raw.OnAirDate || '',
            raw: raw
        };
    }

    /* A divider stands before the first work of each local-calendar month. */
    function monthGroups(items, stampOf) {
        var groups = [];
        var last = '';
        items.forEach(function (item, index) {
            var stamp = stampOf(item);
            if (!stamp) return;
            var date = new Date(stamp);
            var key = date.getFullYear() + '-' + (date.getMonth() + 1);
            if (key === last) return;
            last = key;
            groups.push({
                start: index, key: key, kind: 'month', year: date.getFullYear(), month: date.getMonth() + 1,
                big: (date.getMonth() + 1) + '月', small: String(date.getFullYear()), title: date.getFullYear() + '年' + (date.getMonth() + 1) + '月'
            });
        });
        return groups;
    }

    function dayName(age, date) {
        if (age === 0) return '今天';
        if (age === 1) return '昨天';
        if (age === -1) return '明天';
        return '周' + '日一二三四五六'.charAt(date.getDay());
    }

    /*
     * Recent updates follow the airing calendar (MediaCalendar): the latest aired episode decides
     * the day, in the visitor's own time zone, and details refine it for works airing this week.
     * A work with only future episodes has not updated yet: on the shelf (form B) those are kept
     * apart at the far end, soonest last, so on the looping shelf they sit just before today;
     * the fan (form A) shows the last seven days only.
     */
    function updatesLane(records, options) {
        var calendar = options.calendar;
        var now = calendar.parse(options.now || new Date());
        var details = options.details || {};
        var byId = Object.create(null);
        var prepared = [];
        records.forEach(function (r) {
            if (!r.raw || !calendar.parse(r.raw.LastUpdate)) return;
            byId[r.id] = r;
            prepared.push(details[r.id] && calendar.needsAiringDetails(r.raw, now) ? calendar.withAiringDates(r.raw, details[r.id], 'china-calendar') : r.raw);
        });
        var listed = Object.create(null);
        var entries = calendar.localizeAiringList(prepared, now).map(function (x) {
            listed[x.AnimeId] = true;
            var at = calendar.airingAt(x, now);
            return { record: byId[x.AnimeId], at: at ? at.getTime() : 0 };
        });
        var fan = options.updates === 'a';
        if (fan) {
            entries = entries.filter(function (entry) {
                var age = entry.at ? calendar.relativeDay(entry.at, now) : null;
                return age !== null && age >= 0 && age <= 6;
            }).slice(0, 24);
        } else {
            entries = entries.concat(prepared.filter(function (x) { return !listed[x.AnimeId]; }).map(function (x) {
                var at = calendar.nextAiringAt(x, now) || calendar.parse(x.LastUpdate);
                return { record: byId[x.AnimeId], at: at ? at.getTime() : 0 };
            }).filter(function (entry) { return entry.at > now.getTime(); }).sort(function (a, b) { return b.at - a.at; }));
        }
        var groups = [], groupOf = [], last = null;
        entries.forEach(function (entry, index) {
            var group;
            if (!entry.at) group = { key: 'unknown', kind: 'unknown', big: '未注明', small: '', title: '日期未注明' };
            else {
                var date = new Date(entry.at), age = calendar.relativeDay(entry.at, now);
                var md = (date.getMonth() + 1) + '.' + (date.getDate() < 10 ? '0' : '') + date.getDate();
                if (age <= 6) group = { key: 'd' + date.getFullYear() + '-' + md, kind: age < 0 ? 'future' : 'day', big: dayName(age, date), small: md, title: dayName(age, date) + ' · ' + md };
                else group = { key: 'm' + date.getFullYear() + '-' + (date.getMonth() + 1), kind: 'month', big: (date.getMonth() + 1) + '月', small: String(date.getFullYear()), title: date.getFullYear() + '年' + (date.getMonth() + 1) + '月' };
            }
            if (group.key !== last) { last = group.key; group.start = index; groups.push(group); }
            groupOf.push(groups.length - 1);
        });
        return {
            key: 'recent-update', name: '最近更新', items: entries.map(function (entry) { return entry.record; }),
            groups: groups, groupOf: groupOf, fan: fan && entries.length > 0, at: entries.map(function (entry) { return entry.at; })
        };
    }
    /* Works whose airing day can only be settled from their details (airing this week, or scheduled). */
    function airingDetailIds(list, calendar, now) {
        var current = calendar.parse(now || new Date());
        return (list || []).filter(function (raw) { return raw && raw.AnimeId != null && calendar.needsAiringDetails(raw, current); }).map(function (raw) { return raw.AnimeId; });
    }

    function lane(key, name, items, stampOf) {
        var groups = stampOf ? monthGroups(items, stampOf) : [];
        var groupOf = new Array(items.length);
        var g = -1;
        for (var i = 0; i < items.length; i++) {
            if (g + 1 < groups.length && groups[g + 1].start === i) g += 1;
            groupOf[i] = g;
        }
        return { key: key, name: name, items: items, groups: groups, groupOf: groupOf };
    }

    /*
     * Shelves, in the order ← / → walks them. A shelf with no works is left out.
     * options: { calendar: MediaCalendar, now, details: { AnimeId: details }, updates: 'a' | 'b' };
     * without a calendar there is no recent-updates shelf.
     */
    function buildLanes(list, options) {
        var seen = Object.create(null);
        var all = [];
        (list || []).forEach(function (raw) {
            if (!raw || raw.AnimeId == null || seen[raw.AnimeId]) return;
            seen[raw.AnimeId] = true;
            all.push(record(raw));
        });
        var byPlay = all.filter(function (r) { return r.lastPlay; }).sort(function (a, b) { return b.lastPlay - a.lastPlay; });
        var byAdd = all.slice().sort(function (a, b) { return b.created - a.created; });
        var follows = byAdd.filter(function (r) { return r.favorite; });
        return [
            lane('recent-play', '最近播放', byPlay, function (r) { return r.lastPlay; }),
            options && options.calendar ? updatesLane(all, options) : null,
            lane('recent-follow', '最近关注', follows, function (r) { return r.created; }),
            lane('recent-add', '最近收录', byAdd, function (r) { return r.created; })
        ].filter(function (shelf) { return shelf && shelf.items.length > 0; });
    }

    function totals(lanes) {
        var seen = Object.create(null), works = 0, files = 0;
        lanes.forEach(function (shelf) {
            shelf.items.forEach(function (item) {
                if (seen[item.id]) return;
                seen[item.id] = true; works += 1; files += item.files;
            });
        });
        return { works: works, files: files };
    }

    function groupLabel(shelf, index) {
        var g = shelf.groupOf[index];
        if (g == null || g < 0) return '';
        return shelf.groups[g].title;
    }

    function isRegular(episode) {
        return /^\d+(?:\.\d+)?$/.test(String(episode.EpisodeNumber || '')) && Number(episode.EpisodeNumber) > 0;
    }
    function localFile(episode) {
        var files = episode && episode.LocalMatchedFiles;
        return Array.isArray(files) && files.length && files[0] && files[0].Id ? files[0] : null;
    }
    function episodeTitle(episode) {
        return String(episode.EpisodeTitle || '').replace(/^第\s*\d+(?:\.\d+)?\s*话\s*/, '') || String(episode.EpisodeTitle || '');
    }

    /* An episode numbered past the latest released one has not aired yet. */
    function isFuture(episode, latest) {
        return latest != null && latest !== '' && isRegular(episode) && Number(episode.EpisodeNumber) > Number(latest);
    }
    function nextUnwatched(regular, latest) {
        for (var i = 0; i < regular.length; i++) if (!regular[i].LastWatched) return isFuture(regular[i], latest) ? null : regular[i];
        return null;
    }

    /*
     * Dossier rows from a details response. `formatDay` renders an air date for this device;
     * `latest` is the latest released regular episode when MediaAvailability could establish it.
     */
    function dossier(details, formatDay, latest) {
        var episodes = details && Array.isArray(details.Episodes) ? details.Episodes : [];
        var regular = episodes.filter(isRegular).sort(function (a, b) { return Number(a.EpisodeNumber) - Number(b.EpisodeNumber); });
        var extras = episodes.filter(function (e) { return !isRegular(e); });
        var next = nextUnwatched(regular, latest);
        function row(episode) {
            var file = localFile(episode);
            return {
                id: episode.EpisodeId,
                no: String(episode.EpisodeNumber || ''),
                title: episodeTitle(episode),
                air: formatDay ? formatDay(episode.AirDate) : '',
                seen: Boolean(episode.LastWatched),
                fileId: file ? String(file.Id) : '',
                future: isFuture(episode, latest),
                next: Boolean(next && episode === next)
            };
        }
        return { regular: regular.map(row), extras: extras.map(row) };
    }

    /*
     * What the main button does. A link only exists for an episode whose own
     * file is local; otherwise the button states what is missing.
     */
    function action(details, latest) {
        if (!details || !Array.isArray(details.Episodes)) return null;
        var regular = details.Episodes.filter(isRegular).sort(function (a, b) { return Number(a.EpisodeNumber) - Number(b.EpisodeNumber); });
        if (!regular.length) return null;
        var next = nextUnwatched(regular, latest);
        /* Everything released so far is watched and more is scheduled: nothing to play, nothing missing. */
        if (!next && regular.some(function (e) { return !e.LastWatched; })) return { kind: 'caughtup', ep: String(latest), fileId: '', episodeId: null };
        var target = next || regular[0];
        var file = localFile(target);
        var ep = String(target.EpisodeNumber);
        if (!file) return { kind: 'missing', ep: ep, fileId: '', episodeId: target.EpisodeId };
        return { kind: next ? 'continue' : 'rewatch', ep: ep, fileId: String(file.Id), episodeId: target.EpisodeId };
    }

    /* The single cover badge: only when the latest regular episode and its local state are both known. */
    function badge(summary) {
        if (!summary || !summary.latest || summary.latestLocal === null || summary.latestLocal === undefined) return null;
        return { ep: String(summary.latest), local: Boolean(summary.latestLocal) };
    }

    /* Address of a stage view: #/<shelf> or #/<shelf>/<AnimeId>. */
    function formatRoute(route) {
        if (!route || !route.lane) return '';
        return '#/' + encodeURIComponent(route.lane) + (route.work != null && route.work !== '' ? '/' + encodeURIComponent(String(route.work)) : '');
    }
    function parseRoute(hash) {
        var match = /^#\/([^/]+)(?:\/([^/]+))?$/.exec(String(hash || ''));
        if (!match) return null;
        try {
            return { lane: decodeURIComponent(match[1]), work: match[2] ? decodeURIComponent(match[2]) : '' };
        } catch (error) { return null; }
    }

    return {
        wrap: wrap, time: time, record: record, buildLanes: buildLanes, airingDetailIds: airingDetailIds, totals: totals, groupLabel: groupLabel,
        dossier: dossier, action: action, badge: badge, formatRoute: formatRoute, parseRoute: parseRoute
    };
}));
