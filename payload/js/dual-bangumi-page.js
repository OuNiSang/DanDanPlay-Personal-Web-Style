    var bangumiListApi = window.Web1PageValues.BangumiListApi;
    var bangumiDetailsApiTemplate = window.Web1PageValues.BangumiDetailsApi;
    var bangumiList = [];
    var bangumiMapById = {};
    var bangumiSearchRecords = [];
    var currentModalState = null;
    var libraryFallbackPromise = null;
    var groupAnchorMap = {};
    var currentNav = (new URLSearchParams(window.location.search).get('nav') || '').toLowerCase();
    var listRequest = null;
    var modalRequest = null;
    var modalRequestSerial = 0;
    var modalOpen = false;
    var modalReturnFocus = null;
    var modalBackgroundState = null;
    var modalScrollFrame = 0;
    var librarySnapshotPinned = false;
    var libraryLoadRun = 0;
    var editionListReady = false;
    var libraryPageActive = true;
    var libraryAiringItems = [];
    var libraryAiringLoaded = false;
    var libraryAiringRequests = [];
    var libraryAiringHydratingRun = null;
    var libraryAiringTimer = 0;
    var libraryPaintTimer = 0;
    var libraryAppendSerial = 0;

    var viewPresentations = {
        lastplay: ['fa-circle-play', '观看动态', '从上次停下的位置继续，观看进度会直接显示在卡片上。'],
        lastupdate: ['fa-clock-rotate-left', '最近更新', '按最近已到日期边界的正片分组，日期以设备当地时间显示。'],
        lastadd: ['fa-bookmark', '关注动态', '最近关注与新加入媒体库的作品，按时间自然归档。'],
        season: ['fa-calendar-days', '季度归档', '按播出季度浏览收藏，快速定位每一季的作品。'],
        name: ['fa-arrow-down-a-z', '名称索引', '按作品名称浏览媒体库，在完整海报墙中快速定位。'],
        category: ['fa-shapes', '类型索引', '按题材和类型分组浏览，发现同类作品之间的关联。'],
        rating: ['fa-ranking-star', '收藏排行', '按照媒体库评分分组排列，醒目的序号帮助快速比较。']
    };

    $(document).ready(function () {
        applyViewPresentation();
        $('#loadingIndicator').show();
        $('#posterGrid').hide();

        loadBangumiList();

        $('#retryLoadBtn').on('click', loadBangumiList);

        $('#searchInput').on('input', function () {
            renderLibrarySearch($(this).val());
        });

        $('#quickNavToggle').click(function () {
            $('#quickNav').toggleClass('collapsed');
            var collapsed = $('#quickNav').hasClass('collapsed');
            var icon = $('#quickNavToggle i');
            $(this).attr('aria-expanded', collapsed ? 'false' : 'true')
                .attr('aria-label', collapsed ? '展开快速索引' : '收起快速索引');
            if (collapsed) {
                icon.removeClass('fa-angle-right').addClass('fa-angle-left');
            } else {
                icon.removeClass('fa-angle-left').addClass('fa-angle-right');
            }
        });
    });

    function isObjectList(value) {
        return Array.isArray(value) && value.every(function (item) {
            return item && typeof item === 'object' && !Array.isArray(item);
        });
    }

    function showLibraryLoadError(xhr, message) {
        $('#posterGrid').attr('aria-busy','false');
        $('#loadingIndicator, #posterGrid, #emptyState').hide();
        $('#errorMessage').text(DandanApp.describeError(xhr, message || '无法加载番剧列表，请稍后重试。'));
        $('#errorState').show();
    }

    function loadBangumiList() {
        var runId = ++libraryLoadRun;
        editionListReady = false;
        $('#posterGroups,#quickNav').empty();
        $('#posterGrid').attr('aria-busy','true');
        libraryPageActive = true;
        librarySnapshotPinned = false;
        abortLibraryAiringRequests();
        libraryAiringItems = [];
        libraryAiringLoaded = false;
        if (listRequest) listRequest.abort();
        if (window.MediaAvailability) MediaAvailability.reset();
        $('#loadingIndicator').show();
        $('#posterGrid, #emptyState, #errorState').hide();
        DandanApp.setBusy(document.getElementById('retryLoadBtn'), true, '加载中');

        listRequest = $.ajax({
            url: bangumiListApi,
            method: 'GET',
            dataType: 'json',
            timeout: 12000,
            success: function (response) {
                if (runId !== libraryLoadRun || !libraryPageActive) return;
                if (!isObjectList(response)) {
                    showLibraryLoadError(null, '服务器返回的作品列表格式无效，请重试。');
                    return;
                }
                var items = response;
                if (isRecentUpdateNav()) {
                    libraryAiringItems = prepareLibraryAiringItems(items, new Date());
                    libraryAiringLoaded = true;
                    syncLibraryAiringDates();
                    resumeLibraryAiringDates();
                } else {
                    applyBangumiList(items);
                }
                if (window.RecentPlayRefresh && isRecentPlayNav()) {
                    RecentPlayRefresh.hydrate(bangumiList, bangumiDetailsApiTemplate, {
                        limit: 16,
                        concurrency: 4,
                        timeout: 3500
                    }).then(function (freshItems) {
                        if (runId !== libraryLoadRun || !libraryPageActive) return;
                        applyBangumiList(freshItems);
                    });
                }
            },
            error: function (xhr, status) {
                if (status === 'abort' || runId !== libraryLoadRun || !libraryPageActive) return;
                showLibraryLoadError(xhr);
            },
            complete: function () {
                if (runId !== libraryLoadRun || !libraryPageActive) return;
                listRequest = null;
                DandanApp.setBusy(document.getElementById('retryLoadBtn'), false);
            }
        });
    }

    function captureLibraryViewport() {
        var cards = Array.from(document.querySelectorAll('#posterGroups .poster-item'));
        var focusedCard = cards.find(function (card) { return card.contains(document.activeElement); });
        var anchor = focusedCard;
        if (!anchor || anchor.getBoundingClientRect().bottom <= 0 || anchor.getBoundingClientRect().top >= window.innerHeight) {
            anchor = cards.find(function (card) {
                var bounds = card.getBoundingClientRect();
                return bounds.bottom > 0 && bounds.top < window.innerHeight;
            });
        }
        if (!anchor && !focusedCard) return null;
        var scroller = anchor && anchor.parentElement;
        while (scroller && scroller !== document.body && scroller !== document.documentElement) {
            if (/(auto|scroll)/.test(window.getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight + 1) break;
            scroller = scroller.parentElement;
        }
        var scrollOwner = scroller && scroller !== document.body && scroller !== document.documentElement ? scroller : null;
        // The untouched first render should settle at the page header. Only
        // preserve an established scroll position or an actual focused card.
        if (!focusedCard && !(scrollOwner ? scrollOwner.scrollTop : window.scrollY)) return null;
        return {
            anchorId: anchor && anchor.dataset.animeId,
            top: anchor && anchor.getBoundingClientRect().top,
            focusedId: focusedCard && focusedCard.dataset.animeId,
            scroller: scrollOwner
        };
    }

    function restoreLibraryViewport(snapshot) {
        if (!snapshot) return;
        var cards = Array.from(document.querySelectorAll('#posterGroups .poster-item'));
        var focusedCard = cards.find(function (card) { return card.dataset.animeId === snapshot.focusedId; });
        if (!focusedCard && snapshot.focusedId && !modalOpen) {
            var distance = Infinity;
            cards.forEach(function (card) {
                var bounds = card.getBoundingClientRect();
                if (bounds.bottom <= 0 || bounds.top >= window.innerHeight) return;
                var nextDistance = Math.abs(bounds.top - (snapshot.top || 0));
                if (nextDistance < distance) { focusedCard = card; distance = nextDistance; }
            });
            if (!focusedCard) {
                var search = document.getElementById('searchInput');
                focusedCard = search && search.offsetParent !== null ? search : document.getElementById('emptyState');
                if (focusedCard && focusedCard.id === 'emptyState') focusedCard.setAttribute('tabindex', '-1');
            }
        }
        if (focusedCard && !modalOpen && !focusedCard.contains(document.activeElement)) {
            // A replaced card is already focused in the user's mental model.
            // Apply that state before measuring its anchor, without replaying
            // the CSS focus lift and drifting several pixels after restoration.
            var transition = focusedCard.style.transition;
            focusedCard.style.transition = 'none';
            focusedCard.focus({ preventScroll: true });
            focusedCard.getBoundingClientRect();
            focusedCard.style.transition = transition;
        }
        var anchor = cards.find(function (card) { return card.dataset.animeId === snapshot.anchorId; });
        if (anchor) {
            var offset = anchor.getBoundingClientRect().top - snapshot.top;
            if (Math.abs(offset) > 0.5) {
                if (snapshot.scroller && snapshot.scroller.isConnected) snapshot.scroller.scrollTop += offset;
                else window.scrollTo({ top: window.scrollY + offset, left: window.scrollX, behavior: 'instant' });
            }
        }
    }

    function applyBangumiList(items) {
        editionListReady = true;
        $('#posterGrid').attr('aria-busy','false');
        // Capture only around this background metadata application. Explicit
        // search, navigation and list reloads retain their own focus behavior.
        var viewport = captureLibraryViewport();
        bangumiList = isRecentUpdateNav() ? MediaCalendar.localizeAiringList(items, new Date()) :
            MediaCalendar.localizeList(items, isRecentPlayNav() ? 'lastplay' : currentNav);
        bangumiMapById = {};
        bangumiList.forEach(function (bangumi) {
            bangumiMapById[String(bangumi.AnimeId)] = bangumi;
        });
        bangumiSearchRecords = bangumiList.map(buildBangumiSearchRecord);
        $('#loadingIndicator').hide();
        $('#errorState').hide();
        // Only a direct Rhine wall with its renderer already present can opt
        // out. The normal list, including its existing scroll snapshot, stays
        // untouched when switching from an already rendered library.
        if (rhineGridDeferred()) {
            window.EditionNav?.afterResults();
            return;
        }
        if (librarySnapshotPinned) {
            // Keep the browsing snapshot alive after opening a dossier, including
            // hydration that arrives after it closes. Metadata can update in
            // place; the next search/list load uses the refreshed order.
            var removed = false;
            var restoreFocus = false;
            document.querySelectorAll('#posterGroups .poster-item').forEach(function (card) {
                var item = bangumiMapById[card.dataset.animeId];
                if (!item) {
                    if (isRecentUpdateNav()) {
                        if (modalReturnFocus && card.contains(modalReturnFocus)) modalReturnFocus = null;
                        if (!modalOpen && card.contains(document.activeElement)) restoreFocus = true;
                        card.remove();
                        removed = true;
                    }
                    return;
                }
                var watched = Number(item.EpisodeWatched) || 0;
                var total = Number(item.EpisodeTotal) || 0;
                var caption = card.querySelector('.poster-info p');
                var progress = (total > 0 ? Math.max(0, Math.min(100, Math.round(watched / total * 100))) : 0) + '%';
                card.setAttribute('aria-description', getCardWatchDescription(item));
                card.dataset.watch = [watched,total].join('/');
                card.dataset.edRating = item.Rating || '';
                card.dataset.local = item.VideoFileCount ?? item.EpisodeLocal ?? item.LocalFileCount ?? '';
                if (card.style.getPropertyValue('--watch-progress') !== progress) card.style.setProperty('--watch-progress', progress);
                if (caption.textContent !== (item.Details || '')) caption.textContent = item.Details || '';
            });
            var added = false;
            if (isRecentUpdateNav()) {
                var presentIds = Object.create(null);
                document.querySelectorAll('#posterGroups .poster-item').forEach(function (card) {
                    presentIds[card.dataset.animeId] = true;
                });
                var newlyEligible = searchBangumi($('#searchInput').val()).filter(function (item) {
                    return !presentIds[String(item.AnimeId)];
                });
                if (newlyEligible.length) {
                    renderBangumiList(newlyEligible, { append: true });
                    added = true;
                }
            }
            if (removed || added) reconcilePinnedLibrarySnapshot(restoreFocus);
            window.EditionShelf?.refresh();
        } else {
            renderLibrarySearch($('#searchInput').val());
        }
        restoreLibraryViewport(viewport);
    }

    // A breakpoint change calls both renderers directly, bypassing list
    // hydration. Keep this check at each boundary until the wall is dismissed.
    function rhineGridDeferred() {
        return window.Web1Edition === 'b' && document.getElementById('posterGrid')?.hasAttribute('data-rw-deferred');
    }

    function reconcilePinnedLibrarySnapshot(restoreFocus) {
        // Expired eligibility overrides pinning, but surviving nodes stay in
        // their browsing positions. Counts and anchors describe that snapshot.
        var groups = Array.from(document.querySelectorAll('#posterGroups .poster-group')).filter(function (group) {
            if (group.querySelectorAll('.poster-item').length) return true;
            group.remove();
            return false;
        });
        var visibleItems = [];
        groupAnchorMap = {};
        groups.forEach(function (group, index) {
            var cards = Array.from(group.querySelectorAll('.poster-item'));
            var count = group.querySelector('.poster-group__count');
            if (group.dataset.focusNumber) {
                group.dataset.focusNumber = String(index + 1).padStart(2, '0');
                group.dataset.focusMeta = '第 ' + (index + 1) + ' / ' + groups.length + ' · ' + cards.length + ' 部';
                if (count) count.textContent = '页码  ' + String(index + 1).padStart(2, '0') + ' / ' + String(groups.length).padStart(2, '0');
            } else if (count) count.textContent = cards.length + ' 部';
            cards.forEach(function (card) {
                var item = bangumiMapById[card.dataset.animeId];
                var name = card.dataset.sourceGroup || item.GroupName || '未分组';
                if (!groupAnchorMap[name]) groupAnchorMap[name] = group.id;
                visibleItems.push(Object.assign({}, item, { GroupName: name }));
            });
        });
        renderQuickNav(visibleItems);
        updateLibrarySummary(visibleItems.length, countGroups(visibleItems));
        $('#emptyState').toggle(visibleItems.length === 0);
        $('#posterGrid').toggle(visibleItems.length > 0);
        if (modalOpen && (!modalReturnFocus || !modalReturnFocus.isConnected)) {
            modalReturnFocus = document.querySelectorAll('#posterGroups .poster-item')[0] || document.getElementById('searchInput');
        } else if (!modalOpen && restoreFocus) {
            var focusTarget = document.querySelectorAll('#posterGroups .poster-item')[0] || document.getElementById('searchInput');
            focusTarget.focus({ preventScroll: true });
        }
        if (window.MediaAvailability) MediaAvailability.prune();
        if (window.Web1V3LibraryMotion) Web1V3LibraryMotion.refresh();
    }

    function isRecentUpdateNav() {
        return currentNav === 'lastupdate' || /(?:nav[=:])lastupdate/i.test(bangumiListApi || '');
    }

    function prepareLibraryAiringItems(items, now) {
        return (items || []).map(function (item) {
            var copy = Object.assign({}, item);
            if (!MediaCalendar.needsAiringDetails(item, now)) return copy;
            copy.__airingDates = [];
            copy.__airingState = item.AnimeId == null || String(item.AnimeId) === '' ? 'unavailable' : 'pending';
            return copy;
        });
    }

    function abortLibraryAiringRequests() {
        window.clearTimeout(libraryPaintTimer);
        libraryPaintTimer = 0;
        window.clearTimeout(libraryAiringTimer);
        libraryAiringTimer = 0;
        libraryAiringHydratingRun = null;
        var requests = libraryAiringRequests;
        libraryAiringRequests = [];
        requests.forEach(function (request) { request.abort(); });
    }

    function syncLibraryAiringDates() {
        window.clearTimeout(libraryPaintTimer);
        libraryPaintTimer = 0;
        if (!isRecentUpdateNav() || !libraryPageActive || !libraryAiringLoaded) return;
        // Keep the complete source, including not-yet-due episodes. The shared
        // adapter filters the view only, so a source boundary can restore them.
        applyBangumiList(libraryAiringItems);
        window.clearTimeout(libraryAiringTimer);
        var delay = MediaCalendar.msUntilNextAiringChange(libraryAiringItems, new Date());
        if (delay !== null) libraryAiringTimer = window.setTimeout(syncLibraryAiringDates, delay + 20);
    }

    function resumeLibraryAiringDates() {
        if (!isRecentUpdateNav() || !libraryPageActive || libraryAiringHydratingRun === libraryLoadRun) return;
        var jobs = [];
        var byId = Object.create(null);
        libraryAiringItems.forEach(function (item, index) {
            if (item.__airingState !== 'pending' || item.AnimeId == null) return;
            var id = String(item.AnimeId);
            if (!id) return;
            if (!byId[id]) {
                byId[id] = { id: id, indices: [] };
                jobs.push(byId[id]);
            }
            byId[id].indices.push(index);
        });
        if (!jobs.length) return;
        hydrateLibraryAiringDates(jobs, libraryLoadRun);
    }

    function hydrateLibraryAiringDates(jobs, runId) {
        var cursor = 0;
        var active = 0;
        libraryAiringHydratingRun = runId;
        function isCurrent() { return runId === libraryLoadRun && libraryPageActive; }
        function applyDetails(job, response) {
            if (!isCurrent()) return;
            job.indices.forEach(function (index) {
                var item = libraryAiringItems[index];
                if (item && String(item.AnimeId) === job.id && item.__airingState === 'pending') {
                    libraryAiringItems[index] = MediaCalendar.withAiringDates(item, response, 'china-calendar');
                }
            });
        }
        function start(job) {
            active += 1;
            var request = $.ajax({
                url: bangumiDetailsApiTemplate.replace('{id}', encodeURIComponent(job.id)),
                method: 'GET',
                cache: false,
                timeout: 8000,
                success: function (response) { applyDetails(job, response); },
                error: function (xhr, status) { if (status !== 'abort') applyDetails(job, null); },
                complete: function () {
                    active -= 1;
                    var index = libraryAiringRequests.indexOf(request);
                    if (index >= 0) libraryAiringRequests.splice(index, 1);
                    if (!isCurrent()) return;
                    pump();
                    if (!active && cursor === jobs.length) syncLibraryAiringDates();
                    else if (!libraryPaintTimer) libraryPaintTimer = window.setTimeout(function () {
                        libraryPaintTimer = 0;
                        if (isCurrent()) syncLibraryAiringDates();
                    },300);
                }
            });
            libraryAiringRequests.push(request);
        }
        function pump() {
            if (!isCurrent()) return;
            while (active < 3 && cursor < jobs.length) start(jobs[cursor++]);
            if (!active && cursor === jobs.length) libraryAiringHydratingRun = null;
        }
        pump();
    }

    window.addEventListener('pagehide', function () {
        if (!isRecentUpdateNav()) return;
        libraryPageActive = false;
        libraryLoadRun += 1;
        abortLibraryAiringRequests();
        if (listRequest) listRequest.abort();
        listRequest = null;
    });
    window.addEventListener('pageshow', function (event) {
        if (!isRecentUpdateNav()) return;
        libraryPageActive = true;
        if (event.persisted && !libraryAiringLoaded) { loadBangumiList(); return; }
        syncLibraryAiringDates();
        if (event.persisted) resumeLibraryAiringDates();
    });
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) syncLibraryAiringDates();
    });

    function normalizeSearchText(value) {
        var text = String(value == null ? '' : value);
        if (typeof text.normalize === 'function') text = text.normalize('NFKC');
        return text.toLowerCase().replace(/[\s\p{P}\p{S}_]+/gu, '');
    }

    function getSearchTitleSource(bangumi) {
        return [
            bangumi.Title,
            bangumi.Name,
            bangumi.NameCn,
            bangumi.OriginalTitle,
            bangumi.Aliases,
            bangumi.GroupName
        ].filter(Boolean).join(' ');
    }

    function getSearchLiteralSource(bangumi) {
        return [getSearchTitleSource(bangumi), bangumi.Details].filter(Boolean).join(' ');
    }

    function toPinyin(value, initials) {
        if (!window.pinyinPro || typeof window.pinyinPro.pinyin !== 'function') return '';
        try {
            return window.pinyinPro.pinyin(String(value || ''), {
                pattern: initials ? 'first' : 'pinyin',
                toneType: 'none',
                type: 'string',
                separator: '',
                nonZh: 'consecutive',
                v: true
            });
        } catch (error) {
            return '';
        }
    }

    function buildBangumiSearchRecord(bangumi, index) {
        var titleSource = getSearchTitleSource(bangumi);
        return {
            bangumi: bangumi,
            index: index,
            literal: normalizeSearchText(getSearchLiteralSource(bangumi)),
            titleLiteral: normalizeSearchText(titleSource),
            pinyin: normalizeSearchText(toPinyin(titleSource, false)),
            initials: normalizeSearchText(toPinyin(titleSource, true))
        };
    }

    function boundedEditDistance(left, right, limit) {
        if (Math.abs(left.length - right.length) > limit) return limit + 1;
        var previous = [];
        var current = [];
        var column;
        for (column = 0; column <= right.length; column += 1) previous[column] = column;

        for (var row = 1; row <= left.length; row += 1) {
            current[0] = row;
            var rowMinimum = current[0];
            for (column = 1; column <= right.length; column += 1) {
                var cost = left.charAt(row - 1) === right.charAt(column - 1) ? 0 : 1;
                current[column] = Math.min(
                    previous[column] + 1,
                    current[column - 1] + 1,
                    previous[column - 1] + cost
                );
                rowMinimum = Math.min(rowMinimum, current[column]);
            }
            if (rowMinimum > limit) return limit + 1;
            var swap = previous;
            previous = current;
            current = swap;
        }
        return previous[right.length];
    }

    function fuzzyDistance(query, candidate, limit) {
        if (!candidate || query.length < 3) return limit + 1;
        if (candidate.length <= query.length + limit) {
            return boundedEditDistance(query, candidate, limit);
        }

        var best = limit + 1;
        var minLength = Math.max(1, query.length - limit);
        var maxLength = Math.min(candidate.length, query.length + limit);
        var anchorLength = Math.min(3, Math.max(2, query.length - limit));
        var anchor = query.slice(0, anchorLength);
        var anchorIndex = candidate.indexOf(anchor);
        // Long unrelated titles used to create every possible substring and
        // run edit distance against all of them. A typo-tolerant candidate
        // must at least share the stable leading anchor; exact substring and
        // subsequence matching are handled before/after this path.
        if (anchorIndex < 0) return best;
        var startMinimum = Math.max(0, anchorIndex - limit);
        var startMaximum = Math.min(candidate.length - minLength, anchorIndex + limit);
        for (var length = minLength; length <= maxLength; length += 1) {
            for (var start = startMinimum; start <= startMaximum && start + length <= candidate.length; start += 1) {
                best = Math.min(best, boundedEditDistance(query, candidate.slice(start, start + length), limit));
                if (best === 0) return 0;
            }
        }
        return best;
    }

    function subsequenceGap(query, candidate) {
        if (!candidate || query.length < 2) return -1;
        var cursor = 0;
        var first = -1;
        for (var index = 0; index < candidate.length && cursor < query.length; index += 1) {
            if (candidate.charAt(index) !== query.charAt(cursor)) continue;
            if (first < 0) first = index;
            cursor += 1;
        }
        return cursor === query.length ? candidate.length - query.length + Math.max(0, first) : -1;
    }

    function scoreSearchRecord(record, query) {
        var exactFields = [record.literal, record.pinyin, record.initials];
        var fuzzyFields = [record.titleLiteral, record.pinyin, record.initials];
        var best = Infinity;
        exactFields.forEach(function (field, fieldIndex) {
            if (!field) return;
            if (field === query) best = Math.min(best, fieldIndex);
            else if (field.indexOf(query) === 0) best = Math.min(best, 10 + fieldIndex);
            else if (field.indexOf(query) >= 0) best = Math.min(best, 20 + fieldIndex);
        });
        if (isFinite(best)) return best;

        var limit = query.length >= 8 ? 2 : 1;
        // Fuzzy matching is intentionally title-only. Running edit-distance
        // windows over long synopsis text makes each keystroke quadratic and
        // can also surface semantically unrelated works that merely mention
        // the query in their description.
        fuzzyFields.forEach(function (field, fieldIndex) {
            if (!field || field.indexOf(query.charAt(0)) < 0) return;
            var distance = fuzzyDistance(query, field, limit);
            if (distance <= limit) best = Math.min(best, 40 + distance * 4 + fieldIndex);
            var gap = subsequenceGap(query, field);
            if (gap >= 0) best = Math.min(best, 70 + Math.min(20, gap) + fieldIndex);
        });
        return best;
    }

    function searchBangumi(queryValue) {
        var query = normalizeSearchText(queryValue);
        if (!query) return bangumiList.slice();
        return bangumiSearchRecords.map(function (record) {
            return { record: record, score: scoreSearchRecord(record, query) };
        }).filter(function (entry) {
            return isFinite(entry.score);
        }).sort(function (left, right) {
            return left.score - right.score || left.record.index - right.record.index;
        }).map(function (entry) {
            return entry.record.bangumi;
        });
    }

    function renderLibrarySearch(queryValue) {
        if (!editionListReady) return;
        var filteredList = searchBangumi(queryValue);
        $('#emptyState').toggle(filteredList.length === 0);
        $('#posterGrid').toggle(filteredList.length > 0);
        renderBangumiList(filteredList);
        renderQuickNav(filteredList);
        updateLibrarySummary(filteredList.length, countGroups(filteredList));
            window.EditionNav?.afterResults();
    }

    window.Web1LibrarySearch = {
        normalize: normalizeSearchText,
        search: searchBangumi,
        render: renderLibrarySearch
    };

    function isRecentPlayNav() {
        return currentNav === 'lastplay' || /(?:nav[=:])lastplay/i.test(bangumiListApi || '');
    }

    function refreshBangumiListFromDetails(bangumi, response, sourceRun) {
        if (isRecentUpdateNav() && bangumi && libraryPageActive && sourceRun === libraryLoadRun) {
            libraryAiringItems = libraryAiringItems.map(function (item) {
                return String(item.AnimeId) === String(bangumi.AnimeId) ?
                    MediaCalendar.withAiringDates(item, response, 'china-calendar') : item;
            });
            syncLibraryAiringDates();
        }
        if (!window.RecentPlayRefresh || !bangumi) return;
        if (!RecentPlayRefresh.applyDetails(bangumi, response)) return;
        if (!isRecentPlayNav()) return;
        applyBangumiList(RecentPlayRefresh.sort(bangumiList));
    }

    function getCardWatchDescription(b) {
        var watched = Number(b.EpisodeWatched || 0);
        var total = Number(b.EpisodeTotal || 0);
        if (!Number.isFinite(watched) || !Number.isFinite(total) || watched < 0 || total <= 0) return '';
        return '观看进度 ' + watched + '/' + total;
    }

    function createPosterItem(bangumi, globalIndex, sourceGroup) {
        var watched = Number(bangumi.EpisodeWatched) || 0;
        var total = Number(bangumi.EpisodeTotal) || 0;
        var progress = total > 0 ? Math.max(0, Math.min(100, Math.round(watched / total * 100))) : 0;
        var posterItem = $('<div></div>')
            .addClass('poster-item')
            .attr('data-anime-id', String(bangumi.AnimeId))
            .attr('data-anime-title', bangumi.Title || '')
                .attr('data-watch', [watched,total].join('/'))
                .attr('data-local', bangumi.VideoFileCount ?? bangumi.EpisodeLocal ?? bangumi.LocalFileCount ?? '')
                .attr('data-ed-rating', bangumi.Rating || '')
            .attr('data-list-index', globalIndex)
            .attr('data-source-group', sourceGroup)
            .attr('role', 'button')
            .attr('tabindex', '0')
            .attr('aria-label', '查看 ' + (bangumi.Title || '') + ' 的剧集详情')
            .attr('aria-description', getCardWatchDescription(bangumi))
            .css('--watch-progress', progress + '%')
            .on('click', function () {
                showModal(String(bangumi.AnimeId), bangumi.Title);
            })
            .on('keydown', function (event) {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    showModal(String(bangumi.AnimeId), bangumi.Title);
                }
            });

        if (window.MediaAvailability) MediaAvailability.attach(posterItem[0], bangumi, bangumiDetailsApiTemplate);

        function placeholder(){
                if (posterItem.find('.ed-art-fallback').length) return;
                var art=$('<span></span>').attr('aria-hidden','true').addClass('ed-art-fallback');
                var title=String(bangumi.Title||'未命名作品').trim();
                $('<b></b>').text(Array.from(title)[0]||'影').appendTo(art);
                $('<small></small>').text('暂无封面').appendTo(art);
                art.prependTo(posterItem);
            }
            var posterImage = $('<img>')
            .attr('alt', bangumi.Title)
            .on('error', function () {
                    this.style.visibility='hidden';
                    placeholder();
                })
                .on('load',function(){
                    this.style.visibility='';
                    posterItem.find('.ed-art-fallback').remove();
                })
            .appendTo(posterItem);
        if (bangumi.Cover) {
            posterImage.attr('data-src', bangumi.Cover).addClass('lazyload');
        } else {
            placeholder();
            posterImage.css('visibility', 'hidden');
        }

        $('<span></span>')
            .addClass('poster-sheen')
            .attr('aria-hidden', 'true')
            .appendTo(posterItem);

        var posterInfo = $('<div></div>').addClass('poster-info').appendTo(posterItem);
        $('<span></span>').addClass('poster-source-group').text(sourceGroup).appendTo(posterInfo);
        $('<h3></h3>').text(bangumi.Title).attr('title', bangumi.Title).appendTo(posterInfo);
        $('<p></p>').text(bangumi.Details).appendTo(posterInfo);
        if (currentNav === 'rating') {
            $('<span></span>').addClass('poster-rating-position').text('排名 #' + (globalIndex + 1)).appendTo(posterInfo);
        }

        if (currentNav === 'lastplay') {
            $('<span></span>').addClass('poster-progress').attr('aria-hidden', 'true').appendTo(posterItem);
        }

        return posterItem;
    }

    function renderBangumiList(bangumiList, options) {
        if (rhineGridDeferred()) return;
        var append = Boolean(options && options.append);
        if (window.MediaAvailability) window.requestAnimationFrame(MediaAvailability.prune);
        var posterGroups = $('#posterGroups');
        if (!append) posterGroups.empty();
        var groups = groupBangumiItems(bangumiList);
        var archiveRecords = [];
        var globalIndex = append ? posterGroups.find('.poster-item').length : 0;
        var groupOffset = append ? posterGroups.children('.poster-group').length : 0;
        var spreadSize = 12;
        if (!append) groupAnchorMap = {};

        // Keep the existing grouped library untouched on the stable mobile path.
        // The spread compositor below is deliberately desktop-only.
        if (!window.Web1UiVersion || !window.Web1UiVersion.isV3Desktop()) {
            groups.forEach(function (group, groupIndex) {
                var existingGroup = append ? Array.from(document.querySelectorAll('#posterGroups .poster-group')).find(function (section) {
                    var title = section.querySelector('.group-name');
                    return title && title.textContent === group.name;
                }) : null;
                if (existingGroup) {
                    var existingGrid = $(existingGroup).find('.poster-group__grid');
                    group.items.forEach(function (bangumi) {
                        existingGrid.append(createPosterItem(bangumi, globalIndex++, group.name));
                    });
                    return;
                }
                var groupNumber = groupOffset + groupIndex;
                var groupKey = append ? 'snapshot-' + (++libraryAppendSerial) : String(groupNumber);
                var groupTitleId = 'group-title-' + groupKey;
                var groupSection = $('<section></section>')
                    .addClass('poster-group')
                    .attr('id', 'group-' + groupKey)
                    .attr('aria-labelledby', groupTitleId);
                var groupHeader = $('<header></header>').addClass('poster-group__header').appendTo(groupSection);
                $('<h2></h2>')
                    .addClass('group-name')
                    .text(group.name)
                    .attr('id', groupTitleId)
                    .appendTo(groupHeader);
                $('<span></span>')
                    .addClass('poster-group__count')
                    .text(group.items.length + ' 部')
                    .appendTo(groupHeader);
                var groupGrid = $('<div></div>').addClass('poster-group__grid').appendTo(groupSection);

                groupAnchorMap[group.name] = groupSection.attr('id');
                group.items.forEach(function (bangumi) {
                    groupGrid.append(createPosterItem(bangumi, globalIndex, group.name));
                    globalIndex += 1;
                });
                posterGroups.append(groupSection);
            });
            return;
        }

        groups.forEach(function (group, groupIndex) {
            group.items.forEach(function (bangumi) {
                archiveRecords.push({
                    bangumi: bangumi,
                    groupName: group.name,
                    groupIndex: groupIndex
                });
            });
        });

        var addedSpreads = Math.ceil(archiveRecords.length / spreadSize);
        var spreadCount = Math.max(1, groupOffset + addedSpreads);
        for (var addedIndex = 0; addedIndex < addedSpreads; addedIndex += 1) {
            var spreadIndex = groupOffset + addedIndex;
            var spreadItems = archiveRecords.slice(addedIndex * spreadSize, (addedIndex + 1) * spreadSize);
            var firstGroupName = spreadItems.length ? spreadItems[0].groupName : '未分组';
            var lastGroupName = spreadItems.length ? spreadItems[spreadItems.length - 1].groupName : firstGroupName;
            var spreadTitle = firstGroupName === lastGroupName ? firstGroupName : firstGroupName + ' - ' + lastGroupName;
            var spreadKey = append ? 'snapshot-' + (++libraryAppendSerial) : String(spreadIndex);
            var groupTitleId = 'archive-spread-title-' + spreadKey;
            var groupSection = $('<section></section>')
                .addClass('poster-group')
                .attr('id', 'archive-spread-' + spreadKey)
                .attr('aria-labelledby', groupTitleId)
                .attr('data-focus-number', String(spreadIndex + 1).padStart(2, '0'))
                .attr('data-focus-title', spreadTitle)
                .attr('data-focus-meta', '第 ' + (spreadIndex + 1) + ' / ' + spreadCount + ' · ' + spreadItems.length + ' 部');
            var groupHeader = $('<header></header>').addClass('poster-group__header').appendTo(groupSection);
            $('<h2></h2>')
                .addClass('group-name')
                .text(spreadTitle)
                .attr('id', groupTitleId)
                .appendTo(groupHeader);
            $('<span></span>')
                .addClass('poster-group__count')
                .text('页码  ' + String(spreadIndex + 1).padStart(2, '0') + ' / ' + String(spreadCount).padStart(2, '0'))
                .appendTo(groupHeader);
            var groupGrid = $('<div></div>').addClass('poster-group__grid').appendTo(groupSection);

            spreadItems.forEach(function (record) {
                if (!groupAnchorMap[record.groupName]) {
                    groupAnchorMap[record.groupName] = groupSection.attr('id');
                }
                groupGrid.append(createPosterItem(record.bangumi, globalIndex, record.groupName));
                globalIndex += 1;
            });
            posterGroups.append(groupSection);
        }
    }

    function renderQuickNav(bangumiList) {
        if (rhineGridDeferred()) return;
        var quickNav = $('#quickNav');
        var prior = document.activeElement;
        var active = quickNav[0].contains(prior);
        var tag = active && prior.textContent.trim();
        var offset = active && Array.prototype.indexOf.call(quickNav[0].children,prior);
        var pos = quickNav[0].scrollTop;
        quickNav.empty();

        groupBangumiItems(bangumiList).forEach(function (group, groupIndex) {
            var navLink = $('<a></a>')
                .attr('href', '#' + (groupAnchorMap[group.name] || 'archive-spread-0'));
            $('<i class="fas fa-angle-right" aria-hidden="true"></i>').appendTo(navLink);
            navLink.append(document.createTextNode(' ' + group.name));
            quickNav.append(navLink);
        });
        if (!quickNav[0].classList.contains('collapsed')) {
            quickNav[0].scrollTop = pos;
            if (active) {
                var nodes = Array.from(quickNav[0].children);
                var target = nodes.find(function(a){ return a.textContent.trim()===tag; }) ||
                    nodes[Math.min(offset,nodes.length-1)] || document.getElementById('searchInput');
                target.focus({preventScroll:true});
                if (quickNav[0].contains(target)) {
                    var item = target.getBoundingClientRect(), view = quickNav[0].getBoundingClientRect();
                    if (item.bottom>view.bottom || item.top<view.top) {
                        quickNav[0].scrollTop += item.top-view.top-(view.height-item.height)*.5;
                    }
                }
            }
        }
    }

    function groupBangumiItems(items) {
        var groups = [];
        var groupMap = {};
        (items || []).forEach(function (bangumi) {
            var groupName = bangumi.GroupName || '未分组';
            if (!groupMap[groupName]) {
                groupMap[groupName] = { name: groupName, items: [] };
                groups.push(groupMap[groupName]);
            }
            groupMap[groupName].items.push(bangumi);
        });
        return groups;
    }

    function countGroups(items) {
        return groupBangumiItems(items).length;
    }

    function updateLibrarySummary(itemCount, groupCount) {
        $('#librarySummary strong').text(itemCount);
        $('#librarySummary span').text(groupCount ? '部作品 · ' + groupCount + ' 个分组' : '部作品');
    }

    function applyViewPresentation() {
        var presentation = viewPresentations[currentNav];
        if (!presentation) return;
        $('#pageEyebrow').html('<i class="fas ' + presentation[0] + '" aria-hidden="true"></i> ' + presentation[1]);
        $('#pageDescription').text(presentation[2]);
    }

    function setModalOpen(open) {
        var modal = document.getElementById('bangumiModal');
        modal.setAttribute('aria-hidden', String(!open));
        if (modalOpen === open) return;
        modalOpen = open;
        var root = document.documentElement;
        if (open) {
            librarySnapshotPinned = true;
            modalReturnFocus = document.activeElement;
            var background = Array.from(document.querySelectorAll('main, .app-nav, #quickNavContainer'));
            modalBackgroundState = {
                overflow: root.style.overflow,
                gutter: root.style.scrollbarGutter,
                elements: background.map(function (element) { return { element: element, inert: element.inert }; })
            };
            if (window.innerWidth > root.clientWidth) root.style.scrollbarGutter = 'stable';
            root.style.overflow = 'hidden';
            background.forEach(function (element) { element.inert = true; });
            modal.querySelector('.close').focus({ preventScroll: true });
        } else {
            window.cancelAnimationFrame(modalScrollFrame);
            modalScrollFrame = 0;
            root.style.overflow = modalBackgroundState.overflow;
            root.style.scrollbarGutter = modalBackgroundState.gutter;
            modalBackgroundState.elements.forEach(function (entry) { entry.element.inert = entry.inert; });
            modalBackgroundState = null;
            if (modalReturnFocus && modalReturnFocus.isConnected) modalReturnFocus.focus({ preventScroll: true });
            modalReturnFocus = null;
        }
    }

    document.getElementById('episodeList').style.overscrollBehavior = 'contain';
    ['wheel', 'touchmove'].forEach(function (type) {
        document.getElementById('bangumiModal').addEventListener(type, function (event) {
            if (modalOpen && !document.getElementById('episodeList').contains(event.target)) event.preventDefault();
        }, { passive: false });
    });
    document.addEventListener('keydown', function (event) {
        if (!modalOpen) return;
        if (event.key === 'Escape') { event.preventDefault(); closeModal(); return; }
        if (event.key !== 'Tab') return;
        var focusable = Array.from(document.querySelectorAll('#bangumiModal a[href], #bangumiModal button:not([disabled])'))
            .filter(function (element) { return element.getClientRects().length; });
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus({ preventScroll: true }); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus({ preventScroll: true }); }
    });

    function showModal(animeId, title) {
            window.EditionNav?.opening(animeId,title);
        if (modalRequest) modalRequest.abort();
        var requestSerial = ++modalRequestSerial;
        var sourceRun = libraryLoadRun;
        var bangumi = bangumiMapById[String(animeId)];
        document.getElementById('modalTitle').innerText = title;
        var modalArtwork = document.getElementById('modalArtwork');
        var modalCover = bangumi && bangumi.Cover ? bangumi.Cover : '';
        modalArtwork.onerror = function () { this.style.visibility = 'hidden'; };
        modalArtwork.style.visibility = modalCover ? '' : 'hidden';
        if (modalCover) modalArtwork.src = modalCover;
        else modalArtwork.removeAttribute('src');
        document.getElementById('lastWatchedInfo').innerText = '';
        document.getElementById('loading').innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i><span class="visually-hidden">加载中</span>';
        document.getElementById('loading').style.display = 'block';
        document.getElementById('seasonTabs').style.display = 'none';
        document.getElementById('seasonTabs').innerHTML = '';
        document.getElementById('episodeList').style.display = 'none';
        document.getElementById('episodeList').innerHTML = '';
        document.getElementById('bangumiModal').style.display = 'block';
        setModalOpen(true);

        var getBangumiDetailsApi = bangumiDetailsApiTemplate.replace('{id}', animeId);
        var bangumiMeta = bangumiMapById[String(animeId)] || null;

        modalRequest = $.ajax({
            url: getBangumiDetailsApi,
            method: 'GET',
            dataType: 'json',
            timeout: 10000,
            success: function (response) {
                if (requestSerial !== modalRequestSerial) return;
                if (!response || !isObjectList(response.Episodes)) {
                    showModalLoadError(null, '作品详情格式无效，请重试。');
                    return;
                }
                refreshBangumiListFromDetails(bangumiMeta, response, sourceRun);
                if (shouldAttemptLibraryFallback(response, bangumiMeta)) {
                    fetchLibraryFallback()
                        .done(function (libraryResponse) {
                            if (requestSerial !== modalRequestSerial) return;
                            renderModalState(animeId, response, bangumiMeta, libraryResponse);
                        })
                        .fail(function () {
                            if (requestSerial !== modalRequestSerial) return;
                            renderModalState(animeId, response, bangumiMeta, []);
                            DandanApp.toast('本地文件列表暂时无法加载，部分播放入口可能缺失，请关闭后重试。', 'warning');
                        });
                    return;
                }

                renderModalState(animeId, response, bangumiMeta, []);
            },
            error: function (xhr, status) {
                if (status === 'abort' || requestSerial !== modalRequestSerial) return;
                showModalLoadError(xhr);
            },
            complete: function () {
                if (requestSerial === modalRequestSerial) modalRequest = null;
            }
        });
    }

    function showModalLoadError(xhr, message) {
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
        box.querySelector('[role=status]').textContent=DandanApp.describeError(xhr,message||'作品详情加载失败，请重试。');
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

    function fetchLibraryFallback() {
        if (!libraryFallbackPromise) {
            var deferred = $.Deferred();
            var pending = deferred.promise();
            libraryFallbackPromise = pending;
            // Share an in-flight/successful list, but let the next user action
            // retry a failed request or an invalid HTTP-success response.
            pending.fail(function () {
                if (libraryFallbackPromise === pending) libraryFallbackPromise = null;
            });
            $.ajax({
                url: getLibraryFallbackApi(),
                method: 'GET',
                dataType: 'json',
                timeout: 10000,
                success: function (response, status, xhr) {
                    if (isObjectList(response)) deferred.resolve(response);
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

    function renderModalState(animeId, response, bangumiMeta, libraryResponse) {
        document.getElementById('loading').style.display = 'none';
        currentModalState = buildModalState(animeId, response, bangumiMeta, libraryResponse);
        renderSeasonTabs(currentModalState);
        renderSeasonEpisodes(currentModalState.activeSeasonId);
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

        return {
            groups: groups,
            order: order
        };
    }

    function buildFallbackSeasonGroups(animeId, libraryResponse) {
        var groups = {};
        var order = [];
        var episodeMap = {};

        (libraryResponse || []).forEach(function (file) {
            if (String(file.AnimeId) !== String(animeId)) {
                return;
            }

            var seasonId = inferSeasonIdFromFile(file);
            if (!seasonId) {
                seasonId = 'special';
            }

            if (!groups[seasonId]) {
                groups[seasonId] = [];
                order.push(seasonId);
            }

            var episodeKey = String(file.EpisodeId);
            if (!episodeMap[seasonId]) {
                episodeMap[seasonId] = {};
            }

            if (!episodeMap[seasonId][episodeKey]) {
                var fallbackEpisode = {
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
                episodeMap[seasonId][episodeKey] = fallbackEpisode;
                groups[seasonId].push(fallbackEpisode);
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

        return {
            groups: groups,
            order: order
        };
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

        return {
            groups: groups,
            order: order
        };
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

    function renderSeasonTabs(modalState) {
        var seasonTabs = document.getElementById('seasonTabs');
        var episodeList = document.getElementById('episodeList');

        document.getElementById('lastWatchedInfo').innerHTML = modalState.lastWatchedInfoHtml;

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

        window.cancelAnimationFrame(modalScrollFrame);
        var requestSerial = modalRequestSerial;
        window.EditionNav?.episodeReady(episodeList,lastWatchedElement);
            modalScrollFrame = window.requestAnimationFrame(function () {
            modalScrollFrame = 0;
            if (!modalOpen || requestSerial !== modalRequestSerial || !episodeList.contains(lastWatchedElement)) {
                if (modalOpen && requestSerial === modalRequestSerial && !lastWatchedElement) episodeList.scrollTop = 0;
                return;
            }
            // scrollIntoView also moves ancestor scrollers. Center only in the
            // dossier's list, after layout is available; there is no timeout.
            var listRect = episodeList.getBoundingClientRect();
            var itemRect = lastWatchedElement.getBoundingClientRect();
            episodeList.scrollTop += itemRect.top - listRect.top - episodeList.clientTop -
                (episodeList.clientHeight - itemRect.height) / 2;
        });
    }

    function updateSeasonTabState() {
        var seasonTabs = document.getElementById('seasonTabs');
        Array.prototype.slice.call(seasonTabs.querySelectorAll('.season-tab')).forEach(function (tab) {
            tab.classList.toggle('active', tab.getAttribute('data-season-id') === String(currentModalState.activeSeasonId));
        });
    }

    function buildFilesHtml(files) {
        if (!files.length) {
            return '<div class="no-local-files"><i class="fas fa-folder-open"></i> 当前季暂无匹配到的本地文件</div>';
        }

        return files.map(function (file) {
            var thumbnailUrl = `/api/v1/image/id/${encodeURIComponent(file.Id)}`;
            return `
                <a href="video.html?id=${encodeURIComponent(file.Id)}" target="${window.Web1UiVersion && Web1UiVersion.isV3Desktop() ? '_self' : '_blank'}" class="file-item-link" title="${edText(file.Name)}" data-route-morph="video">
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
        if (episode.AirStatus === 1) {
            return '<i class="fas fa-check-circle status-icon watched"></i>';
        }
        if (episode.AirStatus === 2) {
            return '<i class="fas fa-clock status-icon not-aired"></i>';
        }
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

        return {
            episode: lastWatchedEpisode,
            time: lastWatchedTime,
            isCloudTime: isCloudTime
        };
    }

    function buildLastWatchedInfoHtml(lastWatchedEpisode, lastWatchedTime, isCloudTime) {
        if (!lastWatchedEpisode || !lastWatchedTime) {
            return '';
        }

        var sourceStr = isCloudTime ? '云端' : '本地';
        return `<i class="fas fa-history"></i> 上次观看: ${edText(lastWatchedEpisode.EpisodeTitle)} (${sourceStr}, ${lastWatchedTime.toLocaleString()})`;
    }

    function collectSeasonIds(episodes) {
        var seasonMap = {};
        (episodes || []).forEach(function (episode) {
            seasonMap[normalizeSeasonId(episode.SeasonId)] = true;
        });
        return Object.keys(seasonMap);
    }

    function normalizeSeasonId(seasonId) {
        if (seasonId === null || seasonId === undefined || seasonId === '') {
            return 'special';
        }
        return String(seasonId);
    }

    function inferSeasonIdFromFile(file) {
        var titleMatch = (file.EpisodeTitle || '').match(/第\s*(\d+)\s*季/i);
        if (titleMatch) {
            return String(parseInt(titleMatch[1], 10));
        }

        var nameMatch = (file.Name || '').match(/S(\d{1,2})E\d{1,2}/i);
        if (nameMatch) {
            return String(parseInt(nameMatch[1], 10));
        }

        return null;
    }

    function inferEpisodeNumberFromFile(file) {
        var titleMatch = (file.EpisodeTitle || '').match(/\((\d+)\)/);
        if (titleMatch) {
            return String(parseInt(titleMatch[1], 10));
        }

        var nameMatch = (file.Name || '').match(/S\d{1,2}E(\d{1,2})/i);
        if (nameMatch) {
            return String(parseInt(nameMatch[1], 10));
        }

        return '';
    }

    function normalizeFallbackEpisodeTitle(title) {
        if (!title) {
            return '未知剧集';
        }
        return title.replace(/^第\s*\d+\s*季\s*\(\d+\)\s*/, '');
    }

    function determineInitialSeasonId(officialGroups, mergedGroups, lastWatchedEpisode) {
        if (lastWatchedEpisode && lastWatchedEpisode.SeasonId !== undefined && lastWatchedEpisode.SeasonId !== null) {
            return normalizeSeasonId(lastWatchedEpisode.SeasonId);
        }

        if (officialGroups.order.length) {
            return officialGroups.order[0];
        }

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

    function closeModal() {
            if(window.EditionNav?.closing())return;
        document.getElementById('bangumiModal').style.display = 'none';
        setModalOpen(false);
        modalRequestSerial += 1;
        if (modalRequest) modalRequest.abort();
        modalRequest = null;
    }

    window.onclick = function (event) {
        const modal = document.getElementById('bangumiModal');
        if (event.target === modal) {
            closeModal();
        }
    }
