(function (window, document) {
    'use strict';

    var App = window.DandanApp || {};
    var toastTimer = 0;
    var toastQueue = [];
    var activeToast = null;

    function ready(callback) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', callback, { once: true });
        } else {
            callback();
        }
    }

    function ensureToastRegion() {
        var region = document.getElementById('appToastRegion');
        if (region) return region;

        region = document.createElement('div');
        region.id = 'appToastRegion';
        region.className = 'app-toast-region';
        region.setAttribute('aria-live', 'polite');
        region.setAttribute('aria-atomic', 'true');
        document.body.appendChild(region);
        return region;
    }

    function showNextToast() {
        if (activeToast || !toastQueue.length || !document.body) return;

        var item = toastQueue.shift();
        var toast = document.createElement('div');
        var type = item.type || 'info';
        var icons = {
            success: 'fa-check-circle',
            error: 'fa-circle-exclamation',
            warning: 'fa-triangle-exclamation',
            info: 'fa-circle-info'
        };

        toast.className = 'app-toast app-toast--' + type;
        toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

        var icon = document.createElement('i');
        icon.className = 'fas ' + (icons[type] || icons.info);
        icon.setAttribute('aria-hidden', 'true');

        var message = document.createElement('span');
        message.className = 'app-toast__message';
        message.textContent = String(item.message || '');

        var close = document.createElement('button');
        close.type = 'button';
        close.className = 'app-toast__close';
        close.setAttribute('aria-label', '关闭提示');
        close.innerHTML = '<i class="fas fa-xmark" aria-hidden="true"></i>';

        toast.appendChild(icon);
        toast.appendChild(message);
        toast.appendChild(close);
        ensureToastRegion().appendChild(toast);
        activeToast = toast;

        function dismiss() {
            if (!activeToast) return;
            window.clearTimeout(toastTimer);
            toast.classList.add('is-leaving');
            window.setTimeout(function () {
                if (toast.parentNode) toast.parentNode.removeChild(toast);
                activeToast = null;
                showNextToast();
            }, 180);
        }

        close.addEventListener('click', dismiss);
        toastTimer = window.setTimeout(dismiss, item.duration || (type === 'error' ? 5200 : 3200));
    }

    App.toast = function (message, type, options) {
        toastQueue.push({
            message: message,
            type: type || 'info',
            duration: options && options.duration
        });
        showNextToast();
    };

    App.confirm = function (options) {
        options = options || {};
        return new Promise(function (resolve) {
            var existing = document.getElementById('appConfirmDialog');
            if (existing) existing.remove();

            var overlay = document.createElement('div');
            overlay.id = 'appConfirmDialog';
            overlay.className = 'app-confirm';
            overlay.setAttribute('role', 'presentation');
            overlay.innerHTML =
                '<div class="app-confirm__dialog" role="alertdialog" aria-modal="true" aria-labelledby="appConfirmTitle" aria-describedby="appConfirmDescription">' +
                    '<span class="app-confirm__icon"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i></span>' +
                    '<h2 id="appConfirmTitle"></h2>' +
                    '<p id="appConfirmDescription"></p>' +
                    '<div class="app-confirm__actions">' +
                        '<button type="button" class="btn-ghost" data-confirm-cancel>取消</button>' +
                        '<button type="button" class="btn-accent app-confirm__primary" data-confirm-accept>确认</button>' +
                    '</div>' +
                '</div>';
            document.body.appendChild(overlay);

            overlay.querySelector('#appConfirmTitle').textContent = options.title || '确认操作';
            overlay.querySelector('#appConfirmDescription').textContent = options.message || '是否继续？';
            var accept = overlay.querySelector('[data-confirm-accept]');
            var cancel = overlay.querySelector('[data-confirm-cancel]');
            accept.textContent = options.confirmText || '确认';
            if (options.danger) accept.classList.add('is-danger');

            function finish(result) {
                overlay.classList.add('is-leaving');
                window.setTimeout(function () {
                    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
                    resolve(result);
                }, 150);
            }

            accept.addEventListener('click', function () { finish(true); });
            cancel.addEventListener('click', function () { finish(false); });
            overlay.addEventListener('click', function (event) { if (event.target === overlay) finish(false); });
            overlay.addEventListener('keydown', function (event) {
                if (event.key === 'Escape') finish(false);
            });
            window.requestAnimationFrame(function () {
                overlay.classList.add('is-visible');
                cancel.focus({ preventScroll: true });
            });
        });
    };

    App.escapeHtml = function (value) {
        var element = document.createElement('span');
        element.textContent = value == null ? '' : String(value);
        return element.innerHTML;
    };

    App.setBusy = function (element, busy, label) {
        if (!element) return;
        var isBusy = Boolean(busy);
        if (isBusy) {
            if (!element.hasAttribute('data-idle-html')) {
                element.setAttribute('data-idle-html', element.innerHTML);
            }
            element.disabled = true;
            element.setAttribute('aria-busy', 'true');
            element.classList.add('is-busy');
            if (label) {
                element.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i><span>' + App.escapeHtml(label) + '</span>';
            }
        } else {
            var idleHtml = element.getAttribute('data-idle-html');
            if (idleHtml != null) element.innerHTML = idleHtml;
            element.disabled = false;
            element.removeAttribute('aria-busy');
            element.classList.remove('is-busy');
        }
    };

    App.describeError = function (xhr, fallback) {
        if (xhr && xhr.status === 0) return '无法连接到服务器，请检查网络后重试';
        if (xhr && xhr.status === 401) return '登录状态已失效，请重新登录';
        if (xhr && xhr.status === 403) return '当前账号没有执行此操作的权限';
        if (xhr && xhr.status === 404) return '请求的资源不存在或已被移动';
        if (xhr && xhr.status >= 500) return '服务器暂时不可用，请稍后重试';
        return fallback || '操作失败，请稍后重试';
    };

    App.createRequestGate = function () {
        var active = null;
        return {
            start: function (request) {
                if (active && typeof active.abort === 'function') active.abort();
                active = request || null;
                return active;
            },
            finish: function (request) {
                if (!request || active === request) active = null;
            },
            abort: function () {
                if (active && typeof active.abort === 'function') active.abort();
                active = null;
            },
            isActive: function () { return Boolean(active); }
        };
    };

    function initializePage() {
        document.documentElement.classList.add('app-ready');

        var main = document.querySelector('main, .login-page, .video-layout');
        if (main) main.classList.add('app-page-enter');

        document.querySelectorAll('button[title]:not([aria-label])').forEach(function (button) {
            button.setAttribute('aria-label', button.getAttribute('title'));
        });

        document.addEventListener('click', function (event) {
            var disabledLink = event.target.closest && event.target.closest('a[aria-disabled="true"], a.is-disabled');
            if (!disabledLink) return;
            event.preventDefault();
            event.stopPropagation();
        });
    }

    // Lightweight diagnostics: only lifecycle type and sanitized script failures are recorded.
    window.addEventListener('pageshow', function (event) {
        document.documentElement.dataset.pageRestore = event.persisted ? 'cache' : 'network';
    });

    window.addEventListener('error', function (event) {
        if (!event || !event.message) return;
        var file = event.filename ? event.filename.split('/').pop().split('\\').pop() : 'inline';
        console.warn('[dandanplay:diagnostic] script-error', {
            file: file,
            line: event.lineno || 0,
            message: String(event.message).slice(0, 180)
        });
    });

    window.addEventListener('unhandledrejection', function (event) {
        var reason = event && event.reason;
        var message = reason && reason.message ? reason.message : String(reason || 'unknown');
        console.warn('[dandanplay:diagnostic] unhandled-promise', message.slice(0, 180));
    });

    ready(initializePage);
    window.DandanApp = App;
})(window, document);
