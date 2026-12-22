(function (root, factory) {
    var api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.HeroArtwork = api;
}(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';
    var preferencePrefix = 'dandanplay.hero-art-choice.v1.';
    function valid(candidate) {
        return candidate && typeof candidate.url === 'string' && /^(https?:\/\/|\/)/i.test(candidate.url);
    }
    function kind(candidate) {
        return Number(candidate.width) / Math.max(1, Number(candidate.height)) >= 1.2 ? 'wide' : 'poster';
    }
    function score(candidate, slot) {
        if (!valid(candidate)) return -Infinity;
        var w = Number(candidate.width) || 1, h = Number(candidate.height) || 1;
        var ratio = w / h;
        var wide = ratio >= 1.2;
        if (slot === 'poster' && (wide || candidate.role === 'banner')) return -Infinity;
        // An undersized trailer thumbnail must not beat a usable high-resolution cover.
        var group = slot === 'backdrop' ? (wide && w >= 1000 && h >= 500 && ratio <= 3.6 ? 2 : (!wide ? 1 : 0)) : 0;
        var target = slot === 'backdrop' && wide ? 16 / 9 : 0.68;
        var retainedPixels = Math.min(w, h * target) * Math.min(h, w / target);
        return group * 10000 + Math.log2(Math.max(1, retainedPixels)) * 20 -
            Math.abs(Math.log(ratio / target)) * 12 + (/^dandanplay/.test(candidate.source || '') ? 0.1 : 0);
    }
    function best(candidates, slot, current) {
        return (candidates || []).reduce(function (winner, candidate) {
            return score(candidate, slot) > score(winner, slot) + 0.01 ? candidate : winner;
        }, current || null);
    }
    function merge(left, right) {
        var map = new Map();
        (left || []).concat(right || []).forEach(function (candidate) {
            if (!valid(candidate)) return;
            var previous = map.get(candidate.url);
            map.set(candidate.url, Object.assign({}, previous, candidate));
        });
        return Array.from(map.values());
    }
    function readChoice(storage, id) {
        try {
            var value = JSON.parse((storage || root.localStorage).getItem(preferencePrefix + id));
            return value && valid(value.backdrop) ? value : null;
        } catch (_) { return null; }
    }
    function saveChoice(storage, id, choice) {
        try { (storage || root.localStorage).setItem(preferencePrefix + id, JSON.stringify(choice)); } catch (_) { /* Session still owns the choice. */ }
    }
    var cleanups = new Set();
    function swap(node, value, background) {
        if (!node) return;
        var old = background ? node.style.backgroundImage : node.getAttribute('src');
        if (old === value) return;
        if (node.__artworkCleanup) node.__artworkCleanup();
        var canFade = old && node.isConnected && node.getClientRects().length && node.animate &&
            !root.matchMedia('(prefers-reduced-motion: reduce)').matches;
        // Keep the old surface above the new decoded image. Only this temporary
        // layer owns opacity; existing case transforms and text remain untouched.
        var ghost = canFade ? node.cloneNode(false) : null;
        if (ghost) {
            ghost.removeAttribute('id');
            ghost.removeAttribute('data-poster');
            ghost.setAttribute('aria-hidden', 'true');
            ghost.setAttribute('data-artwork-overlay', '');
            ghost.style.pointerEvents = 'none';
            ghost.style.position = 'absolute';
            if (!background) { ghost.style.inset = '0'; ghost.style.width = '100%'; ghost.style.height = '100%'; }
            ghost.style.transition = 'none';
            node.after(ghost);
        }
        if (background) node.style.backgroundImage = value;
        else node.setAttribute('src', value);
        if (!ghost) return;
        var animation;
        function cleanup() {
            if (animation) { animation.onfinish = null; animation.oncancel = null; animation.cancel(); }
            ghost.remove();
            cleanups.delete(cleanup);
            if (node.__artworkCleanup === cleanup) node.__artworkCleanup = null;
        }
        node.__artworkCleanup = cleanup;
        cleanups.add(cleanup);
        animation = ghost.animate([{opacity: root.getComputedStyle(ghost).opacity}, {opacity: 0}], {duration: 280, easing: 'ease-out'});
        animation.onfinish = cleanup;
        animation.oncancel = cleanup;
    }
    if (root.addEventListener) {
        function cleanupAll() { cleanups.forEach(function (cleanup) { cleanup(); }); }
        root.addEventListener('pagehide', cleanupAll);
        var motion = root.matchMedia('(prefers-reduced-motion: reduce)');
        if (motion.addEventListener) motion.addEventListener('change', cleanupAll);
        else if (motion.addListener) motion.addListener(cleanupAll);
    }
    return {kind: kind, score: score, best: best, merge: merge, readChoice: readChoice, saveChoice: saveChoice, swap: swap};
}));
