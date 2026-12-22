/* Web1 V4 home: start the one request the first screen needs while the page is still parsing. */
(function () {
    'use strict';

    if (!window.Web1UiVersion || !window.Web1UiVersion.isV4Desktop() || window.Web1V4Boot) return;

    var API_KEY = 'dandanplay.v4.api.v1';
    var SNAPSHOT_KEY = 'dandanplay.v4.stage.v1';

    function readJson(key) {
        try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (error) { return null; }
    }

    function writeJson(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* a full or private store only costs the warm start */ }
    }

    function clean(value) {
        return String(value).replace(/&amp;/g, '&').replace(/\\u0026/g, '&').replace(/\\\//g, '/');
    }

    /* The library page is the only place the server prints the API addresses (they carry the session token). */
    function discoverApi() {
        return fetch('bangumi.html?nav=lastplay', { credentials: 'same-origin' }).then(function (response) {
            if (!response.ok) throw new Error('library page ' + response.status);
            return response.text();
        }).then(function (html) {
            var list = /bangumiListApi\s*=\s*"([^"]+)"/.exec(html);
            var details = /(?:bangumiDetailsApiTemplate|getBangumiDetailsApi)\s*=\s*"([^"]+)"/.exec(html);
            if (!list || !details) throw new Error('library api not found');
            var api = { list: clean(list[1]), details: clean(details[1]) };
            writeJson(API_KEY, api);
            return api;
        });
    }

    function loadList(api) {
        return fetch(api.list, { credentials: 'same-origin', cache: 'no-store' }).then(function (response) {
            if (!response.ok) throw new Error('list ' + response.status);
            return response.json();
        }).then(function (items) {
            if (!Array.isArray(items)) throw new Error('list shape');
            return { api: api, items: items };
        });
    }

    function load() {
        var cached = readJson(API_KEY);
        if (cached && typeof cached.list === 'string' && typeof cached.details === 'string') {
            /* A stale address (new login) fails once, then the page is read again. */
            return loadList(cached).catch(function () { return discoverApi().then(loadList); });
        }
        return discoverApi().then(loadList);
    }

    var snapshot = readJson(SNAPSHOT_KEY);
    if (!snapshot || !Array.isArray(snapshot.items) || !snapshot.items.length) snapshot = null;
    if (snapshot) {
        snapshot.items.slice(0, 6).forEach(function (item) {
            if (item && item.Cover) { var image = new Image(); image.decoding = 'async'; image.src = item.Cover; }
        });
    }

    var live = load();
    live.catch(function () { /* reported by the page */ });

    window.Web1V4Boot = {
        snapshot: snapshot,
        live: live,
        reload: load,
        refreshApi: discoverApi,
        saveSnapshot: function (value) { writeJson(SNAPSHOT_KEY, value); }
    };
})();
