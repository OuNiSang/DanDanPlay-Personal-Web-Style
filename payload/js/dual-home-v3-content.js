(function () {
    'use strict';

    if (!window.matchMedia('(min-width: 769px)').matches) return;
    if (window.Web1UiVersion && typeof window.Web1UiVersion.isV3Desktop === 'function' && !window.Web1UiVersion.isV3Desktop()) return;

    var root = document.querySelector('.idx-body');
    if (!root || !window.gsap) return;

    var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var activeCase = null;
    var activeRect = null;
    var lastPointer = null;
    var moveFrame = 0;
    var motionControllers = new WeakMap();
    var updateRevealTimeline = null;
    var updateRevealObserver = null;

    function getMotionProfile(card) {
        if (card.classList.contains('media-case--continue')) {
            return { rotateX: 12, rotateY: 14, lift: 40, cover: 10, shadow: 6 };
        }
        if (card.classList.contains('media-case--update')) {
            return { rotateX: 7, rotateY: 9, lift: 24, cover: 6, shadow: 2 };
        }
        return { rotateX: 10, rotateY: 12, lift: 32, cover: 8, shadow: 5 };
    }

    function getParts(card) {
        return {
            surface: card.querySelector('.media-case__surface'),
            shadow: card.querySelector('.media-case__shadow'),
            cover: card.querySelector('.media-case__cover, .pc__img, .follow-card__cover'),
            sheen: card.querySelector('.media-case__sheen')
        };
    }

    function quick(target, property, duration) {
        return target ? gsap.quickTo(target, property, {
            duration: duration,
            ease: 'power3.out',
            overwrite: 'auto'
        }) : function () {};
    }

    function getMotionController(card, parts) {
        var controller = motionControllers.get(card);
        if (controller) return controller;
        if (parts.surface) {
            gsap.set(parts.surface, { transformPerspective: 940, transformOrigin: '50% 68%' });
        }
        controller = {
            surface: {
                rotationX: quick(parts.surface, 'rotationX', 0.22),
                rotationY: quick(parts.surface, 'rotationY', 0.22),
                x: quick(parts.surface, 'x', 0.22),
                y: quick(parts.surface, 'y', 0.22),
                z: quick(parts.surface, 'z', 0.24),
                scaleX: quick(parts.surface, 'scaleX', 0.24),
                scaleY: quick(parts.surface, 'scaleY', 0.24)
            },
            shadow: {
                x: quick(parts.shadow, 'x', 0.26),
                y: quick(parts.shadow, 'y', 0.26),
                rotation: quick(parts.shadow, 'rotation', 0.26),
                skewY: quick(parts.shadow, 'skewY', 0.26),
                scaleX: quick(parts.shadow, 'scaleX', 0.26),
                scaleY: quick(parts.shadow, 'scaleY', 0.26),
                opacity: quick(parts.shadow, 'opacity', 0.22)
            },
            cover: {
                x: quick(parts.cover, 'x', 0.3),
                y: quick(parts.cover, 'y', 0.3),
                scaleX: quick(parts.cover, 'scaleX', 0.3),
                scaleY: quick(parts.cover, 'scaleY', 0.3)
            }
        };
        motionControllers.set(card, controller);
        return controller;
    }

    function updateRevealOwnsCase(card) {
        var section = card && card.closest('.idx-section--updates');
        return Boolean(section && section.classList.contains('is-update-armed') &&
            !section.classList.contains('is-update-sequence-complete'));
    }

    function resetCase(card, immediate) {
        if (!card) return;
        card.classList.remove('is-pointer-active', 'is-pointer-pressed');
        // The reveal owns visibility and transforms until all cards settle.
        // A pointer exit or window blur must not cancel its pending autoAlpha
        // tween and strand a complete cover/title surface at visibility:hidden.
        if (updateRevealOwnsCase(card)) return;
        var parts = getParts(card);
        var duration = immediate || reducedMotion.matches ? 0 : 0.5;
        gsap.killTweensOf([parts.surface, parts.shadow, parts.cover].filter(Boolean));
        motionControllers.delete(card);
        if (parts.surface) {
            gsap.to(parts.surface, {
                rotationX: 0,
                rotationY: 0,
                x: 0,
                y: 0,
                z: 0,
                scaleX: 1,
                scaleY: 1,
                duration: duration,
                ease: 'power3.out',
                overwrite: true,
                clearProps: 'transform'
            });
        }
        if (parts.shadow) {
            gsap.to(parts.shadow, {
                x: 0,
                y: 0,
                rotation: 0,
                skewY: -0.8,
                scaleX: 1,
                scaleY: 1,
                opacity: 0.72,
                duration: duration,
                ease: 'power3.out',
                overwrite: true,
                clearProps: 'transform,opacity'
            });
        }
        if (parts.cover) {
            gsap.to(parts.cover, {
                x: 0,
                y: 0,
                scaleX: 1.012,
                scaleY: 1.012,
                duration: duration,
                ease: 'power3.out',
                overwrite: true,
                clearProps: 'transform'
            });
        }
        if (parts.sheen) {
            parts.sheen.style.removeProperty('--case-light-x');
            parts.sheen.style.removeProperty('--case-light-y');
        }
    }

    function renderPointer() {
        moveFrame = 0;
        if (!activeCase || !activeRect || !lastPointer || reducedMotion.matches) return;
        if (updateRevealOwnsCase(activeCase)) return;
        var profile = getMotionProfile(activeCase);
        var parts = getParts(activeCase);
        if (!parts.surface) return;
        var controller = getMotionController(activeCase, parts);

        var nx = Math.max(-1, Math.min(1, ((lastPointer.clientX - activeRect.left) / activeRect.width - 0.5) * 2));
        var ny = Math.max(-1, Math.min(1, ((lastPointer.clientY - activeRect.top) / activeRect.height - 0.5) * 2));
        var pressed = activeCase.classList.contains('is-pointer-pressed');
        var pressFactor = pressed ? 0.42 : 1;

        controller.surface.rotationX(-ny * profile.rotateX * pressFactor);
        controller.surface.rotationY(nx * profile.rotateY * pressFactor);
        controller.surface.x(nx * 3.2);
        controller.surface.y(pressed ? 4 : -4 - Math.abs(nx) * 2);
        controller.surface.z(pressed ? profile.lift * 0.18 : profile.lift);
        controller.surface.scaleX(pressed ? 0.982 : 1.018);
        controller.surface.scaleY(pressed ? 0.982 : 1.018);

        if (parts.shadow) {
            controller.shadow.x(nx * profile.shadow);
            controller.shadow.y(profile.shadow + Math.abs(ny) * 6);
            controller.shadow.rotation(nx * 2.1);
            controller.shadow.skewY(-0.8 + nx * -1.2);
            controller.shadow.scaleX(pressed ? 0.94 : 1.015);
            controller.shadow.scaleY(pressed ? 0.94 : 1.015);
            controller.shadow.opacity(pressed ? 0.48 : 0.78);
        }

        if (parts.cover) {
            controller.cover.x(-nx * profile.cover);
            controller.cover.y(-ny * profile.cover);
            controller.cover.scaleX(pressed ? 1.018 : 1.052);
            controller.cover.scaleY(pressed ? 1.018 : 1.052);
        }

        if (parts.sheen) {
            parts.sheen.style.setProperty('--case-light-x', ((nx + 1) * 50).toFixed(2) + '%');
            parts.sheen.style.setProperty('--case-light-y', ((ny + 1) * 50).toFixed(2) + '%');
        }
    }

    function queuePointer(event) {
        lastPointer = { clientX: event.clientX, clientY: event.clientY };
        if (!moveFrame) moveFrame = window.requestAnimationFrame(renderPointer);
    }

    root.addEventListener('pointerover', function (event) {
        if (!finePointer.matches || reducedMotion.matches) return;
        var card = event.target.closest('.media-case');
        if (!card || !root.contains(card)) return;
        if (updateRevealOwnsCase(card)) return;
        if (event.relatedTarget && card.contains(event.relatedTarget)) return;
        if (activeCase && activeCase !== card) resetCase(activeCase, false);
        activeCase = card;
        activeRect = card.querySelector('.media-case__surface').getBoundingClientRect();
        activeCase.classList.add('is-pointer-active');
        queuePointer(event);
    });

    root.addEventListener('pointermove', function (event) {
        if (!activeCase || event.pointerType === 'touch') return;
        queuePointer(event);
    }, { passive: true });

    root.addEventListener('pointerout', function (event) {
        if (!activeCase) return;
        var card = event.target.closest('.media-case');
        if (card !== activeCase || (event.relatedTarget && card.contains(event.relatedTarget))) return;
        resetCase(activeCase, false);
        activeCase = null;
        activeRect = null;
        lastPointer = null;
    });

    root.addEventListener('pointerdown', function (event) {
        var card = event.target.closest('.media-case');
        if (!card || card !== activeCase || event.pointerType === 'touch') return;
        card.classList.add('is-pointer-pressed');
        queuePointer(event);
    });

    root.addEventListener('pointerup', function (event) {
        if (!activeCase) return;
        activeCase.classList.remove('is-pointer-pressed');
        queuePointer(event);
    });

    root.addEventListener('pointercancel', function () {
        if (!activeCase) return;
        resetCase(activeCase, false);
        activeCase = null;
        activeRect = null;
        lastPointer = null;
    });

    function resetAll() {
        if (moveFrame) window.cancelAnimationFrame(moveFrame);
        moveFrame = 0;
        root.querySelectorAll('.media-case').forEach(function (card) {
            if (activeCase===card || motionControllers.has(card) || card.classList.contains('is-pointer-active') ||
                card.classList.contains('is-pointer-pressed')) resetCase(card, true);
        });
        activeCase = null;
        activeRect = null;
        lastPointer = null;
    }

    function killUpdateReveal() {
        if (updateRevealTimeline) {
            updateRevealTimeline.kill();
            updateRevealTimeline = null;
        }
    }

    // A calendar may be replaced several times while metadata arrives. Its
    // waiting pose belongs to the stylesheet. Do not ask the browser to lay
    // out an entire off-screen tree simply to hide it again.
    var restoreReveal = null;
    function releaseWeek() {
        if (restoreReveal) restoreReveal();
        restoreReveal = null;
    }
    function setUpdateRevealEndState(section) {
        releaseWeek();
        section.classList.add('is-update-sequence-complete');
    }
    function prepareUpdateReveal(section) {
        killUpdateReveal();
        releaseWeek();
        if (section.classList.contains('is-update-sequence-complete')) {
            section.classList.remove('is-update-sequence-complete');
        }
    }
    function playUpdateReveal(section) {
        if (!section || !section.classList.contains('is-update-revealed')) return;
        prepareUpdateReveal(section);
        var page = section.querySelector('.update-timeline__page--week');
        if (!page || reducedMotion.matches) {
            setUpdateRevealEndState(section);
            return;
        }
        var days = page.querySelectorAll('.schedule-day--recent');
        if (!days.length) {
            setUpdateRevealEndState(section);
            return;
        }
        // No computed style reads. GSAP owns the clock and phase ordering.
        // Only the clips currently visible on each day's page enter the sweep.
        var initial = [];
        function track(nodes,kind) {
            var result = [];
            Array.prototype.forEach.call(nodes,function(node) {
                var owner = node.closest && node.closest('.timeline-card');
                if (owner && owner.hidden) return;
                var style = node.style;
                var oldOpacity = style.opacity, oldTransform = style.transform;
                initial.push(function() {
                    if (oldOpacity) style.opacity = oldOpacity;
                    else style.removeProperty('opacity');
                    if (oldTransform) style.transform = oldTransform;
                    else style.removeProperty('transform');
                });
                var clock = {
                    get ratio() { return 0; },
                    set ratio(t) {
                        var rest = 1 - t;
                        style.opacity = Math.max(0,Math.min(1,t)) * (kind === 'shadow' ? .72 : 1);
                        if (kind === 'surface') {
                            style.transform = 'translate3d(0,' + (18*rest) + 'px,0) rotateX(' + (-8*rest) + 'deg) scale(' + (1-.1*rest) + ')';
                        } else if (kind === 'shadow') {
                            style.transform = 'translate3d(0,' + (7*rest) + 'px,0) scale(' + (1-.06*rest) + ')';
                        } else {
                            style.transform = 'translate3d(0,' + (7*rest) + 'px,0)';
                        }
                    }
                };
                clock.ratio = 0;
                result.push(clock);
            });
            return result;
        }
        var headers = track(page.querySelectorAll('.schedule-day__header'),'head');
        var surfaces = track(page.querySelectorAll('.media-case__surface'),'surface');
        var shadows = track(page.querySelectorAll('.media-case__shadow'),'shadow');
        restoreReveal = function() { initial.forEach(function(restore) {restore();}); };
        updateRevealTimeline = gsap.timeline({
            defaults: { ease: 'power3.out' },
            onComplete: function() {
                updateRevealTimeline = null;
                setUpdateRevealEndState(section);
            }
        });
        updateRevealTimeline
            .addLabel('rail',0)
            .addLabel('nodes','rail+=0.09')
            .to(headers,{ratio:1,duration:.2,stagger:.035},'nodes+=0.05')
            .addLabel('cards','nodes+=0.12');
        if (surfaces.length) updateRevealTimeline.to(surfaces,{
            ratio:1,duration:.38,stagger:.016,ease:'back.out(1.45)'
        },'cards');
        if (shadows.length) updateRevealTimeline.to(shadows,{
            ratio:1,duration:.28,stagger:.016
        },'cards+=0.04');
    }

    function observeUpdateReveal() {
        var section = document.getElementById('luSection');
        if (!section || !window.MutationObserver) return;
        if (updateRevealObserver) updateRevealObserver.disconnect();
        updateRevealObserver = new MutationObserver(function (mutations) {
            var structureChanged = mutations.some(function (mutation) {
                return mutation.type === 'childList';
            });
            var sectionStateChanged = mutations.some(function (mutation) {
                return mutation.type === 'attributes' && mutation.target === section;
            });
            if ((structureChanged || sectionStateChanged) &&
                section.classList.contains('is-update-armed') &&
                !section.classList.contains('is-update-revealed')) {
                prepareUpdateReveal(section);
                return;
            }
            if (sectionStateChanged && !updateRevealTimeline &&
                section.classList.contains('is-update-revealed') &&
                !section.classList.contains('is-update-sequence-complete')) {
                playUpdateReveal(section);
            }
        });
        updateRevealObserver.observe(section, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
        // The deferred runtime may attach after index.html has already armed or
        // revealed the section. Reconcile that state before waiting for changes.
        if (section.classList.contains('is-update-armed') &&
            !section.classList.contains('is-update-sequence-complete')) {
            if (section.classList.contains('is-update-revealed')) {
                if (!updateRevealTimeline) playUpdateReveal(section);
            } else {
                prepareUpdateReveal(section);
            }
        }
    }

    observeUpdateReveal();

    function syncDocumentMotion() {
        document.body.classList.toggle('is-home-motion-paused', document.hidden);
        if (document.hidden) resetAll();
    }

    document.addEventListener('visibilitychange', syncDocumentMotion);
    syncDocumentMotion();

    reducedMotion.addEventListener('change', function() {
        resetAll();
        var section=document.getElementById('luSection');
        if (section && reducedMotion.matches && section.classList.contains('is-update-armed')) {
            killUpdateReveal();
            section.classList.add('is-update-revealed');
            setUpdateRevealEndState(section);
        }
    });
    finePointer.addEventListener('change', resetAll);
    window.addEventListener('blur', resetAll);
    window.addEventListener('pagehide', function () {
        resetAll();
        killUpdateReveal();
        if (updateRevealObserver) updateRevealObserver.disconnect();
    });
    window.addEventListener('pageshow', function (event) {
        if (!event.persisted) return;
        syncDocumentMotion();
        var section = document.getElementById('luSection');
        if (section && section.classList.contains('is-update-revealed') &&
            !section.classList.contains('is-update-sequence-complete')) {
            setUpdateRevealEndState(section);
        }
        // Settle an interrupted history restoration before reattaching: its
        // current-state reconciliation must not replay an already revealed bay.
        observeUpdateReveal();
    });

    window.DandanHomeContent = { reset: resetAll, revealUpdates: playUpdateReveal };
})();
