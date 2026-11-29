/* Customer order tracking and history for the storefront. */
(function () {
    const dialog = document.getElementById('my-orders');
    const launcher = document.getElementById('my-orders-launcher');
    const shortcuts = document.getElementById('my-orders-shortcuts');
    const headerButton = document.getElementById('my-orders-header-button');
    if (!dialog || !launcher || !shortcuts || !headerButton || window.isStaffOrderMode) return;

    const content = document.getElementById('my-orders-content');
    const back = document.getElementById('my-orders-back');
    const backLabel = document.getElementById('my-orders-back-label');
    const announcement = document.getElementById('my-orders-announcement');
    const launcherStatus = document.getElementById('my-orders-launcher-status');
    const launcherState = document.getElementById('my-orders-fab-state');
    const headerStatus = document.getElementById('my-orders-header-status');
    const launcherHint = document.getElementById('my-orders-fab-hint');
    const tabs = [...dialog.querySelectorAll('[data-orders-tab]')];
    const badges = [...document.querySelectorAll('[data-my-orders-count]'), document.getElementById('my-orders-current-count')];
    const tx = (key, variables) => ct('my_orders_' + key, variables);
    const terminal = new Set(['PICKED_UP', 'PAID', 'REJECTED', 'EXPIRED', 'FORCE_REJECT']);
    let tab = 'current';
    let selected = null;
    let view = 0;
    let cursor = null;
    let trigger = null;
    let activeOrder = null;
    let lastDetail = null;
    let navigating = false;
    let account = null;
    let refreshing = false;
    let returnToMenuTop = false;

    function node(tag, className, value) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (value !== undefined) el.textContent = value;
        return el;
    }

    function action(label, handler, primary) {
        const button = node('button', 'my-orders-action' + (primary ? ' my-orders-action--primary' : ''), tx(label));
        button.type = 'button';
        button.addEventListener('click', handler);
        return button;
    }

    function accessToken() {
        try { return window.liff?.isLoggedIn() ? window.liff.getAccessToken() : null; }
        catch { return null; }
    }

    async function request(path, params = {}, body) {
        const token = accessToken();
        if (!token) throw new Error('LINE_LOGIN_REQUIRED');
        const tenant = getTenantIdFromUrl();
        const query = new URLSearchParams({ tenant_id: tenant, ...params });
        const timeout = createCheckoutTimeoutSignal(12000);
        const response = await fetch(WORKER_BASE + '/api/customer/orders' + path + '?' + query, {
            method: body ? 'POST' : 'GET',
            headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
            body: body ? JSON.stringify(body) : undefined,
            cache: 'no-store',
            signal: timeout.signal,
        }).finally(timeout.clear);
        const result = await response.json().catch(() => ({}));
        if (token !== accessToken() || tenant !== getTenantIdFromUrl()) throw new Error('LINE_LOGIN_REQUIRED');
        if (!response.ok) throw new Error(result.code || 'ORDERS_UNAVAILABLE');
        return result;
    }

    function status(order) {
        switch (order.status) {
        case 'NEW': return { key: 'pending', hint: 'pending_hint', tone: 'waiting', stage: -1 };
        case 'ACCEPTED': return { key: 'preparing', hint: 'preparing_hint', tone: 'preparing', stage: 1 };
        case 'WAITING_CUSTOMER_CHANGE': return { key: 'change', hint: 'check_line', tone: 'waiting', stage: -1 };
        case 'WAITING_CUSTOMER_REJECT': return { key: 'reject', hint: 'check_line', tone: 'waiting', stage: -1 };
        case 'DONE': return { key: 'ready', hint: order.diningOption === 'delivery' ? 'ready_delivery_hint'
            : order.diningOption === 'dine_in' ? 'ready_dinein_hint' : 'ready_hint', tone: 'ready', stage: 2 };
        case 'PICKED_UP':
        case 'PAID': return { key: 'completed', tone: 'done', stage: 3 };
        default: return { key: 'canceled', tone: 'canceled', stage: -1 };
        }
    }

    const money = value => 'NT$' + new Intl.NumberFormat(document.documentElement.lang).format(Number(value) || 0);
    const code = order => order.displayKey ? OrderCode.format(order.displayKey) : '';

    function date(raw) {
        if (!raw) return '';
        const utc = raw.replace(' ', 'T');
        const value = new Date(/Z$|[+-]\d\d:\d\d$/.test(utc) ? utc : utc + 'Z');
        return Number.isFinite(value.valueOf()) ? new Intl.DateTimeFormat(document.documentElement.lang, {
            timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).format(value) : '';
    }

    function syncActive(data) {
        const count = data?.activeCount || 0;
        badges.forEach(badge => {
            badge.hidden = !count;
            badge.textContent = count ? ' ' + (badge.id ? '(' + count + ')' : count) : '';
        });
        activeOrder = data?.orders.find(order => order.status === 'DONE') || data?.orders[0] || null;
        const state = activeOrder ? status(activeOrder) : null;
        launcher.dataset.tone = headerButton.dataset.tone = state?.tone || '';
        launcherState.textContent = state ? tx(state.key) : '';
        if (state) launcherHint.hidden = true;
        const description = state ? tx('active_count', { n: count }) + ' · ' + tx(state.key) : '';
        launcherStatus.textContent = description;
        headerStatus.textContent = description;
    }

    function setTab(next) {
        tab = next;
        tabs.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.ordersTab === tab)));
    }

    function message(label, button, handler) {
        const empty = node('section', 'my-orders-card my-orders-empty');
        empty.append(node('p', '', tx(label)));
        if (handler) empty.append(action(button, handler));
        content.replaceChildren(empty);
    }

    function showError(error, retry) {
        if (error.message === 'LINE_LOGIN_REQUIRED') {
            message('login', !accessToken() ? 'login_button' : 'retry', () => {
                if (accessToken()) return retry();
                try { sessionStorage.setItem('my_orders_tab:' + getTenantIdFromUrl(), tab); } catch {}
                close();
                void triggerDesktopLineLogin();
            });
        } else {
            message('error', 'retry', retry);
        }
    }

    function badge(order) {
        const state = status(order);
        const pill = node('span', 'my-orders-pill', tx(state.key));
        pill.dataset.tone = state.tone;
        return pill;
    }

    function summaryCard(order) {
        if (tab === 'current') return trackingCard(order);
        const card = node('article', 'my-orders-card');
        const heading = node('div', 'my-orders-row my-orders-muted');
        heading.append(node('time', '', date(order.createdAt)), badge(order));
        const price = node('div', 'my-orders-row my-orders-title-row');
        price.append(node('strong', '', code(order) || tx('total')), node('strong', '', money(order.total)));
        card.append(heading, price);
        if (order.names?.length) {
            const summary = [...order.names, tx('order_count', { n: order.count })].join(' · ');
            card.append(node('p', 'my-orders-muted my-orders-summary', summary));
        }
        const actions = node('div', 'my-orders-actions');
        actions.append(action('details', () => loadDetail(order.id)),
            action('reorder', () => preview(order.id)));
        card.append(actions);
        return card;
    }

    function legacyOptions(raw) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed.map(value => typeof value === 'string' ? value
                : [value?.group || value?.label, value?.choice || value?.value || value?.name].filter(Boolean).join(' · ')).filter(Boolean).join('\n');
        } catch {}
        return raw;
    }

    function detailItems(detail) {
        const rows = node('div');
        if (detail.snapshot) {
            for (const round of detail.snapshot.rounds) {
                if (round.legacyContent) rows.append(node('p', 'my-orders-muted', round.legacyContent));
                const snapshot = { ...detail.snapshot, rounds: [round] };
                for (const line of OrderDetailView.lines(snapshot)) {
                    rows.append(node('p', '', line.quantity + ' × ' + line.name + ' · ' + money(line.subtotal)));
                    for (const option of line.options) rows.append(node('p', 'my-orders-muted', option.choice));
                    if (line.note) rows.append(node('p', 'my-orders-muted', line.note));
                }
                for (const choice of OrderDetailView.choices(round.groups)) {
                    rows.append(node('p', 'my-orders-muted', choice.label + ' · ' + choice.value));
                }
                if (round.note) rows.append(node('p', 'my-orders-muted', round.note));
            }
        }
        for (const item of detail.items || []) {
            rows.append(node('p', '', item.quantity + ' × ' + item.name + ' · ' + money(item.subtotal)));
            if (item.options) {
                const options = legacyOptions(item.options);
                if (options) rows.append(node('p', 'my-orders-muted', options));
            }
            if (item.note) rows.append(node('p', 'my-orders-muted', item.note));
        }
        if (detail.legacyContent) rows.append(node('p', 'my-orders-muted', detail.legacyContent));
        return rows;
    }

    function trackingCard(order, detail) {
        const card = node('article', 'my-orders-card');
        const row = node('div', 'my-orders-row');
        row.append(node('strong', '', document.getElementById('store-name')?.textContent || tx('title')), badge(order));
        card.append(row);
        if (!terminal.has(order.status)) {
            const state = status(order);
            const panel = node('div', 'my-orders-state');
            panel.dataset.tone = state.tone;
            panel.append(node('span', 'my-orders-muted', tx('state')),
                node('h2', '', tx(state.key)), node('p', '', tx(state.hint)));
            const steps = node('ol', 'my-orders-steps');
            const ready = order.diningOption === 'takeaway' ? 'pickup_stage' : 'finish_stage';
            ['accepted', 'preparing', ready, 'completed'].forEach((key, index) => {
                const step = node('li', '', tx(key));
                step.dataset.reached = String(index <= state.stage);
                step.dataset.finished = String(index < state.stage);
                if (index === state.stage) step.setAttribute('aria-current', 'step');
                steps.append(step);
            });
            card.append(panel, steps);
        }

        const meta = node('dl', 'my-orders-meta');
        function metric(label, value, style) {
            if (!value) return;
            const entry = node('div', 'my-orders-row');
            entry.append(node('dt', '', tx(label)), node('dd', style, value));
            meta.append(entry);
        }
        if (order.diningOption !== 'delivery') metric('pickup_code', code(order), 'my-orders-code');
        metric('table', order.tableNumber);
        metric('placed', date(order.createdAt));
        if (order.diningOption !== 'dine_in') metric(order.diningOption === 'delivery' ? 'delivery_time' : 'pickup_time', order.pickupTime);
        if (order.count) {
            const count = node('div', 'my-orders-row my-orders-muted', tx('order_count', { n: order.count }));
            card.append(count);
        }
        metric('total', money(order.total), 'my-orders-total');
        card.append(meta);

        if (detail) {
            const details = node('details', 'my-orders-details');
            details.open = terminal.has(order.status) || Boolean(content.querySelector('.my-orders-details')?.open);
            details.append(node('summary', '', tx('details')), detailItems(detail));
            card.append(details);
            if (terminal.has(order.status)) card.append(action('reorder', () => preview(order.id)));
            else if (returnToMenuTop) card.append(action('menu', close));
        } else {
            card.append(action('details', () => loadDetail(order.id)));
        }
        return card;
    }

    function renderList(data, append) {
        if (!append) {
            content.replaceChildren();
            content.dataset.ordersSignature = JSON.stringify(data.orders);
        }
        content.querySelector('[data-orders-tail]')?.remove();
        if (!data.orders.length && !append) {
            message(tab === 'current' ? 'empty_current' : 'empty_history', 'menu', close);
            return;
        }
        data.orders.forEach(order => content.append(summaryCard(order)));
        const tail = node('div', 'my-orders-refresh');
        tail.dataset.ordersTail = '1';
        if (data.nextCursor) tail.append(action('more', () => loadList(tab, true)));
        else if (tab === 'current') tail.textContent = tx('auto');
        content.append(tail);
    }

    async function loadList(next, append = false) {
        const generation = ++view;
        setTab(next);
        selected = lastDetail = null;
        backLabel.dataset.i18n = 'my_orders_menu';
        backLabel.textContent = tx('menu');
        if (!append) {
            cursor = null;
            message('loading');
            content.scrollTop = 0;
        }
        navigating = true;
        try {
            const data = await request('', { tab, ...(append && cursor) });
            if (generation !== view) return;
            cursor = data.nextCursor;
            if (tab === 'current' && !append) syncActive(data);
            renderList(data, append);
        } catch (error) {
            if (generation === view) showError(error, () => loadList(next));
        } finally {
            if (generation === view) navigating = false;
        }
    }

    function renderDetail(detail) {
        content.replaceChildren(trackingCard(detail.order, detail));
        if (!terminal.has(detail.order.status)) content.append(node('p', 'my-orders-refresh', tx('auto')));
    }

    async function loadDetail(id) {
        const generation = ++view;
        selected = id;
        lastDetail = null;
        backLabel.dataset.i18n = 'my_orders_back';
        backLabel.textContent = tx('back');
        message('loading');
        content.scrollTop = 0;
        navigating = true;
        try {
            const detail = await request('/detail', { id });
            if (generation !== view) return;
            setTab(terminal.has(detail.order.status) ? 'history' : 'current');
            lastDetail = detail;
            renderDetail(detail);
        } catch (error) {
            if (generation === view) showError(error, () => loadDetail(id));
        } finally {
            if (generation === view) navigating = false;
        }
    }

    function reorderBlocked() {
        return window.isAppendMode || window.isEditOrderMode || window.isSubmitting || window.LinePayCheckout?.blocked?.();
    }

    function draft() {
        const chosen = document.getElementById('pickup-date')?.value;
        const time = document.getElementById('pickup-time')?.value;
        return { items: DetailCheckout.items(), orderSelections: DetailCheckout.selections(),
            time: chosen && time ? chosen + ' ' + time : undefined };
    }

    function quoteSignature(quote) {
        return JSON.stringify([quote.total, quote.catalogRevision, quote.items.map(({ lineId, ...line }) => line)]);
    }

    function stageCart(quote) {
        const menu = window.bootstrapData;
        if (!menu?.unifiedMenu || Number(menu.menuCatalogRevision) !== quote.catalogRevision) throw new Error('REORDER_CHANGED');
        const products = new Map(menu.catalog.flatMap(category => category.items.map(item => [item.id, { category, item }])));
        const nextCart = Object.create(null);
        const notes = Object.create(null);
        const bundles = Object.create(null);
        for (const line of quote.items) {
            const product = products.get(line.itemId);
            if (!product || product.item.isOutOfStock || Number(product.item.price) !== Number(line.unitPrice)) throw new Error('REORDER_CHANGED');
            const key = product.category.slug + '_' + product.item.name;
            const quantity = nextCart[key] || 0;
            nextCart[key] = quantity + line.quantity;
            notes[key] ||= [];
            const hasGroups = Boolean(product.item.bundleRule?.groups?.length);
            if (hasGroups) bundles[key] ||= [];
            for (const portion of line.portions) {
                if (hasGroups) bundles[key].push({ portionIndex: bundles[key].length, groups: portion.groups });
                else if (portion.groups.length) throw new Error('REORDER_CHANGED');
                notes[key].push({ note: [line.note, portion.note].filter(Boolean).join('\n') });
            }
        }
        return [[window.cart, nextCart], [window.customizeData, notes], [window.bundleCartData, bundles]];
    }

    function showQuote(quote, confirm, id) {
        const card = node('section', 'my-orders-card');
        card.append(node('h2', '', tx('reorder_title')));
        const items = node('ul', 'my-orders-quote');
        quote.items.slice(quote.existingLines).forEach((line, index) => {
            const item = node('li');
            item.append(node('strong', '', line.quantity + ' × ' + line.name + ' · ' + money(line.subtotal)));
            const previous = quote.previousSubtotals[index];
            if (previous !== line.subtotal) {
                item.append(node('p', 'my-orders-muted', tx('reorder_price', { old: money(previous), new: money(line.subtotal) })));
            }
            for (const portion of line.portions) {
                const choices = OrderDetailView.choices(portion.groups).map(choice => choice.value);
                if (portion.note) choices.push(portion.note);
                if (choices.length) item.append(node('p', 'my-orders-muted', choices.join(' · ')));
            }
            items.append(item);
        });
        const total = node('p', 'my-orders-row');
        total.append(node('span', '', tx('reorder_total')), node('strong', '', money(quote.total)));
        const actions = node('div', 'my-orders-actions');
        actions.append(action('reorder_cancel', () => loadDetail(id)), action('reorder_add', confirm, true));
        card.append(items, total, actions);
        content.replaceChildren(card);
    }

    async function preview(id, expected = null, fingerprint = '') {
        const generation = ++view;
        selected = id;
        lastDetail = null;
        navigating = true;
        backLabel.dataset.i18n = 'my_orders_back';
        backLabel.textContent = tx('back');
        message('reorder_loading');
        try {
            if (reorderBlocked()) throw new Error('REORDER_LOCKED');
            if (!window.bootstrapData?.unifiedMenu || !DetailCheckout.enabled()) throw new Error('REORDER_MANUAL');
            const input = draft();
            const signature = JSON.stringify(input);
            const quote = await request('/reorder', { id }, input);
            if (generation !== view) return;
            if (expected && signature === fingerprint && quoteSignature(quote) === quoteSignature(expected)) {
                if (Number(window.bootstrapData?.menuCatalogRevision) !== quote.catalogRevision) await fetchMenu();
                if (generation !== view) return;
                if (reorderBlocked() || JSON.stringify(draft()) !== signature) throw new Error('REORDER_CHANGED');
                const stages = stageCart(quote);
                const replace = (target, values) => {
                    for (const key of Object.keys(target)) delete target[key];
                    Object.assign(target, values);
                };
                const originals = stages.map(([target]) => [target, { ...target }]);
                try {
                    stages.forEach(([target, values]) => replace(target, values));
                    renderDynamicCatalog();
                    updateTotal();
                    updateFooterButtonState();
                } catch {
                    originals.forEach(([target, values]) => replace(target, values));
                    renderDynamicCatalog();
                    updateTotal();
                    throw new Error('REORDER_CHANGED');
                }
                close();
                scrollToSec('sec-checkout');
                return;
            }
            showQuote(quote, () => preview(id, quote, signature), id);
            if (expected) content.prepend(node('p', 'my-orders-page-note', tx('reorder_changed')));
        } catch (error) {
            if (generation !== view) return;
            const code = error.message;
            if (code === 'LINE_LOGIN_REQUIRED' || code === 'ORDERS_UNAVAILABLE' || code === 'LINE_IDENTITY_UNAVAILABLE' || error.name === 'TimeoutError') {
                showError(error, () => preview(id));
            } else if (code === 'REORDER_MANUAL' || code === 'REORDER_LOCKED' || code === 'REORDER_CHANGED') {
                message(code.toLowerCase(), code === 'REORDER_CHANGED' ? 'retry' : 'menu',
                    code === 'REORDER_CHANGED' ? () => preview(id) : close);
            } else {
                message('reorder_unavailable', 'menu', close);
            }
        } finally {
            if (generation === view) navigating = false;
        }
    }

    function close() {
        if (dialog.open) dialog.close();
    }

    function closed() {
        view++;
        selected = lastDetail = null;
        navigating = false;
        content.replaceChildren();
        if (trigger?.offsetWidth) trigger.focus({ preventScroll: true });
        trigger = null;
        if (returnToMenuTop) window.scrollTo({ top: 0, behavior: 'instant' });
        returnToMenuTop = false;
        if (/^#my-orders(?:\/|$)/.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
        void refresh();
    }

    function open(opener = null, id = null, next = 'current') {
        if (!dialog.open) {
            if (typeof dialog.showModal !== 'function') return false;
            trigger = opener;
            dialog.showModal();
            back.focus();
        }
        if (id) void loadDetail(id);
        else if (accessToken()) void loadList(next);
        else {
            setTab(next);
            const generation = view;
            message('loading');
            ensureLiffReady().catch(() => {}).then(() => {
                if (dialog.open && generation === view) void loadList(next);
            });
        }
        return true;
    }

    async function refresh() {
        const token = accessToken();
        if (!token || token !== account) {
            if (account && account !== token && dialog.open) close();
            account = token;
            syncActive(null);
        }
        if (!token || document.hidden || navigating || refreshing || window.__ORDER_DOMAIN_HANDOFF) return;
        refreshing = true;
        const generation = view;
        try {
            const data = await request('', { tab: 'current' });
            if (token !== accessToken() || generation !== view) return;
            syncActive(data);
            if (!dialog.open || tab !== 'current' || navigating) return;
            if (selected && lastDetail) {
                const current = data.orders.find(order => order.id === selected);
                if (!current || current.status !== lastDetail.order.status || current.total !== lastDetail.order.total) {
                    const detail = await request('/detail', { id: selected });
                    if (generation !== view) return;
                    const wasTerminal = terminal.has(lastDetail.order.status);
                    if (terminal.has(detail.order.status)) setTab('history');
                    if (!wasTerminal || detail.order.status !== lastDetail.order.status) announcement.textContent = tx(status(detail.order).key);
                    lastDetail = detail;
                    renderDetail(detail);
                }
            } else if (!selected && content.querySelector('[data-orders-tail]') && !cursor && !data.nextCursor) {
                const cards = content.querySelectorAll('article');
                const signature = JSON.stringify(data.orders);
                if (signature !== content.dataset.ordersSignature && !Array.from(cards).some(card => card.contains(document.activeElement))) {
                    renderList(data, false);
                }
            } else if (!selected && !cursor && data.orders.length && content.querySelector('.my-orders-empty')) {
                renderList(data, false);
            }
        } catch (error) {
            if (error.message === 'LINE_LOGIN_REQUIRED' && generation === view) {
                syncActive(null);
                if (dialog.open) showError(error, () => loadList(tab));
            }
        } finally {
            refreshing = false;
        }
    }

    function closeShortcuts() {
        if (!shortcuts.open) return;
        shortcuts.close();
        if (history.state?.myOrdersShortcuts) history.back();
    }

    const footer = document.querySelector('#page-body-content .footer');
    function positionLauncher() {
        const height = footer?.offsetHeight || 0;
        document.documentElement.style.setProperty('--orders-footer-height', height + 'px');
        document.documentElement.style.setProperty('--orders-bottom-inset', height ? '0px' : 'env(safe-area-inset-bottom, 0px)');
    }
    positionLauncher();
    if (footer && typeof ResizeObserver !== 'undefined') new ResizeObserver(positionLauncher).observe(footer);
    window.addEventListener('resize', positionLauncher);

    let scrollEnd;
    window.addEventListener('scroll', () => {
        launcherHint.hidden = true;
        launcher.dataset.scrolling = '';
        clearTimeout(scrollEnd);
        scrollEnd = setTimeout(() => { delete launcher.dataset.scrolling; }, 180);
    }, { passive: true });

    function setBrowserMode(browser) {
        headerButton.hidden = !browser || typeof dialog.showModal !== 'function';
        launcher.hidden = browser || typeof shortcuts.showModal !== 'function';
        if (browser) closeShortcuts();
        if (launcher.hidden || activeOrder) return;
        try {
            if (!localStorage.getItem('my_orders_fab_seen')) {
                localStorage.setItem('my_orders_fab_seen', '1');
                launcherHint.hidden = false;
                setTimeout(() => { launcherHint.hidden = true; }, 5000);
            }
        } catch {}
    }

    headerButton.addEventListener('click', () => open(headerButton));
    launcher.addEventListener('click', () => {
        launcherHint.hidden = true;
        shortcuts.showModal();
        launcher.setAttribute('aria-expanded', 'true');
        if (!history.state?.myOrdersShortcuts) history.pushState({ ...history.state, myOrdersShortcuts: true }, '');
    });
    shortcuts.addEventListener('close', () => launcher.setAttribute('aria-expanded', 'false'));
    shortcuts.addEventListener('cancel', event => {
        event.preventDefault();
        closeShortcuts();
    });
    shortcuts.addEventListener('click', event => {
        if (event.target === shortcuts) closeShortcuts();
    });
    document.getElementById('my-orders-shortcuts-close').addEventListener('click', closeShortcuts);
    window.addEventListener('popstate', () => {
        if (shortcuts.open && !history.state?.myOrdersShortcuts) shortcuts.close();
    });
    shortcuts.querySelectorAll('[data-my-orders-shortcut]').forEach(button => button.addEventListener('click', () => {
        closeShortcuts();
        open(launcher, null, button.dataset.myOrdersShortcut);
    }));
    back.addEventListener('click', () => selected ? loadList(tab) : close());
    tabs.forEach(button => button.addEventListener('click', () => loadList(button.dataset.ordersTab)));
    dialog.addEventListener('close', closed);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
    window.addEventListener('pageshow', () => { void refresh(); });
    window.setInterval(() => { if (activeOrder || dialog.open) void refresh(); }, 30000);

    window.CustomerMyOrders = {
        setBrowserMode,
        track(result) {
            const id = result?.orderId || result?.key;
            if (!id || !accessToken()) return false;
            const opened = open(null, id);
            returnToMenuTop = opened;
            return opened;
        },
    };

    window.addEventListener('DOMContentLoaded', () => {
        const deepLink = location.hash.match(/^#my-orders(?:\/([a-zA-Z0-9_-]{1,160}))?$/);
        ensureLiffReady().catch(() => {}).then(() => {
            const token = accessToken();
            let savedTab;
            if (token) {
                const key = 'my_orders_tab:' + getTenantIdFromUrl();
                try {
                    savedTab = sessionStorage.getItem(key);
                    sessionStorage.removeItem(key);
                } catch {}
            }
            if (!dialog.open) {
                if (deepLink) open(null, token ? deepLink[1] : null);
                else if (savedTab === 'current' || savedTab === 'history') open(headerButton.hidden ? launcher : headerButton, null, savedTab);
            }
            void refresh();
        });
    });
})();
