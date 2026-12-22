    document.addEventListener('DOMContentLoaded', function () {
        var preferredPage = window.DandanVideoSubtitles && window.DandanVideoSubtitles.preferredPage(
            location.href, document.querySelectorAll('#subtitlePanel a[href]'));
        if (preferredPage) { location.replace(preferredPage); return; }
        var originalVideoUrl = window.Web1PageValues.Video;
        var pageActive = true;
        var audioAbort = new AbortController();
        window.addEventListener('pagehide', function (e) { if (!e.persisted) { pageActive = false; audioAbort.abort(); } });
        var selection = Promise.resolve({ url: originalVideoUrl, isCompatible: false });
        Promise.resolve(selection).then(function (selectedSource) {
            return window.DandanSoftwareVideo ? window.DandanSoftwareVideo.prepare(selectedSource, audioAbort.signal) : selectedSource;
        }).then(function (selectedSource) {
            if (pageActive) startPlayer(selectedSource);
        }, function () {
            if (pageActive) startPlayer({ url: originalVideoUrl, isCompatible: false, status: 'unavailable' });
        });

        function startPlayer(selectedSource) {
        var dp;
        try {
            dp = new DPlayer({
                container: document.getElementById('dplayer'),
                theme: window.Web1PageValues.Color,
                loop: false,
                screenshot: true,
                hotkey: true,
                preload: 'metadata',
                volume: 1,
                mutex: true,
                video: {
                    url: selectedSource.software ? '' : selectedSource.url,
                    pic: window.Web1PageValues.Image,
                    type: selectedSource.software ? 'ddpSoftware' : 'auto',
                    customType: { ddpSoftware: function (video, player) {
                        window.DandanSoftwareVideo.attach(video, player, { url: selectedSource.url, start: true });
                    } }
                },
                danmaku: {
                    id: window.Web1PageValues.Id,
                    api: 'dplayer/',
                    bottom: '15%',
                    unlimited: false
                }
            });
            if (window.DandanSoftwareVideo) {
                window.DandanSoftwareVideo.attach(dp.video, dp, { url: selectedSource.url }).bindControls();
            }
            if (window.DandanVideoControls) {
                window.DandanVideoControls.bindPlayer(dp);
            }
            if (window.DandanVideoVolume) window.DandanVideoVolume.bindPlayer(dp);
            if (window.DandanVideoV3) {
                window.DandanVideoV3.bindPlayer(dp, window.Web1PageValues.Video);
            }
            document.querySelectorAll('.dplayer-video').forEach(function (video) {
                video.setAttribute('crossorigin', 'use-credentials');
            });
            var firstFrameController = null;
            if (window.DandanVideoFirstFrame) {
                firstFrameController = window.DandanVideoFirstFrame.bindPlayer(dp, document.getElementById('videoPlaybackNotice'));
            }
            if (window.DdpRouteMorph && window.DdpRouteMorph.isArmed()) {
                window.DdpRouteMorph.waitForMedia(document.getElementById('dplayer'), dp.video, Boolean(String(window.Web1PageValues.Video).trim()), firstFrameController && firstFrameController.retryLoad);
            }
            if (window.DandanProgress) window.DandanProgress.bindPlayer(dp, { id: window.Web1PageValues.Id });
            if (window.DandanVideoAutoNext) window.DandanVideoAutoNext.bindPlayer(dp);
            if (window.DandanVideoShortcuts) window.DandanVideoShortcuts.bindPlayer(dp);
        // Keyboard and outside activations should also dismiss the DPlayer mask.
        var uiScope = new AbortController();
        var finishMenu = function () {
            if (dp.setting) dp.setting.hide();
            if (dp.contextmenu) dp.contextmenu.hide();
        };
        document.addEventListener('pointerdown', function (e) {
            if (!dp.container.contains(e.target)) finishMenu();
        }, {capture:true, passive:true,signal:uiScope.signal});
        document.addEventListener('keydown', function (e) {
            if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&!dp.container.querySelector('.dplayer-audio-panel:not([hidden])'))finishMenu();
        },{signal:uiScope.signal});
        dp.on('ended',finishMenu);
        dp.on('destroy',function(){uiScope.abort();});
        // Also covers asynchronous software or alternate-audio startup.
        document.dispatchEvent(new CustomEvent('edition:player',{detail:dp}));
        } catch (error) {
            if (window.DandanVideoV3) {
                window.DandanVideoV3.setState('error', '播放器初始化失败', 'PLAYER INITIALIZATION FAILED');
            }
            if (window.DdpRouteMorph) window.DdpRouteMorph.cancel('player-initialization-error');
            if (window.DandanApp) DandanApp.toast('播放器初始化失败，请检查播放器资源是否可用。', 'error');
            return;
        }

        var disposeSubtitles = window.DandanVideoSubtitles.bind(dp, window.Web1PageValues.SubtitleAss, window.Web1PageValues.SubtitleFont);

        if (typeof dp.on === 'function') {
            dp.on('error', function () {
                DandanApp.toast('视频加载失败，请检查文件是否仍可访问。', 'error');
            });
        }

        window.addEventListener('pagehide', function (event) {
            if (event.persisted) {
                if (dp && dp.video && !dp.video.paused) dp.video.pause();
                return;
            }
            disposeSubtitles();
            if (dp && typeof dp.destroy === 'function') dp.destroy();
        });
        }
    });

    // Toggle sidebar panel
    function toggleSidebarPanel(panelId, headerId) {
        const panel = document.getElementById(panelId);
        const header = document.getElementById(headerId);
        const icon = header.querySelector('.expand-icon');

        const isActive = panel.classList.contains('active');

        document.querySelectorAll('.sidebar-panel-content').forEach(p => {
            p.inert=true; p.classList.remove('active');
        });
        document.querySelectorAll('.compact-card-header').forEach(h => {
            h.classList.remove('active');
            h.querySelector('.expand-icon').classList.remove('expanded');
        });

        if (!isActive) {
            panel.inert=false; panel.classList.add('active');
            header.classList.add('active');
            icon.classList.add('expanded');
        }
        document.querySelectorAll('.compact-card-header[aria-expanded]').forEach(function (item) {
            item.setAttribute('aria-expanded', item === header && !isActive ? 'true' : 'false');
        });
    }

    if (window.jQuery) $(document).ready(function() {
        initializeEpisodeNavigation();

        $('#subtitleSelector').on('click', function() {
            toggleSidebarPanel('subtitlePanel', 'subtitleSelector');
        });

        $('#episodeSelector').on('click', function() {
            toggleSidebarPanel('episodePanel', 'episodeSelector');
        });

        $('#danmakuSettingsBtn').on('click', function() {
            toggleSidebarPanel('danmakuSettingsPanel', 'danmakuSettingsBtn');
        });

        $('.compact-card-header[role="button"]').on('keydown', function (event) {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                $(this).trigger('click');
            }
        });

        $('#resetDanmakuBtn').on('click', function() {
            if (typeof resetDanmakuSettings === 'function') {
                resetDanmakuSettings();
            }
        });
    });

    function initializeEpisodeNavigation() {
        // Share the rendered playlist order with the in-player transport controls.
        var adjacent = window.DandanVideoControls.getAdjacentEpisodes();
        configureEpisodeNavButton('prevEpisodeBtn', adjacent.previous, '已经是第一集');
        configureEpisodeNavButton('nextEpisodeBtn', adjacent.next, '已经是最后一集');
    }
    function configureEpisodeNavButton(buttonId, sourceLink, emptyText) {
        var button = document.getElementById(buttonId);
        if (!button) {
            return;
        }

        if (!sourceLink) {
            button.classList.add('is-disabled');
            button.setAttribute('aria-disabled', 'true');
            button.removeAttribute('href');
            button.querySelector('small').innerText = emptyText;
            return;
        }

        var titleNode = sourceLink.querySelector('strong');
        var subtitleNode = sourceLink.querySelector('small');
        var title = titleNode ? titleNode.innerText.trim() : '跳转到相邻剧集';
        var subtitle = subtitleNode ? subtitleNode.innerText.trim() : '';

        button.classList.remove('is-disabled');
        button.setAttribute('aria-disabled', 'false');
        button.setAttribute('data-route-morph', 'video');
        button.href = sourceLink.href;
        button.querySelector('strong').innerText = title;
        button.querySelector('small').innerText = subtitle;
    }
