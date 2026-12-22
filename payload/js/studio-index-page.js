(window.Web1UiVersion && window.Web1UiVersion.isV4Desktop() ? function () {} : $)(function () {
    var bangumiListApi = null;
    var bangumiDetailsApiTemplate = null;
    var bangumiMapById = {};
    var currentModalState = null;
    var libraryFallbackPromise = null;
    var sectionData = { continueWatching: [], latestUpdates: [], latestFollows: [] };
    var updateDatesReady = false;
    var recentPlayItems = [];
    var currentHeroAnimeId = null;
    var resizeTimer = null;
    var heroArtworkRequestId = 0;
    var HERO_ART_CACHE_PREFIX = 'dandanplay.hero-art.v5.';
    var HERO_ART_CACHE_OK_TTL = 1 * 24 * 60 * 60 * 1000;
    var HERO_ART_CACHE_COVER_ONLY_TTL = 30 * 60 * 1000;
    var HERO_ART_CACHE_MISS_TTL = 15 * 60 * 1000;
    var heroArtworkJobs = {};
    var heroArtworkInspections = {};
    var heroJikanArtworkRequest = null;
    var HERO_DESCRIPTION_CACHE_PREFIX = 'dandanplay.hero-description.v1.';
    var HERO_DESCRIPTION_CACHE_OK_TTL = 30 * 24 * 60 * 60 * 1000;
    var HERO_DESCRIPTION_CACHE_MISS_TTL = 6 * 60 * 60 * 1000;
    var currentHeroArtwork = null;
    var heroArtworkCandidates = [];
    var heroArtworkIndex = 0;
    var heroArtworkSwitching = false;
    var heroArtworkSwitchRequest = 0;
    var bangumiSubjectPromises = {};
    var hero3ArtworkSnapshot = {};
    var hero3SourceSnapshot = null;
    var hero3ArtworkWarmStarted = false;
    var hero3UserSelected = false;
    var hero3InitialDataPending = Boolean(window.DandanHero3);
    var renderedSectionSignatures = {};
    var updateDayStamp = MediaCalendar.dayStamp(new Date());
    var updateCalendarTimer = 0;
    var shouldStartAtHero = !window.location.hash && !(history.state?.edView?.y>0);
    var lastSectionMobile = null;
    var web3DesktopQuery = window.matchMedia('(min-width: 769px)');
    var modalCloseTimer = 0;
    var modalReturnFocus = null;
    var modalRequestId = 0;

    window.EditionTouch={
            active:function(){return currentHeroAnimeId&&findBangumiForModal(currentHeroAnimeId);},
            items:function(){return getHero3SourceItems(null);},
            progress:getWatchProgress,
            airings:function(){return sectionData.latestUpdates;},
            episodes:function(b){showModal(String(b.AnimeId),b.Title);},
            choose:function(b){
                if(!b||window.DandanHero3||useWeb3Desktop())return;
                hero3UserSelected=true;
                currentHeroAnimeId=String(b.AnimeId);
                try{history.replaceState(Object.assign({},history.state,{edTouchId:currentHeroAnimeId}),'',location.href);}catch(e){}
                renderHero(b);
            },
            prepare:function(b){return prepareBangumiLatest(String(b.AnimeId),b.Title);},
            peek:function(b){
                return new Promise(function(resolve){
                    if(!bangumiDetailsApiTemplate)return resolve(null);
                    loadBangumiState(String(b.AnimeId),function(m){
                        var f=m&&m.seasons&&findPlayableFile(m);
                        var ep;
                        if(f)for(var k of m.seasons.order)for(var e of m.seasons.groups[k]){
                            if(e.LocalMatchedFiles?.some(function(x){return String(f.Id)===String(x.Id);}))ep=e;
                        }
                        resolve(m?{file:f,title:ep?.EpisodeTitle||'',watched:!!ep&&String(ep.EpisodeId)===m.lastWatchedEpisodeId}:null);
                    },true);
                });
            }
        };
        function useWeb3Desktop() {
        return web3DesktopQuery.matches && (!window.Web1UiVersion || window.Web1UiVersion.isV3Desktop());
    }

    $(window).one('wheel.homeHeroStart touchstart.homeHeroStart keydown.homeHeroStart pointerdown.homeHeroStart', function () {
        shouldStartAtHero = false;
    });

    function restoreInitialHeroPosition(finalize) {
        if (!shouldStartAtHero) return;
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        if (finalize) {
            shouldStartAtHero = false;
            $(window).off('.homeHeroStart');
        }
    }

    function getStepTop(section) {
        return section.getBoundingClientRect().top + window.scrollY;
    }

    /* ── 页内导航：当前位置跟随（不接管滚动） ── */
    var sectionNavLinks = Array.prototype.slice.call(document.querySelectorAll('[data-home-section]'));
    var sectionNavTargets = sectionNavLinks.map(function (link) {
        return {
            link: link,
            section: document.getElementById(link.getAttribute('data-home-section'))
        };
    }).filter(function (item) {
        return item.section;
    });
    var sectionNavFrame = 0;

    function updateSectionNavState() {
        sectionNavFrame = 0;
        if (!sectionNavTargets.length) return;

        var marker = window.scrollY + Math.min(window.innerHeight * 0.46, 460);
        var activeItem = sectionNavTargets[0];
        var activeTop = -Infinity;

        sectionNavTargets.forEach(function (item) {
            if (item.section.offsetParent === null) return;
            var sectionTop = getStepTop(item.section);
            if (sectionTop <= marker && sectionTop > activeTop) {
                activeItem = item;
                activeTop = sectionTop;
            }
        });

        sectionNavTargets.forEach(function (item) {
            var isActive = item === activeItem;
            item.link.classList.toggle('active', isActive);
            if (isActive) item.link.setAttribute('aria-current', 'location');
            else item.link.removeAttribute('aria-current');
        });
    }

    function scheduleSectionNavUpdate() {
        if (sectionNavFrame) return;
        sectionNavFrame = window.requestAnimationFrame(updateSectionNavState);
    }

    window.addEventListener('scroll', scheduleSectionNavUpdate, { passive: true });
    window.addEventListener('resize', scheduleSectionNavUpdate);
    sectionNavLinks.forEach(function (link) {
        link.addEventListener('click', function () {
            window.requestAnimationFrame(scheduleSectionNavUpdate);
        });
    });
    updateSectionNavState();

    /* ── 用户头像首字母 ── */
    var uname = window.Web1PageValues.UserName;
    if(document.getElementById('userAvatar') && uname){
        var accountLabel=document.createElement('span');
        accountLabel.hidden=true;accountLabel.className='app-nav__user';accountLabel.textContent=uname;
        document.querySelector('.idx-nav__end').appendChild(accountLabel);
    }
    if (uname) {
        $('#userAvatar').html(uname.charAt(0).toUpperCase());
    }

    $('.idx-nav__search-btn').on('click', function () {
        window.location.assign('bangumi.html?nav=name&search=1');
    });

    function setHomeNavMenu(open) {
        $('#homeNavLinks').toggleClass('is-open', open);
        $('#homeNavMenuBtn')
            .attr('aria-expanded', open ? 'true' : 'false')
            .attr('aria-label', open ? '关闭首页导航' : '打开首页导航')
            .find('i')
            .toggleClass('fa-bars', !open)
            .toggleClass('fa-xmark', open);
    }

    $('#homeNavMenuBtn').on('click', function (event) {
        event.stopPropagation();
        setHomeNavMenu(!$('#homeNavLinks').hasClass('is-open'));
    });

    $('#homeNavLinks a').on('click', function () {
        setHomeNavMenu(false);
    });

    $(document).on('click.homeNav', function (event) {
        if (!$(event.target).closest('.idx-nav').length) setHomeNavMenu(false);
    }).on('keydown.homeNav', function (event) {
        if (event.key === 'Escape' && $('#homeNavLinks').hasClass('is-open')) {
            setHomeNavMenu(false);
            $('#homeNavMenuBtn').trigger('focus');
        }
    });

    $('#heroModeToggle').on('click', function () {
        requestHeroCandidateSwitch();
    });

    updateHeroModeButton();

    function updateHeroModeButton() {
        var hasAlternates = heroArtworkCandidates.length > 1;
        var label = heroArtworkSwitching
            ? '正在切换'
            : (hasAlternates ? '换一张 ' + (heroArtworkIndex + 1) + '/' + heroArtworkCandidates.length : '当前图片');
        $('#heroModeText').text(label);
        $('#heroModeToggle')
            .toggleClass('is-switching', heroArtworkSwitching)
            .prop('disabled', !hasAlternates || heroArtworkSwitching)
            .attr('aria-disabled', hasAlternates && !heroArtworkSwitching ? 'false' : 'true')
            .attr('aria-busy', heroArtworkSwitching ? 'true' : 'false')
            .attr('title', hasAlternates ? '按当前屏幕的构图与画质排序切换图片' : '暂时只有一张可用图片');
    }

    function finishHeroCandidateSwitch(requestId) {
        if (requestId !== heroArtworkSwitchRequest) return;
        heroArtworkSwitching = false;
        updateHeroModeButton();
    }

    function requestHeroCandidateSwitch() {
        if (heroArtworkSwitching || heroArtworkCandidates.length < 2) return;
        var requestId = ++heroArtworkSwitchRequest;
        var ownerId = currentHeroAnimeId;
        var state = getHero3SessionArtwork(bangumiMapById[ownerId] || { AnimeId: ownerId });
        state.manual = true; // Take ownership before waiting for the requested image.
        state.revision += 1;
        heroArtworkSwitching = true;
        updateHeroModeButton();

        function tryCandidate(index, remaining) {
            if (requestId !== heroArtworkSwitchRequest) return;
            if (!heroArtworkCandidates.length || remaining <= 0) {
                finishHeroCandidateSwitch(requestId);
                return;
            }
            index = ((index % heroArtworkCandidates.length) + heroArtworkCandidates.length) % heroArtworkCandidates.length;
            var candidate = heroArtworkCandidates[index];
            inspectHeroCandidate(candidate).then(function (loadedCandidate) {
                if (requestId !== heroArtworkSwitchRequest) return;
                index = heroArtworkCandidates.findIndex(function (entry) { return entry.url === candidate.url; });
                if (index < 0) return finishHeroCandidateSwitch(requestId);
                heroArtworkCandidates[index] = loadedCandidate;
                heroArtworkIndex = index;
                loadedCandidate.kind = HeroArtwork.kind(loadedCandidate);
                if (loadedCandidate.kind === 'poster') state.poster = loadedCandidate;
                state.wide = loadedCandidate;
                state.candidates = HeroArtwork.merge(state.candidates, [loadedCandidate]);
                var choice = { poster: state.poster, backdrop: state.wide };
                HeroArtwork.saveChoice(null, ownerId, choice);
                commitHeroArtwork(ownerId, state);
                finishHeroCandidateSwitch(requestId);
            }).catch(function () {
                if (requestId !== heroArtworkSwitchRequest) return;
                index = heroArtworkCandidates.findIndex(function (entry) { return entry.url === candidate.url; });
                if (index >= 0) heroArtworkCandidates.splice(index, 1);
                if (index < heroArtworkIndex) heroArtworkIndex -= 1;
                if (heroArtworkIndex >= heroArtworkCandidates.length) heroArtworkIndex = 0;
                if (heroArtworkCandidates.length < 2) {
                    finishHeroCandidateSwitch(requestId);
                    return;
                }
                tryCandidate(index, remaining - 1);
            });
        }

        tryCandidate((heroArtworkIndex + 1) % heroArtworkCandidates.length, heroArtworkCandidates.length - 1);
    }

    // Scroll behavior is fully native. CSS snapping guides section alignment.

    /* ── 从 bangumi.html 页面提取真实的 API 地址 ── */
    function extractApiUrl(html, varName) {
        var re = new RegExp('var\\s+' + varName + '\\s*=\\s*"([^"]+)"');
        var m = html.match(re);
        return m ? m[1] : null;
    }

    function replaceBangumiNav(apiUrl, navValue) {
        if (!apiUrl) return apiUrl;
        if (apiUrl.indexOf('nav=') !== -1) {
            return apiUrl.replace(/nav=[^&]+/, 'nav=' + navValue);
        }
        if (apiUrl.indexOf('nav:') !== -1) {
            return apiUrl.replace(/nav:[^?&/]+/, 'nav:' + navValue);
        }
        return apiUrl;
    }

    function getCardWatchDescription(b) {
        var watched = Number(b.EpisodeWatched || 0);
        var total = Number(b.EpisodeTotal || 0);
        if (!Number.isFinite(watched) || !Number.isFinite(total) || watched < 0 || total <= 0) return '';
        return '观看进度 ' + watched + '/' + total;
    }

    function bindBangumiCard($card, b) {
        return $card.attr({
            href: '#',
            'data-anime-id': String(b.AnimeId),
            'data-cover-url': b.Cover || '',
            'aria-haspopup': 'dialog',
            'aria-controls': 'bangumiModal',
            'aria-label': '查看 ' + b.Title + ' 的剧集详情',
            'aria-description': getCardWatchDescription(b)
        }).on('click', function (event) {
            event.preventDefault();
            showModal(String(b.AnimeId), b.Title);
        });
    }

    var sectionCoverObserver = null;

    function observeSectionCovers() {
        if (!window.IntersectionObserver) return;
        if (!sectionCoverObserver) sectionCoverObserver = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                var image = entry.target;
                var source = image.getAttribute('data-section-cover');
                if (source) image.setAttribute('src', source);
                image.removeAttribute('data-section-cover');
                sectionCoverObserver.unobserve(image);
            });
        }, { rootMargin: '80px' });
        sectionCoverObserver.disconnect();
        document.querySelectorAll('.idx-body img[data-section-cover]').forEach(function (image) {
            sectionCoverObserver.observe(image);
        });
    }

    function appendCover($frame, b, className) {
        if (window.MediaAvailability) MediaAvailability.attach($frame[0], b, bangumiDetailsApiTemplate);
        if (b.Cover) {
            $('<img>')
                .addClass(className)
                // Section cards have reserved frame geometry. Keep the Hero's
                // separate decoded-artwork gate eager; defer these scroll cards.
                .attr({ alt: b.Title, loading: 'lazy', decoding: 'async', width: 300, height: 400 })
                .attr(window.IntersectionObserver ? 'data-section-cover' : 'src', b.Cover)
                .appendTo($frame);
        } else {
            $('<div class="pc__placeholder"><i class="fas fa-play-circle"></i></div>')
                .addClass(className)
                .appendTo($frame);
        }
    }

    function getEpisodeText(b) {
        return b.Details || (b.EpisodeTotal > 0 ? '共' + b.EpisodeTotal + '话' : '查看详情');
    }

    function getWatchProgress(b) {
        var watched = Number(b.EpisodeWatched || 0);
        var total = Number(b.EpisodeTotal || 0);
        if (watched <= 0 || total <= 0) return null;
        return {
            watched: watched,
            total: total,
            percent: Math.max(0, Math.min(100, Math.round(watched / total * 100)))
        };
    }

    function appendWatchProgress($frame, progress) {
        if (!progress) return;
        var $bar = $('<div class="pc__bar" role="progressbar"></div>').attr({
            'aria-label': '观看进度',
            'aria-valuemin': '0',
            'aria-valuemax': '100',
            'aria-valuenow': String(progress.percent),
            'title': '已看 ' + progress.watched + '/' + progress.total + ' · ' + progress.percent + '%'
        });
        $('<div class="pc__bar-fill"></div>').css('width', progress.percent + '%').appendTo($bar);
        $bar.appendTo($frame);
    }

    function createMediaCase($card, variant, legacyFrameClass) {
        $card.addClass('media-case media-case--' + variant);
        var $shadow = $('<span class="media-case__shadow" aria-hidden="true"></span>');
        var $surface = $('<div class="media-case__surface"></div>');
        var $frame = $('<div class="media-case__frame"></div>').addClass(legacyFrameClass || '');
        $('<span class="media-case__edge" aria-hidden="true"></span>').appendTo($surface);
        $('<span class="media-case__sheen" aria-hidden="true"></span>').appendTo($frame);
        $frame.appendTo($surface);
        $card.append($shadow, $surface);
        return { frame: $frame, surface: $surface };
    }

    function getCardEpisodeTitle(b) {
        var value = String((b && (b.LastEpisodeTitle || b.EpisodeTitle)) || '').trim();
        if (!value || value === String((b && b.Title) || '').trim()) return '';
        return value;
    }

    /* ── 继续观看：完整竖版海报进度卡 ── */
    function makeContinueCard(b, index) {
        var progress = getWatchProgress(b);
        var pct = progress ? progress.percent : 0;
        var $card = bindBangumiCard($('<a class="pc pc--continue"></a>'), b)
            .css('--card-index', String(index || 0));
        if (!useWeb3Desktop()) {
            var $stableFrame = $('<div class="pc__frame"></div>');
            appendCover($stableFrame, b, 'pc__img');
            var stableEpisodeText = '第' + b.EpisodeWatched + '话 · ' + pct + '%';
            var $stableOverlay = $('<div class="pc__overlay"></div>');
            $('<div class="pc__ep"></div>').text(stableEpisodeText).appendTo($stableOverlay);
            $stableOverlay.appendTo($stableFrame);
            $('<span class="pc__play"><i class="fas fa-play"></i></span>').appendTo($stableFrame);
            appendWatchProgress($stableFrame, progress);
            $card.append($stableFrame);
            $card.append($('<div class="pc__title"></div>').text(b.Title));
            return $card;
        }
        var mediaCase = createMediaCase($card, 'continue', 'pc__frame');
        var $frame = mediaCase.frame;
        appendCover($frame, b, 'pc__img media-case__cover');
        var epText = '第' + b.EpisodeWatched + '话 · ' + pct + '%';
        var $ov = $('<div class="pc__overlay"></div>');
        $('<div class="pc__ep"></div>').text(epText).appendTo($ov);
        $ov.appendTo($frame);
        $('<span class="pc__play"><i class="fas fa-play"></i></span>').appendTo($frame);
        appendWatchProgress($frame, progress);
        var $info = $('<div class="media-case__info pc__info"></div>');
        $('<div class="media-case__kicker"></div>').text('已看 ' + (b.EpisodeWatched || 0) + (b.EpisodeTotal ? ' / '+b.EpisodeTotal : '') + ' 话').appendTo($info);
        $('<div class="pc__title media-case__title"></div>').text(b.Title).appendTo($info);
        var episodeTitle = getCardEpisodeTitle(b);
        $('<div class="media-case__meta pc__episode-title"></div>')
            .text(episodeTitle || ('进度 · 第' + String(Math.max(1, Number(b.EpisodeWatched || 0))) + '话'))
            .appendTo($info);
        $info.appendTo(mediaCase.surface);
        return $card;
    }

    function makeContinueSlot(b,index){
        var $card=makeContinueCard(b,index);
        if(!useWeb3Desktop())return $card;
        var sleeve=$('<div class="ed-resume"></div>').append($card);
        var direct=$('<button class="ed-direct" type="button"><i class="fas fa-play" aria-hidden="true"></i><span>继续播放</span></button>')
            .attr('aria-label','继续播放 '+b.Title).attr('title','继续播放 '+b.Title).appendTo(sleeve);
        direct.on('click',function(){
            if(direct.attr('aria-busy')==='true')return;
            direct.attr('aria-busy','true');
            var ticket=window.EditionHome?.ticket();
            window.EditionNav?.save();
            prepareBangumiLatest(String(b.AnimeId),b.Title).then(async function(intent){
                if(ticket!=null && !window.EditionHome?.valid(ticket))return;
                if(intent.transition && window.DdpRouteMorph && !window.matchMedia('(prefers-reduced-motion: reduce)').matches){
                    var exit=await DdpRouteMorph.exit({originElement:direct[0],sourceKind:'surface',
                        artworkUrl:b.Cover || '',backdropUrl:b.Cover || '',title:b.Title,destination:intent.destination});
                    if(exit?.cancelled || (ticket!=null&&!window.EditionHome?.valid(ticket))) return;
                }
                intent.commit();
            }).catch(function(){DandanApp.toast('暂时无法播放，请打开选集查看。','warning');})
                .finally(function(){direct.removeAttr('aria-busy');});
        });
        return sleeve;
    }

    function getTimelineDateParts(date) {
        return MediaCalendar.parts(date);
    }

    function getTimelineDayStamp(date) {
        return MediaCalendar.dayStamp(date);
    }

    function getUpdateDateCandidate(b, now) {
        return MediaCalendar.airingAt(b, now);
    }

    function formatTimelineDateLabel(b, index, now) {
        var date = getUpdateDateCandidate(b, now);
        if (!date) return '日期未注明';
        var diffDays = MediaCalendar.relativeDay(date, now);
        if (diffDays < 0) return '日期未注明';
        if (diffDays === 0) return '今天';
        if (diffDays === 1) return '昨天';
        if (diffDays > 1 && diffDays < 7) return diffDays + '天前';
        var parts = getTimelineDateParts(date);
        return parts.month + '/' + parts.day;
    }

    /* ── 最近更新：横向时间线 ── */
    function makeUpdateCard(b, index, now) {
        var progress = getWatchProgress(b);
        var pct = progress ? progress.percent : 0;
        var watched = Number(b.EpisodeWatched || 0);
        var total = Number(b.EpisodeTotal || 0);
        var isTrackable = total > 0;
        var isInProgress = isTrackable && watched > 0 && watched < total;
        var isUnwatched = isTrackable && watched <= 0;
        var isComplete = isTrackable && watched >= total;
        var $card = bindBangumiCard($('<a class="timeline-card pc pc--update"></a>'), b)
            .css('--card-index', String(index || 0));
        if (isInProgress) {
            $card
                .attr('data-watch-progress', String(pct))
                .addClass('timeline-card--in-progress');
        } else if (isUnwatched) {
            $card
                .addClass('timeline-card--unwatched');
        } else if (isComplete) {
            $card
                .addClass('timeline-card--complete');
        }
        if (!useWeb3Desktop()) {
            appendCover($card, b, 'timeline-card__cover');
            var $stableBody = $('<div class="timeline-card__body"></div>');
            $('<div class="timeline-card__time"></div>').text(formatTimelineDateLabel(b, index || 0, now)).appendTo($stableBody);
            $('<div class="timeline-card__title"></div>').text(b.Title).appendTo($stableBody);
            $('<div class="timeline-card__meta"></div>').text(getEpisodeText(b)).appendTo($stableBody);
            var $stableBar = $('<div class="timeline-card__bar"></div>');
            $('<span></span>').css('width', (progress ? pct : 0) + '%').appendTo($stableBar);
            $stableBar.appendTo($stableBody);
            $stableBody.appendTo($card);
            return $card;
        }
        var mediaCase = createMediaCase($card, 'update', 'timeline-card__frame');
        var $frame = mediaCase.frame;
        appendCover($frame, b, 'timeline-card__cover media-case__cover');
        var $body = $('<div class="timeline-card__body media-case__info"></div>');
        $('<div class="timeline-card__time"></div>').text(formatTimelineDateLabel(b, index || 0, now)).appendTo($body);
        $('<div class="timeline-card__title media-case__title"></div>').text(b.Title).appendTo($body);
        $('<div class="timeline-card__meta media-case__meta"></div>').text(getCardEpisodeTitle(b) || getEpisodeText(b)).appendTo($body);
        var $bar = $('<div class="timeline-card__bar"></div>');
        $('<span></span>').css('width', (progress ? pct : 0) + '%').appendTo($bar);
        $bar.appendTo($body);
        $body.appendTo(mediaCase.surface);
        return $card;
    }

    /* ── 最近关注：收藏海报墙 ── */
    function makeFollowCard(b, index) {
        var $card = bindBangumiCard($('<a class="follow-card pc pc--follow"></a>'), b)
            .css('--card-index', String(index || 0));
        if (!useWeb3Desktop()) {
            appendCover($card, b, 'follow-card__cover');
            var $stableBody = $('<div class="follow-card__body"></div>');
            $('<div class="follow-card__title"></div>').text(b.Title).appendTo($stableBody);
            $('<div class="follow-card__meta"></div>').text(getEpisodeText(b)).appendTo($stableBody);
            $stableBody.appendTo($card);
            $('<i class="fas fa-chevron-right follow-card__arrow" aria-hidden="true"></i>').appendTo($card);
            return $card;
        }
        var mediaCase = createMediaCase($card, 'follow', 'follow-card__frame');
        appendCover(mediaCase.frame, b, 'follow-card__cover media-case__cover');
        var $body = $('<div class="follow-card__body media-case__info"></div>');
        $('<div class="follow-card__title media-case__title"></div>').text(b.Title).appendTo($body);
        $('<div class="follow-card__meta media-case__meta"></div>').text(getCardEpisodeTitle(b) || getEpisodeText(b)).appendTo($body);
        $body.appendTo(mediaCase.surface);
        $('<i class="fas fa-chevron-right follow-card__arrow" aria-hidden="true"></i>').appendTo(mediaCase.surface);
        return $card;
    }

    function estimateColumns($grid, minWidth, gap) {
        var width = $grid.innerWidth() || $('.idx-body').innerWidth() || window.innerWidth;
        return Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
    }

    function getRenderedGridColumnCount($grid) {
        var el = $grid && $grid[0];
        if (!el || !window.getComputedStyle) return 0;
        var columns = window.getComputedStyle(el).gridTemplateColumns;
        if (!columns || columns === 'none') return 0;
        return columns.trim().split(/\s+/).filter(Boolean).length;
    }

    function getFollowRenderCount($grid, total, isMobile) {
        if (isMobile) return Math.min(total, 18);
        var columns = window.Web1UiVersion?.isV3Desktop() ? (window.innerWidth<=1100 ? 4 : 6) : (getRenderedGridColumnCount($grid) || estimateColumns($grid, 104, 12));
        var rows = 2;
        return Math.min(total, columns * rows);
    }

    function renderItems($grid, items, count, cardFactory, signatureKey) {
        var visibleItems = items.slice(0, count);
        var signature = visibleItems.map(function (item) {
            return [
                item.AnimeId,
                item.Cover || '',
                item.Title || '',
                item.EpisodeWatched || 0,
                item.EpisodeTotal || 0,
                item.VideoFileCount == null ? '?' : item.VideoFileCount,
                item.LastEpisodeTitle || item.EpisodeTitle || '',
                item.Details || ''
            ].join(':');
        }).join('|');
        if (signatureKey && renderedSectionSignatures[signatureKey] === signature) return;
        if (signatureKey) renderedSectionSignatures[signatureKey] = signature;
        $grid.empty();
        visibleItems.forEach(function (item, index) {
            $grid.append(cardFactory(item, index));
        });
    }

    function getScheduleGroupMeta(item, index, now) {
        var current = MediaCalendar.parse(now === undefined ? new Date() : now);
        var date = getUpdateDateCandidate(item, current);
        if (!date && MediaCalendar.nextAiringAt(item, current)) return null;
        if (date) {
            if (current && date.getTime() > current.getTime()) return null;
            var diffDays = MediaCalendar.relativeDay(date, current);
            if (diffDays === null) return { key: 'undated', label: '日期未注明', type: 'undated', age: 9 };
            if (diffDays < 0) return null;
            if (diffDays === 0) return { key: 'day-0', label: '今天', type: 'recent', age: 0 };
            if (diffDays === 1) return { key: 'day-1', label: '昨天', type: 'recent', age: 1 };
            if (diffDays < 7) return { key: 'day-' + diffDays, label: formatTimelineWeekday(date), type: 'recent', age: diffDays };
            return { key: 'archive', label: '更早', type: 'archive', age: 7 };
        }
        return { key: 'undated', label: '日期未注明', type: 'undated', age: 9 };
    }

    function getScheduleGroupLabel(item, index, now) {
        var meta = getScheduleGroupMeta(item, index, now);
        return meta ? meta.label : '';
    }

    function formatTimelineWeekday(date) {
        var parts = getTimelineDateParts(date);
        var day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
        return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][day];
    }

    function buildUpdateTimelineColumns(groups) {
        return groups.map(function (group) {
            var count = group.items.length;
            var weight = count === 0 ? 0.55 : (count === 1 ? 1 : (count === 2 ? 1.18 : 1.5));
            return 'minmax(0, ' + weight.toFixed(2) + 'fr)';
        }).join(' ');
    }

    function getUpdateTimelineSlot(group, groupIndex) {
        if (group.type === 'archive' || group.type === 'undated') return 92;
        var slots = [7, 19, 31, 43, 56, 69, 80];
        var age = typeof group.age === 'number' ? group.age : groupIndex;
        return slots[Math.max(0, Math.min(slots.length - 1, age))];
    }

    function getUpdateTimelineLane(group, groupIndex) {
        if (group.type === 'archive' || group.type === 'undated') return 'split';
        var age = typeof group.age === 'number' ? group.age : groupIndex;
        return age % 2 === 0 ? 'upper' : 'lower';
    }

    var updateRevealObserver = null;
    var updateRevealTimer = 0;
    function armUpdateReveal($grid) {
        var section = $grid.closest('.idx-section--updates')[0];
        if (!section) return;
        section.classList.remove('is-update-revealed');
        section.classList.add('is-update-armed');
        window.clearTimeout(updateRevealTimer);

        if (updateRevealObserver) {
            updateRevealObserver.disconnect();
            updateRevealObserver = null;
        }

        var reveal = function () {
            window.clearTimeout(updateRevealTimer);
            section.classList.add('is-update-revealed');
        };

        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
            reveal();
            return;
        }

        updateRevealObserver = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                if (entry.intersectionRatio < 0.28) return;
                window.clearTimeout(updateRevealTimer);
                updateRevealTimer = window.setTimeout(reveal, 22);
                if (updateRevealObserver) {
                    updateRevealObserver.disconnect();
                    updateRevealObserver = null;
                }
            });
        }, { threshold: [0.28, 0.5, 0.68, 0.82], rootMargin: '0px' });
        updateRevealObserver.observe(section);
    }

    function getUpdateDayPage(items, limit, previous) {
        if (!previous || !items.length) return 0;
        var firstIndex = items.findIndex(function (item) { return String(item.AnimeId) === previous.firstId; });
        var requested = firstIndex >= 0 ? Math.floor(firstIndex / limit) : previous.index;
        return Math.max(0, Math.min(Math.ceil(items.length / limit) - 1, requested || 0));
    }

    function renderUpdateSchedule($grid, items, count, options) {
        options = options || {};
        var isMobileLayout = !useWeb3Desktop();
        var renderNow = options.now || new Date();
        var visibleItems = MediaCalendar.localizeAiringList(items, renderNow);
        var todayStamp = getTimelineDayStamp(renderNow);
        var recentPageSize = window.innerWidth < 1024 ? 1 : 2;
        var signature = (isMobileLayout ? 'mobile|' : 'desktop-' + recentPageSize + '|') + todayStamp + '|' + visibleItems.map(function (item) {
            var meta = getScheduleGroupMeta(item, 0, renderNow);
            if (!meta) return '';
            return [
                item.AnimeId,
                item.Cover || '',
                item.Title || '',
                item.LastEpisodeTitle || item.EpisodeTitle || '',
                item.EpisodeWatched || 0,
                item.EpisodeTotal || 0,
                item.VideoFileCount == null ? '?' : item.VideoFileCount,
                meta.key,
                meta.label,
                item.LastUpdate || '',
                getUpdateDateCandidate(item, renderNow) ? getUpdateDateCandidate(item, renderNow).getTime() : '',
                Array.isArray(item.__airingDates) ? item.__airingDates.join(',') : 'list',
                item.__airingState || ''
            ].join(':');
        }).join('|');
        if (renderedSectionSignatures.updates === signature) return;
        renderedSectionSignatures.updates = signature;
            if(items.some(function(x){return x.__airingState==='details';})||!items.some(function(x){return x.__airingState==='pending';})){
                document.dispatchEvent(new CustomEvent('edition:calendar'));
            }
        var previousDayPages = Object.create(null);
        $grid.find('.schedule-day[data-group-key]').each(function () {
            var focusedCard = this.contains(document.activeElement) && document.activeElement.closest('.timeline-card');
            var first = focusedCard || this.querySelector('.timeline-card:not([hidden])');
            previousDayPages[this.getAttribute('data-group-key')] = {
                firstId: first ? first.getAttribute('data-anime-id') : null,
                index: Number(this.getAttribute('data-page-index')) || 0
            };
        });
        $grid.removeClass('update-timeline--notice').toggleClass('is-calendar-synced', Boolean(options.skipReveal));
        $grid.empty().removeAttr('data-page-count');

        var groupMap = {};
        visibleItems.forEach(function (item, index) {
            var meta = getScheduleGroupMeta(item, index, renderNow);
            if (!meta) return;
            if (!groupMap[meta.key]) {
                groupMap[meta.key] = { key: meta.key, label: meta.label, type: meta.type, age: meta.age, items: [] };
            }
            groupMap[meta.key].items.push(item);
        });

        function createScheduleDay(group, groupIndex, limit, options) {
            options = options || {};
            // Keep every recent card in the DOM; desktop lanes page within
            // their existing bay instead of clipping a vertically scrolling grid.
            var visibleGroupItems = group.type === 'archive' ? group.items.slice(0, limit) : group.items;
            var paged = !isMobileLayout && group.type === 'recent' && visibleGroupItems.length > limit;
            var overflowing = !paged && group.type !== 'archive' && visibleGroupItems.length > limit;
            var shouldBalanceGroup = Boolean(options.balance && visibleGroupItems.length >= 5);
            var $day = $('<section class="schedule-day"></section>')
                .attr('data-group-key', group.key)
                .attr('data-update-count', String(visibleGroupItems.length))
                .attr('data-group-type', group.type)
                .attr('data-age', String(group.age))
                .attr('data-lane', getUpdateTimelineLane(group, groupIndex))
                .attr('data-timeline-slot', String(getUpdateTimelineSlot(group, groupIndex)))
                .css('--group-index', String(groupIndex))
                .css('--timeline-slot', getUpdateTimelineSlot(group, groupIndex) + '%')
                .toggleClass('schedule-day--balanced', shouldBalanceGroup)
                .toggleClass('schedule-day--overflow', overflowing)
                .toggleClass('schedule-day--paged', paged);
            if (options.className) $day.addClass(options.className);
            if (options.label) $day.attr('aria-label', options.label);
            var $header = $('<header class="schedule-day__header"></header>');
            $('<h3 class="schedule-day__label"></h3>').text(group.label).attr('data-date', (function(){
                if(group.type!=='recent')return '';
                const d=new Date(renderNow);
                d.setDate(d.getDate()-group.age);
                return (d.getMonth()+1)+'.'+String(d.getDate()).padStart(2,'0');
            })()).appendTo($header);
            $('<span class="schedule-day__count"></span>')
                .text(group.items.length ? group.items.length + ' 部' + (overflowing ? ' · 可滚动' : '') : '暂无更新')
                .appendTo($header);
            $header.appendTo($day);

            if (!visibleGroupItems.length) {
                var $emptyItems = $('<div class="schedule-day__items schedule-day__items--empty"></div>')
                    .attr('aria-hidden', 'true')
                    .appendTo($day);
                $day.addClass('schedule-day--empty');
                if (group.type !== 'recent') {
                    $emptyItems.removeAttr('aria-hidden');
                    $('<p class="schedule-day__empty"></p>')
                        .text(options.emptyText || '暂无内容').appendTo($emptyItems);
                }
            } else if (shouldBalanceGroup) {
                var splitIndex = Math.ceil(visibleGroupItems.length / 2);
                var $topItems = $('<div class="schedule-day__items schedule-day__items--top"></div>').appendTo($day);
                var $bottomItems = $('<div class="schedule-day__items schedule-day__items--bottom"></div>').appendTo($day);
                visibleGroupItems.forEach(function (item, itemIndex) {
                    var $target = itemIndex < splitIndex ? $topItems : $bottomItems;
                    $target.append(makeUpdateCard(item, itemIndex, renderNow));
                });
            } else {
                var $items = $('<div class="schedule-day__items"></div>').appendTo($day);
                visibleGroupItems.forEach(function (item, itemIndex) {
                    $items.append(makeUpdateCard(item, itemIndex, renderNow));
                });
            }
            if (paged) {
                var pageIndex = 0;
                var pageCount = Math.ceil(visibleGroupItems.length / limit);
                var $pageItems = $day.children('.schedule-day__items');
                var $cards = $pageItems.children('.timeline-card');
                var itemsId = 'update-day-' + group.key;
                $pageItems.attr('id', itemsId).attr('tabindex', '0')
                    .attr('role', 'group').attr('aria-label', group.label + '的作品，左右方向键翻页');
                var $pager = $('<nav class="schedule-day__pager"></nav>')
                    .attr('aria-label', group.label + '作品翻页').appendTo($day);
                var $previous = $('<button type="button" class="schedule-day__page-button">‹</button>')
                    .attr('data-day-page-action', 'previous')
                    .attr('aria-label', group.label + '上一组作品').attr('aria-controls', itemsId).appendTo($pager);
                var $status = $('<span class="schedule-day__page-status" aria-live="polite" aria-atomic="true"></span>').appendTo($pager);
                var $next = $('<button type="button" class="schedule-day__page-button">›</button>')
                    .attr('data-day-page-action', 'next')
                    .attr('aria-label', group.label + '下一组作品').attr('aria-controls', itemsId).appendTo($pager);
                function showPage(nextPage) {
                    pageIndex = Math.max(0, Math.min(pageCount - 1, nextPage));
                    var first = pageIndex * limit;
                    var last = Math.min(first + limit, $cards.length);
                    $cards.each(function (index) { this.hidden = index < first || index >= last; });
                    $day.attr('data-visible-count', String(last - first));
                    $day.attr('data-page-index', String(pageIndex));
                    $previous.prop('disabled', pageIndex === 0);
                    $next.prop('disabled', pageIndex === pageCount - 1);
                    $status.text((first + 1 === last ? last : (first + 1) + '–' + last) + ' / ' + $cards.length)
                        .attr('aria-label', '第 ' + (first + 1) + ' 至 ' + last + ' 部，共 ' + $cards.length + ' 部');
                }
                $day[0].__revealScheduleCard = function (card) {
                    var index = $cards.index(card);
                    if (index >= 0) showPage(Math.floor(index / limit));
                };
                $previous.on('click', function () { showPage(pageIndex - 1); });
                $next.on('click', function () { showPage(pageIndex + 1); });
                $pageItems.on('keydown', function (event) {
                    if (event.target !== this || event.altKey || event.ctrlKey || event.metaKey) return;
                    var key = event.key;
                    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
                    event.preventDefault();
                    event.stopPropagation();
                    showPage(key === 'Home' ? 0 : (key === 'End' ? pageCount - 1 : pageIndex + (key === 'ArrowRight' ? 1 : -1)));
                });
                showPage(getUpdateDayPage(visibleGroupItems, limit, previousDayPages[group.key]));
            }
            if (overflowing) {
                $day.find('.schedule-day__items').attr('tabindex', '0')
                    .attr('role', 'region').attr('aria-label', group.label + '的全部 ' + group.items.length + ' 部作品，可滚动查看');
            }
            if (group.type === 'archive' && group.items.length > visibleGroupItems.length) {
                $('<a class="schedule-day__all" href="bangumi.html?nav=lastupdate"></a>')
                    .text('查看全部 ' + group.items.length + ' 部').appendTo($header);
            }
            return $day;
        }

        var recentGroups = [];
        for (var age = 0; age < 7; age++) {
            var key = 'day-' + age;
            var dayDate = new Date(todayStamp - age * 86400000);
            recentGroups.push({
                key: key,
                label: age === 0 ? '今天' : (age === 1 ? '昨天' : ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][dayDate.getUTCDay()]),
                type: 'recent',
                age: age,
                items: groupMap[key] ? groupMap[key].items : []
            });
        }

        var archiveGroup = groupMap.archive || {
            key: 'archive',
            label: '更早',
            type: 'archive',
            age: 7,
            items: []
        };

        if (isMobileLayout) {
            $grid.css('grid-template-columns', window.innerWidth > 768 ? buildUpdateTimelineColumns(recentGroups) : '');
            var mobileGroups = recentGroups.slice();
            var stableRecentLimit = window.innerWidth > 768 && window.innerWidth < 1650 ? 2 : 4;
            mobileGroups.forEach(function (group, groupIndex) {
                createScheduleDay(group, groupIndex, stableRecentLimit, {
                    label: group.label + '，' + group.items.length + ' 部作品'
                }).appendTo($grid);
            });
            if (!options.skipReveal) armUpdateReveal($grid);
            return;
        }

        var recentLimit = recentPageSize;
        $grid.attr('data-page-count', String(2 + (groupMap.undated ? 1 : 0)))
            .css('grid-template-columns', '');
        var $weekPage = $('<div class="update-timeline__page update-timeline__page--week"></div>')
            .attr('data-timeline-page', 'week')
            .attr('data-page-label', '最近七天 · ' + recentGroups.reduce(function (total, group) { return total + group.items.length; }, 0))
            .attr('aria-label', '最近七天更新');
        var $weekGrid = $('<div class="update-week-grid"></div>')
            .css('grid-template-columns', buildUpdateTimelineColumns(recentGroups))
            .appendTo($weekPage);
        recentGroups.forEach(function (group, groupIndex) {
            createScheduleDay(group, groupIndex, recentLimit, {
                className: 'schedule-day--recent',
                label: group.label + '，' + group.items.length + ' 部作品'
            }).appendTo($weekGrid);
        });
        $weekPage.appendTo($grid);

        var $archivePage = $('<div class="update-timeline__page update-timeline__page--archive"></div>')
            .attr('data-timeline-page', 'archive')
            .attr('data-page-label', '更早 · ' + archiveGroup.items.length)
            .attr('aria-label', '更早更新');
        createScheduleDay(archiveGroup, 7, 8, {
            className: 'schedule-day--archive',
            label: '更早，' + archiveGroup.items.length + ' 部作品',
            emptyText: '暂无更早更新'
        }).appendTo($archivePage);
        $archivePage.appendTo($grid);

        if (groupMap.undated) {
            var $undatedPage = $('<div class="update-timeline__page update-timeline__page--archive"></div>')
                .attr('data-timeline-page', 'undated')
                .attr('data-page-label', '日期未注明 · ' + groupMap.undated.items.length)
                .attr('aria-label', '日期未注明');
            createScheduleDay(groupMap.undated, 8, 8, {
                className: 'schedule-day--archive',
                label: '日期未注明，' + groupMap.undated.items.length + ' 部作品'
            }).appendTo($undatedPage);
            $undatedPage.appendTo($grid);
        }
        if (!options.skipReveal) armUpdateReveal($grid);
    }

    // Slow library and artwork replies can resolve in any order. Until
        // the calendar is used it always starts on the first page.
        var weekGrid=document.getElementById('luGrid');
        function rememberTravel(){if(weekGrid)weekGrid.__edTravel=true;}
        ['scroll','wheel','pointerdown','keydown','focusin'].forEach(function(type){
            weekGrid?.addEventListener(type,rememberTravel,{once:true,passive:true});
        });
        function unvisited(rail){
            return rail && rail===weekGrid && !rail.__edTravel &&
                !history.state?.homeShelves?.weekPage && !rail.contains(document.activeElement) && useWeb3Desktop();
        }

        function setupRailIndicator(rail) {
        if (!rail) return;
        var $rail = $(rail);
        var id = $rail.attr('id') || ('rail' + Math.random().toString(36).slice(2));
        $rail.attr('id', id);
        var $updatePages = id === 'luGrid' ? $rail.children('[data-timeline-page]') : $();
        var hasNamedPages = $updatePages.length > 0;
        if (id === 'luGrid') $rail.attr('tabindex', '0').attr('aria-label', '最近更新时间线');

        var fixed = useWeb3Desktop() && (id==='luGrid'||id==='cwGrid'||id==='lfGrid');
            var maxScroll = fixed ? 0 : Math.max(0, rail.scrollWidth - rail.clientWidth);
        var explicitPageCount = Number($rail.attr('data-page-count') || 0);
        var pageCount = explicitPageCount > 0
            ? explicitPageCount
            : (maxScroll > 24 ? Math.min(12, Math.ceil(rail.scrollWidth / Math.max(1, rail.clientWidth))) : 1);
        var $dots = $rail.next('.rail-dots');
        if (!$dots.length) {
            $dots = $('<div class="rail-dots"></div>').insertAfter($rail);
        }
        $dots.toggleClass('rail-dots--labeled', hasNamedPages);
        if (hasNamedPages) $dots.removeAttr('aria-hidden').attr('role', 'navigation').attr('aria-label', '最近更新分区');
        else $dots.attr('aria-hidden', 'true').removeAttr('role aria-label');

        if (pageCount <= 1) {
            $dots.empty().hide();
            $rail.off('scroll.railDots');
            return;
        }

        if (fixed) $dots[0].style.display = '';
            else $dots.show();
        if ($dots.children().length !== pageCount) {
            $dots.empty();
            for (var i = 0; i < pageCount; i++) {
                var $dot = $('<button class="rail-dots__dot" type="button"></button>')
                    .attr('aria-label', '滚动到第 ' + (i + 1) + ' 页')
                    .data('page', i);
                if (hasNamedPages) $dot.attr('aria-controls', id);
                else $dot.attr('tabindex', '-1');
                $dot.appendTo($dots);
            }
        }
        if (hasNamedPages) {
            $updatePages.each(function (index) {
                var label = $(this).attr('data-page-label') || $(this).attr('aria-label') || ('第 ' + (index + 1) + ' 页');
                $dots.children().eq(index).text(label).attr('aria-label', '查看' + label);
            });
        }

        function updateActiveDot() {
            var firstOnly = hasNamedPages && unvisited(rail);
                var currentMaxScroll = firstOnly ? 1 : Math.max(1, hasNamedPages ? rail.clientWidth * (pageCount - 1) : rail.scrollWidth - rail.clientWidth);
            var active = firstOnly ? 0 : Math.max(0, Math.min(pageCount - 1, Math.round(rail.scrollLeft / currentMaxScroll * (pageCount - 1))));
            if ($dots.children().eq(active).attr('aria-current') === 'page') return;
                $dots.children().removeClass('is-active').removeAttr('aria-current').eq(active)
                .addClass('is-active').attr('aria-current', 'page');
        }

        $dots.off('click.railDots').on('click.railDots', '.rail-dots__dot', function () {
            var page = Number($(this).data('page') || 0);
                if (hasNamedPages) rememberTravel();
                if (hasNamedPages && window.EditionWeek?.show(rail, page)) {
                    updateActiveDot();
                    return;
                }
            var currentMaxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth);
            var left = pageCount <= 1 ? 0 : currentMaxScroll * page / (pageCount - 1);
            rail.scrollTo({ left: left, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        });

        var frameRequested = false;
        $rail.off('scroll.railDots').on('scroll.railDots', function () {
            if (frameRequested) return;
            frameRequested = true;
            window.requestAnimationFrame(function () {
                frameRequested = false;
                updateActiveDot();
            });
        });
        updateActiveDot();
    }

    function setupRailIndicators() {
        $('.continue-row, .update-timeline, .poster-row, .follow-grid').each(function () {
            setupRailIndicator(this);
        });
    }

    function renderLatestFollows(isMobile) {
        if (!sectionData.latestFollows.length) return;
        var $grid = $('#lfGrid');
        $('#lfSection').css('display', 'flex');
        $('#lfCount').text(sectionData.latestFollows.length);
        renderItems($grid, sectionData.latestFollows, getFollowRenderCount($grid, sectionData.latestFollows.length, isMobile), makeFollowCard, 'follows');
    }

    function renderUpdateNotice(type) {
        var messages = {
            loading: ['正在读取播出日程', '作品列表返回后会显示最近七天的播出安排。'],
            empty: ['暂无可显示的番剧', '媒体库返回的最近更新列表为空。'],
            error: ['暂时无法读取播出日程', '作品列表加载失败，请重试。']
        };
        var message = messages[type] || messages.error;
        $('#luSection').css('display', 'flex').removeClass('is-update-armed is-update-revealed');
        $('#luCount').text(sectionData.latestUpdates.length).toggle(type === 'empty');
        $('#luSummaryText').text(type === 'loading' ? '正在读取播出日程' :
            (type === 'error' ? '播出日程暂时无法读取' : '部作品按最近一集播出日编排'));
        $('#luArchiveLink').hide();
        var $notice = $('<div class="update-timeline__notice"></div>')
            .attr('role', type === 'error' ? 'alert' : 'status');
        $('<strong></strong>').text(message[0]).appendTo($notice);
        $('<p></p>').text(message[1]).appendTo($notice);
        if (type === 'error') {
            $('<button type="button" class="update-timeline__retry">重新读取</button>')
                .on('click', loadHomeData).appendTo($notice);
        }
        if (type !== 'loading') {
            $('<a href="bangumi.html?nav=lastupdate">打开媒体库列表</a>').appendTo($notice);
        }
        $('#luGrid').empty().addClass('update-timeline--notice').removeAttr('data-page-count').css('grid-template-columns', '').append($notice);
        $('#luSection > .rail-dots').empty().hide();
        delete renderedSectionSignatures.updates;
    }

    function renderUpdateSummary(now) {
        now = now || new Date();
        var visibleCount = 0;
        var weekCount = sectionData.latestUpdates.reduce(function (total, item) {
            var meta = getScheduleGroupMeta(item, 0, now);
            if (!meta) return total;
            visibleCount += 1;
            return total + (meta.type === 'recent' ? 1 : 0);
        }, 0);
        var outsideCount = visibleCount - weekCount;
        $('#luCount').text(weekCount)[0].style.display='';
        $('#luSummaryText').text('部作品按最近一集播出日编排 · 全库 ' + sectionData.latestUpdates.length + ' 部');
        $('#luArchiveLink').text('更多作品 · ' + outsideCount + ' 部')
            .attr('title', '打开媒体库查看其它作品')
            [0].style.display=outsideCount > 0 ? '' : 'none';
    }

    function renderDynamicSections(options) {
        options = options || {};
        var isMobile = window.matchMedia('(max-width: 768px)').matches;
        if (lastSectionMobile !== null && lastSectionMobile !== isMobile) {
            delete renderedSectionSignatures.continue;
            delete renderedSectionSignatures.updates;
            delete renderedSectionSignatures.follows;
        }
        lastSectionMobile = isMobile;

        if (sectionData.continueWatching.length) {
            $('#cwSection').css('display', 'flex');
            $('#cwCount').text(sectionData.continueWatching.length);
            renderItems($('#cwGrid'), sectionData.continueWatching, 12, makeContinueSlot, 'continue');
        }

        if (updateDatesReady && sectionData.latestUpdates.length) {
            var renderNow = new Date();
            $('#luSection').css('display', 'flex');
            renderUpdateSummary(renderNow);
            renderUpdateSchedule($('#luGrid'), sectionData.latestUpdates, isMobile ? 18 : sectionData.latestUpdates.length, { now: renderNow });
        }

        renderLatestFollows(isMobile);
        observeSectionCovers();

        window.requestAnimationFrame(function () {
            if (window.MediaAvailability) MediaAvailability.prune();
            setupRailIndicators();
            if (!options.skipHeroSync) syncCurrentHero3();
        });
    }

    function scheduleUpdateCalendarDay() {
        window.clearTimeout(updateCalendarTimer);
        var delay = MediaCalendar.msUntilNextAiringChange(sectionData.latestUpdates, new Date());
        if (delay === null) return;
        updateCalendarTimer = window.setTimeout(syncUpdateCalendarDay, delay + 20);
    }

    function syncUpdateCalendarDay() {
        var renderNow = new Date();
        updateDayStamp = MediaCalendar.dayStamp(renderNow);
        if (updateDatesReady && sectionData.latestUpdates.length) {
            renderUpdateSummary(renderNow);
            var rail = document.getElementById('luGrid');
            var pages = rail ? rail.querySelectorAll('[data-timeline-page]') : [];
            var originalPage = unvisited(rail);
                var oldPage = pages.length && !originalPage
                ? pages[Math.min(pages.length - 1, Math.round(rail.scrollLeft / Math.max(1, rail.clientWidth)))].getAttribute('data-timeline-page')
                : null;
            var focused = rail && rail.contains(document.activeElement) ? document.activeElement : null;
            var focusedCard = focused && focused.closest('[data-anime-id]');
            var focusedId = focusedCard ? focusedCard.getAttribute('data-anime-id') : null;
            var focusedDay = focused && focused.closest('.schedule-day');
            var focusKind = focused && focused.matches('.schedule-day__items') ? '.schedule-day__items[tabindex]' :
                (focused && focused.matches('.schedule-day__all') ? '.schedule-day__all' :
                    (focused && focused.hasAttribute('data-day-page-action') ?
                        '[data-day-page-action="' + focused.getAttribute('data-day-page-action') + '"]' : null));
            var oldSignature = renderedSectionSignatures.updates;
            renderUpdateSchedule($('#luGrid'), sectionData.latestUpdates, sectionData.latestUpdates.length, { skipReveal: true, now: renderNow });
            observeSectionCovers();
            if (rail && oldSignature !== renderedSectionSignatures.updates) {
                var nextPages = Array.from(rail.querySelectorAll('[data-timeline-page]'));
                var nextFocus = focusedId ? Array.from(rail.querySelectorAll('[data-anime-id]')).find(function (card) {
                    return card.getAttribute('data-anime-id') === focusedId;
                }) : null;
                if (!nextFocus && focusedDay && focusKind) {
                    var nextDay = Array.from(rail.querySelectorAll('.schedule-day')).find(function (day) {
                        return day.getAttribute('data-group-type') === focusedDay.getAttribute('data-group-type') &&
                            day.getAttribute('data-age') === focusedDay.getAttribute('data-age');
                    });
                    if (nextDay) nextFocus = nextDay.querySelector(focusKind);
                }
                if (nextFocus && nextFocus.classList.contains('timeline-card') && nextFocus.hidden) {
                    var cardDay = nextFocus.closest('.schedule-day');
                    if (cardDay && cardDay.__revealScheduleCard) cardDay.__revealScheduleCard(nextFocus);
                }
                if (nextFocus && nextFocus.disabled) nextFocus = nextFocus.closest('.schedule-day').querySelector('.schedule-day__items[tabindex]');
                var focusPage = nextFocus && nextFocus.closest('[data-timeline-page]');
                var nextPageKey = focusPage ? focusPage.getAttribute('data-timeline-page') : oldPage;
                var nextIndex = nextPages.findIndex(function (page) { return page.getAttribute('data-timeline-page') === nextPageKey; });
                if (!originalPage || nextIndex>0) rail.scrollLeft = Math.max(0, nextIndex) * rail.clientWidth;
                if (focused && !focused.isConnected) {
                    if (!nextFocus) nextFocus = (nextPages[Math.max(0, nextIndex)] || rail).querySelector('a, [tabindex]');
                    if (nextFocus && nextFocus.focus) nextFocus.focus({ preventScroll: true });
                }
                window.requestAnimationFrame(function () {
                    if (window.MediaAvailability) MediaAvailability.prune();
                    setupRailIndicator(rail);
                });
            }
        }
        scheduleUpdateCalendarDay();
    }

    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) syncUpdateCalendarDay();
    });
    window.addEventListener('focus', syncUpdateCalendarDay);
    scheduleUpdateCalendarDay();

    $(window).on('resize', function () {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(function () {
            renderDynamicSections({ skipHeroSync: true });
        }, 140);
    });

    function getHeroBadgeText(b) {
        if (!b || typeof b !== 'object') return '';

        var candidates = [
            b.StatusText,
            b.BangumiStatusText,
            b.AnimeStatusText,
            b.SeriesStatusText,
            b.PublishStatusText,
            b.CompletionStatusText,
            b.AirStatusText
        ];

        for (var i = 0; i < candidates.length; i++) {
            var value = candidates[i];
            if (typeof value === 'string') {
                value = value.trim();
                if (value) return value;
            }
        }

        return '';
    }

    function normalizeAnimeTitle(value) {
        return String(value || '')
            .normalize('NFKC')
            .toLowerCase()
            .replace(/[\s『』「」【】《》·・:：,，.!！?？'"“”‘’\-]/g, '');
    }

    function getTitleMarker(value) {
        var text = String(value || '').normalize('NFKC');
        var match = text.match(/第\s*(\d+)\s*(?:部分|クール)|(?:part|cour|season)\s*(\d+)/i);
        return match ? Number(match[1] || match[2]) : null;
    }

    function getBangumiAliases(subject) {
        var aliases = [subject.name, subject.name_cn];
        (subject.infobox || []).forEach(function (entry) {
            if (!/别名|中文名|英文名/.test(entry.key || '')) return;
            if (typeof entry.value === 'string') aliases.push(entry.value);
            if (Array.isArray(entry.value)) {
                entry.value.forEach(function (value) {
                    if (value && value.v) aliases.push(value.v);
                });
            }
        });
        return aliases.filter(function (value, index, values) {
            return value && values.indexOf(value) === index;
        });
    }

    function buildAniListSearchTerms(subject) {
        var aliases = getBangumiAliases(subject);
        var latin = aliases.filter(function (value) { return /[A-Za-z]/.test(value); });
        var native = aliases.filter(function (value) { return !/[A-Za-z]/.test(value); });
        var prefixes = latin.map(function (value) {
            return value.replace(/[.:!?]$/g, '').split(/\s+/).slice(0, 6).join(' ');
        }).filter(function (value) {
            return value.split(/\s+/).length >= 4;
        });

        return latin.concat(prefixes, [subject.name], native)
            .map(function (value) { return String(value || '').replace(/第\d+クール/g, '').trim(); })
            .filter(function (value, index, values) { return value && values.indexOf(value) === index; })
            .slice(0, 4);
    }

    function fetchJsonWithTimeout(url, options, timeout, controller) {
        controller = controller || new AbortController();
        var timer = window.setTimeout(function () { controller.abort(); }, timeout || 6500);
        var requestOptions = $.extend({}, options || {}, { signal: controller.signal });
        return fetch(url, requestOptions).then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
        }).finally(function () {
            window.clearTimeout(timer);
        });
    }

    function resolveBangumiSubject(title) {
        var cacheKey = normalizeAnimeTitle(title);
        if (bangumiSubjectPromises[cacheKey]) return bangumiSubjectPromises[cacheKey];
        var request = fetchJsonWithTimeout('https://api.bgm.tv/v0/search/subjects?limit=5&offset=0', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ keyword: title, filter: { type: [2] } })
        }).then(function (payload) {
            var candidates = payload.data || [];
            var normalizedTitle = normalizeAnimeTitle(title);
            var match = candidates.find(function (candidate) {
                return normalizeAnimeTitle(candidate.name_cn) === normalizedTitle;
            }) || candidates.find(function (candidate) {
                return normalizeAnimeTitle(candidate.name) === normalizedTitle;
            }) || candidates[0];
            if (!match) throw new Error('Bangumi subject not found');
            return fetchJsonWithTimeout('https://api.bgm.tv/v0/subjects/' + match.id, {
                headers: { 'Accept': 'application/json' }
            });
        });
        bangumiSubjectPromises[cacheKey] = request.catch(function (error) {
            delete bangumiSubjectPromises[cacheKey];
            throw error;
        });
        return bangumiSubjectPromises[cacheKey];
    }

    function normalizeHeroDescription(value) {
        if (!value) return '';
        var text = String(value)
            .replace(/<br\s*\/?\s*>/gi, ' ')
            .replace(/<[^>]*>/g, ' ')
            .replace(/&nbsp;/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (text.length <= 180) return text;
        var preview = text.slice(0, 180);
        var sentenceEnd = Math.max(
            preview.lastIndexOf('。'),
            preview.lastIndexOf('！'),
            preview.lastIndexOf('？'),
            preview.lastIndexOf('!'),
            preview.lastIndexOf('?')
        );
        return sentenceEnd >= 90 ? preview.slice(0, sentenceEnd + 1) : preview.slice(0, 176).trim() + '…';
    }

    function getLocalHeroDescription(bangumi) {
        var names = [
            'Summary', 'Description', 'Overview', 'Introduction', 'Intro',
            'Plot', 'Story', 'AnimeSummary', 'BangumiSummary'
        ];
        for (var i = 0; i < names.length; i++) {
            var text = normalizeHeroDescription(bangumi && bangumi[names[i]]);
            if (text) return text;
        }
        return '';
    }

    function getHeroDescriptionCacheKey(bangumi) {
        return HERO_DESCRIPTION_CACHE_PREFIX + String(bangumi.AnimeId || normalizeAnimeTitle(bangumi.Title));
    }

    function readHeroDescriptionCache(bangumi) {
        try {
            var value = JSON.parse(localStorage.getItem(getHeroDescriptionCacheKey(bangumi)) || 'null');
            if (!value || !value.savedAt) return null;
            var ttl = value.text ? HERO_DESCRIPTION_CACHE_OK_TTL : HERO_DESCRIPTION_CACHE_MISS_TTL;
            if (Date.now() - value.savedAt > ttl) {
                localStorage.removeItem(getHeroDescriptionCacheKey(bangumi));
                return null;
            }
            return value;
        } catch (error) {
            return null;
        }
    }

    function writeHeroDescriptionCache(bangumi, description) {
        try {
            localStorage.setItem(getHeroDescriptionCacheKey(bangumi), JSON.stringify($.extend({ savedAt: Date.now() }, description)));
        } catch (error) {
            // Storage may be disabled; the description still works for this page view.
        }
    }

    function resolveHeroDescription(bangumi) {
        var localDescription = getLocalHeroDescription(bangumi);
        if (localDescription) return Promise.resolve({ text: localDescription, source: 'dandanplay' });
        var cached = readHeroDescriptionCache(bangumi);
        if (cached) return Promise.resolve(cached);
        return resolveBangumiSubject(bangumi.Title).then(function (subject) {
            var description = {
                text: normalizeHeroDescription(subject && subject.summary),
                source: 'bangumi'
            };
            writeHeroDescriptionCache(bangumi, description);
            return description;
        }).catch(function () {
            var description = { text: '', source: '' };
            writeHeroDescriptionCache(bangumi, description);
            return description;
        });
    }

    function applyHeroDescription(description, requestId) {
        if (requestId !== heroArtworkRequestId) return;
        var text = description && description.text ? description.text : '';
        $('#heroDescription')
            .text(text)
            .attr('data-source', description && description.source ? description.source : '')
            .prop('hidden', !text);
        $('.idx-hero__content').toggleClass('has-description', !!text);
        if (window.DandanHero3 && currentHeroAnimeId && text) {
            DandanHero3.updateSynopsis(currentHeroAnimeId, text);
        }
    }

    function resolveAniListArtwork(subject, bangumi) {
        var terms = buildAniListSearchTerms(subject);
        var definitions = [];
        var fields = [];
        var variables = {};
        terms.forEach(function (term, index) {
            definitions.push('$s' + index + ': String');
            variables['s' + index] = term;
            fields.push('q' + index + ': Page(perPage: 10) { media(search: $s' + index + ', type: ANIME) { id title { romaji english native } synonyms seasonYear episodes bannerImage coverImage { extraLarge } } }');
        });
        var query = 'query (' + definitions.join(', ') + ') { ' + fields.join('\n') + ' }';

        return fetchJsonWithTimeout('https://graphql.anilist.co', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ query: query, variables: variables })
        }).then(function (payload) {
            if (payload.errors || !payload.data) throw new Error('AniList query failed');
            var candidateMap = {};
            terms.forEach(function (_, index) {
                var media = (payload.data['q' + index] || {}).media || [];
                media.forEach(function (candidate) { candidateMap[candidate.id] = candidate; });
            });

            var expectedNames = [bangumi.Title].concat(getBangumiAliases(subject)).map(normalizeAnimeTitle);
            var expectedYear = subject.date ? Number(subject.date.slice(0, 4)) : null;
            var expectedEpisodes = Number(subject.eps || bangumi.EpisodeTotal || 0) || null;
            var expectedMarker = getTitleMarker(bangumi.Title);
            if (expectedMarker === null) expectedMarker = getTitleMarker(subject.name);

            var ranked = Object.keys(candidateMap).map(function (id) {
                var candidate = candidateMap[id];
                var names = [candidate.title && candidate.title.romaji, candidate.title && candidate.title.english, candidate.title && candidate.title.native]
                    .concat(candidate.synonyms || []).filter(Boolean);
                var normalizedNames = names.map(normalizeAnimeTitle);
                var score = 0;
                if (expectedNames.some(function (name) { return normalizedNames.indexOf(name) !== -1; })) score += 70;
                else if (expectedNames.some(function (name) {
                    return normalizedNames.some(function (other) { return name.indexOf(other) !== -1 || other.indexOf(name) !== -1; });
                })) score += 35;
                if (expectedYear && candidate.seasonYear === expectedYear) score += 25;
                else if (expectedYear && Math.abs((candidate.seasonYear || 0) - expectedYear) === 1) score += 8;
                if (expectedEpisodes && candidate.episodes === expectedEpisodes) score += 20;
                var candidateMarker = null;
                names.some(function (name) {
                    candidateMarker = getTitleMarker(name);
                    return candidateMarker !== null;
                });
                if (expectedMarker !== null && candidateMarker === expectedMarker) score += 25;
                else if (expectedMarker !== null && candidateMarker !== null) score -= 35;
                else if (expectedMarker === null && candidateMarker !== null) score -= 12;
                return { score: score, candidate: candidate };
            }).sort(function (a, b) { return b.score - a.score; });

            var best = ranked[0];
            var runnerUp = ranked[1];
            if (!best || best.score < 80 || (runnerUp && best.score - runnerUp.score < 20)) {
                throw new Error('AniList match confidence too low');
            }
            return {
                anilistId: best.candidate.id,
                banner: best.candidate.bannerImage || '',
                cover: (best.candidate.coverImage || {}).extraLarge || ''
            };
        });
    }

    function rankExternalMatch(names, bangumi, subject) {
        var expected = [bangumi.Title].concat(getBangumiAliases(subject)).map(normalizeAnimeTitle).filter(Boolean);
        var normalizedNames = (names || []).map(normalizeAnimeTitle).filter(Boolean);
        var score = 0;
        if (expected.some(function (name) { return normalizedNames.indexOf(name) !== -1; })) score += 80;
        else if (expected.some(function (name) {
            return normalizedNames.some(function (other) {
                return name.length > 4 && other.length > 4 && (name.indexOf(other) !== -1 || other.indexOf(name) !== -1);
            });
        })) score += 42;
        var expectedMarker = getTitleMarker(bangumi.Title) || getTitleMarker(subject.name);
        var candidateMarker = null;
        (names || []).some(function (name) {
            candidateMarker = getTitleMarker(name);
            return candidateMarker !== null;
        });
        if (expectedMarker !== null && candidateMarker === expectedMarker) score += 24;
        if (expectedMarker !== null && candidateMarker !== null && candidateMarker !== expectedMarker) score -= 40;
        return score;
    }

    function resolveKitsuArtwork(subject, bangumi) {
        var term = (buildAniListSearchTerms(subject)[0] || subject.name || bangumi.Title).trim();
        var url = 'https://kitsu.io/api/edge/anime?filter[text]=' + encodeURIComponent(term) + '&page[limit]=8';
        return fetchJsonWithTimeout(url, { headers: { Accept: 'application/vnd.api+json' } }, 6500).then(function (payload) {
            var ranked = (payload.data || []).map(function (entry) {
                var attrs = entry.attributes || {};
                var titles = Object.keys(attrs.titles || {}).map(function (key) { return attrs.titles[key]; });
                titles.push(attrs.canonicalTitle);
                return { entry: entry, attrs: attrs, score: rankExternalMatch(titles, bangumi, subject) };
            }).sort(function (a, b) { return b.score - a.score; });
            if (!ranked[0] || ranked[0].score < 70) throw new Error('Kitsu match confidence too low');
            var attrs = ranked[0].attrs;
            return [
                attrs.coverImage && attrs.coverImage.original ? { url: attrs.coverImage.original, source: 'kitsu', sourceLabel: 'Kitsu', role: 'banner' } : null,
                attrs.posterImage && attrs.posterImage.original ? { url: attrs.posterImage.original, source: 'kitsu', sourceLabel: 'Kitsu', role: 'poster' } : null
            ].filter(Boolean);
        });
    }

    function resolveJikanArtwork(subject, bangumi, controller) {
        var term = (buildAniListSearchTerms(subject)[0] || subject.name || bangumi.Title).trim();
        var url = 'https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(term) + '&limit=8&sfw=true';
        return fetchJsonWithTimeout(url, { headers: { Accept: 'application/json' } }, 7000, controller).then(function (payload) {
            var ranked = (payload.data || []).map(function (entry) {
                var titles = (entry.titles || []).map(function (title) { return title.title; });
                titles.push(entry.title, entry.title_english, entry.title_japanese);
                return { entry: entry, score: rankExternalMatch(titles, bangumi, subject) };
            }).sort(function (a, b) { return b.score - a.score; });
            if (!ranked[0] || ranked[0].score < 70) throw new Error('Jikan match confidence too low');
            var entry = ranked[0].entry;
            var trailer = entry.trailer && entry.trailer.images;
            var images = entry.images || {};
            var poster = (images.webp || {}).large_image_url || (images.jpg || {}).large_image_url || '';
            return [
                trailer && (trailer.maximum_image_url || trailer.large_image_url) ? { url: trailer.maximum_image_url || trailer.large_image_url, source: 'jikan', sourceLabel: 'MyAnimeList', role: 'banner' } : null,
                poster ? { url: poster, source: 'jikan', sourceLabel: 'MyAnimeList', role: 'poster' } : null
            ].filter(Boolean);
        });
    }

    function getHeroArtworkCacheKey(bangumi) {
        return HERO_ART_CACHE_PREFIX + String(bangumi.AnimeId || normalizeAnimeTitle(bangumi.Title));
    }

    function readHeroArtworkCache(bangumi) {
        try {
            var value = JSON.parse(localStorage.getItem(getHeroArtworkCacheKey(bangumi)) || 'null');
            if (!value || !value.savedAt) return null;
            var ttl = value.status === 'miss'
                ? HERO_ART_CACHE_MISS_TTL
                : (value.status === 'cover-only' ? HERO_ART_CACHE_COVER_ONLY_TTL : HERO_ART_CACHE_OK_TTL);
            value.stale = value.policy !== 2 || Date.now() - value.savedAt > ttl;
            return value;
        } catch (error) {
            return null;
        }
    }

    function writeHeroArtworkCache(bangumi, artwork) {
        try {
            localStorage.setItem(getHeroArtworkCacheKey(bangumi), JSON.stringify($.extend({ savedAt: Date.now(), policy: 2 }, artwork)));
        } catch (error) {
            // Storage may be disabled; artwork still works for the current page view.
        }
    }

    function getHeroCoverUpgradeCandidates(coverUrl) {
        if (!coverUrl || typeof coverUrl !== 'string') return [];
        var seen = {};
        var result = [];

        function add(url, source, sourceLabel) {
            if (!url || seen[url]) return;
            seen[url] = true;
            result.push({
                url: url,
                source: source,
                sourceLabel: sourceLabel,
                role: 'poster'
            });
        }

        // The API's original poster is sufficient for the phone composition.
        // Optional large variants must not delay its first visible cover.
        if (window.matchMedia('(max-width: 768px)').matches) add(coverUrl, 'dandanplay', '本地');
        var upgrades = [
            coverUrl.replace(/%2Fposter%2Fmedium%2F/ig, '%2Fposter%2Flarge%2F'),
            coverUrl.replace(/\/poster\/medium\//ig, '/poster/large/'),
            coverUrl.replace(/%2Fpic%2Fcover%2Fm%2F/ig, '%2Fpic%2Fcover%2Fl%2F'),
            coverUrl.replace(/\/pic\/cover\/m\//ig, '/pic/cover/l/')
        ];
        upgrades.forEach(function (url) {
            if (url !== coverUrl) add(url, 'dandanplay-cover', '本地高清');
        });
        add(coverUrl, 'dandanplay', '本地');
        return result;
    }

    function resolveInitialHeroCover(coverUrl) {
        var candidates = [{ url: coverUrl, role: 'poster', source: 'dandanplay', sourceLabel: '本地' }].concat(getHeroCoverUpgradeCandidates(coverUrl));
        function inspectAt(index) {
            if (index >= candidates.length) return Promise.reject(new Error('No usable local cover'));
            return inspectHeroCandidate(candidates[index]).catch(function () {
                return inspectAt(index + 1);
            });
        }
        return inspectAt(0);
    }

    function resolveHeroArtwork(bangumi, firstCover) {
        var key = String(bangumi.AnimeId);
        var runId = homeLoadRun;
        var job = heroArtworkJobs[key];

        function publish(candidate) {
            function commit() {
                if (runId === homeLoadRun) acceptHeroArtwork(bangumi, [candidate]);
            }
            if (firstCover) firstCover.then(commit);
            else commit();
        }

        function inspect(candidates) {
            return rankHeroCandidates(candidates, publish);
        }

        if (!job || job.runId !== runId) {
            job = heroArtworkJobs[key] = { runId: runId };
            var cached = readHeroArtworkCache(bangumi);
            var cachedCandidates = cached && Array.isArray(cached.candidates) ? cached.candidates : [];
            var cacheReady = inspect(cachedCandidates);
            job.primary = cacheReady;

            if (!cached || cached.stale) {
                var localReady = inspect(getHeroCoverUpgradeCandidates(bangumi.Cover));
                var providersReady = resolveBangumiSubject(bangumi.Title).then(function (subject) {
                    if (runId !== homeLoadRun) return [];
                    job.subject = subject;
                    var cover = subject.images && subject.images.large;
                    return Promise.allSettled([
                        inspect(cover ? [{ url: cover, source: 'bangumi', sourceLabel: 'Bangumi', role: 'poster' }] : []),
                        resolveAniListArtwork(subject, bangumi).then(function (aniList) {
                            var candidates = [];
                            if (aniList && aniList.banner) candidates.push({ url: aniList.banner, source: 'anilist', sourceLabel: 'AniList', role: 'banner' });
                            if (aniList && aniList.cover) candidates.push({ url: aniList.cover, source: 'anilist', sourceLabel: 'AniList', role: 'poster' });
                            return inspect(candidates);
                        }),
                        resolveKitsuArtwork(subject, bangumi).then(inspect)
                    ]).then(function (results) {
                        return results.reduce(function (candidates, result) {
                            return result.status === 'fulfilled' ? HeroArtwork.merge(candidates, result.value) : candidates;
                        }, []);
                    });
                }).catch(function () { return []; });

                job.primary = Promise.all([cacheReady, localReady, providersReady]).then(function (groups) {
                    return saveHeroArtworkCandidates(bangumi, groups, job.subject, runId);
                });
            }
        }

        // The rack preloads nearby artwork using primary only. A slow fallback
        // occupies neither a preload slot nor the path that displays a decoded cover.
        if (String(currentHeroAnimeId) === key && !job.fallback) {
            job.fallback = job.primary.then(function (candidates) {
                if (runId !== homeLoadRun || document.hidden || String(currentHeroAnimeId) !== key) {
                    job.fallback = null;
                    return;
                }
                var poster = HeroArtwork.best(candidates, 'poster');
                if (!job.subject || (poster && poster.width >= 600 && poster.height >= 800)) return;

                cancelHeroJikanArtwork();
                var request = heroJikanArtworkRequest = { key: key, job: job, controller: new AbortController() };
                return resolveJikanArtwork(job.subject, bangumi, request.controller).then(function (extra) {
                    if (request.controller.signal.aborted) return;
                    return rankHeroCandidates(extra, function (candidate) {
                        if (!request.controller.signal.aborted) publish(candidate);
                    }).then(function (ranked) {
                        if (!request.controller.signal.aborted && ranked.length) {
                            saveHeroArtworkCandidates(bangumi, [candidates, ranked], job.subject, runId);
                        }
                    });
                }).catch(function () {}).finally(function () {
                    if (heroJikanArtworkRequest === request) heroJikanArtworkRequest = null;
                });
            });
        }
        return job.primary;
    }

    function saveHeroArtworkCandidates(bangumi, groups, subject, runId) {
        var ranked = groups.reduce(HeroArtwork.merge, []).sort(function (a, b) {
            return b.qualityScore - a.qualityScore;
        });
        if (runId === homeLoadRun) {
            var hasWide = ranked.some(function (candidate) { return candidate.kind === 'wide'; });
            var status = !subject || !ranked.length ? 'miss' : (hasWide ? 'ok' : 'cover-only');
            writeHeroArtworkCache(bangumi, { status: status, candidates: ranked });
        }
        return ranked;
    }

    function cancelHeroJikanArtwork() {
        if (!heroJikanArtworkRequest) return;
        var request = heroJikanArtworkRequest;
        heroJikanArtworkRequest = null;
        request.job.fallback = null;
        request.controller.abort();
    }

    function inspectHeroCandidate(candidate) {
        if (!candidate || !candidate.url) return Promise.reject(new Error('Missing artwork URL'));
        if (heroArtworkInspections[candidate.url]) {
            return heroArtworkInspections[candidate.url].then(function (loaded) { return $.extend({}, candidate, loaded); });
        }
        var inspection = new Promise(function (resolve, reject) {
            var image = new Image();
            var settled = false;
            var decoding = false;
            image.decoding = 'async';
            // One deadline covers both the transfer and decode: either can
            // remain pending on a weak connection or an interrupted image.
            var deadline = setTimeout(function () {
                finish(new Error('Artwork probe timed out'));
            }, 5000);
            function finish(error) {
                if (settled) return;
                settled = true;
                clearTimeout(deadline);
                var loaded = !error && $.extend({}, candidate, {
                    width: image.naturalWidth || candidate.width || 0,
                    height: image.naturalHeight || candidate.height || 0
                });
                image.onload = null;
                image.onerror = null;
                if (error) image.removeAttribute('src');
                image = null;
                if (error) reject(error);
                else resolve(loaded);
            }
            image.onload = function () {
                if (settled || decoding) return;
                if (!image.naturalWidth) { finish(new Error('Artwork has no usable pixels')); return; }
                decoding = true;
                if (image.decode) {
                    try {
                        Promise.resolve(image.decode()).then(function () { finish(); }, function (error) {
                            finish(error || new Error('Artwork failed to decode'));
                        });
                    } catch (error) { finish(error); }
                } else finish();
            };
            image.onerror = function (error) {
                finish(error || new Error('Artwork failed to load'));
            };
            image.src = candidate.url;
            if (image && image.complete && image.naturalWidth) image.onload();
        });
        heroArtworkInspections[candidate.url] = inspection;
        return inspection;
    }

    function scoreHeroCandidate(candidate) {
        return HeroArtwork.score(candidate, window.DandanHero3 ? 'backdrop' : 'poster');
    }

    function rankHeroCandidates(candidates, onCandidate) {
        var seen = {};
        var uniqueCandidates = (candidates || []).filter(function (candidate) {
            var key = candidate && candidate.url ? String(candidate.url).trim() : '';
            if (!key || seen[key]) return false;
            seen[key] = true;
            return true;
        });
        var tasks = uniqueCandidates.map(function (candidate) {
            return inspectHeroCandidate(candidate).then(function (loaded) {
                loaded.kind = HeroArtwork.kind(loaded);
                loaded.qualityScore = scoreHeroCandidate(loaded);
                if (onCandidate) onCandidate(loaded);
                return loaded;
            });
        });
        return Promise.allSettled(tasks).then(function (results) {
            return results.filter(function (result) { return result.status === 'fulfilled'; })
                .map(function (result) { return result.value; })
                .sort(function (a, b) { return b.qualityScore - a.qualityScore; });
        });
    }

    function applyHeroCandidate(candidate, poster) {
        if (!candidate || !candidate.url) return;
        currentHeroArtwork = window.DandanHero3 ? candidate : (poster || candidate);
        $('#heroBg').css('background-image', 'url("' + candidate.url.replace(/"/g, '%22') + '")');
        var cover = poster || candidate;
        var $image = $('#heroCover img');
        if (!$image.length) $image = $('<img>').attr({ alt: $('#heroTitle').text(), decoding: 'async' }).appendTo('#heroCover');
        if ($image.attr('src') !== cover.url) $image.attr('src', cover.url);
        $('#heroBanner').attr('data-art-source', cover.source || 'dandanplay').attr('data-art-kind', cover.kind || 'poster');
        $('#heroArtSource').text(currentHeroArtwork.sourceLabel || currentHeroArtwork.source || '本地');
        heroArtworkIndex = Math.max(0, heroArtworkCandidates.findIndex(function (item) { return item.url === currentHeroArtwork.url; }));
        updateHeroModeButton();
    }

    function setHeroCandidates(candidates) {
        heroArtworkCandidates = HeroArtwork.merge([], candidates);
        updateHeroModeButton();
    }

    function appendHeroCandidates(candidates) {
        heroArtworkCandidates = HeroArtwork.merge(heroArtworkCandidates, candidates);
        heroArtworkCandidates.sort(function(a,b){
            // Identical image dimensions are common for a series of stills. Decode order
            // and the stored choice must not change the index on the next visit.
            return (scoreHeroCandidate(b)-scoreHeroCandidate(a)) || (a.url<b.url?-1:a.url>b.url?1:0);
        });
        if (currentHeroArtwork) heroArtworkIndex = Math.max(0, heroArtworkCandidates.findIndex(function (c) { return c.url === currentHeroArtwork.url; }));
        updateHeroModeButton();
    }

    function commitHeroArtwork(id, state) {
        if (window.DandanHero3) {
            if (state.poster) DandanHero3.updateArtwork(id, state.poster.url, 'poster');
            if (state.wide) DandanHero3.updateArtwork(id, state.wide.url, state.wide.kind === 'wide' ? 'wide' : 'poster-backdrop');
        }
        if (String(id) !== String(currentHeroAnimeId)) return;
        appendHeroCandidates(state.candidates);
        applyHeroCandidate(state.wide||state.poster,
            (!window.DandanHero3&&state.manual&&state.wide?.kind==='wide')?state.wide:state.poster);
    }

    function acceptHeroArtwork(item, candidates) {
        var state = getHero3SessionArtwork(item);
        state.candidates = HeroArtwork.merge(state.candidates, candidates);
        if (String(item.AnimeId) === String(currentHeroAnimeId)) appendHeroCandidates(candidates);
        if (state.manual) return;
        var poster = HeroArtwork.best(candidates, 'poster', state.poster);
        var backdrop = HeroArtwork.best(candidates, 'backdrop', state.wide);
        if (poster === state.poster && backdrop === state.wide) return;
        state.poster = poster;
        state.wide = backdrop;
        commitHeroArtwork(String(item.AnimeId), state);
    }

    function restoreHeroArtworkChoice(item) {
        var state = getHero3SessionArtwork(item);
        if (!state.choice || state.restoreStarted) return;
        state.restoreStarted = true;
        var revision = state.revision, runId = homeLoadRun;
        var choice = state.choice;
        Promise.allSettled([inspectHeroCandidate(choice.poster || choice.backdrop), inspectHeroCandidate(choice.backdrop)]).then(function (results) {
            if (state.revision !== revision || runId !== homeLoadRun) return;
            if (results[0].status === 'fulfilled') state.poster = results[0].value;
            if (results[1].status === 'fulfilled') state.wide = results[1].value;
            state.candidates = HeroArtwork.merge(state.candidates, [state.poster, state.wide]);
            commitHeroArtwork(String(item.AnimeId), state);
        });
    }

    /* ── 渲染 Hero ── */
    function afterHeroEntry(action) {
        var debug = window.DandanHero3 && DandanHero3.status();
        if (!debug || (debug.entryPlayed && !debug.entryRunning)) { action(); return; }
        document.addEventListener('ddp:hero-ready', action, { once: true });
    }

    function renderHero(b, renderOptions) {
        renderOptions = renderOptions || {};
        var artworkRequestId = ++heroArtworkRequestId;
        if (heroJikanArtworkRequest && heroJikanArtworkRequest.key !== String(b.AnimeId)) cancelHeroJikanArtwork();
        applyHeroDescription(null, artworkRequestId);
        $('#heroCover').empty();
        currentHeroArtwork = null;
        heroArtworkSwitchRequest += 1;
        heroArtworkSwitching = false;
        heroArtworkCandidates = [];
        heroArtworkIndex = 0;
        updateHeroModeButton();
        var firstCover = null;
        if (b.Cover && !renderOptions.fromHero3 && !window.DandanHero3) {
            firstCover = resolveInitialHeroCover(b.Cover)
                .then(function (candidate) {
                    if (artworkRequestId !== heroArtworkRequestId) return;
                    candidate.kind = HeroArtwork.kind(candidate);
                    var state = getHero3SessionArtwork(b);
                    if (!state.poster || state.poster.url === b.Cover) {
                        state.poster = candidate;
                        if (!state.wide || state.wide.url === b.Cover) state.wide = candidate;
                        commitHeroArtwork(String(b.AnimeId), state);
                    }
                    restoreHeroArtworkChoice(b);
                }).catch(function () {});
        }
        // 徽章
        var heroBadgeText = getHeroBadgeText(b);
        if (heroBadgeText) {
            $('#heroBadgeText').text(heroBadgeText);
            $('#heroBadge').show();
        } else {
            $('#heroBadgeText').text('');
            $('#heroBadge').hide();
        }
        // 标题
        $('#heroTitle').text(b.Title);
        $('#heroMobileStatus').prop('hidden', true);
        document.dispatchEvent(new CustomEvent('edition:work'));
        $('#heroCover img').attr('alt', b.Title);
        // 元信息
        var metaHtml = '';
        if (b.Details) metaHtml += '<span>' + $('<span>').text(b.Details).html() + '</span>';
        if (b.EpisodeTotal > 0) {
            if (metaHtml) metaHtml += '<span class="idx-hero__meta-dot"></span>';
            metaHtml += '<span>' + b.EpisodeTotal + '话</span>';
        }
        $('#heroMeta').html(metaHtml);
        afterHeroEntry(function () {
            if (artworkRequestId !== heroArtworkRequestId) return;
            resolveHeroDescription(b).then(function (description) {
                applyHeroDescription(description, artworkRequestId);
            });
        });
        $('#heroPlayBtn').off('click');
        if (!window.DandanHero3) {
            $('#heroPlayBtn').on('click', function (event) {
                event.preventDefault();
                playBangumiLatest(String(b.AnimeId), b.Title);
            });
        }
        $('#heroMobilePlayBtn').off('click.stableMobilePlay').on('click.stableMobilePlay', function (event) {
            if((event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)&&this.getAttribute('href')!=='#')return;
            if(window.PocketRhine?.active()){
                event.preventDefault();
                window.PocketRhine.start();
                return;
            }
            event.preventDefault();
            playBangumiLatest(String(b.AnimeId), b.Title);
        });
        // 显示
        $('#heroBanner').fadeIn(360, function () {
            $(this).addClass('is-ready');
            restoreInitialHeroPosition(false);
        });

        // The initial desktop composition is prepared by syncHero3 as one
        // collection. Later explicit selections retain the artwork switcher.
        if (!window.DandanHero3 || renderOptions.fromHero3) {
            afterHeroEntry(function () {
                if (artworkRequestId !== heroArtworkRequestId) return;
                var state = getHero3SessionArtwork(b);
                if (window.DandanHero3) commitHeroArtwork(String(b.AnimeId), state);
                restoreHeroArtworkChoice(b);
                var candidatesReady = resolveHeroArtwork(b, firstCover);
                Promise.all([firstCover, candidatesReady]).then(function (results) {
                    if (artworkRequestId !== heroArtworkRequestId) return;
                    acceptHeroArtwork(b, results[1]);
                });
            });
        }
        if (!renderOptions.fromHero3) syncHero3(b, false);
    }

    function getHero3SessionArtwork(item) {
        var key = String(item.AnimeId || item.Title || '');
        if (hero3ArtworkSnapshot[key]) return hero3ArtworkSnapshot[key];
        var poster = item.Cover || item.PosterLarge;
        poster = poster ? { url: poster, kind: 'poster', role: 'poster', source: 'dandanplay', sourceLabel: '本地' } : null;
        var choice = HeroArtwork.readChoice(null, key);
        return hero3ArtworkSnapshot[key] = { candidates: poster ? [poster] : [], poster: poster, wide: poster,
            choice: choice, manual: Boolean(choice), revision: 0 };
    }

    function enrichHero3Item(item) {
        var enriched = $.extend({}, item);
        var artwork = getHero3SessionArtwork(item);
        var cachedDescription = readHeroDescriptionCache(item);
        if (artwork.poster) enriched.PosterLarge = artwork.poster.url;
        if (artwork.wide && artwork.wide.kind === 'wide') enriched.HeroArtwork = artwork.wide.url;
        else delete enriched.HeroArtwork;
        if (cachedDescription && cachedDescription.text) enriched.HeroSynopsis = cachedDescription.text;
        return enriched;
    }

    function getHero3SourceItems(activeItem) {
        if (hero3SourceSnapshot) {
            return hero3SourceSnapshot.map(function (item) {
                return bangumiMapById[String(item.AnimeId)] || item;
            });
        }
        var result = [];
        var seen = {};
        function append(items) {
            (items || []).forEach(function (item) {
                if (!item || typeof item !== 'object') return;
                var key = String(item.AnimeId || item.Title || '');
                if (!key || seen[key]) return;
                seen[key] = true;
                result.push(item);
            });
        }
        append(recentPlayItems);
        append(sectionData.continueWatching);
        append(sectionData.latestUpdates);
        append(sectionData.latestFollows);
        if (activeItem) {
            var activeKey = String(activeItem.AnimeId || activeItem.Title || '');
            if (activeKey && !seen[activeKey]) result.unshift(activeItem);
        }
        return result;
    }

    function warmHero3Artwork(items, activeAnimeId) {
        var source = items || [];
        var runId = homeLoadRun;
        var activeIndex = source.findIndex(function (item) {
            return String(item.AnimeId || '') === String(activeAnimeId || '');
        });
        if (activeIndex < 0) activeIndex = 0;
        var seenTargets = {};
        var targets = [0, -1, 1, -2, 2].map(function (offset) {
            if (!source.length) return null;
            var index = ((activeIndex + offset) % source.length + source.length) % source.length;
            return source[index];
        }).filter(function (item) {
            var key = item ? String(item.AnimeId || item.Title || '') : '';
            if (!key || seenTargets[key]) return false;
            seenTargets[key] = true;
            return true;
        });
        var cursor = 0;
        function next() {
            if (runId !== homeLoadRun || document.hidden) return Promise.resolve();
            var item = targets[cursor++];
            if (!item) return Promise.resolve();
            restoreHeroArtworkChoice(item);
            return resolveHeroArtwork(item).then(function (candidates) {
                if (runId === homeLoadRun) acceptHeroArtwork(item, candidates);
            }).catch(function () {}).then(next);
        }
        return Promise.all([next(), next()]);
    }

    function hydrateHero3Items(items, activeAnimeId, preservePosition) {
        if (!window.DandanHero3) return;
        DandanHero3.hydrate((items || []).map(enrichHero3Item), {
            activeAnimeId: activeAnimeId,
            preservePosition: Boolean(preservePosition),
            preserveArtwork: true,
            getProgress: getWatchProgress,
            catalogue: function () { return recentPlayItems; },
            airings: function () { return sectionData.latestUpdates; },
            details: function (id, quiet) { return new Promise(function (resolve) {
                if(!bangumiDetailsApiTemplate){resolve(null);return;}
                loadBangumiState(String(id), resolve,quiet);
            }); },
            summary: function (id) { return (bangumiMapById[String(id)] || {}).__availabilitySummary; },
            preferred: findPlayableFile,
            openDetails: showModal,
            onIntent: function (rawItem) {
                if (String(rawItem.AnimeId || '') === String(currentHeroAnimeId || '')) {
                    updateHeroModeButton();
                    if (currentHeroArtwork) {
                        $('#heroArtSource').text(currentHeroArtwork.sourceLabel || currentHeroArtwork.source || '本地');
                    }
                    return;
                }
                var cachedArtwork = readHeroArtworkCache(rawItem);
                var candidates = cachedArtwork && Array.isArray(cachedArtwork.candidates)
                    ? cachedArtwork.candidates
                    : [];
                var candidate = candidates[0] || null;
                $('#heroModeText').text(candidates.length > 1
                    ? '换一张 1/' + candidates.length
                    : '当前图片');
                $('#heroArtSource').text(candidate
                    ? (candidate.sourceLabel || candidate.source || '本地')
                    : '本地');
                $('#heroModeToggle')
                    .prop('disabled', true)
                    .attr('aria-disabled', 'true')
                    .attr('aria-busy', 'true')
                    .attr('title', '正在切换到当前卡片');
            },
            onSelect: function (rawItem) {
                var nextId = String(rawItem.AnimeId || '');
                if (!nextId || nextId === currentHeroAnimeId) return;
                hero3UserSelected = true;
                currentHeroAnimeId = nextId;
                renderHero(rawItem, { fromHero3: true });
            },
            onPlay: function (rawItem) {
                return prepareBangumiLatest(String(rawItem.AnimeId), rawItem.Title);
            }
        });
    }

    function syncHero3(activeItem, preservePosition) {
        if (!window.DandanHero3 || !activeItem || hero3InitialDataPending) return;
        var sourceItems = getHero3SourceItems(activeItem);
        var activeAnimeId = String(activeItem.AnimeId || '');
        if (!hero3SourceSnapshot) {
            var prior=history.state?.studio?.id||history.state?.edTouchId;
            if (prior && bangumiMapById[prior]) {
                var index=sourceItems.findIndex(function(b){return String(b.AnimeId)===String(prior);});
                if(index>=48)sourceItems.unshift(sourceItems.splice(index,1)[0]);
                activeAnimeId=String(prior);activeItem=bangumiMapById[prior];
                currentHeroAnimeId=activeAnimeId;hero3UserSelected=true;
                if(!$('#heroTitle').text()||$('#heroTitle').text()!==activeItem.Title)renderHero(activeItem,{fromHero3:true});
            }
            hero3SourceSnapshot=sourceItems.slice();
        }

        setHero3Status('loading', '正在准备完整画面', '封面与背景准备完成后，唱片架将完整入场。');
        var initialComposition = !DandanHero3.status().itemCount;
        if (initialComposition) {
            var initialArtwork = getHero3SessionArtwork(activeItem);
            setHeroCandidates(initialArtwork.candidates);
            applyHeroCandidate(initialArtwork.wide || initialArtwork.poster, initialArtwork.poster);
        }
        // The existing decode gate still waits for every image actually used
        // by this rack. Playback metadata and artwork discovery run separately.
        hydrateHero3Items(sourceItems, activeAnimeId, preservePosition);
        if (!hero3ArtworkWarmStarted) {
            hero3ArtworkWarmStarted = true;
            var runId = homeLoadRun;
            afterHeroEntry(function () {
                if (runId === homeLoadRun) warmHero3Artwork(sourceItems, activeAnimeId);
            });
        }
    }

    function syncCurrentHero3() {
        if (!window.DandanHero3 || !currentHeroAnimeId) return;
        var sourceItems = getHero3SourceItems(null);
        var activeItem = sourceItems.find(function (item) {
            return String(item.AnimeId) === currentHeroAnimeId;
        });
        if (activeItem) syncHero3(activeItem, true);
    }

    function fetchLibraryFallback() {
        if (!libraryFallbackPromise) {
            var deferred = $.Deferred();
            var pending = deferred.promise();
            libraryFallbackPromise = pending;
            pending.fail(function () {
                if (libraryFallbackPromise === pending) libraryFallbackPromise = null;
            });
            $.ajax({
                url: getLibraryFallbackApi(),
                method: 'GET',
                dataType: 'json',
                timeout: 10000,
                success: function (response, status, xhr) {
                    var valid = Array.isArray(response) && response.every(function (file) {
                        return file && typeof file === 'object' && !Array.isArray(file);
                    });
                    if (valid) deferred.resolve(response);
                    else deferred.reject(xhr, 'parsererror');
                },
                error: function (xhr, status) { deferred.reject(xhr, status); }
            });
            return pending;
        }
        return libraryFallbackPromise;
    }

    function getLibraryFallbackApi() {
        var tokenMatch = bangumiDetailsApiTemplate.match(/[?&]token=([^&]+)/);
        var token = tokenMatch ? tokenMatch[1] : '';
        var apiPrefix = bangumiDetailsApiTemplate.split('/api/v1/library/v2/bangumi/details/')[0];
        return apiPrefix + '/api/v1/library' + (token ? '?token=' + token : '');
    }

    function shouldAttemptLibraryFallback(response, bangumiMeta) {
        var episodes = response && response.Episodes ? response.Episodes : [];
        if (!episodes.length || !bangumiMeta) {
            return false;
        }

        var seasonIds = collectSeasonIds(episodes);
        var allFilesMissing = episodes.every(function (episode) {
            return !episode.LocalMatchedFiles || !episode.LocalMatchedFiles.length;
        });

        return seasonIds.length <= 1 &&
            (Number(bangumiMeta.EpisodeTotal || 0) > episodes.length ||
                (Number(bangumiMeta.VideoFileCount || 0) > 0 && allFilesMissing));
    }

    function loadBangumiState(animeId, onReady, quiet) {
            if(!bangumiDetailsApiTemplate){onReady(null);return;}
        var bangumiMeta = bangumiMapById[String(animeId)] || null;
        if (!bangumiDetailsApiTemplate) {
            return;
        }

        $.ajax({
            url: bangumiDetailsApiTemplate.replace('{id}', animeId),
            method: 'GET',
            dataType: 'json',
            timeout: 10000,
            success: function (response) {
                var valid = response && Array.isArray(response.Episodes) && response.Episodes.every(function (episode) {
                    return episode && typeof episode === 'object' && !Array.isArray(episode);
                });
                if (!valid) {
                    if(!quiet)DandanApp.toast('服务器返回的作品详情格式无效，请重试。', 'error');
                    onReady(null);
                    return;
                }
                refreshRecentPlayFromDetails(animeId, response);
                if (shouldAttemptLibraryFallback(response, bangumiMeta)) {
                    fetchLibraryFallback()
                        .done(function (libraryResponse) {
                            onReady(buildModalState(animeId, response, bangumiMeta, libraryResponse));
                        })
                        .fail(function () {
                            onReady(buildModalState(animeId, response, bangumiMeta, []));
                        });
                    return;
                }

                onReady(buildModalState(animeId, response, bangumiMeta, []));
            },
            error: function (xhr) {
                if(!quiet)DandanApp.toast(DandanApp.describeError(xhr, '作品详情加载失败。'), 'error');
                onReady(null);
            }
        });
    }

    function applyRecentPlayItems(items, options) {
        options = options || {};
        recentPlayItems = MediaCalendar.localizeList(items, 'lastplay');
        bangumiMapById = {};
        recentPlayItems.forEach(function (bangumi) {
            bangumiMapById[String(bangumi.AnimeId)] = bangumi;
        });

        var inProgress = recentPlayItems.filter(function (bangumi) {
            return Number(bangumi.EpisodeWatched || 0) > 0;
        });
        sectionData.continueWatching = inProgress;
        if(!window.edHomeDataReady){
            window.edHomeDataReady=true;
            window.dispatchEvent(new Event('edition:home-ready'));
        }

        if (hero3InitialDataPending) {
            renderDynamicSections({ skipHeroSync: true });
            return;
        }

        var heroItem = options.initialSelection ? recentPlayItems[0] : (inProgress[0] || recentPlayItems[0] || null);
        if (!window.DandanHero3 && history.state?.edTouchId && !hero3UserSelected) {
            var remembered=recentPlayItems.find(function(x){return String(x.AnimeId)===history.state.edTouchId;});
            if(remembered){heroItem=remembered;}
        }
        var selectedItem = (hero3UserSelected || options.preserveHeroSelection) ? recentPlayItems.find(function (item) {
            return String(item.AnimeId) === currentHeroAnimeId;
        }) : null;
        if (selectedItem) {
            syncHero3(selectedItem, true);
        } else if (heroItem && String(heroItem.AnimeId) !== currentHeroAnimeId) {
            hero3UserSelected = false;
            currentHeroAnimeId = String(heroItem.AnimeId);
            renderHero(heroItem);
        } else if (heroItem) {
            syncHero3(heroItem, true);
        }
        renderDynamicSections({ skipHeroSync: true });
    }

    function refreshRecentPlayFromDetails(animeId, response) {
        if (!window.RecentPlayRefresh) return;
        var bangumi = bangumiMapById[String(animeId)];
        if (!bangumi || !RecentPlayRefresh.applyDetails(bangumi, response)) return;
        MediaCalendar.localizeList([bangumi], 'lastplay');
        recentPlayItems = RecentPlayRefresh.sort(recentPlayItems);
        sectionData.continueWatching = recentPlayItems.filter(function (item) {
            return Number(item.EpisodeWatched || 0) > 0;
        });
        var progress = getWatchProgress(bangumi);
        var $card = $('.pc--continue[data-anime-id="' + String(animeId).replace(/"/g, '\\"') + '"]');
        $card.attr('aria-description', getCardWatchDescription(bangumi));
        if ($card.length && progress) {
            $card.find('.pc__ep').text('第' + progress.watched + '话 · ' + progress.percent + '%');
            $card.find('.pc__bar').attr('aria-valuenow', String(progress.percent));
            $card.find('.pc__bar-fill').css('width', progress.percent + '%');
            $card.find('.media-case__kicker').text('已看 ' + progress.watched + (bangumi.EpisodeTotal ? ' / ' + bangumi.EpisodeTotal : '') + ' 话');
            $card.find('.pc__episode-title').text(getCardEpisodeTitle(bangumi) || ('进度 · 第' + progress.watched + '话'));
        }
        var modal = document.getElementById('bangumiModal');
        if (modal && modal.getAttribute('data-anime-id') === String(animeId)) {
            hydrateModalVisual(animeId, bangumi.Title);
        }
    }

    function findPlayableFile(modalState) {
        var preferredEpisode = null;

        if (modalState.lastWatchedEpisodeId) {
            modalState.seasons.order.some(function (seasonId) {
                var match = (modalState.seasons.groups[seasonId] || []).find(function (episode) {
                    return String(episode.EpisodeId) === modalState.lastWatchedEpisodeId;
                });
                if (match) {
                    preferredEpisode = match;
                    return true;
                }
                return false;
            });
        }

        if (preferredEpisode && preferredEpisode.LocalMatchedFiles && preferredEpisode.LocalMatchedFiles.length) {
            var variants=preferredEpisode.LocalMatchedFiles;
            if(variants.length>1 && window.DandanProgress){
                var latest=variants.map(function(file){return {file:file,r:DandanProgress.read(String(file.Id))};})
                    .filter(function(x){return x.r && !x.r.ended && x.r.position>=1;})
                    .sort(function(a,b){return b.r.updatedAt-a.r.updatedAt;})[0];
                if(latest)return latest.file;
            }
            return preferredEpisode.LocalMatchedFiles[0];
        }

        for (var i = 0; i < modalState.seasons.order.length; i++) {
            var seasonEpisodes = modalState.seasons.groups[modalState.seasons.order[i]] || [];
            for (var j = 0; j < seasonEpisodes.length; j++) {
                if (seasonEpisodes[j].LocalMatchedFiles && seasonEpisodes[j].LocalMatchedFiles.length) {
                    return seasonEpisodes[j].LocalMatchedFiles[0];
                }
            }
        }

        return null;
    }

    function prepareBangumiLatest(animeId, title) {
        return new Promise(function (resolve) {
            if (!bangumiDetailsApiTemplate) {
                resolve({
                    transition: false,
                    commit: function () {
                        if (window.DandanHero3) DandanHero3.reset(false);
                        DandanApp.toast('播放信息尚未准备好，请稍后重试。', 'warning');
                    }
                });
                return;
            }
            loadBangumiState(animeId, function (modalState) {
                if (!modalState) {
                    resolve({
                        transition: false,
                        commit: function () {
                            if (window.DandanHero3) DandanHero3.reset(false);
                        }
                    });
                    return;
                }
                var file = findPlayableFile(modalState);
                if (file) {
                    var savedPosition=window.DandanProgress && DandanProgress.read(String(file.Id));
                var videoHref = 'video.html?id=' + encodeURIComponent(file.Id) + (savedPosition && !savedPosition.ended && savedPosition.position>=1 ? '&resume=1' : '');
                    resolve({
                        transition: true,
                        destination: {
                            href: videoHref,
                            pathname: 'video.html',
                            fileId: String(file.Id),
                            animeId: String(animeId || ''),
                            title: String(title || '')
                        },
                        commit: function () {
                            try { sessionStorage.setItem('dandanplay.hero-arrival', String(Date.now())); }
                            catch (error) {}
                            window.location.href = videoHref;
                        }
                    });
                    return;
                }
                resolve({
                    transition: false,
                    commit: function () {
                        if (window.DandanHero3) DandanHero3.reset(false);
                        showModal(animeId, title);
                    }
                });
            });
        });
    }

    function playBangumiLatest(animeId, title) {
        return prepareBangumiLatest(animeId, title).then(function (intent) {
            intent.commit();
            return intent;
        });
    }

    function findBangumiForModal(animeId) {
        var key = String(animeId);
        if (bangumiMapById[key]) return bangumiMapById[key];
        var pools = [sectionData.continueWatching, sectionData.latestUpdates, sectionData.latestFollows];
        for (var poolIndex = 0; poolIndex < pools.length; poolIndex++) {
            var match = (pools[poolIndex] || []).find(function (item) {
                return String(item.AnimeId) === key;
            });
            if (match) return match;
        }
        return null;
    }

    function hydrateModalVisual(animeId, title) {
        var bangumi = findBangumiForModal(animeId);
        var cover = document.getElementById('modalCover');
            cover.onerror=function(){this.hidden=true;};
        var progress = document.getElementById('modalProgress');
        var register = document.getElementById('modalRegisterId');
        register.textContent = 'MEDIA / ' + String(animeId).padStart(5, '0');
        cover.alt = title ? title + ' 封面' : '番剧封面';
        if (bangumi && bangumi.Cover) {
            cover.src = bangumi.Cover;
            cover.hidden = false;
        } else {
            cover.removeAttribute('src');
            cover.hidden = true;
        }
        var watchProgress = bangumi ? getWatchProgress(bangumi) : null;
        progress.textContent = watchProgress
            ? '已看 ' + watchProgress.watched + ' / ' + watchProgress.total + ' · ' + watchProgress.percent + '%'
            : (bangumi ? getEpisodeText(bangumi) : '读取剧集档案');
    }

    window.showModal = function (animeId, title) {
        window.EditionNav?.opening(animeId,title);
        var modal = document.getElementById('bangumiModal');
        var requestId = ++modalRequestId;
        window.clearTimeout(modalCloseTimer);
        if(modal.getAttribute('aria-hidden')!=='false')modalReturnFocus = document.activeElement;
        modal.setAttribute('data-anime-id', String(animeId));
        modal.setAttribute('aria-hidden', 'false');
        document.getElementById('modalTitle').innerText = title;
        document.getElementById('lastWatchedInfo').innerText = '';
        document.getElementById('loading').style.display = 'block';
        document.getElementById('seasonTabs').style.display = 'none';
        document.getElementById('seasonTabs').innerHTML = '';
        document.getElementById('episodeList').style.display = 'none';
        document.getElementById('episodeList').innerHTML = '';
        hydrateModalVisual(animeId, title);
        modal.classList.remove('is-closing');
        modal.style.display = 'block';
        document.body.classList.add('is-modal-open');
        window.requestAnimationFrame(function () {
            if (requestId !== modalRequestId || modal.getAttribute('aria-hidden') !== 'false') return;
            modal.classList.add('is-open');
            var closeButton = modal.querySelector('.close');
            if (closeButton) closeButton.focus({ preventScroll: true });
        });

        loadBangumiState(animeId, function (modalState) {
            if (requestId !== modalRequestId || document.getElementById('bangumiModal').getAttribute('data-anime-id') !== String(animeId)) return;
            if (!modalState) {
                document.getElementById('loading').style.display = 'none';
                document.getElementById('episodeList').style.display = 'block';
                var box=document.getElementById('episodeList');
        var label=document.getElementById('modalTitle').innerText;
        var id=document.getElementById('bangumiModal').dataset.animeId;
        box.innerHTML='<li class="episode-item empty-state ed-recovery"><span role="status">作品详情加载失败</span><button type="button" data-ed-retry>重新加载</button></li>';
        var retry=box.querySelector('[data-ed-retry]');
        retry.addEventListener('click',function(){
            if (!retry.isConnected || !id || document.getElementById('bangumiModal').getAttribute('aria-hidden')!=='false') return;
            document.querySelector('#bangumiModal .close').focus({preventScroll:true});
            showModal(id,label);
        }, {once:true});
                return;
            }
            currentModalState = modalState;
            document.getElementById('loading').style.display = 'none';
            renderSeasonTabs(currentModalState);
            renderSeasonEpisodes(currentModalState.activeSeasonId);
        }, true);
    };

    window.closeModal = function () {
        if(window.EditionNav?.closing())return;
        var modal = document.getElementById('bangumiModal');
        if (modal.style.display === 'none' || modal.getAttribute('aria-hidden') === 'true') return;
        modalRequestId += 1;
        modal.setAttribute('aria-hidden', 'true');
        modal.removeAttribute('data-anime-id');
        modal.classList.remove('is-open');
        modal.classList.add('is-closing');
        document.body.classList.remove('is-modal-open');
        if (modalReturnFocus && typeof modalReturnFocus.focus === 'function') {
            modalReturnFocus.focus({ preventScroll: true });
        }
        var delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 480;
        window.clearTimeout(modalCloseTimer);
        modalCloseTimer = window.setTimeout(function () {
            if (modal.getAttribute('aria-hidden') !== 'true') return;
            modal.style.display = 'none';
            modal.classList.remove('is-closing');
        }, delay);
    };

    window.onclick = function (event) {
        var modal = document.getElementById('bangumiModal');
        if (event.target === modal) {
            closeModal();
        }
    };

    $(document).on('keydown.bangumiModal', function (event) {
        var modal = document.getElementById('bangumiModal');
        if (modal.getAttribute('aria-hidden') !== 'false') return;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeModal();
            return;
        }
        if (event.key !== 'Tab') return;
        var focusable = Array.from(modal.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter(function (element) { return element.offsetParent !== null; });
        if (!focusable.length) {
            event.preventDefault();
            modal.querySelector('.modal-content').focus();
            return;
        }
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    /* ── 主流程：先拿到真实 API 路径再加载数据 ── */
    var homeBootstrapRequest = null;
    var homeRecentFilesRequest = null;
    var homeSectionRequests = [];
    var homeLoadRun = 0;

    function setHomeStatus(type, title, description) {
        var $status = $('#homeStatus');
        var icons = {
            loading: 'fa-spinner fa-spin',
            empty: 'fa-folder-open',
            error: 'fa-triangle-exclamation'
        };
        $status.removeClass('is-error').show();
        if (type === 'error') $status.addClass('is-error');
        $status.find('.home-status__icon i').attr('class', 'fas ' + (icons[type] || icons.loading));
        $('#homeStatusTitle').text(title);
        $('#homeStatusDescription').text(description);
        $('#homeRetryBtn').toggle(type === 'error');
        setHero3Status(type, title, description);
    }

    function setHero3Status(type, title, description) {
        var $hero = $('#heroBanner');
        if ($hero.attr('data-hero-state') === 'ready') return;
        $hero.attr('data-hero-state', type || 'loading');
        $('#hero3StatusTitle').text(title || '正在读取最近播放');
        $('#hero3StatusDescription').text(description || '连接本地媒体库并整理封面。');
        if (!currentHeroAnimeId) {
            $('#heroMobileStatus').prop('hidden', false);
            $('#heroMobileStatusTitle').text(title || '正在读取最近播放');
            $('#heroMobileStatusDescription').text(description || '你可以先浏览下方媒体库分区。');
            $('#heroMobileRetryBtn').prop('hidden', type !== 'error');
        }
    }

    function abortHomeRequests() {
        cancelHeroJikanArtwork();
        if (homeBootstrapRequest) homeBootstrapRequest.abort();
        if (homeRecentFilesRequest) homeRecentFilesRequest.abort();
        homeSectionRequests.forEach(function (request) { if (request) request.abort(); });
        homeBootstrapRequest = null;
        homeRecentFilesRequest = null;
        homeSectionRequests = [];
    }

    function resumePendingUpdateAiringDates() {
        var jobs = [];
        var jobsById = Object.create(null);
        sectionData.latestUpdates.forEach(function (item, index) {
            if (item.__airingState !== 'pending' || item.AnimeId == null) return;
            var animeId = String(item.AnimeId);
            if (!animeId) return;
            if (!jobsById[animeId]) {
                jobsById[animeId] = { animeId: animeId, indices: [] };
                jobs.push(jobsById[animeId]);
            }
            jobsById[animeId].indices.push(index);
        });
        hydrateUpdateAiringDates(jobs, homeLoadRun);
    }

    function hydrateUpdateAiringDates(jobs, runId) {
        var paintTimer = 0;
        function paintCalendarBatch() {
            if (paintTimer) window.clearTimeout(paintTimer);
            paintTimer = 0;
            if (runId === homeLoadRun) syncUpdateCalendarDay();
        }
        function scheduleCalendarBatch() {
            if (!active && queueIndex >= jobs.length) paintCalendarBatch();
            else if (!paintTimer) paintTimer = window.setTimeout(paintCalendarBatch, 300);
        }
        var queueIndex = 0;
        var active = 0;
        function applyDetails(job, response) {
            if (runId !== homeLoadRun) return;
            job.indices.forEach(function (index) {
                var item = sectionData.latestUpdates[index];
                if (item && String(item.AnimeId) === job.animeId) {
                    sectionData.latestUpdates[index] = MediaCalendar.withAiringDates(item, response, 'china-calendar');
                }
            });
        }
        function start(job) {
            active += 1;
            var request = $.ajax({
                url: bangumiDetailsApiTemplate.replace('{id}', encodeURIComponent(job.animeId)),
                method: 'GET',
                cache: false,
                timeout: 8000,
                success: function (response) { applyDetails(job, response); },
                error: function (xhr, status) {
                    if (status !== 'abort') applyDetails(job, null);
                },
                complete: function () {
                    active -= 1;
                    if (runId !== homeLoadRun) return;
                    pump();
                    scheduleCalendarBatch();
                }
            });
            homeSectionRequests.push(request);
        }
        function pump() {
            if (runId !== homeLoadRun) return;
            while (active < 3 && queueIndex < jobs.length) start(jobs[queueIndex++]);
        }
        pump();
    }

    function loadHomeData() {
        var runId = ++homeLoadRun;
        abortHomeRequests();
        if (window.MediaAvailability) MediaAvailability.reset();
        renderedSectionSignatures = {};
        sectionData.latestUpdates = [];
        updateDatesReady = false;
        renderUpdateNotice('loading');
        hero3InitialDataPending = !currentHeroAnimeId || Boolean(window.DandanHero3 && !DandanHero3.status().entryPlayed);
        if (hero3InitialDataPending) hero3ArtworkWarmStarted = false;
        setHomeStatus('loading', '正在整理你的媒体库', '最近播放、更新和关注内容正在同步。');

        homeBootstrapRequest = $.ajax({
            url: 'bangumi.html?nav=lastplay',
            method: 'GET',
            timeout: 6000,
            success: function (html) {
                if (runId !== homeLoadRun) return;
                bangumiListApi = extractApiUrl(html, 'bangumiListApi');
                bangumiDetailsApiTemplate = extractApiUrl(html, 'bangumiDetailsApiTemplate') || extractApiUrl(html, 'getBangumiDetailsApi');
                if (!bangumiListApi || !bangumiDetailsApiTemplate) {
                    renderUpdateNotice('error');
                    setHomeStatus('error', '无法读取媒体库接口', '页面配置不完整，请重试或检查服务器模板。');
                    return;
                }

                var initialSelection = !currentHeroAnimeId;
                var recentPlayFailed = false;
                var recentSelectionFinished = !initialSelection;
                var recentFiles = Promise.resolve(null);
                if (initialSelection && window.RecentPlayRefresh) {
                    recentFiles = new Promise(function (resolve) {
                        var idleTimer = 0;
                        function watchTransfer() {
                            window.clearTimeout(idleTimer);
                            idleTimer = window.setTimeout(function () {
                                if (homeRecentFilesRequest && runId === homeLoadRun) homeRecentFilesRequest.abort();
                            }, 8000);
                        }
                        homeRecentFilesRequest = $.ajax({
                            url: getLibraryFallbackApi(),
                            method: 'GET',
                            cache: false,
                            // A measured gzip index is about 1 MB: an active
                            // 1 Mbps transfer exceeds eight seconds. Still fail
                            // an idle connection in 8s and cap total work at 20s.
                            timeout: 20000,
                            xhr: function () {
                                var xhr = $.ajaxSettings.xhr();
                                xhr.addEventListener('progress', watchTransfer);
                                return xhr;
                            },
                            success: function (files) { resolve(RecentPlayRefresh.indexLocalPlays(files)); },
                            error: function () { resolve(null); },
                            complete: function () {
                                window.clearTimeout(idleTimer);
                                homeRecentFilesRequest = null;
                            }
                        });
                        watchTransfer();
                    });
                }

                function presentRecentPlay(items) {
                    if (runId !== homeLoadRun) return;
                    recentSelectionFinished = true;
                    if (!items.length && homeRecentFilesRequest) homeRecentFilesRequest.abort();
                    hero3InitialDataPending = false;
                    applyRecentPlayItems(items, { initialSelection: initialSelection, preserveHeroSelection: !initialSelection });
                    startSecondarySections();
                    resumePendingUpdateAiringDates();
                    window.requestAnimationFrame(function () { restoreInitialHeroPosition(true); });
                    if (window.RecentPlayRefresh) {
                        RecentPlayRefresh.hydrate(items, bangumiDetailsApiTemplate, {
                            limit: 16, concurrency: 3, timeout: 3500,
                            isCurrent: function () { return runId === homeLoadRun; }
                        })
                            .then(function (freshItems) {
                                if (runId === homeLoadRun) applyRecentPlayItems(freshItems, { preserveHeroSelection: true });
                            });
                    }
                }

                var endpoints = [
                    { url: bangumiListApi, allowEmpty: true,
                        fail: function () {
                            recentPlayFailed = true;
                            recentSelectionFinished = true;
                            if (homeRecentFilesRequest) homeRecentFilesRequest.abort();
                            setHero3Status('error', '最近播放加载失败', '请重试，或先浏览下方媒体库分区。');
                            startSecondarySections();
                            resumePendingUpdateAiringDates();
                        },
                        apply: function (items) {
                        if (!initialSelection || !window.RecentPlayRefresh || !items.length) return presentRecentPlay(items);
                        // Browsing and verified initial playback have different readiness.
                        // Show cards now, but keep Hero identity behind the history check.
                        applyRecentPlayItems(items);
                        return recentFiles.then(function (files) {
                            if (runId !== homeLoadRun) return [];
                            if (!files) {
                                failedSections += 1;
                                recentPlayFailed = true;
                                recentSelectionFinished = true;
                                setHero3Status('error', '无法核对最近播放', '观看记录暂时无法读取，请重试，或从下方卡片选择作品。');
                                startSecondarySections();
                                resumePendingUpdateAiringDates();
                                return null;
                            }
                            return RecentPlayRefresh.resolveInitial(items, bangumiDetailsApiTemplate, {
                                libraryFiles: files, limit: 16, concurrency: 3, timeout: 3500,
                                isCurrent: function () { return runId === homeLoadRun; }
                            });
                        }).then(function (freshItems) { if (freshItems) presentRecentPlay(freshItems); })
                            .catch(function () {
                                if (runId !== homeLoadRun) return;
                                recentPlayFailed = true;
                                recentSelectionFinished = true;
                                failedSections += 1;
                                setHero3Status('error', '无法核对最近播放', '观看记录格式无效，请重试，或从下方卡片选择作品。');
                                startSecondarySections();
                                resumePendingUpdateAiringDates();
                            });
                    } },
                    { url: replaceBangumiNav(bangumiListApi, 'lastupdate'), allowEmpty: true, deferUntilRecent: true,
                        fail: function () { renderUpdateNotice('error'); },
                        apply: function (items) {
                            var now = new Date();
                            var preparedItems = items.map(function (item) {
                                var clone = Object.assign({}, item);
                                if (!MediaCalendar.needsAiringDetails(item, now)) return clone;
                                clone.__airingDates = [];
                                var animeId = item.AnimeId == null ? '' : String(item.AnimeId);
                                clone.__airingState = animeId ? 'pending' : 'unavailable';
                                return clone;
                            });
                            sectionData.latestUpdates = MediaCalendar.localizeList(preparedItems, 'lastupdate');
                            updateDatesReady = true;
                            if (items.length) renderDynamicSections({ skipHeroSync: true });
                            else renderUpdateNotice('empty');
                            scheduleUpdateCalendarDay();
                            if (recentSelectionFinished || currentHeroAnimeId) resumePendingUpdateAiringDates();
                        } },
                    { url: replaceBangumiNav(bangumiListApi, 'lastadd'), deferUntilRecent: true, apply: function (items) {
                        sectionData.latestFollows = MediaCalendar.localizeList(items, 'lastadd');
                        renderDynamicSections({ skipHeroSync: true });
                    } }
                ];
                var remaining = endpoints.length;
                var loadedSections = 0;
                var failedSections = 0;

                function settle() {
                    remaining -= 1;
                    if (remaining > 0 || runId !== homeLoadRun) return;
                    hero3InitialDataPending = false;
                    if (loadedSections > 0) {
                        var note=document.getElementById('homeStatus');
                if (window.Web1UiVersion?.isV3Desktop() && note.animate &&
                    !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    var end=note.animate([{opacity:1},{opacity:0}],{duration:175,easing:'ease-out'});
                    end.onfinish=function(){if(runId===homeLoadRun)note.style.display='none';};
                } else note.style.display='none';
                        if (!recentPlayItems.length && !recentPlayFailed) {
                            setHero3Status('empty', '最近播放暂时为空', '可以从下方分区进入媒体库。');
                        }
                        if (failedSections > 0) DandanApp.toast('部分首页内容暂时未能同步。', 'warning');
                    } else if (failedSections > 0) {
                        setHomeStatus('error', '首页内容加载失败', '服务器暂时没有返回媒体库内容，请稍后重试。');
                    } else {
                        setHomeStatus('empty', '媒体库还没有最近内容', '你仍然可以通过下方分区和文件夹开始浏览。');
                    }
                }

                var deferredSections = [];
                function startSecondarySections() {
                    if (runId !== homeLoadRun) return;
                    var queued = deferredSections;
                    deferredSections = [];
                    queued.forEach(startSection);
                }

                function startSection(endpoint) {
                    var applying = null;
                    var request = $.ajax({
                        url: endpoint.url,
                        method: 'GET',
                        cache: false,
                        timeout: endpoint.timeout || 8000,
                        success: function (data) {
                            if (runId !== homeLoadRun) return;
                            if (!Array.isArray(data) || !data.every(function (item) {
                                return item && typeof item === 'object' && !Array.isArray(item);
                            })) {
                                failedSections += 1;
                                if (endpoint.fail) endpoint.fail();
                                return;
                            }
                            if (data.length && endpoint.countAsSection !== false) loadedSections += 1;
                            if (data.length || endpoint.allowEmpty) applying = endpoint.apply(data);
                        },
                        error: function (xhr, status) {
                            if (status === 'abort' || runId !== homeLoadRun) return;
                            failedSections += 1;
                            if (endpoint.fail) endpoint.fail();
                        },
                        complete: function () {
                            if (applying && typeof applying.then === 'function') applying.then(settle, settle);
                            else settle();
                        }
                    });
                    homeSectionRequests.push(request);
                }
                endpoints.forEach(function (endpoint) {
                    if (initialSelection && endpoint.deferUntilRecent) deferredSections.push(endpoint);
                    else startSection(endpoint);
                });

            },
            error: function (xhr, status) {
                if (status === 'abort' || runId !== homeLoadRun) return;
                renderUpdateNotice('error');
                setHomeStatus('error', '无法连接媒体库', DandanApp.describeError(xhr, '无法加载首页内容，请稍后重试。'));
            },
            complete: function () { homeBootstrapRequest = null; }
        });
    }

    $('#homeRetryBtn').on('click', loadHomeData);
    $('#heroMobileRetryBtn').on('click', loadHomeData);
    window.addEventListener('pagehide', function () {
        if (sectionCoverObserver) sectionCoverObserver.disconnect();
        window.clearTimeout(updateCalendarTimer);
        homeLoadRun += 1;
        abortHomeRequests();
    });
    window.addEventListener('pageshow', function (event) {
        observeSectionCovers();
        syncUpdateCalendarDay();
        if (event.persisted && window.DandanHero3 && !DandanHero3.status().entryPlayed) loadHomeData();
        else if (event.persisted) resumePendingUpdateAiringDates();
    });
    loadHomeData();

    function renderSeasonTabs(modalState) {
        var seasonTabs = document.getElementById('seasonTabs');
        var episodeList = document.getElementById('episodeList');

        const note=document.getElementById('lastWatchedInfo');
        note.innerHTML=modalState.lastWatchedInfoHtml;
        const when=document.createElement('div');when.className='ed-stamps';note.appendChild(when);
        window.EditionDates?.draw(when,findBangumiForModal(modalState.animeId)||modalState.bangumiMeta,window.EditionTouch,null,modalState);

        if (!modalState.seasons.order.length) {
            seasonTabs.style.display = 'none';
            episodeList.style.display = 'block';
            episodeList.innerHTML = '<li class="episode-item empty-state">未找到剧集信息</li>';
            return;
        }

        if (modalState.seasons.order.length <= 1) {
            seasonTabs.style.display = 'none';
            return;
        }

        seasonTabs.innerHTML = '';
        seasonTabs.style.display = 'flex';

        modalState.seasons.order.forEach(function (seasonId) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'season-tab' + (seasonId === modalState.activeSeasonId ? ' active' : '');
            button.setAttribute('data-season-id', seasonId);
            button.innerText = formatSeasonLabel(seasonId);
            button.onclick = function () {
                renderSeasonEpisodes(seasonId);
            };
            seasonTabs.appendChild(button);
        });
    }

    function renderSeasonEpisodes(seasonId) {
        if (!currentModalState || !currentModalState.seasons.groups[seasonId]) {
            return;
        }

        currentModalState.activeSeasonId = seasonId;
        updateSeasonTabState();

        var episodeList = document.getElementById('episodeList');
        episodeList.style.display = 'block';
        episodeList.innerHTML = '';

        var lastWatchedElement = null;
        currentModalState.seasons.groups[seasonId].forEach(function (episode) {
            var li = document.createElement('li');
            li.className = 'episode-item';
                li.dataset.number=episode.EpisodeNumber||'';

            if (currentModalState.lastWatchedEpisodeId && String(episode.EpisodeId) === currentModalState.lastWatchedEpisodeId) {
                li.classList.add('last-watched-episode');
                lastWatchedElement = li;
            }

            li.innerHTML = `
                <div class="episode-title">
                    ${buildStatusIcon(episode)}
                    <i class="fas fa-tv"></i>
                    ${edText(formatEpisodeHeading(episode))}
                </div>
                <details class="edition-stamps"><summary><i class="fa-regular fa-clock" aria-hidden="true"></i> 日期与观看记录</summary><div class="episode-details">
                    <div><i class="fas fa-calendar-alt"></i> 上映日期: ${formatDateValue(episode.AirDate)}</div>
                    <div><i class="fas fa-clock"></i> 上次观看时间: ${formatDateTimeValue(episode.LastWatched)}</div>
                    <div><i class="fas fa-cloud"></i> 上次观看时间（云端）: ${formatDateTimeValue(episode.LastWatchedCloud)}</div>
                </div>
                </details><div class="local-files">
                    ${buildFilesHtml(episode.LocalMatchedFiles || [])}
                </div>
            `;
            episodeList.appendChild(li);
        });

        window.EditionNav?.episodeReady(episodeList,lastWatchedElement);
    }
    function updateSeasonTabState() {
        var seasonTabs = document.getElementById('seasonTabs');
        Array.prototype.slice.call(seasonTabs.querySelectorAll('.season-tab')).forEach(function (tab) {
            tab.classList.toggle('active', tab.getAttribute('data-season-id') === String(currentModalState.activeSeasonId));
        });
    }

    function buildModalState(animeId, response, bangumiMeta, libraryResponse) {
        var officialEpisodes = response && response.Episodes ? response.Episodes : [];
        var officialGroups = buildSeasonGroups(officialEpisodes);
        var fallbackGroups = buildFallbackSeasonGroups(animeId, libraryResponse);
        var mergedGroups = mergeSeasonGroups(officialGroups, fallbackGroups);
        var lastWatchedState = findLastWatchedEpisode(officialEpisodes);
        var activeSeasonId = determineInitialSeasonId(officialGroups, mergedGroups, lastWatchedState.episode);

        return {
            animeId: animeId,
            bangumiMeta: bangumiMeta,
            seasons: mergedGroups,
            activeSeasonId: activeSeasonId,
            lastWatchedEpisodeId: lastWatchedState.episode ? String(lastWatchedState.episode.EpisodeId) : null,
            watchedAt:lastWatchedState.time,
            lastWatchedInfoHtml: buildLastWatchedInfoHtml(lastWatchedState.episode, lastWatchedState.time, lastWatchedState.isCloudTime)
        };
    }

    function buildSeasonGroups(episodes) {
        var groups = {};
        var order = [];

        (episodes || []).forEach(function (episode) {
            var seasonId = normalizeSeasonId(episode.SeasonId);
            if (!groups[seasonId]) {
                groups[seasonId] = [];
                order.push(seasonId);
            }
            groups[seasonId].push(episode);
        });

        order.sort(compareSeasonIds);
        Object.keys(groups).forEach(function (seasonId) {
            groups[seasonId].sort(compareEpisodes);
        });

        return { groups: groups, order: order };
    }

    function buildFallbackSeasonGroups(animeId, libraryResponse) {
        var groups = {};
        var order = [];
        var episodeMap = {};

        (libraryResponse || []).forEach(function (file) {
            if (String(file.AnimeId) !== String(animeId)) {
                return;
            }

            var seasonId = inferSeasonIdFromFile(file) || 'special';
            if (!groups[seasonId]) {
                groups[seasonId] = [];
                order.push(seasonId);
            }

            var episodeKey = String(file.EpisodeId);
            if (!episodeMap[seasonId]) {
                episodeMap[seasonId] = {};
            }

            if (!episodeMap[seasonId][episodeKey]) {
                episodeMap[seasonId][episodeKey] = {
                    SeasonId: seasonId,
                    EpisodeId: file.EpisodeId,
                    EpisodeTitle: normalizeFallbackEpisodeTitle(file.EpisodeTitle),
                    EpisodeNumber: inferEpisodeNumberFromFile(file),
                    LastWatched: null,
                    LastWatchedCloud: null,
                    AirDate: null,
                    AirStatus: 0,
                    LocalMatchedExists: true,
                    LocalMatchedFiles: []
                };
                groups[seasonId].push(episodeMap[seasonId][episodeKey]);
            }

            episodeMap[seasonId][episodeKey].LocalMatchedFiles.push({
                Id: file.Id,
                Name: file.Name
            });
        });

        order.sort(compareSeasonIds);
        Object.keys(groups).forEach(function (seasonId) {
            groups[seasonId].sort(compareEpisodes);
        });

        return { groups: groups, order: order };
    }

    function mergeSeasonGroups(officialGroups, fallbackGroups) {
        var groups = {};
        var order = [];

        officialGroups.order.forEach(function (seasonId) {
            groups[seasonId] = mergeEpisodeArrays(officialGroups.groups[seasonId], fallbackGroups.groups[seasonId] || []);
            order.push(seasonId);
        });

        fallbackGroups.order.forEach(function (seasonId) {
            if (!groups[seasonId]) {
                groups[seasonId] = fallbackGroups.groups[seasonId];
                order.push(seasonId);
            }
        });

        order.sort(compareSeasonIds);
        return { groups: groups, order: order };
    }

    function mergeEpisodeArrays(officialEpisodes, fallbackEpisodes) {
        var merged = [];
        var byId = {};

        (officialEpisodes || []).forEach(function (episode) {
            var copy = Object.assign({}, episode);
            copy.LocalMatchedFiles = (episode.LocalMatchedFiles || []).slice();
            byId[String(copy.EpisodeId)] = copy;
            merged.push(copy);
        });

        (fallbackEpisodes || []).forEach(function (fallbackEpisode) {
            var existing = byId[String(fallbackEpisode.EpisodeId)];
            if (existing) {
                if (!existing.LocalMatchedFiles || !existing.LocalMatchedFiles.length) {
                    existing.LocalMatchedFiles = (fallbackEpisode.LocalMatchedFiles || []).slice();
                    existing.LocalMatchedExists = existing.LocalMatchedFiles.length > 0;
                }
                return;
            }
            merged.push(fallbackEpisode);
        });

        merged.sort(compareEpisodes);
        return merged;
    }

    function findLastWatchedEpisode(episodes) {
        var lastWatchedEpisode = null;
        var lastWatchedTime = null;
        var isCloudTime = false;

        (episodes || []).forEach(function (episode) {
            var localTime = episode.LastWatched ? new Date(episode.LastWatched) : null;
            var cloudTime = episode.LastWatchedCloud ? new Date(episode.LastWatchedCloud) : null;
            var episodeLastTime = null;
            var episodeIsCloud = false;

            if (localTime && cloudTime) {
                if (cloudTime > localTime) {
                    episodeLastTime = cloudTime;
                    episodeIsCloud = true;
                } else {
                    episodeLastTime = localTime;
                }
            } else if (cloudTime) {
                episodeLastTime = cloudTime;
                episodeIsCloud = true;
            } else if (localTime) {
                episodeLastTime = localTime;
            }

            if (episodeLastTime && (!lastWatchedTime || episodeLastTime > lastWatchedTime)) {
                lastWatchedTime = episodeLastTime;
                lastWatchedEpisode = episode;
                isCloudTime = episodeIsCloud;
            }
        });

        return { episode: lastWatchedEpisode, time: lastWatchedTime, isCloudTime: isCloudTime };
    }

    function buildLastWatchedInfoHtml(lastWatchedEpisode, lastWatchedTime, isCloudTime) {
        if (!lastWatchedEpisode || !lastWatchedTime) {
            return '';
        }
        var sourceStr = isCloudTime ? '云端' : '本地';
        return `<i class="fas fa-history"></i> 上次观看: ${edText(lastWatchedEpisode.EpisodeTitle)} (${sourceStr}, ${lastWatchedTime.toLocaleString()})`;
    }

    function buildFilesHtml(files) {
        if (!files.length) {
            return '<div class="no-local-files"><i class="fas fa-folder-open"></i> 当前季暂无匹配到的本地文件</div>';
        }

        return files.map(function (file) {
            var thumbnailUrl = `/api/v1/image/id/${encodeURIComponent(file.Id)}`;
            return `
                <a href="video.html?id=${encodeURIComponent(file.Id)}" target="${useWeb3Desktop() ? '_self' : '_blank'}" class="file-item-link" title="${edText(file.Name)}" data-route-morph="video">
                    <img src="${thumbnailUrl}" alt="${edText(file.Name)}" class="file-thumbnail"
                         onerror="this.onerror=null; this.src='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22%3E%3Crect fill=%22%23f0f0f0%22 width=%22100%22 height=%22100%22/%3E%3Ctext x=%2250%25%22 y=%2250%25%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 fill=%22%23999%22 font-size=%2214%22%3E无缩略图%3C/text%3E%3C/svg%3E';">
                    <div class="file-item-info">
                        <i class="fas fa-file-video"></i> ${edText(file.Name)}
                    </div>
                </a>
            `;
        }).join('');
    }

    function buildStatusIcon(episode) {
        if (episode.AirStatus === 1) return '<i class="fas fa-check-circle status-icon watched"></i>';
        if (episode.AirStatus === 2) return '<i class="fas fa-clock status-icon not-aired"></i>';
        return '<i class="fas fa-minus-circle status-icon not-watched"></i>';
    }

    function formatEpisodeHeading(episode) {
        var prefix = episode.EpisodeNumber ? episode.EpisodeNumber + ' - ' : '';
        var name=String(episode.EpisodeTitle || '未知剧集');
            var leading=name.match(/^\s*第\s*(\d+)\s*[话話集]/);
            return leading && Number(leading[1])===Number(episode.EpisodeNumber) ? name : prefix+name;
    }

    function formatDateValue(value) {
        return MediaCalendar.formatDate(value);
    }

    function formatDateTimeValue(value) {
        return MediaCalendar.formatDateTime(value);
    }

    function collectSeasonIds(episodes) {
        var seasonMap = {};
        (episodes || []).forEach(function (episode) {
            seasonMap[normalizeSeasonId(episode.SeasonId)] = true;
        });
        return Object.keys(seasonMap);
    }

    function normalizeSeasonId(seasonId) {
        if (seasonId === null || seasonId === undefined || seasonId === '') return 'special';
        return String(seasonId);
    }

    function inferSeasonIdFromFile(file) {
        var titleMatch = (file.EpisodeTitle || '').match(/第\s*(\d+)\s*季/i);
        if (titleMatch) return String(parseInt(titleMatch[1], 10));
        var nameMatch = (file.Name || '').match(/S(\d{1,2})E\d{1,2}/i);
        if (nameMatch) return String(parseInt(nameMatch[1], 10));
        return null;
    }

    function inferEpisodeNumberFromFile(file) {
        var titleMatch = (file.EpisodeTitle || '').match(/\((\d+)\)/);
        if (titleMatch) return String(parseInt(titleMatch[1], 10));
        var nameMatch = (file.Name || '').match(/S\d{1,2}E(\d{1,2})/i);
        if (nameMatch) return String(parseInt(nameMatch[1], 10));
        return '';
    }

    function normalizeFallbackEpisodeTitle(title) {
        if (!title) return '未知剧集';
        return title.replace(/^第\s*\d+\s*季\s*\(\d+\)\s*/, '');
    }

    function determineInitialSeasonId(officialGroups, mergedGroups, lastWatchedEpisode) {
        if (lastWatchedEpisode && lastWatchedEpisode.SeasonId !== undefined && lastWatchedEpisode.SeasonId !== null) {
            return normalizeSeasonId(lastWatchedEpisode.SeasonId);
        }
        if (officialGroups.order.length) return officialGroups.order[0];
        return mergedGroups.order.length ? mergedGroups.order[0] : null;
    }

    function compareSeasonIds(a, b) {
        var aNum = a === 'special' ? Number.MAX_SAFE_INTEGER : parseInt(a, 10);
        var bNum = b === 'special' ? Number.MAX_SAFE_INTEGER : parseInt(b, 10);
        return aNum - bNum;
    }

    function compareEpisodes(a, b) {
        var aNumber = parseInt(a.EpisodeNumber, 10);
        var bNumber = parseInt(b.EpisodeNumber, 10);
        if (!isNaN(aNumber) && !isNaN(bNumber) && aNumber !== bNumber) {
            return aNumber - bNumber;
        }
        return String(a.EpisodeId).localeCompare(String(b.EpisodeId));
    }

    function formatSeasonLabel(seasonId) {
        return seasonId === 'special' ? '特别篇' : `第${seasonId}季`;
    }
});
