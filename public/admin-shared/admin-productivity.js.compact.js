(function () {
    'use strict';
    var PAGE_SIZE = 25;
    var compactTables = window.matchMedia('(max-width: 620px)');
    var responsiveTables = new WeakMap();
    function syncTablePageSizes() {
        document.querySelectorAll('.admin-table-enhanced').forEach(function (table) {
            var sync = responsiveTables.get(table);
            if (sync)
                sync();
        });
    }
    if (compactTables.addEventListener)
        compactTables.addEventListener('change', syncTablePageSizes);
    else if (compactTables.addListener)
        compactTables.addListener(syncTablePageSizes);
    var dirtyForms = new Set();
    var pendingForms = [];
    var modalReturnFocus = new WeakMap();
    var lastInteraction = null;
    var modalTitleSequence = 0;
    function within(root, selector) {
        var nodes = Array.from(root.querySelectorAll(selector));
        if (root instanceof Element && root.matches(selector))
            nodes.unshift(root);
        return nodes;
    }
    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
        });
    }
    function enhanceActions(root) {
        within(root, '.row-actions:not([data-actions-enhanced])').forEach(function (actions) {
            actions.dataset.actionsEnhanced = 'true';
            var controls = Array.from(actions.children);
            if (controls.length <= 2)
                return;
            var primary = controls.find(function (control) { return control.classList.contains('primary'); }) || controls[0];
            var details = document.createElement('details');
            details.className = 'row-action-menu';
            details.innerHTML = '<summary class="button small" aria-label="更多操作">更多 <span aria-hidden="true">⌄</span></summary><div class="row-action-menu-popover"></div>';
            var popover = details.lastElementChild;
            if (typeof popover.showPopover === 'function')
                popover.setAttribute('popover', 'manual');
            details.addEventListener('toggle', function () {
                if (!details.open) {
                    if (popover.hasAttribute('popover') && popover.matches(':popover-open'))
                        popover.hidePopover();
                    return;
                }
                document.querySelectorAll('.row-action-menu[open]').forEach(function (other) { if (other !== details)
                    other.open = false; });
                if (popover.hasAttribute('popover') && !popover.matches(':popover-open'))
                    popover.showPopover();
                var anchor = details.firstElementChild.getBoundingClientRect();
                var rect = popover.getBoundingClientRect();
                var viewport = window.visualViewport;
                var left = viewport ? viewport.offsetLeft : 0;
                var top = viewport ? viewport.offsetTop : 0;
                var width = viewport ? viewport.width : window.innerWidth;
                var height = viewport ? viewport.height : window.innerHeight;
                popover.style.left = Math.max(left + 12, Math.min(anchor.right - rect.width, left + width - rect.width - 12)) + 'px';
                popover.style.top = Math.max(top + 12, Math.min(anchor.bottom + 7, top + height - rect.height - 12)) + 'px';
            });
            controls.forEach(function (control) {
                if (control !== primary)
                    details.lastElementChild.appendChild(control);
            });
            actions.appendChild(details);
        });
    }
    function enhanceExternalLinks(root) {
        within(root, 'a[target]:not([data-safe-external])').forEach(function (link) {
            if (link.getAttribute('target') !== '_blank')
                return;
            link.rel = 'noopener noreferrer';
            link.dataset.safeExternal = 'true';
        });
    }
    function enhanceTable(table, index) {
        if (table.dataset.tableEnhanced === 'true')
            return;
        var rows = Array.from(table.tBodies[0] ? table.tBodies[0].rows : []);
        var headings = Array.from(table.tHead ? table.tHead.querySelectorAll('th') : []).map(function (cell) { return cell.textContent.trim(); });
        table.dataset.tableEnhanced = 'true';
        table.classList.add('admin-table-enhanced');
        rows.forEach(function (row) {
            Array.from(row.cells).forEach(function (cell, cellIndex) { cell.dataset.label = headings[cellIndex] || '内容'; });
        });
        if (table.dataset.tableProductivity === 'manual')
            return;
        if (rows.length <= 12)
            return;
        var wrapper = table.closest('.table-wrap');
        if (!wrapper)
            return;
        var toolbar = document.createElement('div');
        toolbar.className = 'table-productivity-bar';
        toolbar.innerHTML = '<label class="table-search"><span aria-hidden="true">⌕</span><input type="search" placeholder="筛选当前列表" aria-label="筛选当前列表"></label>' +
            '<div class="table-pager"><span class="table-page-meta"></span><label>每页 <select aria-label="每页数量"><option value="10">10</option><option value="25" selected>25</option><option value="50">50</option></select></label><button class="button small" type="button" data-page="prev">上一页</button><button class="button small" type="button" data-page="next">下一页</button></div>';
        wrapper.parentNode.insertBefore(toolbar, wrapper);
        var input = toolbar.querySelector('input');
        var select = toolbar.querySelector('select');
        var meta = toolbar.querySelector('.table-page-meta');
        meta.setAttribute('role', 'status');
        meta.setAttribute('aria-live', 'polite');
        var previous = toolbar.querySelector('[data-page="prev"]');
        var next = toolbar.querySelector('[data-page="next"]');
        var page = 1;
        var pageSizeChosen = false;
        select.value = String(compactTables.matches ? 10 : PAGE_SIZE);
        var windowRows = !table.querySelector('input, select, textarea, form');
        var searchText = new Map(rows.map(function (row) { return [row, row.textContent.toLocaleLowerCase('zh-CN')]; }));
        function update() {
            var query = input.value.trim().toLocaleLowerCase('zh-CN');
            var filtered = rows.filter(function (row) { return !query || searchText.get(row).includes(query); });
            var pageSize = Number(select.value) || PAGE_SIZE;
            var pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
            page = Math.min(page, pageCount);
            var start = (page - 1) * pageSize;
            var visibleRows = new Set(filtered.slice(start, start + pageSize));
            if (windowRows)
                table.tBodies[0].replaceChildren.apply(table.tBodies[0], Array.from(visibleRows));
            else
                rows.forEach(function (row) { row.hidden = !visibleRows.has(row); });
            meta.textContent = filtered.length ? '第 ' + page + ' / ' + pageCount + ' 页 · 共 ' + filtered.length + ' 条' : '没有匹配结果';
            previous.disabled = page <= 1;
            next.disabled = page >= pageCount;
            table.dataset.filteredEmpty = filtered.length ? 'false' : 'true';
        }
        input.addEventListener('input', function () { page = 1; update(); });
        select.addEventListener('change', function () { pageSizeChosen = true; page = 1; update(); });
        responsiveTables.set(table, function () {
            if (pageSizeChosen)
                return;
            select.value = String(compactTables.matches ? 10 : PAGE_SIZE);
            page = 1;
            update();
        });
        previous.addEventListener('click', function () { if (page > 1) {
            page -= 1;
            update();
            wrapper.scrollIntoView({ block: 'start', behavior: 'smooth' });
        } });
        next.addEventListener('click', function () { page += 1; update(); wrapper.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
        toolbar.dataset.tableIndex = String(index);
        update();
    }
    function enhanceCollectionGrid(grid, index) {
        if (grid.dataset.collectionEnhanced === 'true')
            return;
        var cards = Array.from(grid.children).filter(function (card) { return card.nodeType === 1; });
        grid.dataset.collectionEnhanced = 'true';
        if (cards.length <= 8)
            return;
        var toolbar = document.createElement('div');
        toolbar.className = 'table-productivity-bar collection-productivity-bar';
        toolbar.innerHTML = '<label class="table-search"><span aria-hidden="true">⌕</span><input type="search" placeholder="筛选网站名称或域名" aria-label="筛选网站卡片"></label>' +
            '<div class="table-pager"><span class="table-page-meta"></span><button class="button small" type="button" data-page="prev">上一页</button><button class="button small" type="button" data-page="next">下一页</button></div>';
        grid.parentNode.insertBefore(toolbar, grid);
        var input = toolbar.querySelector('input');
        var meta = toolbar.querySelector('.table-page-meta');
        var previous = toolbar.querySelector('[data-page="prev"]');
        var next = toolbar.querySelector('[data-page="next"]');
        var page = 1;
        var pageSize = 8;
        var windowCards = !grid.querySelector('input, select, textarea, form');
        var searchText = new Map(cards.map(function (card) { return [card, card.textContent.toLocaleLowerCase('zh-CN')]; }));
        function update() {
            var query = input.value.trim().toLocaleLowerCase('zh-CN');
            var filtered = cards.filter(function (card) { return !query || searchText.get(card).includes(query); });
            var pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
            page = Math.min(page, pageCount);
            var start = (page - 1) * pageSize;
            var visibleCards = new Set(filtered.slice(start, start + pageSize));
            if (windowCards)
                grid.replaceChildren.apply(grid, Array.from(visibleCards));
            else
                cards.forEach(function (card) { card.hidden = !visibleCards.has(card); });
            meta.textContent = filtered.length ? '第 ' + page + ' / ' + pageCount + ' 页 · 共 ' + filtered.length + ' 个网站' : '没有匹配的网站';
            previous.disabled = page <= 1;
            next.disabled = page >= pageCount;
        }
        input.addEventListener('input', function () { page = 1; update(); });
        previous.addEventListener('click', function () { if (page > 1) {
            page -= 1;
            update();
            toolbar.scrollIntoView({ block: 'start', behavior: 'smooth' });
        } });
        next.addEventListener('click', function () { page += 1; update(); toolbar.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
        toolbar.dataset.collectionIndex = String(index);
        update();
    }
    function formSignature(form) {
        var data = new FormData(form);
        var values = [];
        data.forEach(function (value, key) {
            if (value instanceof File || /password/i.test(key))
                return;
            values.push(JSON.stringify([key, String(value)]));
        });
        return values.sort().join('&');
    }
    function enhanceForm(form) {
        if (form.dataset.formEnhanced === 'true' || form.closest('.modal') || form.classList.contains('inline-form'))
            return;
        var actions = form.querySelector('.form-actions');
        if (!actions || !form.querySelector('button[type="submit"]'))
            return;
        form.dataset.formEnhanced = 'true';
        form.dataset.formBaseline = formSignature(form);
        var indicator = document.createElement('span');
        indicator.className = 'form-save-status';
        indicator.innerHTML = '<i></i><span>所有更改已保存</span>';
        actions.insertBefore(indicator, actions.firstChild);
        function updateDirty() {
            var dirty = formSignature(form) !== form.dataset.formBaseline;
            form.classList.toggle('is-dirty', dirty);
            indicator.lastElementChild.textContent = dirty ? '有未保存的更改' : '所有更改已保存';
            if (dirty)
                dirtyForms.add(form);
            else
                dirtyForms.delete(form);
        }
        form.addEventListener('input', updateDirty);
        form.addEventListener('change', updateDirty);
        form.addEventListener('reset', function () { window.setTimeout(updateDirty); });
        form.addEventListener('submit', function () {
            indicator.lastElementChild.textContent = '正在保存…';
            if (!pendingForms.some(function (entry) { return entry.form === form; })) {
                pendingForms.push({ form: form, signature: formSignature(form) });
            }
        });
    }
    function finishPendingSave(succeeded) {
        var pending = pendingForms.shift();
        var form = pending && pending.form;
        if (!form || !form.isConnected)
            return;
        var indicator = form.querySelector('.form-save-status');
        if (!indicator)
            return;
        if (succeeded) {
            form.dataset.formBaseline = pending.signature;
            var changedSinceSubmit = formSignature(form) !== pending.signature;
            if (changedSinceSubmit)
                dirtyForms.add(form);
            else
                dirtyForms.delete(form);
            form.classList.toggle('is-dirty', changedSinceSubmit);
            indicator.lastElementChild.textContent = changedSinceSubmit ? '有未保存的更改' : '所有更改已保存';
            return;
        }
        form.classList.add('is-dirty');
        dirtyForms.add(form);
        indicator.lastElementChild.textContent = '保存失败，仍有未保存的更改';
    }
    function groupTenantNavigation(root) {
        var nav = root.querySelector('#siteAdminApp .side-nav');
        if (!nav || nav.dataset.grouped === 'true')
            return;
        nav.dataset.grouped = 'true';
        [{ before: 'service', label: '运营配置' }, { before: 'analytics', label: '数据与安全' }].forEach(function (group) {
            var target = nav.querySelector('[data-view="' + group.before + '"]');
            if (!target)
                return;
            var caption = document.createElement('span');
            caption.className = 'side-caption side-caption-inline';
            caption.textContent = group.label;
            nav.insertBefore(caption, target);
        });
    }
    function enhanceCollectorForms(root) {
        within(root, '.collector-config-form:not([data-form-sections])').forEach(function (form) {
            form.dataset.formSections = 'true';
            var fields = form.querySelector('.collector-rule-fields');
            if (!fields)
                return;
            var details = document.createElement('details');
            details.className = 'collector-settings-disclosure';
            details.innerHTML = '<summary><span><strong>采集规则与高级参数</strong><small>采集源、并发、超时、重试和定时任务</small></span><b aria-hidden="true">展开设置</b></summary>';
            fields.parentNode.insertBefore(details, fields);
            details.appendChild(fields);
            details.addEventListener('toggle', function () {
                var label = details.querySelector('summary b');
                if (label)
                    label.textContent = details.open ? '收起设置' : '展开设置';
            });
        });
    }
    function modalBackdrops() {
        return Array.from(document.querySelectorAll('.modal-backdrop, .engagement-modal-backdrop'));
    }
    function visibleModal(backdrop) {
        return !backdrop.hidden && getComputedStyle(backdrop).display !== 'none';
    }
    function focusableIn(container) {
        return Array.from(container.querySelectorAll('button:not([disabled]):not([hidden]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function (element) { return element instanceof HTMLElement && element.offsetParent !== null; });
    }
    function enhanceModals(root) {
        within(root, '.modal-backdrop, .engagement-modal-backdrop').forEach(function (backdrop) {
            var modal = backdrop.querySelector('.modal, .engagement-modal');
            if (!modal)
                return;
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            if (!modal.hasAttribute('aria-labelledby')) {
                var title = modal.querySelector('.modal-head strong, .engagement-modal-head strong, h1, h2, h3');
                if (title) {
                    if (!title.id) {
                        var titleId;
                        do {
                            titleId = 'adminModalTitle' + (++modalTitleSequence);
                        } while (document.getElementById(titleId));
                        title.id = titleId;
                    }
                    modal.setAttribute('aria-labelledby', title.id);
                }
            }
        });
    }
    function syncModalState() {
        var open = modalBackdrops().filter(visibleModal);
        modalBackdrops().forEach(function (backdrop) {
            if (visibleModal(backdrop)) {
                if (backdrop.dataset.modalActive !== 'true') {
                    backdrop.dataset.modalActive = 'true';
                    var active = lastInteraction instanceof HTMLElement && lastInteraction.isConnected ? lastInteraction : document.activeElement;
                    if (active instanceof HTMLElement && !backdrop.contains(active))
                        modalReturnFocus.set(backdrop, active);
                    window.requestAnimationFrame(function () {
                        if (!visibleModal(backdrop) || backdrop.contains(document.activeElement))
                            return;
                        var modal = backdrop.querySelector('.modal, .engagement-modal');
                        var target = modal && (modal.querySelector('[autofocus]') || focusableIn(modal)[0]);
                        if (target)
                            target.focus({ preventScroll: true });
                    });
                }
                return;
            }
            if (backdrop.dataset.modalActive === 'true') {
                backdrop.dataset.modalActive = 'false';
                var returnTarget = modalReturnFocus.get(backdrop);
                modalReturnFocus.delete(backdrop);
                if (returnTarget instanceof HTMLElement && returnTarget.isConnected) {
                    window.requestAnimationFrame(function () { returnTarget.focus({ preventScroll: true }); });
                }
            }
        });
        document.body.classList.toggle('admin-modal-open', open.length > 0);
        document.querySelectorAll('.app-shell, #siteAdminApp').forEach(function (background) {
            var shouldDisable = open.length > 0 && !open.some(function (backdrop) { return background.contains(backdrop); });
            background.inert = shouldDisable;
            if (shouldDisable)
                background.setAttribute('aria-hidden', 'true');
            else
                background.removeAttribute('aria-hidden');
        });
    }
    function closeMobileNavigation() {
        if (!window.matchMedia('(max-width: 820px)').matches)
            return;
        document.querySelectorAll('.sidebar[id]').forEach(function (sidebar) {
            var hadFocus = sidebar.contains(document.activeElement);
            sidebar.classList.remove('is-open');
            if (hadFocus) {
                var menu = document.querySelector('[aria-controls="' + sidebar.id + '"], #menuToggle');
                if (menu)
                    menu.focus({ preventScroll: true });
            }
        });
        var backdrop = document.getElementById('mobileBackdrop');
        if (backdrop)
            backdrop.hidden = true;
        syncSidebars();
    }
    function syncSidebars() {
        var mobile = window.matchMedia('(max-width: 820px)').matches;
        document.querySelectorAll('.sidebar[id]').forEach(function (sidebar) {
            var menu = document.querySelector('[aria-controls="' + sidebar.id + '"], #menuToggle');
            var open = mobile && sidebar.classList.contains('is-open');
            if (menu) {
                menu.setAttribute('aria-controls', sidebar.id);
                menu.setAttribute('aria-expanded', String(open));
                menu.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
            }
            sidebar.inert = mobile && !open;
            if (mobile && !open)
                sidebar.setAttribute('aria-hidden', 'true');
            else
                sidebar.removeAttribute('aria-hidden');
        });
    }
    function enhance(root) {
        root = root || document;
        enhanceActions(root);
        enhanceExternalLinks(root);
        within(root, '.data-table').forEach(enhanceTable);
        within(root, '.site-grid').forEach(enhanceCollectionGrid);
        within(root, 'form').forEach(enhanceForm);
        enhanceCollectorForms(root);
        enhanceModals(root);
        if (root === document || root.querySelector('.sidebar'))
            syncSidebars();
        groupTenantNavigation(root);
    }
    var queued = 0;
    var observing = false;
    var pendingRoots = new Set();
    var modalDirty = false;
    var modalSelector = '.modal-backdrop, .engagement-modal-backdrop';
    function containsModal(node) {
        return node instanceof Element && (node.matches(modalSelector) || node.closest(modalSelector) || node.querySelector(modalSelector));
    }
    var observer = new MutationObserver(function (records) {
        records.forEach(function (record) {
            if (record.type === 'attributes') {
                if (containsModal(record.target))
                    modalDirty = true;
                return;
            }
            record.addedNodes.forEach(function (node) {
                if (!(node instanceof Element))
                    return;
                var root = node.closest('.row-actions, .data-table, .site-grid, form, .collector-config-form') || node;
                pendingRoots.add(root);
                if (containsModal(node))
                    modalDirty = true;
            });
            record.removedNodes.forEach(function (node) { if (containsModal(node))
                modalDirty = true; });
        });
        dirtyForms.forEach(function (form) { if (!form.isConnected)
            dirtyForms.delete(form); });
        if (queued || !pendingRoots.size && !modalDirty)
            return;
        queued = window.requestAnimationFrame(function () {
            queued = 0;
            var roots = Array.from(pendingRoots).filter(function (node) { return node.isConnected; });
            pendingRoots.clear();
            roots.filter(function (node) { return !roots.some(function (parent) { return parent !== node && parent.contains(node); }); }).forEach(enhance);
            if (modalDirty) {
                modalDirty = false;
                syncModalState();
            }
        });
    });
    document.addEventListener('pointerdown', function (event) {
        var target = event.target.closest('button, a[href], input, select, textarea');
        if (target instanceof HTMLElement)
            lastInteraction = target;
    }, true);
    document.addEventListener('click', function (event) {
        if (event.target.closest('.row-action-menu-popover')) {
            var details = event.target.closest('.row-action-menu');
            window.setTimeout(function () { if (details)
                details.open = false; });
            return;
        }
        if (!event.target.closest('.row-action-menu'))
            document.querySelectorAll('.row-action-menu[open]').forEach(function (details) { details.open = false; });
        var navigation = event.target.closest('.sidebar .nav-item');
        if (navigation && !navigation.disabled && navigation.getAttribute('aria-disabled') !== 'true')
            closeMobileNavigation();
        if (event.target.closest('#menuToggle, #mobileBackdrop, .nav-item'))
            window.requestAnimationFrame(syncSidebars);
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape')
            document.querySelectorAll('.row-action-menu[open]').forEach(function (details) { details.open = false; });
        var backdrop = modalBackdrops().filter(visibleModal).pop();
        if (!backdrop)
            return;
        var modal = backdrop.querySelector('.modal, .engagement-modal');
        if (!modal)
            return;
        if (event.key === 'Escape') {
            var close = modal.querySelector('.modal-close, [data-action^="close-"], [data-action="close-modal"], .engagement-modal-head button');
            if (close) {
                event.preventDefault();
                close.click();
            }
            return;
        }
        if (event.key !== 'Tab')
            return;
        var focusable = focusableIn(modal);
        if (!focusable.length)
            return;
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus({ preventScroll: true });
        }
        else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus({ preventScroll: true });
        }
    });
    window.addEventListener('beforeunload', function (event) {
        Array.from(dirtyForms).forEach(function (form) { if (!form.isConnected)
            dirtyForms.delete(form); });
        if (!dirtyForms.size)
            return;
        event.preventDefault();
        event.returnValue = '';
    });
    window.addEventListener('admin:save-success', function () { finishPendingSave(true); });
    window.addEventListener('admin:save-error', function () { finishPendingSave(false); });
    window.addEventListener('resize', syncSidebars, { passive: true });
    function dismissRowMenus(event) {
        if (event && event.target instanceof Element && event.target.closest('.row-action-menu-popover'))
            return;
        document.querySelectorAll('.row-action-menu[open]').forEach(function (details) { details.open = false; });
    }
    window.addEventListener('resize', dismissRowMenus, { passive: true });
    document.addEventListener('scroll', dismissRowMenus, { capture: true, passive: true });
    function startObserver() {
        if (!document.body)
            return;
        observer.disconnect();
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
        observing = true;
    }
    document.addEventListener('DOMContentLoaded', function () {
        enhance(document);
        syncModalState();
        syncSidebars();
        startObserver();
    });
    window.addEventListener('pagehide', function () {
        observer.disconnect();
        observing = false;
        window.cancelAnimationFrame(queued);
        queued = 0;
        pendingRoots.clear();
        modalDirty = false;
    });
    window.addEventListener('pageshow', function (event) {
        if (!event.persisted || observing)
            return;
        enhance(document);
        syncModalState();
        startObserver();
    });
    window.NGAdminProductivity = { enhance: enhance, escapeHtml: escapeHtml };
})();
