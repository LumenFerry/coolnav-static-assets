(() => {
    'use strict';
    if (window.__NG_CATEGORY_RAIL_V7__)
        return;
    window.__NG_CATEGORY_RAIL_V7__ = true;
    const roots = '.ng-category-rail, .gh-main-categories, .ng-content-tabs, .activity-filter-tabs';
    const boundRoots = new Set();
    let pageActive = true;
    const motion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    function revealItem(track, item, behavior = 'smooth') {
        if (!item)
            return;
        const maximumLeft = Math.max(0, track.scrollWidth - track.clientWidth);
        const centeredLeft = track.scrollLeft + item.getBoundingClientRect().left - track.getBoundingClientRect().left - ((track.clientWidth - item.offsetWidth) / 2);
        track.scrollTo({
            left: Math.min(maximumLeft, Math.max(0, centeredLeft)),
            behavior: behavior === 'smooth' ? motion() : behavior,
        });
    }
    function revealSelected(track, behavior = 'smooth') {
        const active = track.querySelector('.ng-category-item:is(.active,.is-active,[aria-selected="true"],[aria-current="page"])');
        revealItem(track, active, behavior);
    }
    function categoryItems(track) {
        return Array.from(track.querySelectorAll(':scope > .ng-category-item:not([disabled]):not([aria-disabled="true"])'));
    }
    function syncRovingTabindex(track, preferred, selectedOnly = false) {
        const items = categoryItems(track);
        if (!items.length)
            return;
        const focused = !selectedOnly && items.includes(document.activeElement) ? document.activeElement : null;
        const selected = preferred || focused || items.find((item) => item.matches('.active,.is-active,[aria-selected="true"],[aria-current="page"]')) || items[0];
        items.forEach((item) => { item.tabIndex = item === selected ? 0 : -1; });
        track.removeAttribute('tabindex');
        if (track.getAttribute('role') === 'tablist')
            track.setAttribute('aria-orientation', 'horizontal');
    }
    function bindRail(root) {
        if (!(root instanceof Element))
            return;
        const track = root.querySelector(':scope > .ng-category-track') || (root.matches('.gh-main-categories, .ng-content-tabs, .activity-filter-tabs') ? root : null);
        if (!track)
            return;
        root.classList.add('ng-segmented');
        track.classList.add('ng-segmented-track');
        window.NGMotion?.bindNavigation(root);
        Array.from(track.children).filter((node) => node.matches('button,a')).forEach((node) => node.classList.add('ng-category-item', 'ng-segmented-item'));
        document.body.classList.add('ng-segmented-page');
        if (root.__ngCategoryTrack === track)
            return;
        root.__ngCategoryCleanup?.();
        root.dataset.categoryRailReady = 'true';
        root.__ngCategoryTrack = track;
        boundRoots.add(root);
        let syncFrame = 0, revealFrame = 0;
        const sync = () => {
            if (!pageActive || !root.isConnected)
                return;
            root.classList.remove('is-balanced', 'has-overflow');
            void track.offsetWidth;
            const overflowed = track.scrollWidth > track.clientWidth + 8;
            root.classList.toggle('has-overflow', overflowed);
            root.classList.toggle('is-balanced', !overflowed);
            syncRovingTabindex(track);
        };
        const scheduleSync = () => {
            if (syncFrame || !pageActive)
                return;
            syncFrame = window.requestAnimationFrame(() => { syncFrame = 0; sync(); });
        };
        const onTrackClick = (event) => {
            const item = event.target.closest('.ng-category-item');
            if (!item || !track.contains(item))
                return;
            syncRovingTabindex(track, item);
            window.requestAnimationFrame(() => {
                if (!pageActive)
                    return;
                if (!root.isConnected) {
                    for (const [selector, attribute] of [['.activity-filter-tabs', 'data-activity-filter'], ['.robot-category-tabs', 'data-robot-category']]) {
                        if (!root.matches(selector))
                            continue;
                        const next = Array.from(document.querySelectorAll(selector + ' [' + attribute + ']'))
                            .find((node) => node.getAttribute(attribute) === item.getAttribute(attribute));
                        next?.focus({ preventScroll: true });
                    }
                    return;
                }
                revealSelected(track);
                scheduleSync();
            });
        };
        const onTrackKeydown = (event) => {
            if (event.defaultPrevented)
                return;
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
                return;
            const items = categoryItems(track);
            if (!items.length)
                return;
            const focused = document.activeElement?.closest?.('.ng-category-item');
            let index = Math.max(0, items.indexOf(focused));
            if (event.key === 'Home')
                index = 0;
            else if (event.key === 'End')
                index = items.length - 1;
            else
                index = (index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
            event.preventDefault();
            const next = items[index];
            syncRovingTabindex(track, next);
            next.focus({ preventScroll: true });
            revealItem(track, next);
        };
        track.addEventListener('click', onTrackClick);
        track.addEventListener('keydown', onTrackKeydown);
        let resizeObserver = null;
        if ('ResizeObserver' in window) {
            resizeObserver = new ResizeObserver(scheduleSync);
            resizeObserver.observe(root);
            resizeObserver.observe(track);
        }
        const attributeObserver = new MutationObserver((records) => {
            if (!records.some((record) => record.target.matches?.('.ng-category-item')))
                return;
            syncRovingTabindex(track, undefined, true);
            if (!revealFrame)
                revealFrame = window.requestAnimationFrame(() => {
                    revealFrame = 0;
                    if (pageActive && root.isConnected)
                        revealSelected(track, 'auto');
                });
        });
        attributeObserver.observe(track, {
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'aria-selected', 'aria-current', 'disabled', 'aria-disabled'],
        });
        root.__ngCategoryCleanup = () => {
            track.removeEventListener('click', onTrackClick);
            track.removeEventListener('keydown', onTrackKeydown);
            resizeObserver?.disconnect();
            attributeObserver.disconnect();
            window.cancelAnimationFrame(syncFrame);
            window.cancelAnimationFrame(revealFrame);
            syncFrame = revealFrame = 0;
            boundRoots.delete(root);
            root.__ngCategoryTrack = null;
        };
        syncFrame = window.requestAnimationFrame(() => {
            syncFrame = 0;
            if (!pageActive || !root.isConnected)
                return;
            sync();
            revealSelected(track, 'auto');
        });
    }
    function scan(scope = document) {
        if (scope instanceof Element && scope.matches(roots))
            bindRail(scope);
        scope.querySelectorAll?.(roots).forEach(bindRail);
    }
    const observer = new MutationObserver((records) => {
        records.forEach((record) => record.addedNodes.forEach((node) => {
            if (!(node instanceof Element))
                return;
            scan(node);
            const parentRail = node.closest(roots);
            if (parentRail)
                bindRail(parentRail);
        }));
        boundRoots.forEach((root) => { if (!root.isConnected)
            root.__ngCategoryCleanup?.(); });
    });
    function start() {
        pageActive = true;
        scan();
        observer.observe(document.body, { childList: true, subtree: true });
    }
    window.addEventListener('pagehide', () => {
        pageActive = false;
        observer.disconnect();
        boundRoots.forEach(root => root.__ngCategoryCleanup?.());
    });
    window.addEventListener('pageshow', event => { if (event.persisted)
        start(); });
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', start, { once: true });
    else
        start();
})();
