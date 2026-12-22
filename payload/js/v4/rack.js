/*
 * Web1 V4 rack: thin frosted cases in a 3D array, drawn on a 2D canvas.
 *
 * The scene is real 3D (world positions, a yaw/pitch camera, depth sorting,
 * depth of field), projected with a long lens: every case is small compared
 * with its distance, so each face is a parallelogram and one affine drawImage
 * per face is exact. That keeps the whole rack to a few hundred cheap draw
 * calls with no shader compilation and no WebGL dependency.
 *
 * Per frame the loop only does arithmetic and canvas drawing: no layout reads,
 * no DOM writes except the anchors handed to the page through onFrame.
 */
(function () {
    'use strict';

    if (!window.Web1UiVersion || !window.Web1UiVersion.isV4Desktop() || window.Web1V4Rack) return;

    var CASE_W = 3.2, CASE_H = 3.35, CASE_T = 0.16;
    var COVER_W = 2.0, COVER_H = 3.0;
    var ROW_GAP = 0.4, SHELF_GAP = 4.15;
    var SPRITE_W = 256, SPRITE_H = 268, PAD = 10;
    var TAU = Math.PI * 2;
    /* ?v4look=deep is the alternative kept for comparison: steeper diagonal, softer foreground. */
    var DEEP = /[?&]v4look=deep(?:&|$)/.test(window.location.search);
    var RAD = Math.PI / 180;

    function clamp(value, min, max) { return value < min ? min : value > max ? max : value; }
    function smooth(edge0, edge1, x) {
        var t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }
    function quintic(t) { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); }
    function mix(a, b, t) { return a + (b - a) * t; }
    function mod(n, m) { return ((n % m) + m) % m; }

    /* Critically damped spring, integrated exactly; a retarget keeps the velocity. */
    function Spring(value, omega) { this.x = value; this.v = 0; this.target = value; this.omega = omega; }
    Spring.prototype.step = function (dt) {
        var offset = this.x - this.target;
        var decay = Math.exp(-this.omega * dt);
        var temp = (this.v + this.omega * offset) * dt;
        this.x = this.target + (offset + temp) * decay;
        this.v = (this.v - this.omega * temp) * decay;
    };
    Spring.prototype.settled = function () { return Math.abs(this.x - this.target) < 0.0015 && Math.abs(this.v) < 0.004; };
    Spring.prototype.snap = function () { this.x = this.target; this.v = 0; };

    /* ------------------------------------------------------------ sprites */
    var noiseTile = null;
    function getNoise() {
        if (noiseTile) return noiseTile;
        noiseTile = document.createElement('canvas');
        noiseTile.width = noiseTile.height = 64;
        var g = noiseTile.getContext('2d');
        var data = g.createImageData(64, 64);
        var seed = 7;
        for (var i = 0; i < data.data.length; i += 4) {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            var value = 150 + (seed >> 16) % 105;
            data.data[i] = data.data[i + 1] = data.data[i + 2] = value;
            data.data[i + 3] = 26;
        }
        g.putImageData(data, 0, 0);
        return noiseTile;
    }

    function roundRect(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r);
        g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r);
        g.arcTo(x, y, x + w, y, r);
        g.closePath();
    }

    var BADGE_COLORS = { available: '#c9f24a', behind: '#ffb53a', empty: '#ffb53a', unknown: '#aab6c4' };

    /* One case face: frosted plate tinted by the artwork, the artwork set into it, hardware around it. */
    function paintFace(g, w, h, entry, scale, plain) {
        var image = entry.image;
        var coverW = w * (COVER_W / CASE_W), coverH = h * (COVER_H / CASE_H);
        var coverX = (w - coverW) / 2, coverY = (h - coverH) / 2;
        var radius = 7 * scale;

        g.save();
        roundRect(g, 0, 0, w, h, radius);
        g.clip();
        g.fillStyle = 'rgba(22, 30, 42, 0.95)';
        g.fillRect(0, 0, w, h);
        if (image) {
            /* The artwork, enlarged and blurred, bleeds through the whole plate. */
            g.filter = 'blur(' + (18 * scale) + 'px) saturate(1.25)';
            g.globalAlpha = 0.78;
            g.drawImage(image, -w * 0.12, -h * 0.08, w * 1.24, h * 1.16);
            g.filter = 'none';
            g.globalAlpha = 1;
        }
        var frost = g.createLinearGradient(0, 0, w, h);
        frost.addColorStop(0, 'rgba(232, 240, 250, 0.34)');
        frost.addColorStop(0.45, 'rgba(206, 220, 236, 0.16)');
        frost.addColorStop(1, 'rgba(160, 178, 200, 0.22)');
        g.fillStyle = frost;
        g.fillRect(0, 0, w, h);
        g.globalAlpha = 0.5;
        g.fillStyle = g.createPattern(getNoise(), 'repeat');
        g.fillRect(0, 0, w, h);
        g.globalAlpha = 1;

        /* The artwork sits in a shallow recess: dark lip, then the image, then a glass edge. */
        g.fillStyle = 'rgba(4, 8, 14, 0.55)';
        roundRect(g, coverX - 2 * scale, coverY - 2 * scale, coverW + 4 * scale, coverH + 4 * scale, 4 * scale);
        g.fill();
        if (image) {
            g.save();
            roundRect(g, coverX, coverY, coverW, coverH, 3 * scale);
            g.clip();
            var ratio = Math.max(coverW / image.width, coverH / image.height);
            var dw = image.width * ratio, dh = image.height * ratio;
            g.drawImage(image, coverX + (coverW - dw) / 2, coverY + (coverH - dh) / 2, dw, dh);
            var glaze = g.createLinearGradient(coverX, coverY, coverX + coverW, coverY + coverH);
            glaze.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
            glaze.addColorStop(0.3, 'rgba(255, 255, 255, 0)');
            glaze.addColorStop(1, 'rgba(6, 10, 18, 0.18)');
            g.fillStyle = glaze;
            g.fillRect(coverX, coverY, coverW, coverH);
            g.restore();
        } else {
            g.fillStyle = 'rgba(190, 206, 226, 0.10)';
            roundRect(g, coverX, coverY, coverW, coverH, 3 * scale);
            g.fill();
        }
        g.lineWidth = Math.max(1, 1.1 * scale);
        g.strokeStyle = 'rgba(255, 255, 255, 0.34)';
        roundRect(g, coverX - 0.5, coverY - 0.5, coverW + 1, coverH + 1, 3 * scale);
        g.stroke();

        /* Hardware in the margins: corner brackets, a spine of episode ticks, two fasteners. */
        var m = 7 * scale, arm = 9 * scale;
        g.strokeStyle = 'rgba(236, 244, 255, 0.62)';
        g.lineWidth = Math.max(1, 1.2 * scale);
        g.beginPath();
        g.moveTo(m, m + arm); g.lineTo(m, m); g.lineTo(m + arm, m);
        g.moveTo(w - m - arm, h - m); g.lineTo(w - m, h - m); g.lineTo(w - m, h - m - arm);
        g.moveTo(m, h - m - arm); g.lineTo(m, h - m); g.lineTo(m + arm, h - m);
        g.stroke();
        g.fillStyle = 'rgba(236, 244, 255, 0.5)';
        g.beginPath();
        g.arc(w - m - 2 * scale, h * 0.5, 1.7 * scale, 0, TAU);
        g.arc(m + 2 * scale, h * 0.5, 1.7 * scale, 0, TAU);
        g.fill();

        var total = entry.total > 0 ? Math.min(entry.total, 26) : 0;
        if (total) {
            var watched = Math.round(clamp(entry.watched / entry.total, 0, 1) * total);
            var top = coverY + 6 * scale, span = coverH - 12 * scale, step = span / total;
            var tickX = coverX - 14 * scale;
            for (var i = 0; i < total; i++) {
                g.fillStyle = i < watched ? 'rgba(244, 249, 255, 0.92)' : 'rgba(210, 224, 240, 0.26)';
                g.fillRect(tickX, top + i * step, 6 * scale, Math.max(1, Math.min(step - 1.5 * scale, 3 * scale)));
            }
        }

        var edge = g.createLinearGradient(0, 0, 0, h);
        edge.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
        edge.addColorStop(0.5, 'rgba(255, 255, 255, 0.2)');
        edge.addColorStop(1, 'rgba(255, 255, 255, 0.34)');
        g.strokeStyle = edge;
        g.lineWidth = Math.max(1, 1.6 * scale);
        roundRect(g, 0.8, 0.8, w - 1.6, h - 1.6, radius);
        g.stroke();
        g.restore();

        if (!plain && entry.badge && entry.badge.text) paintBadge(g, w, entry, scale);
    }

    function paintBadge(g, w, entry, scale) {
        var color = BADGE_COLORS[entry.badge.state] || BADGE_COLORS.unknown;
        var bw = 44 * scale, bh = 19 * scale, bx = w - bw - 5 * scale, by = 5 * scale;
        g.fillStyle = 'rgba(6, 10, 16, 0.86)';
        roundRect(g, bx, by, bw, bh, 4 * scale);
        g.fill();
        g.strokeStyle = color;
        g.lineWidth = Math.max(1, 1.2 * scale);
        g.stroke();
        g.fillStyle = color;
        g.font = '700 ' + (11.5 * scale) + 'px "Bahnschrift", "Segoe UI", sans-serif';
        g.textBaseline = 'middle';
        g.textAlign = 'center';
        g.fillText(entry.badge.text + (entry.badge.state === 'available' ? ' ✓' : entry.badge.state === 'unknown' ? '' : ' ↓'), bx + bw / 2, by + bh / 2 + 0.5 * scale);
    }

    function makeLayer(w, h, pad) {
        var canvas = document.createElement('canvas');
        canvas.width = w + pad * 2;
        canvas.height = h + pad * 2;
        return canvas;
    }

    function SpriteStore(onChange) {
        this.entries = Object.create(null);
        this.queue = [];
        this.loading = 0;
        this.onChange = onChange;
        this.bakeQueue = [];
        this.bakeScheduled = false;
    }

    SpriteStore.prototype.entry = function (item) {
        var entry = this.entries[item.id];
        if (!entry) {
            entry = this.entries[item.id] = {
                id: item.id, url: item.cover, image: null, state: 'idle', layers: null, large: null, wantLarge: false,
                tint: [196, 208, 224], watched: item.watched || 0, total: item.total || 0, badge: item.badge || null, real: false
            };
            /* Until its artwork arrives a case shows the shared blank plate; nothing is baked up front. */
            if (!this.blank) { var blank = { image: null, total: 0, watched: 0, badge: null, tint: entry.tint }; this.bake(blank); this.blank = blank.layers; }
            entry.layers = entry.plain = this.blank;
        }
        return entry;
    };

    SpriteStore.prototype.request = function (item, priority) {
        var entry = this.entry(item);
        if (entry.state !== 'idle' || !entry.url) return entry;
        entry.state = 'queued';
        entry.priority = priority;
        this.queue.push(entry);
        this.pump();
        return entry;
    };

    SpriteStore.prototype.pump = function () {
        var self = this;
        while (this.loading < 6 && this.queue.length) {
            var best = 0;
            for (var i = 1; i < this.queue.length; i++) if (this.queue[i].priority < this.queue[best].priority) best = i;
            var entry = this.queue.splice(best, 1)[0];
            this.loading++;
            entry.state = 'loading';
            (function (target) {
                var image = new Image();
                image.decoding = 'async';
                var done = function (ok) {
                    self.loading--;
                    target.state = ok ? 'ready' : 'failed';
                    if (ok) { target.image = image; target.real = true; self.scheduleBake(target, true); }
                    self.pump();
                };
                image.onload = function () {
                    if (image.decode) image.decode().then(function () { done(true); }, function () { done(image.naturalWidth > 0); });
                    else done(true);
                };
                image.onerror = function () { done(false); };
                image.src = target.url;
            })(entry);
        }
    };

    SpriteStore.prototype.update = function (id, patch) {
        var entry = this.entries[id];
        if (!entry) return;
        var changed = false;
        for (var key in patch) {
            if (JSON.stringify(entry[key]) !== JSON.stringify(patch[key])) { entry[key] = patch[key]; changed = true; }
        }
        if (changed) this.scheduleBake(entry, false);
    };

    /* Baking uses canvas filters; keep it to one case per idle slice so it never becomes a long task. */
    SpriteStore.prototype.scheduleBake = function (entry, urgent) {
        if (this.bakeQueue.indexOf(entry) === -1) { if (urgent) this.bakeQueue.unshift(entry); else this.bakeQueue.push(entry); }
        if (this.bakeScheduled) return;
        this.bakeScheduled = true;
        var self = this;
        var run = function () {
            self.bakeScheduled = false;
            var next = self.bakeQueue.shift();
            if (next) { self.bake(next); self.onChange(next); }
            if (self.bakeQueue.length) { self.bakeScheduled = true; setTimeout(run, 0); }
        };
        setTimeout(run, 0);
    };

    SpriteStore.prototype.bake = function (entry) {
        var sharp = makeLayer(SPRITE_W, SPRITE_H, PAD);
        var g = sharp.getContext('2d');
        g.translate(PAD, PAD);
        paintFace(g, SPRITE_W, SPRITE_H, entry, 1, true);
        var soft = makeLayer(SPRITE_W / 2, SPRITE_H / 2, PAD);
        g = soft.getContext('2d');
        g.filter = 'blur(2.4px)';
        g.drawImage(sharp, PAD - PAD / 2, PAD - PAD / 2, sharp.width / 2, sharp.height / 2);
        var far = makeLayer(SPRITE_W / 4, SPRITE_H / 4, PAD);
        g = far.getContext('2d');
        g.filter = 'blur(2.6px)';
        g.drawImage(sharp, PAD - PAD / 4, PAD - PAD / 4, sharp.width / 4, sharp.height / 4);
        var marked = sharp;
        if (entry.badge && entry.badge.text) {
            /* The badge is only drawn where it can be read: the selected case and the week timeline. */
            marked = makeLayer(SPRITE_W, SPRITE_H, PAD);
            g = marked.getContext('2d');
            g.drawImage(sharp, 0, 0);
            g.translate(PAD, PAD);
            paintBadge(g, SPRITE_W, entry, 1);
        }
        entry.plain = [sharp, soft, far];
        entry.layers = [marked, soft, far];
        if (entry.image) {
            try {
                var probe = document.createElement('canvas');
                probe.width = probe.height = 1;
                var pg = probe.getContext('2d', { willReadFrequently: true });
                pg.drawImage(entry.image, 0, 0, 1, 1);
                var px = pg.getImageData(0, 0, 1, 1).data;
                entry.tint = [mix(px[0], 232, 0.5), mix(px[1], 238, 0.5), mix(px[2], 246, 0.5)];
            } catch (error) { /* a tainted image keeps the neutral tint */ }
        }
        if (entry.wantLarge) this.bakeLarge(entry);
    };

    SpriteStore.prototype.bakeLarge = function (entry) {
        entry.wantLarge = true;
        var large = makeLayer(SPRITE_W * 2, SPRITE_H * 2, PAD * 2);
        var g = large.getContext('2d');
        g.translate(PAD * 2, PAD * 2);
        paintFace(g, SPRITE_W * 2, SPRITE_H * 2, entry, 2);
        entry.large = large;
    };

    /* -------------------------------------------------------------- scene */
    function Rack(canvas, options) {
        var self = this;
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: true });
        this.options = options || {};
        this.reduced = Boolean(this.options.reducedMotion);
        this.shelves = [];
        this.colPos = new Spring(0, 8);
        this.rowPos = [];
        this.mode = new Spring(0, 5.2);
        this.parX = new Spring(0, 3.2);
        this.parY = new Spring(0, 3.2);
        this.hover = { shelf: -1, row: 0, value: new Spring(0, 14) };
        this.spin = new Spring(0, 7);
        this.drawn = [];
        this.pool = [];
        this.order = [];
        this.time = 0;
        this.last = 0;
        this.raf = 0;
        this.active = true;
        this.dpr = 1;
        this.tier = 0;
        this.frameTimes = [];
        this.width = 1;
        this.height = 1;
        this.firstCover = false;
        this.anchor = { badgeX: 0, badgeY: 0, faceX: 0, faceY: 0, faceW: 0, faceH: 0, visible: false };
        this.store = new SpriteStore(function () { self.invalidate(); });
        this.tick = function (now) { self.frame(now); };
    }

    Rack.prototype.setShelves = function (shelves, keep) {
        var previous = this.shelves;
        var previousRows = this.rowPos;
        this.shelves = shelves;
        this.rowPos = shelves.map(function (shelf, index) {
            var spring = new Spring(0, 9);
            if (keep && previous[index] && previous[index].id === shelf.id && previousRows[index]) {
                /* Keep looking at the same work when the list behind it is refreshed. */
                var old = previous[index].items[mod(Math.round(previousRows[index].target), previous[index].items.length || 1)];
                var at = old ? shelf.items.findIndex(function (item) { return item.id === old.id; }) : -1;
                if (at >= 0) { spring.x = spring.target = at; }
            }
            return spring;
        });
        if (this.colPos.target >= shelves.length) { this.colPos.target = 0; this.colPos.snap(); }
        this.requestSprites();
        this.invalidate();
    };

    Rack.prototype.current = function () {
        var shelfIndex = mod(Math.round(this.colPos.target), this.shelves.length || 1);
        var shelf = this.shelves[shelfIndex];
        if (!shelf || !shelf.items.length) return null;
        var row = mod(Math.round(this.rowPos[shelfIndex].target), shelf.items.length);
        return { shelfIndex: shelfIndex, shelf: shelf, row: row, item: shelf.items[row] };
    };

    Rack.prototype.emitSelect = function () {
        var current = this.current();
        if (current && this.options.onSelect) this.options.onSelect(current);
        this.requestSprites();
    };

    Rack.prototype.step = function (delta) {
        var current = this.current();
        if (!current) return;
        this.rowPos[current.shelfIndex].target += delta;
        this.emitSelect();
        this.invalidate();
    };

    Rack.prototype.stepShelf = function (delta) {
        if (this.shelves.length < 2) return;
        this.colPos.target += delta;
        this.emitSelect();
        this.invalidate();
    };

    /* Go to a shelf and row by the shortest way round the loop. */
    Rack.prototype.select = function (shelfIndex, row, immediate) {
        var shelf = this.shelves[shelfIndex];
        if (!shelf || !shelf.items.length) return;
        var count = this.shelves.length;
        var colDelta = mod(shelfIndex - mod(Math.round(this.colPos.target), count), count);
        if (colDelta > count / 2) colDelta -= count;
        this.colPos.target = Math.round(this.colPos.target) + colDelta;
        var spring = this.rowPos[shelfIndex];
        var n = shelf.items.length;
        var rowDelta = mod(row - mod(Math.round(spring.target), n), n);
        if (rowDelta > n / 2) rowDelta -= n;
        spring.target = Math.round(spring.target) + rowDelta;
        if (immediate) { this.colPos.snap(); spring.snap(); }
        this.emitSelect();
        this.invalidate();
    };

    Rack.prototype.setMode = function (detail) {
        this.mode.target = detail ? 1 : 0;
        if (!detail) this.spin.target = 0;
        var current = this.current();
        if (detail && current) {
            var entry = this.store.entry(current.item);
            if (!entry.large) { entry.wantLarge = true; this.store.scheduleBake(entry, true); }
        }
        this.invalidate();
    };

    Rack.prototype.setSpin = function (radians) { this.spin.target = clamp(radians, -0.8, 0.8); this.invalidate(); };
    Rack.prototype.setPointer = function (x, y) {
        if (this.reduced) return;
        this.parX.target = clamp(x, -1, 1);
        this.parY.target = clamp(y, -1, 1);
        this.invalidate();
    };

    Rack.prototype.setHover = function (hit) {
        var shelf = hit ? hit.shelfIndex : -1, row = hit ? hit.rowIndex : 0;
        if (shelf === this.hover.shelf && row === this.hover.row) return;
        if (shelf >= 0) { this.hover.shelf = shelf; this.hover.row = row; this.hover.value.x = Math.min(this.hover.value.x, 0.2); this.hover.value.target = 1; }
        else this.hover.value.target = 0;
        this.invalidate();
    };

    Rack.prototype.updateItem = function (id, patch) { this.store.update(id, patch); };

    Rack.prototype.requestSprites = function () {
        var current = this.current();
        if (!current) return;
        var count = this.shelves.length;
        var columns = this.tier > 0 ? 1 : 2;
        for (var dc = -columns; dc <= columns; dc++) {
            if (count === 1 && dc !== 0) continue;
            var shelfIndex = mod(current.shelfIndex + dc, count);
            var shelf = this.shelves[shelfIndex];
            if (!shelf.items.length) continue;
            var center = Math.round(this.rowPos[shelfIndex].target);
            var behind = dc === 0 ? 14 : 7, front = dc === 0 ? 4 : 2;
            for (var dr = -front; dr <= behind; dr++) {
                var item = shelf.items[mod(center + dr, shelf.items.length)];
                this.store.request(item, Math.abs(dc) * 30 + Math.abs(dr) + (dr < 0 ? 3 : 0));
            }
        }
    };

    Rack.prototype.resize = function (width, height) {
        this.width = Math.max(1, width);
        this.height = Math.max(1, height);
        this.dpr = Math.min(window.devicePixelRatio || 1, this.tier > 0 ? 1 : 1.5);
        this.canvas.width = Math.round(this.width * this.dpr);
        this.canvas.height = Math.round(this.height * this.dpr);
        this.invalidate();
    };

    Rack.prototype.setActive = function (active) {
        this.active = active;
        if (active) this.invalidate();
    };

    Rack.prototype.invalidate = function () {
        if (!this.raf && this.active) this.raf = requestAnimationFrame(this.tick);
    };

    Rack.prototype.destroy = function () {
        this.active = false;
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
    };

    Rack.prototype.hitTest = function (x, y) {
        for (var i = this.drawn.length - 1; i >= 0; i--) {
            var d = this.drawn[i];
            var det = d.ax * d.by - d.ay * d.bx;
            if (!det) continue;
            var px = x - d.ox, py = y - d.oy;
            var u = (px * d.by - py * d.bx) / det, v = (py * d.ax - px * d.ay) / det;
            if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return d.alpha > 0.25 ? { shelfIndex: d.shelfIndex, rowIndex: d.rowIndex, current: d.current } : null;
        }
        return null;
    };

    Rack.prototype.frame = function (now) {
        this.raf = 0;
        if (!this.active) return;
        var dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
        if (this.last) this.sample(now - this.last);
        this.last = now;
        if (this.reduced) dt = 1;
        this.time += dt;

        var moving = false;
        var springs = [this.colPos, this.mode, this.parX, this.parY, this.hover.value, this.spin].concat(this.rowPos);
        for (var i = 0; i < springs.length; i++) {
            if (this.reduced) springs[i].snap(); else springs[i].step(dt);
            if (!springs[i].settled()) moving = true;
        }
        this.draw();
        var floating = !this.reduced && this.tier < 2;
        if (moving || floating) this.invalidate(); else this.last = 0;
    };

    /* Frame pacing decides the quality tier; it never changes the geometry. */
    Rack.prototype.sample = function (ms) {
        var samples = this.frameTimes;
        samples.push(ms);
        if (samples.length < 90) return;
        var sorted = samples.slice().sort(function (a, b) { return a - b; });
        var median = sorted[45];
        this.p95 = sorted[85];
        samples.length = 0;
        if (median > 25 && this.tier < 2) {
            this.tier++;
            if (this.options.onTier) this.options.onTier(this.tier);
            this.resize(this.width, this.height);
        }
    };

    Rack.prototype.draw = function () {
        var ctx = this.ctx, dpr = this.dpr, W = this.width, H = this.height, i;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        var shelves = this.shelves;
        if (!shelves.length) return;

        var m = quintic(this.mode.x);
        var float = this.reduced || this.tier >= 2 ? 0 : 1;
        var yaw = (mix(DEEP ? -46 : -33, -9, m) + this.parX.x * 1.6 + Math.sin(this.time * 0.35) * 0.35 * float) * RAD;
        var pitch = (mix(23, 16, m) - this.parY.x * 1.1) * RAD;
        var S = clamp(H / 6.9, 78, 176) * mix(1, 1.18, m);
        var ox = W * mix(0.33, 0.265, m), oy = H * mix(0.80, 0.865, m);
        var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        var K = 0.011;

        var count = shelves.length;
        var colCenter = this.colPos.x;
        var columns = this.tier > 0 ? 1 : 2;
        var used = 0;
        var pool = this.pool;
        var selected = null;

        for (var dc = -columns; dc <= columns; dc++) {
            if (count === 1 && dc !== 0) continue;
            var col = Math.round(colCenter) + dc;
            var shelfIndex = mod(col, count);
            var shelf = shelves[shelfIndex];
            var n = shelf.items.length;
            if (!n) continue;
            var cRel = col - colCenter;
            var focus = 1 - smooth(0, 1, Math.abs(cRel));
            var rowCenter = this.rowPos[shelfIndex].x;
            var behind = Math.abs(dc) ? 18 : 26, front = Math.abs(dc) ? 1 : DEEP ? 4 : 1;
            if (n < behind + front + 1) { behind = Math.min(behind, n - 1); front = Math.max(0, Math.min(front, n - 1 - behind)); }
            for (var dr = -front; dr <= behind; dr++) {
                var row = Math.round(rowCenter) + dr;
                var rRel = row - rowCenter;
                var item = shelf.items[mod(row, n)];
                var bump = 1 - smooth(0, 1, Math.abs(rRel));
                var isCurrent = Math.abs(cRel) < 0.5 && Math.abs(rRel) < 0.5;
                var lift = bump * mix(0.36, 1.34, focus) * (1 - m) + bump * focus * 0.8 * m;
                var X = cRel * SHELF_GAP;
                var Z = -rRel * ROW_GAP;
                /* Cases in front of the selection step toward the viewer and sink, opening a view of its face. */
                var ahead = smooth(0, 1.2, -rRel) * focus;
                Z += ahead * 2.3;
                var Y = lift - ahead * 1.25 - (1 - bump * focus) * m * 2.6;
                Y += Math.sin(this.time * 0.9 + row * 0.7 + col * 1.9) * 0.035 * float * (0.5 + bump);
                if (this.hover.shelf === shelfIndex && mod(this.hover.row, n) === mod(row, n) && !isCurrent) Y += this.hover.value.x * 0.2;

                var x1 = X * cy + Z * sy, z1 = -X * sy + Z * cy;
                var depth = z1 * cp + Y * sp;
                var persp = clamp(1 + depth * K, 0.5, 1.6);
                var fade = (1 - smooth(9, behind + 0.5, rRel)) * (1 - smooth(0.2, 1.5, -rRel) * (DEEP ? 0.1 : 0.5)) * mix(0.72, 1, focus);
                if (Math.abs(dc) === columns) fade *= 1 - smooth(columns - 0.9, columns + 0.45, Math.abs(cRel));
                fade *= isCurrent ? 1 : 1 - 0.95 * m;
                if (fade < 0.02) continue;
                var blur = (DEEP ? smooth(2, 10, rRel) * 1.5 + smooth(0.9, 2.6, -rRel) * 1.7 + (1 - focus) * 0.9 : smooth(6, 22, rRel) * 0.55 + (1 - focus) * 0.3) + (isCurrent ? 0 : m * 1.2);

                var c = pool[used] || (pool[used] = {});
                used++;
                c.item = item; c.shelfIndex = shelfIndex; c.rowIndex = mod(row, n); c.current = isCurrent;
                c.X = X; c.Y = Y; c.Z = Z; c.depth = depth; c.persp = persp; c.alpha = fade; c.blur = clamp(blur, 0, 2);
                c.spin = isCurrent ? this.spin.x * m : 0;
                c.px = ox + x1 * S * persp;
                c.py = oy - (Y * cp - z1 * sp) * S * persp;
                if (isCurrent) selected = c;
            }
        }

        var order = this.order;
        order.length = used;
        for (i = 0; i < used; i++) order[i] = pool[i];
        order.sort(function (a, b) { return a.depth - b.depth; });

        if (selected) {
            var glow = ctx.createRadialGradient(selected.px * dpr, (selected.py - CASE_H * 0.5 * S) * dpr, 10, selected.px * dpr, (selected.py - CASE_H * 0.5 * S) * dpr, S * 3.4 * dpr);
            glow.addColorStop(0, 'rgba(150, 190, 235, ' + (0.16 + 0.1 * m) + ')');
            glow.addColorStop(1, 'rgba(150, 190, 235, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        }

        var drawn = this.drawn;
        drawn.length = 0;
        var sawCover = false;
        for (i = 0; i < used; i++) {
            c = order[i];
            var entry = this.store.entry(c.item);
            if (!entry.layers) continue;
            var k = S * c.persp;
            var cyaw = yaw + c.spin, ccy = Math.cos(cyaw), csy = Math.sin(cyaw);
            /* Screen vectors of the case axes: width, height (downward), thickness (backward). */
            var wx = CASE_W * ccy * k, wy = -CASE_W * csy * sp * k;
            var hy = CASE_H * cp * k;
            var tx = -CASE_T * csy * k, ty = -CASE_T * ccy * sp * k;
            var left = c.px - wx / 2, topY = c.py - wy / 2 - hy;
            if (left + Math.abs(wx) + 40 < 0 || left - 40 > W || topY - 60 > H || topY + hy + Math.abs(wy) + 60 < 0) continue;

            var tint = entry.tint;
            var rgb = (tint[0] | 0) + ',' + (tint[1] | 0) + ',' + (tint[2] | 0);
            var soft = c.blur / 2;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.globalAlpha = c.alpha * (1 - soft * 0.45);
            /* top edge */
            ctx.beginPath();
            ctx.moveTo(left, topY); ctx.lineTo(left + wx, topY + wy); ctx.lineTo(left + wx + tx, topY + wy + ty); ctx.lineTo(left + tx, topY + ty);
            ctx.closePath();
            ctx.fillStyle = 'rgba(' + rgb + ',0.82)';
            ctx.fill();
            /* the side that faces the viewer */
            var sideX = csy < 0 ? left + wx : left, sideY = csy < 0 ? topY + wy : topY;
            ctx.beginPath();
            ctx.moveTo(sideX, sideY); ctx.lineTo(sideX + tx, sideY + ty); ctx.lineTo(sideX + tx, sideY + ty + hy); ctx.lineTo(sideX, sideY + hy);
            ctx.closePath();
            ctx.fillStyle = 'rgba(' + rgb + ',0.5)';
            ctx.fill();
            if (soft < 0.5) {
                ctx.strokeStyle = 'rgba(255,255,255,' + (0.7 * (1 - soft * 2)) + ')';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(left, topY); ctx.lineTo(left + wx, topY + wy);
                ctx.stroke();
            }

            /* face: cross-fade between the pre-blurred layers so depth of field never pops */
            var level = c.blur, lower = Math.floor(level), frac = level - lower;
            var useLarge = c.current && entry.large && m > 0.02;
            for (var pass = 0; pass < 2; pass++) {
                var layerIndex = pass === 0 ? lower : lower + 1;
                var weight = pass === 0 ? 1 : frac;
                if (pass === 1 && (frac < 0.04 || layerIndex > 2)) break;
                var layer = useLarge && layerIndex === 0 ? entry.large : (c.current ? entry.layers : entry.plain)[layerIndex];
                var div = useLarge && layerIndex === 0 ? 0.5 : (1 << layerIndex);
                var pad = useLarge && layerIndex === 0 ? PAD * 2 : PAD;
                var lw = SPRITE_W / div, lh = SPRITE_H / div;
                var ax = wx / lw, ay = wy / lw, by = hy / lh;
                ctx.setTransform(ax * dpr, ay * dpr, 0, by * dpr, (left - pad * ax) * dpr, (topY - pad * ay - pad * by) * dpr);
                ctx.globalAlpha = c.alpha * weight;
                ctx.drawImage(layer, 0, 0);
            }
            if (c.current && entry.real && entry.image) sawCover = true;
            if (c.alpha > 0.25) {
                var d = drawn[drawn.length] = c.hit || (c.hit = {});
                d.ox = left; d.oy = topY; d.ax = wx; d.ay = wy; d.bx = 0; d.by = hy; d.alpha = c.alpha;
                d.shelfIndex = c.shelfIndex; d.rowIndex = c.rowIndex; d.current = c.current;
            }
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;

        var anchor = this.anchor;
        if (selected) {
            k = S * selected.persp;
            cyaw = yaw + selected.spin;
            wx = CASE_W * Math.cos(cyaw) * k; wy = -CASE_W * Math.sin(cyaw) * sp * k; hy = CASE_H * cp * k;
            anchor.visible = true;
            anchor.faceX = selected.px - wx / 2; anchor.faceY = selected.py - wy / 2 - hy; anchor.faceW = wx; anchor.faceH = hy; anchor.skew = wy;
            anchor.badgeX = selected.px + wx / 2 - wx * 0.09; anchor.badgeY = selected.py + wy / 2 - hy + hy * 0.055 - wy * 0.09;
            anchor.mode = m;
        } else anchor.visible = false;
        if (this.options.onFrame) this.options.onFrame(anchor);
        if (sawCover && !this.firstCover) {
            this.firstCover = true;
            if (this.options.onFirstCover) this.options.onFirstCover();
        }
    };

    /* ------------------------------------------------------- week timeline */
    /* Seven day groups standing on one axis in the same 3D space; today is the leftmost group. */
    function WeekRack(canvas, options) {
        var self = this;
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: true });
        this.options = options || {};
        this.reduced = Boolean(this.options.reducedMotion);
        this.days = [];
        this.lift = [];
        this.width = 1; this.height = 1; this.dpr = 1;
        this.time = 0; this.last = 0; this.raf = 0; this.active = true;
        this.layout = [];
        this.cases = [];
        this.store = new SpriteStore(function () { self.invalidate(); });
        this.tick = function (now) { self.frame(now); };
    }

    WeekRack.prototype.setDays = function (days) {
        var self = this;
        this.days = days;
        while (this.lift.length < days.length) this.lift.push(new Spring(0, 10));
        days.forEach(function (day) { day.items.slice(0, 7).forEach(function (item, index) { self.store.request(item, index); }); });
        this.measure();
        this.invalidate();
    };
    WeekRack.prototype.updateItem = function (id, patch) { this.store.update(id, patch); };
    WeekRack.prototype.setHoverDay = function (index) {
        for (var i = 0; i < this.lift.length; i++) this.lift[i].target = i === index ? 1 : 0;
        this.invalidate();
    };
    WeekRack.prototype.resize = function (width, height) {
        this.width = Math.max(1, width); this.height = Math.max(1, height);
        this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        this.canvas.width = Math.round(this.width * this.dpr);
        this.canvas.height = Math.round(this.height * this.dpr);
        this.measure();
        this.invalidate();
    };
    WeekRack.prototype.setActive = function (active) { this.active = active; if (active) this.invalidate(); };
    WeekRack.prototype.invalidate = function () { if (!this.raf && this.active) this.raf = requestAnimationFrame(this.tick); };

    WeekRack.prototype.camera = function () {
        var yaw = -22 * RAD, pitch = 19 * RAD;
        /* A day with nothing in it shrinks to a tick on the axis; the room goes to the days that have cases. */
        var weights = this.days.map(function (day) { return day.items.length ? 1 + Math.min(day.items.length - 1, 4) * 0.1 : 0.42; });
        var total = weights.reduce(function (sum, w) { return sum + w; }, 0) || 1;
        var unit = this.width * 0.93 / total;
        var S = clamp(unit * 0.84 / (CASE_W * Math.cos(yaw)), 40, 124);
        var centres = [], at = this.width * 0.045;
        for (var i = 0; i < weights.length; i++) { centres.push(at + weights[i] * unit * 0.5); at += weights[i] * unit; }
        return { cy: Math.cos(yaw), sy: Math.sin(yaw), cp: Math.cos(pitch), sp: Math.sin(pitch), S: S, oy: this.height * 0.62, centres: centres, widths: weights.map(function (w) { return w * unit; }), mid: this.width * 0.5 };
    };

    /* Where each day stands on screen, for the labels the page lays over the canvas. */
    WeekRack.prototype.measure = function () {
        var cam = this.camera();
        this.layout = this.days.map(function (day, index) {
            var X = (cam.centres[index] - cam.mid) / (cam.S * cam.cy), Z = 0.9;
            var x1 = X * cam.cy + Z * cam.sy, z1 = -X * cam.sy + Z * cam.cy;
            var px = cam.mid + x1 * cam.S, py = cam.oy + z1 * cam.sp * cam.S;
            return { left: px - cam.widths[index] * 0.42, width: cam.widths[index] * 0.96, top: py - CASE_H * cam.S * 1.5, height: CASE_H * cam.S * 1.5 + 64, baseY: py };
        });
        if (this.options.onLayout) this.options.onLayout(this.layout);
    };

    WeekRack.prototype.frame = function (now) {
        this.raf = 0;
        if (!this.active) return;
        var dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
        this.last = now;
        this.time += dt;
        var moving = false;
        for (var i = 0; i < this.lift.length; i++) {
            if (this.reduced) this.lift[i].snap(); else this.lift[i].step(dt);
            if (!this.lift[i].settled()) moving = true;
        }
        this.draw();
        if (moving || !this.reduced) this.invalidate(); else this.last = 0;
    };

    WeekRack.prototype.draw = function () {
        var ctx = this.ctx, dpr = this.dpr, cam = this.camera(), S = cam.S, i;
        var float = this.reduced ? 0 : 1;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        if (!this.days.length) return;
        var project = function (X, Y, Z, out) {
            var x1 = X * cam.cy + Z * cam.sy, z1 = -X * cam.sy + Z * cam.cy;
            out.x = cam.mid + x1 * S; out.y = cam.oy - (Y * cam.cp - z1 * cam.sp) * S; out.depth = z1 * cam.cp + Y * cam.sp;
            return out;
        };
        var a = {}, b = {};

        /* the axis, with a tick under every day */
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var worldX = function (index) { return (cam.centres[index] - cam.mid) / (S * cam.cy); };
        project(worldX(0) - 2.4, 0, 0.9, a); project(worldX(this.days.length - 1) + 2.4, 0, 0.9, b);
        var line = ctx.createLinearGradient(a.x, 0, b.x, 0);
        line.addColorStop(0, 'rgba(241, 217, 166, 0.7)'); line.addColorStop(0.16, 'rgba(214, 228, 244, 0.42)'); line.addColorStop(1, 'rgba(214, 228, 244, 0.08)');
        ctx.strokeStyle = line; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        for (i = 0; i < this.days.length; i++) {
            project(worldX(i) - CASE_W * 0.5, 0, 0.9, a); project(worldX(i) - CASE_W * 0.5, 0, 1.25, b);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }

        var cases = this.cases, used = 0, clips = [];
        for (i = 0; i < this.days.length; i++) {
            var items = this.days[i].items, shown = Math.min(items.length, 7), up = this.lift[i].x;
            for (var j = 0; j < shown; j++) {
                var c = cases[used] || (cases[used] = {});
                used++;
                c.item = items[j];
                c.X = worldX(i) + j * mix(0.3, 0.4, up);
                c.Z = -j * mix(0.62, 0.9, up);
                c.Y = j * 0.09 + up * (0.3 + j * 0.12) + Math.sin(this.time * 0.8 + i * 1.7 + j * 0.9) * 0.03 * float;
                c.blur = 0;
                c.alpha = 1 - smooth(4.5, 7.5, j) * (1 - up);
                project(c.X, c.Y, c.Z, c);
            }
            if (shown) clips.push({ day: i, count: shown, up: up });
        }
        var order = cases.slice(0, used).sort(function (p, q) { return p.depth - q.depth; });
        var k = S, wx = CASE_W * cam.cy * k, wy = -CASE_W * cam.sy * cam.sp * k, hy = CASE_H * cam.cp * k;
        var tx = -CASE_T * cam.sy * k, ty = -CASE_T * cam.cy * cam.sp * k;
        for (i = 0; i < order.length; i++) {
            c = order[i];
            var entry = this.store.entry(c.item);
            if (!entry.layers) continue;
            var left = c.x - wx / 2, topY = c.y - wy / 2 - hy;
            var rgb = (entry.tint[0] | 0) + ',' + (entry.tint[1] | 0) + ',' + (entry.tint[2] | 0);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.globalAlpha = c.alpha;
            ctx.beginPath();
            ctx.moveTo(left, topY); ctx.lineTo(left + wx, topY + wy); ctx.lineTo(left + wx + tx, topY + wy + ty); ctx.lineTo(left + tx, topY + ty);
            ctx.closePath(); ctx.fillStyle = 'rgba(' + rgb + ',0.82)'; ctx.fill();
            ctx.beginPath();
            ctx.moveTo(left + wx, topY + wy); ctx.lineTo(left + wx + tx, topY + wy + ty); ctx.lineTo(left + wx + tx, topY + wy + ty + hy); ctx.lineTo(left + wx, topY + wy + hy);
            ctx.closePath(); ctx.fillStyle = 'rgba(' + rgb + ',0.5)'; ctx.fill();
            var lower = Math.floor(c.blur), frac = c.blur - lower;
            for (var pass = 0; pass < 2; pass++) {
                var index = lower + pass;
                if (pass === 1 && (frac < 0.04 || index > 2)) break;
                var div = 1 << index, lw = SPRITE_W / div, lh = SPRITE_H / div;
                var ax = wx / lw, ay = wy / lw, by = hy / lh;
                ctx.setTransform(ax * dpr, ay * dpr, 0, by * dpr, (left - PAD * ax) * dpr, (topY - PAD * ay - PAD * by) * dpr);
                ctx.globalAlpha = c.alpha * (pass === 0 ? 1 : frac);
                ctx.drawImage(entry.layers[index], 0, 0);
            }
        }

        /* the clip that holds one day's cases together */
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        for (i = 0; i < clips.length; i++) {
            var clip = clips[i];
            var X0 = worldX(clip.day), lifted = clip.up * 0.3;
            var back = -(clip.count - 1) * mix(0.62, 0.9, clip.up) - 0.2, shift = (clip.count - 1) * mix(0.3, 0.4, clip.up);
            var top = CASE_H + lifted + 0.1;
            project(X0 - 0.28, top, 0.2, a); project(X0 + 0.28, top, 0.2, b);
            var rise = (clip.count - 1) * (0.09 + clip.up * 0.12);
            var c1 = project(X0 + shift + 0.28, top + rise, back, {}), c2 = project(X0 + shift - 0.28, top + rise, back, {});
            var sheen = ctx.createLinearGradient(a.x, a.y, c1.x, c1.y);
            sheen.addColorStop(0, 'rgba(180, 236, 255, ' + (0.5 + clip.up * 0.3) + ')'); sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.2)'); sheen.addColorStop(1, 'rgba(241, 217, 166, 0.42)');
            ctx.globalAlpha = 1;
            ctx.fillStyle = sheen;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c1.x, c1.y); ctx.lineTo(c2.x, c2.y); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = 'rgba(236, 248, 255, 0.85)'; ctx.lineWidth = 1; ctx.stroke();
            var lipA = project(X0 - 0.28, top - 0.5, 0.2, {}), lipB = project(X0 + 0.28, top - 0.5, 0.2, {});
            ctx.fillStyle = 'rgba(180, 236, 255, 0.28)';
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(lipB.x, lipB.y); ctx.lineTo(lipA.x, lipA.y); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
    };

    window.Web1V4Rack = {
        create: function (canvas, options) { return new Rack(canvas, options); },
        createWeek: function (canvas, options) { return new WeekRack(canvas, options); },
        geometry: { caseW: CASE_W, caseH: CASE_H }
    };
})();
