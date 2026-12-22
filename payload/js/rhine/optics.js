/* Shared catalogue rules for the two Rhine entry points. */
window.RhineCatalogue=(function(){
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

    return Object.freeze({wrap, record, buildLanes, totals, groupLabel, badge, formatRoute, parseRoute});
}());
/*
 * Web1 V4 stage: geometry constants and motion maths. No DOM, no WebGL.
 *
 * Shared by the DOM layer (first paint and the fallback), the WebGL stage and
 * the node tests, so the three can never disagree about where a case is.
 * Acceptance record: docs/2026-11-26-web1-v4-rebuild.md.
 */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.RhineOptics = api;
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var RAD = Math.PI / 180;
    var CASE = { w: 3.9, h: 4.45, d: 0.14, coverW: 2.86, coverH: 4.04, coverX: 0.32, radius: 0.1, rim: 0.07 };
    var RACK = { col: 4.65, row: 0.62, baseY: -4.6, floorY: -4.63, hill: 1.33, rowMin: -24, rowMax: 23, laneMin: -3, laneMax: 7 };
    var POSE = { lift: CASE.h + 0.12, turn: -32, preTurn: -13, clear: CASE.h - 0.15 };
    var ROWS = RACK.rowMax - RACK.rowMin + 1;
    var SEAM = 0.5;

    /* Stage A camera table. Masks are [from, to, strength] in screen fractions. */
    var VIEWS = {
        browse: {
            yaw: 59, el: 25, dist: 140, span: 9.74, sx: 0.36, sy: 0.435, fogNear: 8.0, fogFar: 44, aperture: 1.81, maxBlur: 28,
            right0: 0.437, right1: 0.675, rightS: 0.915, top1: 0.18, topS: 0.77, bottom0: 0.02, bottom1: 0.3, bottomS: 0.95, spots: 0.72,
            ax: 0, dy: 0, az: 0
        },
        detail: {
            yaw: 8, el: 20, dist: 72, span: 7.837, sx: 0.25, sy: 0.52, fogNear: -1.33, fogFar: 15.95, aperture: 0.90, maxBlur: 15,
            right0: 0.36, right1: 0.5, rightS: 0.94, top1: 0.18, topS: 0.77, bottom0: 0, bottom1: 0.12, bottomS: 0.4, spots: 0,
            ax: 0, dy: 0, az: 0
        },
        /*
         * Recent updates as its own place: the week on a turntable. It stands on the same floor as the
         * box sea, about sixty units towards the lens, so the sea is its far background. ax / dy / az move
         * the point the camera frames from the pickup slot to the turntable's front position.
         */
        fan: {
            yaw: 54, el: 13, dist: 66, span: 12.4, sx: 0.36, sy: 0.52, fogNear: 6, fogFar: 120, aperture: 0.7, maxBlur: 22,
            right0: 0.52, right1: 0.7, rightS: 0.94, top1: 0.2, topS: 0.6, bottom0: 0, bottom1: 0.16, bottomS: 0.7, spots: 0.72,
            ax: -48, dy: RACK.baseY + CASE.h * 0.52 - (RACK.baseY + 2.15 * RACK.hill + POSE.lift + CASE.h / 2), az: 35
        }
    };
    var VIEW_KEYS = Object.keys(VIEWS.browse);

    function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function wrap(v, n) { return ((v % n) + n) % n; }
    /* Signed shortest way from `from` to `to` on a ring of n. */
    function shortest(from, to, n) {
        var d = wrap(to - from, n);
        return d > n / 2 ? d - n : d;
    }
    function smooth(t) { t = clamp(t, 0, 1); return t * t * t * (10 + t * (-15 + 6 * t)); }
    function bell(x, w) { return Math.exp(-0.5 * (x / w) * (x / w)); }

    /* The shoulder around the pickup slot (reference settlingWave at rest). */
    function settle(d) { return Math.max(-0.42, 2.15 - 0.17 * (Math.sqrt(d * d + 1) - 1)); }
    function laneStrength(d) { return 0.25 + 0.75 * bell(d, 0.55); }
    function field(relRow, relLane) { return settle(relRow) * laneStrength(relLane) * RACK.hill; }
    function tilt(relRow, relLane) { return (field(relRow + 0.5, relLane) - field(relRow - 0.5, relLane)) * 0.024; }
    var SLOT_Y = RACK.baseY + field(0, 0);
    var HERO_CENTER = [0, SLOT_Y + POSE.lift + CASE.h / 2, 0];

    /*
     * Every shelf, and every work on a shelf, is drawn at most once. The rack has more slots than
     * a small library has shelves, so a shelf owns exactly one position relative to the pickup
     * slot: one behind it (towards the lens), the rest ahead. Where the ring closes, a shelf
     * fades out at one end before it reappears at the other; the ends stay empty otherwise.
     */
    function laneBehind(n) { return Math.min(1, n - 1) + 0.5; }
    function laneRel(index, lanePos, n) {
        var behind = laneBehind(n);
        return wrap(index - lanePos + behind, n) - behind;
    }
    function seamFade(rel, lo, hi) {
        if (rel <= lo || rel >= hi) return 0;
        return Math.min(1, (rel - lo) / SEAM, (hi - rel) / SEAM);
    }
    function laneFade(rel, n) { return seamFade(rel, -laneBehind(n), n - laneBehind(n)); }
    function visibleLanes(lanePos, n) {
        var base = Math.round(lanePos), frac = lanePos - base, out = [];
        for (var li = RACK.laneMin; li <= RACK.laneMax; li++) {
            var fade = laneFade(li - frac, n);
            if (fade > 0) out.push([li, wrap(base + li, n), fade]);
        }
        return out;
    }
    /* A shelf with fewer works than row slots shows each work once, centred on the pickup slot. */
    function rowLow(count) { return -Math.floor((count - 1) / 2) - 0.5; }
    function rowRel(index, rowPos, count) {
        var base = Math.round(rowPos);
        if (count >= ROWS) return shortest(wrap(base, count), index, count) - (rowPos - base);
        return wrap(index - rowPos - rowLow(count), count) + rowLow(count);
    }
    function rowFade(rel, count) { return count >= ROWS ? 1 : seamFade(rel, rowLow(count), rowLow(count) + count); }
    function visibleRows(rowPos, count) {
        var base = Math.round(rowPos), frac = rowPos - base, out = [];
        for (var ri = RACK.rowMin; ri <= RACK.rowMax; ri++) {
            var fade = rowFade(ri - frac, count);
            if (fade > 0) out.push([ri, wrap(base + ri, count), fade]);
        }
        return out;
    }

    /* Critically damped spring; a new target keeps the current velocity. */
    function spring(value) { return { value: value || 0, velocity: 0 }; }
    function damp(s, target, rate, dt) {
        var delta = s.value - target;
        var impulse = s.velocity + rate * delta;
        var decay = Math.exp(-rate * dt);
        s.value = target + (delta + impulse * dt) * decay;
        s.velocity = (s.velocity - rate * impulse * dt) * decay;
    }
    function settled(s, target, eps, veps) {
        return Math.abs(s.value - target) < (eps || 0.002) && Math.abs(s.velocity) < (veps || 0.01);
    }

    /*
     * One progress for opening a dossier. A quintic over a fixed duration that
     * can be retargeted at any moment and continues from the current value,
     * velocity and acceleration (reference MusicPlacementMotion).
     */
    function Quintic(duration) {
        this.duration = duration || 1.38;
        this.value = 0; this.velocity = 0; this.acceleration = 0;
        this.target = 0; this.elapsed = this.duration;
        this.k = [0, 0, 0, 0, 0, 0];
    }
    Quintic.prototype.isSettled = function () { return this.elapsed >= this.duration; };
    Quintic.prototype.snap = function (target) {
        this.target = this.value = target; this.velocity = this.acceleration = 0; this.elapsed = this.duration;
    };
    Quintic.prototype.update = function (target, dt) {
        if (target !== this.target) {
            var t = this.duration;
            var distance = target - this.value - this.velocity * t - this.acceleration * t * t / 2;
            var velocity = -this.velocity - this.acceleration * t;
            var acceleration = -this.acceleration;
            this.target = target; this.elapsed = 0;
            this.k[0] = this.value; this.k[1] = this.velocity; this.k[2] = this.acceleration / 2;
            this.k[3] = (10 * distance - 4 * velocity * t + acceleration * t * t / 2) / (t * t * t);
            this.k[4] = (-15 * distance + 7 * velocity * t - acceleration * t * t) / (t * t * t * t);
            this.k[5] = (6 * distance - 3 * velocity * t + acceleration * t * t / 2) / (t * t * t * t * t);
        }
        this.elapsed = Math.min(this.duration, this.elapsed + Math.max(0, dt));
        if (this.isSettled()) {
            this.value = this.target; this.velocity = this.acceleration = 0;
        } else {
            var k = this.k, x = this.elapsed;
            this.value = k[0] + x * (k[1] + x * (k[2] + x * (k[3] + x * (k[4] + x * k[5]))));
            this.velocity = k[1] + x * (2 * k[2] + x * (3 * k[3] + x * (4 * k[4] + x * 5 * k[5])));
            this.acceleration = 2 * k[2] + x * (6 * k[3] + x * (12 * k[4] + x * 20 * k[5]));
        }
        return this.value;
    };

    /* Narrow stages put the case on top and the text below. */
    function viewFor(name, aspect) {
        var base = VIEWS[name];
        if (aspect >= 1.13) return base;
        var v = {};
        VIEW_KEYS.forEach(function (key) { v[key] = base[key]; });
        v.sx = 0.5; v.sy = name === 'detail' ? 0.27 : 0.33;
        v.span = base.span * (name === 'detail' ? 1.9 : 1.75);
        v.right0 = 2; v.right1 = 3; v.rightS = 0;
        /* The words sit on the lower half: the rack is fully masked there. */
        v.bottom0 = name === 'detail' ? 0.5 : 0.44; v.bottom1 = name === 'detail' ? 0.6 : 0.56; v.bottomS = 0.97; v.spots = 0;
        return v;
    }
    function mixView(a, b, t, out) {
        for (var i = 0; i < VIEW_KEYS.length; i++) out[VIEW_KEYS[i]] = lerp(a[VIEW_KEYS[i]], b[VIEW_KEYS[i]], t);
        return out;
    }

    /*
     * Camera that puts HERO_CENTER at the view's normalised screen point.
     * `out` receives position, aim and the right / up / back unit vectors.
     */
    function cameraFrame(view, aspect, out) {
        var y = view.yaw * RAD, e = view.el * RAD;
        var vx = -Math.sin(y) * Math.cos(e), vy = Math.sin(e), vz = Math.cos(y) * Math.cos(e);
        var rx = Math.cos(y), rz = Math.sin(y);
        var ux = vy * rz, uy = vz * rx - vx * rz, uz = -vy * rx;
        var ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
        ux /= ul; uy /= ul; uz /= ul;
        var dx = -(view.sx - 0.5) * view.span * aspect, dy = -(0.5 - view.sy) * view.span;
        out.ax = HERO_CENTER[0] + (view.ax || 0) + rx * dx + ux * dy;
        out.ay = HERO_CENTER[1] + (view.dy || 0) + uy * dy;
        out.az = HERO_CENTER[2] + (view.az || 0) + rz * dx + uz * dy;
        out.px = out.ax + vx * view.dist; out.py = out.ay + vy * view.dist; out.pz = out.az + vz * view.dist;
        out.rx = rx; out.ry = 0; out.rz = rz; out.ux = ux; out.uy = uy; out.uz = uz; out.vx = vx; out.vy = vy; out.vz = vz;
        out.dist = view.dist; out.span = view.span; out.aspect = aspect;
        out.fov = 2 * Math.atan(view.span / 2 / view.dist) / RAD;
        return out;
    }
    function project(frame, x, y, z, width, height, out) {
        var dx = x - frame.px, dy = y - frame.py, dz = z - frame.pz;
        var depth = -(dx * frame.vx + dy * frame.vy + dz * frame.vz);
        var k = frame.dist / depth * height / frame.span;
        out.x = width / 2 + (dx * frame.rx + dz * frame.rz) * k;
        out.y = height / 2 - (dx * frame.ux + dy * frame.uy + dz * frame.uz) * k;
        out.depth = depth;
        return out;
    }

    /* Screen quad (TL, TR, BR, BL) of a lifted case turned by `turnDeg`, and a point on its face. */
    function heroPoint(turnDeg, localX, localY, out) {
        var t = turnDeg * RAD;
        out[0] = localX * Math.cos(t); out[1] = SLOT_Y + POSE.lift + localY; out[2] = -localX * Math.sin(t);
        return out;
    }
    function heroQuad(frame, turnDeg, width, height, rect) {
        var p = [0, 0, 0], q = { x: 0, y: 0, depth: 0 };
        var x0 = rect ? rect.x0 : -CASE.w / 2, x1 = rect ? rect.x1 : CASE.w / 2;
        var y0 = rect ? rect.y0 : 0, y1 = rect ? rect.y1 : CASE.h;
        return [[x0, y1], [x1, y1], [x1, y0], [x0, y0]].map(function (corner) {
            heroPoint(turnDeg, corner[0], corner[1], p);
            project(frame, p[0], p[1], p[2], width, height, q);
            return [q.x, q.y];
        });
    }
    /* CSS matrix3d that maps a w x h box (origin 0 0) onto a screen quad. */
    function quadMatrix(w, h, q) {
        var x0 = q[0][0], y0 = q[0][1], x1 = q[1][0], y1 = q[1][1], x2 = q[2][0], y2 = q[2][1], x3 = q[3][0], y3 = q[3][1];
        var dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
        var dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
        var den = dx1 * dy2 - dx2 * dy1;
        var g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
        var a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
        return 'matrix3d(' + [a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1].map(function (n) { return +n.toPrecision(10); }).join(',') + ')';
    }

    /*
     * A case may only turn once its bottom edge has cleared the neighbours;
     * on the way back it faces the slot again before it sinks.
     */
    function turnTarget(selected, liftWorld) {
        if (!selected) return 0;
        /* Up to 14 degrees fits between the neighbours; the rest waits until the case is clear of them. */
        return liftWorld >= POSE.clear ? POSE.turn : liftWorld > 0.7 ? POSE.preTurn : 0;
    }
    function liftTarget(selected, near, turnDeg) {
        if (selected) return near ? 1 : 0;
        return Math.abs(turnDeg) > 11 ? 1 : 0;
    }

    return {
        CASE: CASE, RACK: RACK, POSE: POSE, VIEWS: VIEWS, SLOT_Y: SLOT_Y, HERO_CENTER: HERO_CENTER,
        clamp: clamp, lerp: lerp, wrap: wrap, shortest: shortest, smooth: smooth, bell: bell,
        settle: settle, laneStrength: laneStrength, field: field, tilt: tilt,
        spring: spring, damp: damp, settled: settled, Quintic: Quintic,
        viewFor: viewFor, mixView: mixView, cameraFrame: cameraFrame, project: project,
        heroPoint: heroPoint, heroQuad: heroQuad, quadMatrix: quadMatrix, turnTarget: turnTarget, liftTarget: liftTarget,
        ROWS: ROWS, laneRel: laneRel, laneFade: laneFade, visibleLanes: visibleLanes, rowRel: rowRel, rowFade: rowFade, visibleRows: visibleRows
    };
}));

