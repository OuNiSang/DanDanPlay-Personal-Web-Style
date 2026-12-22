/* ===========================================================
   Theme and Web1 presentation controller
   -----------------------------------------------------------
   Loaded synchronously from style.sshtml (and once more, earlier,
   by pages that choose their assets per version) so theme and
   UI-version attributes exist before the first paint.

   - dandanplay-theme: light | dark, dark by default.
   - dandanplay-ui-version: stable | v3 | v4 | studio | rhine. Desktop visitors without
     a stored choice get DEFAULT_DESKTOP_UI.
   - ?ui=stable|v3|v4|studio|rhine on any page stores that choice for this browser.
   - <=768px uses the stable layout with the chosen edition, if any.
   - V4 only exists on pages marked <html data-web1-v4-page>; every other
     page shows a V4 visitor the 3.x presentation.
   - Buttons marked data-ui-version-toggle switch stable <-> 3.x.
   - Buttons marked data-ui-version-set="<version>" store that version.
   - Unrelated #theme-toggle buttons keep the theme behavior.
   =========================================================== */
(function () {
    'use strict';

    if (window.Web1UiVersion) return;

    /* The one line that decides what a desktop visitor sees before choosing. */
    var DEFAULT_DESKTOP_UI = 'rhine';

    var THEME_STORAGE_KEY = 'dandanplay-theme';
    var UI_STORAGE_KEY = 'dandanplay-ui-version';
    var desktopQuery = window.matchMedia ? window.matchMedia('(min-width: 769px)') : null;
    // An automatic choice is per document. Rotating a phone must not replace
    // the controller underneath a running player or write a user preference.
    var initialChoice = isDesktop() ? DEFAULT_DESKTOP_UI : 'v3';
    var pageSupportsV4 = document.documentElement.hasAttribute('data-web1-v4-page');
    var button = null;
    var bootMode = null;

    function editionOf(value) {
        return value === 'studio' ? 'a' : value === 'rhine' ? 'b' : '';
    }

    function isUiVersion(value) {
        return value === 'stable' || value === 'v3' || value === 'v4' || !!editionOf(value);
    }

    function getStoredTheme() {
        try {
            var value = localStorage.getItem(THEME_STORAGE_KEY);
            return value === 'dark' || value === 'light' ? value : null;
        } catch (error) {
            return null;
        }
    }

    function setStoredTheme(value) {
        try {
            if (value) localStorage.setItem(THEME_STORAGE_KEY, value);
            else localStorage.removeItem(THEME_STORAGE_KEY);
        } catch (error) {
            /* Storage may be unavailable in private mode. */
        }
    }

    function effectiveTheme() {
        return getStoredTheme() || 'dark';
    }

    function getStoredUiVersion() {
        try {
            var value = localStorage.getItem(UI_STORAGE_KEY);
            return isUiVersion(value) ? value : null;
        } catch (error) {
            return null;
        }
    }

    function setStoredUiVersion(value) {
        try {
            localStorage.setItem(UI_STORAGE_KEY, isUiVersion(value) ? value : DEFAULT_DESKTOP_UI);
        } catch (error) {
            /* The current visit can still switch before navigation. */
        }
    }

    /* ?ui=<version> is an explicit per-browser choice; it is stored, then removed from the address. */
    var addressChoice = null;

    function adoptAddressChoice() {
        try {
            /* Only a real top-level parameter counts; "ui=" inside another parameter's value does not. */
            var params = new URLSearchParams(window.location.search);
            var value = params.get('ui');
            if (value === 'a') value = 'studio';
            if (value === 'b') value = 'rhine';
            if (!isUiVersion(value)) return;
            addressChoice = value;
            setStoredUiVersion(value);
            if (window.history && typeof window.history.replaceState === 'function') {
                params.delete('ui');
                var search = params.toString();
                window.history.replaceState(window.history.state, '', window.location.pathname + (search ? '?' + search : '') + window.location.hash);
            }
        } catch (error) {
            /* An unreadable address simply leaves the stored choice alone. */
        }
    }

    /* Without storage the address choice still holds for this page. */
    function getUiPreference() {
        return getStoredUiVersion() || addressChoice || initialChoice;
    }

    function isDesktop() {
        return Boolean(desktopQuery && desktopQuery.matches);
    }

    /* What this page shows right now, ignoring what it booted with. */
    function currentMode() {
        if (!isDesktop()) return 'stable';
        var preference = getUiPreference();
        if (preference === 'stable') return 'stable';
        return preference === 'v4' && pageSupportsV4 ? 'v4' : 'v3';
    }

    /* A presentation only counts while the page was also booted with it:
       its scripts and styles are chosen once, during parsing. */
    function latchedMode() {
        if (bootMode === null) bootMode = currentMode();
        return bootMode;
    }

    function isV3Desktop() {
        return latchedMode() === 'v3' && currentMode() === 'v3';
    }

    function isV4Desktop() {
        return latchedMode() === 'v4' && currentMode() === 'v4';
    }

    function effectiveUiVersion() {
        if (isV4Desktop()) return 'v4';
        return isV3Desktop() ? 'v3' : 'stable';
    }

    function applyTheme() {
        var theme = effectiveTheme();
        var html = document.documentElement;
        html.setAttribute('data-theme', theme);
        html.setAttribute('data-bs-theme', theme);
        if (button && !button.hasAttribute('data-ui-version-toggle')) updateThemeButton();
    }

    function applyUiVersion() {
        var html = document.documentElement;
        html.setAttribute('data-ui-version', effectiveUiVersion());
        html.setAttribute('data-ui-version-preference', getUiPreference());
    }

    function syncUiStyles() {
        var enabled = isV3Desktop();
        Array.prototype.forEach.call(document.querySelectorAll('link[data-web1-v3]'), function (link) {
            link.disabled = !enabled;
        });
    }

    /* Markup for one presentation only. Written through the parser, so order,
       render blocking and script execution are exactly those of static tags,
       and the other presentation's files are never requested. */
    function writeDuringParse(html) {
        if (document.readyState === 'loading') document.write(html);
    }

    function writeLegacy(html) {
        if (!isV4Desktop()) writeDuringParse(html);
    }

    function writeV4(html) {
        if (!isV4Desktop()) return;
        Array.prototype.forEach.call(document.querySelectorAll('link[rel="stylesheet"]:not([data-web1-v4]), style:not([data-web1-v4])'), function (sheet) {
            sheet.media = 'not all';
        });
        writeDuringParse(html);
    }

    function updateThemeButton() {
        if (!button) return;
        var isDark = effectiveTheme() === 'dark';
        button.innerHTML = isDark
            ? '<i class="fas fa-sun" aria-hidden="true"></i>'
            : '<i class="fas fa-moon" aria-hidden="true"></i>';
        var label = isDark ? '切换到亮色主题' : '切换到暗色主题';
        button.setAttribute('aria-label', label);
        button.title = label;
    }

    function updateUiVersionButton() {
        if (!button) return;
        var desktop = isDesktop();
        var current = effectiveUiVersion();
        var target = current === 'stable' ? 'v3' : 'stable';
        var label = target === 'v3' ? '切换到 Web1 3.0' : '切换到稳定版';

        button.hidden = !desktop;
        button.disabled = !desktop;
        button.classList.add('ui-version-toggle');
        button.setAttribute('aria-label', label);
        button.setAttribute('data-current-version', current);
        button.title = label;
        button.innerHTML = target === 'v3'
            ? '<i class="fas fa-wand-magic-sparkles" aria-hidden="true"></i><span>3.0</span>'
            : '<i class="fas fa-clock-rotate-left" aria-hidden="true"></i><span>稳定版</span>';
    }

    function commitThemeToggle() {
        setStoredTheme(effectiveTheme() === 'dark' ? 'light' : 'dark');
        applyTheme();
    }

    function toggleTheme(event) {
        var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var canUseViewTransition = typeof document.startViewTransition === 'function';

        if (reduceMotion) {
            commitThemeToggle();
            return;
        }

        var source = event && event.currentTarget ? event.currentTarget : button;
        var rect = source ? source.getBoundingClientRect() : { left: window.innerWidth, top: 0, width: 0, height: 0 };
        var x = rect.left + rect.width / 2;
        var y = rect.top + rect.height / 2;
        var radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
        var html = document.documentElement;
        html.style.setProperty('--theme-reveal-x', x + 'px');
        html.style.setProperty('--theme-reveal-y', y + 'px');
        html.style.setProperty('--theme-reveal-radius', radius + 'px');

        if (canUseViewTransition) {
            document.startViewTransition(commitThemeToggle);
            return;
        }

        html.classList.add('theme-fallback-transition');
        commitThemeToggle();
        window.setTimeout(function () {
            html.classList.remove('theme-fallback-transition');
        }, 420);
    }

    /* Changing the presentation replaces its complete controller layer.
       A normal same-page navigation deliberately remounts that layer. */
    function remount() {
        window.location.replace(window.location.href);
    }

    function setUiVersion(value) {
        if (!isUiVersion(value)) return;
        setStoredUiVersion(value);
        // A navigation with an explicit choice also works without localStorage.
        var next = new URL(window.location.href);
        next.searchParams.set('ui', value);
        window.location.replace(next.href);
    }

    function toggleUiVersion(event) {
        if (event) event.preventDefault();
        if (!isDesktop()) return;

        setStoredUiVersion(effectiveUiVersion() === 'stable' ? 'v3' : 'stable');
        applyUiVersion();
        syncUiStyles();
        updateUiVersionButton();
        if (button) button.setAttribute('aria-busy', 'true');
        remount();
    }

    function handleVersionChoice(event) {
        var source = event.target && event.target.closest ? event.target.closest('[data-ui-version-set]') : null;
        if (!source || (!isDesktop() && !source.closest('#web1-versions'))) return;
        event.preventDefault();
        source.setAttribute('aria-busy', 'true');
        setUiVersion(source.getAttribute('data-ui-version-set'));
    }

    function initButton() {
        if (button || !document.body) return;

        var existing = document.getElementById('theme-toggle');
        if (existing) {
            button = existing;
            if (button.hasAttribute('data-ui-version-toggle')) {
                button.addEventListener('click', toggleUiVersion);
                updateUiVersionButton();
            } else {
                button.addEventListener('click', toggleTheme);
                updateThemeButton();
            }
            return;
        }

        if (isV4Desktop()) return;

        button = document.createElement('button');
        button.id = 'theme-toggle';
        button.type = 'button';
        button.className = 'theme-toggle theme-toggle--floating';
        button.addEventListener('click', toggleTheme);
        document.body.appendChild(button);
        updateThemeButton();
    }

    function handleDesktopChange() {
        /* Entering or leaving V4 needs the other presentation's files. */
        if (latchedMode() === 'v4' || currentMode() === 'v4') {
            if (latchedMode() !== currentMode()) remount();
            return;
        }
        applyUiVersion();
        syncUiStyles();
        if (button && button.hasAttribute('data-ui-version-toggle')) updateUiVersionButton();
        window.dispatchEvent(new CustomEvent('web1-ui-version-change', {
            detail: { version: effectiveUiVersion() }
        }));
    }

    // Match the existing parser-time ordering of styles, scripts and SSVE data.
    // Only authored literal fragments go through this method. Server values stay
    // in their original HTML / script contexts, outside the fragment arrays.
    function markup(parts) {
        var current = document.currentScript;
        var selected = edition === 'b' && parts.length === 3 ? 2 : edition ? 1 : 0;
        writeDuringParse(parts[selected]);
        if (current) current.remove();
    }

    function initVersions() {
        if (!pageSupportsV4 || isV4Desktop()) return;
        var trigger = document.querySelector('.idx-nav__end [data-ui-version-set="v4"]');
        var pages = document.querySelector('#homeNavLinks .idx-nav__group--pages');
        if (!trigger || !pages) return;
        trigger.removeAttribute('data-ui-version-set');
        trigger.title = '切换界面';
        trigger.setAttribute('aria-label', '切换界面');
        trigger.setAttribute('aria-haspopup', 'dialog');
        trigger.querySelector('span').textContent = edition ? edition.toUpperCase() : '版本';

        var mobile = document.createElement('button');
        mobile.className = 'idx-nav__page-link';
        mobile.type = 'button';
        mobile.setAttribute('aria-haspopup', 'dialog');
        mobile.innerHTML = '<i class="fas fa-layer-group" aria-hidden="true"></i><span>切换界面</span>';
        mobile.style.cssText = 'border:0;background:transparent;font:inherit;color:inherit';
        function syncMobile() {
            if (isDesktop()) mobile.remove();
            else pages.appendChild(mobile);
        }
        syncMobile();
        window.addEventListener('web1-ui-version-change', syncMobile);

        var panel = document.createElement('dialog');
        panel.id = 'web1-versions';
        panel.setAttribute('aria-labelledby', 'web1-versions-title');
        panel.innerHTML = '<form method="dialog"><strong id="web1-versions-title">切换界面</strong>' +
            '<button type="submit" aria-label="关闭">×</button></form>' +
            '<button type="button" data-ui-version-set="studio">A · Studio</button>' +
            '<button type="button" data-ui-version-set="rhine">B · Rhine</button>' +
            '<button type="button" data-ui-version-set="v3">Web1 3.7</button>' +
            '<button type="button" data-ui-version-set="stable">稳定版</button>' +
            '<button type="button" data-ui-version-set="v4">V4 预览</button>';
        document.body.appendChild(panel);
        function openVersions() {
            var selected = !isDesktop() && !edition ? 'stable' : getUiPreference();
            panel.querySelectorAll('[data-ui-version-set]').forEach(function (choice) {
                var value = choice.getAttribute('data-ui-version-set');
                choice.hidden = !isDesktop() && (value === 'v3' || value === 'v4');
                choice.setAttribute('aria-pressed', String(value === selected));
            });
            panel.showModal();
            panel.querySelector('[aria-pressed="true"]').focus();
        }
        trigger.addEventListener('click', openVersions);
        mobile.addEventListener('click', openVersions);
        panel.addEventListener('click', function (event) {
            if (event.target === panel) panel.close();
        });
    }

    adoptAddressChoice();
    var edition = editionOf(getUiPreference());
    window.Web1Edition = edition;
    if (edition) {
        var root = document.documentElement;
        root.setAttribute('data-edition', edition);
        root.setAttribute('data-surface', root.getAttribute('data-web1-page'));
        root.lang = 'zh-CN';
    }

    window.Web1UiVersion = {
        markup: markup,
        defaultDesktop: DEFAULT_DESKTOP_UI,
        preference: getUiPreference,
        effective: effectiveUiVersion,
        isV3Desktop: isV3Desktop,
        isV4Desktop: isV4Desktop,
        set: setUiVersion,
        legacy: writeLegacy,
        v4: writeV4,
        syncStyles: syncUiStyles
    };

    applyUiVersion();
    applyTheme();

    if (desktopQuery) {
        if (typeof desktopQuery.addEventListener === 'function') {
            desktopQuery.addEventListener('change', handleDesktopChange);
        } else if (typeof desktopQuery.addListener === 'function') {
            desktopQuery.addListener(handleDesktopChange);
        }
    }

    document.addEventListener('click', handleVersionChoice);

    /* A page restored from the back/forward cache may belong to a presentation the visitor has since left. */
    window.addEventListener('pageshow', function (event) {
        if (event.persisted && (edition !== editionOf(getUiPreference()) ||
            (latchedMode() === 'v4') !== (currentMode() === 'v4'))) remount();
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            syncUiStyles();
            initButton();
            initVersions();
        });
    } else {
        syncUiStyles();
        initButton();
        initVersions();
    }
})();
