/* Customer order tracking and history for the storefront. */
(function () {
    const dialog = document.getElementById('my-orders');
    const headerButton = document.getElementById('my-orders-header-button');
    if (!dialog || !headerButton || window.isStaffOrderMode) return;

    const content = document.getElementById('my-orders-content');
    const back = document.getElementById('my-orders-back');
    const backLabel = document.getElementById('my-orders-back-label');
    const announcement = document.getElementById('my-orders-announcement');
    const headerStatus = document.getElementById('my-orders-header-status');
    const tabs = [...dialog.querySelectorAll('[data-orders-tab]')];
    const badges = [...document.querySelectorAll('[data-my-orders-count]'), document.getElementById('my-orders-current-count')];
    const tx = (key, variables) => ct('my_orders_' + key, variables);
    const terminal = new Set(['PICKED_UP', 'PAID', 'REJECTED', 'EXPIRED', 'FORCE_REJECT']);
    const PLACED_DURATION_SEC = 5;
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
    let placedTimer = null;
    let addOnDraft = null;
    const detailCache = new Map();
    const openDetails = new Set();

    function clearPlacedTimer() {
        if (placedTimer !== null) {
            clearInterval(placedTimer);
            placedTimer = null;
        }
    }

    function exitPlacedMode() {
        clearPlacedTimer();
        delete dialog.dataset.mode;
    }

    function checkCircleIcon() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '30');
        svg.setAttribute('height', '30');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.5');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        const poly = document.createElementNS(ns, 'polyline');
        poly.setAttribute('points', '20 6 9 17 4 12');
        svg.append(poly);
        return svg;
    }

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
        if (!response.ok) throw Object.assign(new Error(result.code || 'ORDERS_UNAVAILABLE'), { result });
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

    function orderDate(raw) {
        if (typeof raw === 'number') return new Date(raw);
        const utc = raw?.replace(' ', 'T') || '';
        return new Date(/Z$|[+-]\d\d:\d\d$/.test(utc) ? utc : utc + 'Z');
    }

    function formatOrderDate(value) {
        return new Intl.DateTimeFormat(document.documentElement.lang, {
            timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).format(value);
    }

    function date(raw) {
        const value = orderDate(raw);
        return Number.isFinite(value.valueOf()) ? formatOrderDate(value) : '';
    }

    function syncActive(data) {
        const count = data?.activeCount || 0;
        badges.forEach(badge => {
            badge.hidden = !count;
            badge.textContent = count ? ' ' + (badge.id ? '(' + count + ')' : count) : '';
        });
        activeOrder = data?.orders.find(order => order.status === 'DONE') || data?.orders[0] || null;
        const state = activeOrder ? status(activeOrder) : null;
        headerButton.dataset.tone = state?.tone || '';
        const description = state ? tx('active_count', { n: count }) + ' · ' + tx(state.key) : '';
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

    function renderRound(rows, round) {
        if (round.legacyContent) rows.append(node('p', 'my-orders-muted', round.legacyContent));
        for (const line of OrderDetailView.lines({ schemaVersion: 1, rounds: [round] })) {
            const item = node('div', 'my-orders-round-item');
            const header = node('div', 'my-orders-row');
            header.append(node('strong', '', line.quantity + ' × ' + line.name), node('span', '', money(line.subtotal)));
            item.append(header);
            for (const option of line.options) item.append(node('p', 'my-orders-muted', option.choice));
            if (line.note) item.append(node('p', 'my-orders-muted', line.note));
            rows.append(item);
        }
        for (const choice of OrderDetailView.choices(round.groups)) {
            rows.append(node('p', 'my-orders-muted', choice.label + ' · ' + choice.value));
        }
        if (round.note) rows.append(node('p', 'my-orders-muted', round.note));
    }

    function detailItems(detail) {
        const rows = node('div');
        for (const round of detail.snapshot?.rounds || []) renderRound(rows, round);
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

    function addOnSection(title, time, round, request) {
        const section = node('section', 'my-orders-order-section');
        const header = node('header', 'my-orders-section-heading');
        const line = node('div', 'my-orders-row');
        line.append(node('h3', '', title), node('strong', '', money(round.total ?? request?.roundTotal)));
        header.append(line);

        const meta = node('div', 'my-orders-section-meta');
        if (Number.isFinite(time.valueOf())) {
            const timestamp = node('time', '', formatOrderDate(time));
            timestamp.dateTime = time.toISOString();
            meta.append(timestamp);
        }
        if (request) {
            const state = request.mergedIntoOrder ? 'merged' : request.state.toLowerCase();
            const pill = node('span', 'my-orders-pill', tx('addon_' + state));
            pill.dataset.tone = { PENDING: 'waiting', ACCEPTED: 'done', DECLINED: 'declined' }[request.state];
            meta.append(pill);
        }
        if (meta.childElementCount) header.append(meta);
        section.append(header);
        renderRound(section, round);
        if (request?.reason) section.append(node('p', 'my-orders-addon-reason', tx('addon_reason_' + request.reason)));
        return section;
    }

    function orderSections(detail) {
        const info = detail.addOn;
        const [original, ...additions] = detail.snapshot?.rounds || [];
        const requests = info?.requests ?? (info?.request ? [info.request] : []);
        if (!info || !original || (!additions.length && !requests.length)) return detailItems(detail);

        const rounds = new Map(additions.map(round => [round.roundNumber, round]));
        const events = [];
        for (const request of requests) {
            const confirmed = request.state === 'ACCEPTED' ? rounds.get(request.roundNumber) : undefined;
            if (confirmed) rounds.delete(request.roundNumber);
            const round = confirmed || request.round;
            if (round) events.push({ round, request, time: orderDate(request.submittedAt ?? round.createdAt) });
        }
        for (const round of rounds.values()) events.push({ round, time: orderDate(round.createdAt) });
        events.sort((a, b) => (a.time.valueOf() || 0) - (b.time.valueOf() || 0));

        const groups = node('div', 'my-orders-order-sections');
        groups.append(addOnSection(tx('original_order_section'), orderDate(detail.order.createdAt), original));
        events.forEach(({ round, request, time }, index) => {
            groups.append(addOnSection(tx('addon_section', { n: index + 1 }), time, round, request));
        });
        if (!events.some(event => event.request?.state === 'PENDING')) return groups;
        const wrapper = node('div');
        wrapper.append(groups, node('p', 'my-orders-pending-note', tx('addon_total_pending_note')));
        return wrapper;
    }

    function checkoutDraft() {
        return {
            cart: window.cart, customizeData: window.customizeData,
            comboDrinkData: window.comboDrinkData, bundleCartData: window.bundleCartData,
            note: document.getElementById('note')?.value || '',
            checks: [...document.querySelectorAll('input[name^="opt-"], input.sub-opt-chk')]
                .map(input => ({ name: input.name, value: input.value, checked: input.checked })),
        };
    }

    function redrawDraft() {
        if (typeof renderDynamicCatalog === 'function') renderDynamicCatalog();
        updateTotal();
        updateFooterButtonState();
    }

    function addOnDirect() {
        return addOnDraft?.detail.order.status === 'NEW';
    }

    function syncAddOnMode() {
        document.body.dataset.takeawayAddon = addOnDirect() ? 'direct' : 'request';
    }

    function beginAddOn(detail) {
        if (window.isAppendMode || window.isEditOrderMode || window.LinePayCheckout?.blocked() || addOnDraft) {
            return customAlert(tx('addon_busy'));
        }
        const banner = document.getElementById('takeaway-addon-banner');
        if (!banner) return;
        addOnDraft = { detail, regular: checkoutDraft(), token: accessToken(), tenant: getTenantIdFromUrl() };
        Object.assign(window, { cart: {}, customizeData: {}, comboDrinkData: {}, bundleCartData: {} });
        const note = document.getElementById('note');
        if (note) note.value = '';
        for (const input of document.querySelectorAll('input[name^="opt-"], input.sub-opt-chk')) input.checked = input.defaultChecked;
        const orderCode = code(detail.order);
        document.getElementById('takeaway-addon-code').textContent = orderCode;
        const footerCode = document.getElementById('takeaway-addon-footer-code');
        if (footerCode) footerCode.textContent = orderCode ? ' · ' + orderCode : '';
        document.getElementById('takeaway-addon-time').textContent = detail.order.pickupTime || '';
        document.getElementById('takeaway-addon-pickup').hidden = !detail.order.pickupTime;
        banner.hidden = false;
        syncAddOnMode();
        close();
        redrawDraft();
        banner.scrollIntoView({ block: 'nearest' });
        document.getElementById('takeaway-addon-title').focus({ preventScroll: true });
    }

    function finishAddOn() {
        const draft = addOnDraft;
        if (!draft || draft.submitting) return;
        const { regular, detail } = draft;
        addOnDraft = null;
        Object.assign(window, { cart: regular.cart, customizeData: regular.customizeData,
            comboDrinkData: regular.comboDrinkData, bundleCartData: regular.bundleCartData });
        const note = document.getElementById('note');
        if (note) note.value = regular.note;
        const saved = new Map(regular.checks.map(input => [JSON.stringify([input.name, input.value]), input.checked]));
        for (const input of document.querySelectorAll('input[name^="opt-"], input.sub-opt-chk')) {
            input.checked = saved.get(JSON.stringify([input.name, input.value])) ?? input.defaultChecked;
        }
        const banner = document.getElementById('takeaway-addon-banner');
        banner.hidden = true;
        const footerCode = document.getElementById('takeaway-addon-footer-code');
        if (footerCode) footerCode.textContent = '';
        delete document.body.dataset.takeawayAddon;
        redrawDraft();
        open(headerButton, detail.order.id);
    }

    function requestCancelAddOn() {
        if (!addOnDraft || addOnDraft.submitting) return;
        const hasDraftItems = Object.values(window.cart || {}).some(qty => Number(qty) > 0);
        const cancelDialog = document.getElementById('takeaway-cancel-dialog');
        if (!hasDraftItems || !cancelDialog || typeof cancelDialog.showModal !== 'function') {
            return finishAddOn();
        }
        document.getElementById('takeaway-cancel-title').textContent = tx('addon_cancel');
        document.getElementById('takeaway-cancel-desc').textContent = tx('addon_cancel_confirm');
        document.getElementById('takeaway-cancel-keep').textContent = tx('addon_cancel_keep');
        document.getElementById('takeaway-cancel-discard').textContent = tx('addon_cancel');
        cancelDialog.returnValue = '';
        cancelDialog.addEventListener('close', () => {
            const shouldDiscard = cancelDialog.returnValue === 'discard';
            cancelDialog.returnValue = '';
            if (shouldDiscard) finishAddOn();
        }, { once: true });
        cancelDialog.showModal();
    }

    document.getElementById('takeaway-addon-cancel')?.addEventListener('click', requestCancelAddOn);

    async function submitAddOn() {
        const draft = addOnDraft;
        if (!draft || draft.submitting) return;
        if (draft.token !== accessToken() || draft.tenant !== getTenantIdFromUrl()) {
            finishAddOn();
            return customAlert(tx('login'));
        }
        const items = DetailCheckout.items();
        if (!items.length) return customAlert(tx('addon_empty'));
        const body = { items, orderSelections: DetailCheckout.selections(), note: document.getElementById('note')?.value || '' };
        const fingerprint = JSON.stringify(body);
        const total = draft.quote?.fingerprint === fingerprint ? draft.quote.total : updateTotal();
        const identity = JSON.stringify({ fingerprint, total });
        if (draft.pending?.identity !== identity) draft.pending = { identity, operationId: crypto.randomUUID() };
        draft.submitting = true;
        const buttons = getAllSubmitButtons();
        buttons.forEach(button => { button.disabled = true; });
        let submitted = false;
        try {
            await request('/' + encodeURIComponent(draft.detail.order.id) + '/add-ons', {}, {
                ...body, total, expectedRevision: draft.detail.addOn.revision, operationId: draft.pending.operationId,
            });
            submitted = true;
        } catch (error) {
            if (error.message === 'ORDER_PRICE_CHANGED' && Number.isFinite(error.result?.total)) {
                draft.quote = { fingerprint, total: error.result.total };
                customAlert(tx('addon_repriced', { amount: money(error.result.total) }));
            } else if (['ORDER_CONFLICT', 'ORDER_LOCKED', 'ADD_ON_PENDING'].includes(error.message)) {
                const detail = await request('/detail', { id: draft.detail.order.id }).catch(() => null);
                if (detail?.addOn) {
                    draft.detail = detail;
                    syncAddOnMode();
                }
                customAlert(tx(detail?.addOn?.canAppend ? 'addon_conflict' : 'addon_locked'));
            } else {
                const menuIssue = /^(OPTION_|PRODUCT_|ITEM_LIMIT_|INVALID_|MIN_ORDER_)/.test(error.message);
                customAlert(tx(menuIssue ? 'addon_invalid' : 'addon_retry'));
            }
        } finally {
            draft.submitting = false;
            buttons.forEach(button => { button.disabled = false; });
            updateFooterButtonState();
        }
        if (submitted) finishAddOn();
    }

    function trackingCard(order, detail) {
        const card = node('article', 'my-orders-card');
        card.dataset.orderId = order.id;
        if (!terminal.has(order.status)) {
            const state = status(order);
            const panel = node('div', 'my-orders-state');
            panel.dataset.tone = state.tone;
            panel.append(node('h2', '', tx(state.key)));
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
            const summary = order.addOnSummary || (detail?.addOn?.request && ['PENDING', 'DECLINED'].includes(detail.addOn.request.state)
                ? { state: detail.addOn.request.state, roundTotal: detail.addOn.request.roundTotal } : null);
            if (summary && ['PENDING', 'DECLINED'].includes(summary.state)) {
                const statusRow = node('div', 'my-orders-addon-status-row');
                const pill = node('span', 'my-orders-pill', summary.state === 'PENDING'
                    ? tx('addon_list_pending', { amount: money(summary.roundTotal) })
                    : tx('addon_list_declined'));
                pill.dataset.tone = summary.state === 'PENDING' ? 'waiting' : 'declined';
                statusRow.append(pill);
                card.append(statusRow);
            }
        } else {
            const row = node('div', 'my-orders-row');
            row.append(node('strong', '', document.getElementById('store-name')?.textContent || tx('title')), badge(order));
            card.append(row);
        }

        const meta = node('dl', 'my-orders-meta');
        function metric(label, value, style) {
            if (!value) return;
            const entry = node('div', 'my-orders-row');
            entry.append(node('dt', '', tx(label)), node('dd', style, value));
            meta.append(entry);
        }
        if (order.diningOption !== 'delivery') metric('pickup_code', code(order), 'my-orders-code');
        metric('placed', date(order.createdAt));
        if (order.diningOption !== 'dine_in') metric(order.diningOption === 'delivery' ? 'delivery_time' : 'pickup_time', order.pickupTime);
        metric('total', money(order.total), 'my-orders-total');
        card.append(meta);

        const cachedDetail = detail || detailCache.get(order.id) || null;
        if (cachedDetail) detailCache.set(order.id, cachedDetail);
        const details = node('details', 'my-orders-details');
        details.open = Boolean(detail) || openDetails.has(order.id);
        const summary = node('summary', '', tx('details'));
        const body = node('div', 'my-orders-details-body');
        function renderInlineDetail(fetched) {
            body.replaceChildren(orderSections(fetched));
            if (fetched.addOn?.canAppend) {
                const actions = node('div', 'my-orders-actions');
                actions.append(action('addon_start', () => beginAddOn(fetched), true));
                body.append(actions);
            }
        }
        if (cachedDetail) renderInlineDetail(cachedDetail);
        let loadingInline = false;
        async function loadInlineDetail() {
            if (loadingInline) return;
            loadingInline = true;
            const generation = view;
            body.replaceChildren(node('p', 'my-orders-muted', tx('loading')));
            try {
                const fetched = await request('/detail', { id: order.id });
                if (generation !== view) return;
                detailCache.set(order.id, fetched);
                if (details.isConnected) renderInlineDetail(fetched);
            } catch (error) {
                if (generation !== view) return;
                if (error.message === 'LINE_LOGIN_REQUIRED') {
                    showError(error, () => loadList(tab));
                } else if (details.isConnected) {
                    body.replaceChildren(node('p', 'my-orders-muted', tx('error')), action('retry', loadInlineDetail));
                }
            } finally {
                loadingInline = false;
            }
        }
        details.addEventListener('toggle', () => {
            if (details.open) {
                openDetails.add(order.id);
                if (!detailCache.has(order.id) && !detail) void loadInlineDetail();
            } else {
                openDetails.delete(order.id);
            }
        });
        if (details.open && !cachedDetail) void loadInlineDetail();
        details.append(summary, body);
        card.append(details);

        if (detail) {
            if (terminal.has(order.status)) card.append(action('reorder', () => preview(order.id)));
            else if (returnToMenuTop) card.append(action('menu', close));
        }
        return card;
    }

    function orderChanged(current, previous) {
        return !current || current.status !== previous.status || Number(current.total) !== Number(previous.total)
            || current.revision !== previous.revision;
    }

    function discardStaleDetails(orders) {
        for (const order of orders) {
            const cached = detailCache.get(order.id);
            if (cached && orderChanged(order, cached.order)) detailCache.delete(order.id);
        }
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
        exitPlacedMode();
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
            if (tab === 'current' && !append) {
                discardStaleDetails(data.orders);
                syncActive(data);
            }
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
        exitPlacedMode();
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
        exitPlacedMode();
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
        exitPlacedMode();
        view++;
        selected = lastDetail = null;
        navigating = false;
        detailCache.clear();
        openDetails.clear();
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
            detailCache.clear();
            openDetails.clear();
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
                if (lastDetail.addOn?.request?.state === 'PENDING' || orderChanged(current, lastDetail.order)) {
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
                const focusedId = document.activeElement?.closest('article[data-order-id]')?.dataset?.orderId;
                const focusedSummary = document.activeElement?.tagName === 'SUMMARY' && focusedId;
                if (signature !== content.dataset.ordersSignature && (focusedSummary || !Array.from(cards).some(card => card.contains(document.activeElement)))) {
                    discardStaleDetails(data.orders);
                    renderList(data, false);
                    if (focusedSummary) content.querySelector(`article[data-order-id="${CSS.escape(focusedId)}"] summary`)?.focus({ preventScroll: true });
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

    function setBrowserMode(enabled = true) {
        headerButton.hidden = !enabled || typeof dialog.showModal !== 'function';
    }
    setBrowserMode(true);

    function showPlaced(id, result) {
        if (!dialog.open) {
            if (typeof dialog.showModal !== 'function') return false;
            trigger = null;
            dialog.showModal();
        }
        returnToMenuTop = true;
        exitPlacedMode();
        const generation = ++view;
        selected = id;
        lastDetail = null;
        navigating = false;
        dialog.dataset.mode = 'placed';
        backLabel.dataset.i18n = 'my_orders_menu';
        backLabel.textContent = tx('menu');
        announcement.textContent = tx('placed_title');

        let prefetched = null;
        void request('/detail', { id })
            .then(detail => {
                if (generation === view) prefetched = detail;
            })
            .catch(() => {});
        void refresh();

        const card = node('section', 'my-orders-card my-orders-placed');
        const iconWrap = node('div', 'my-orders-placed-icon');
        iconWrap.append(checkCircleIcon());
        card.append(iconWrap, node('h2', '', tx('placed_title')), node('p', 'my-orders-muted my-orders-placed-sub', tx('placed_subtitle')));

        if (result?.displayKey) {
            const codeWrap = node('div', 'my-orders-placed-code');
            codeWrap.append(node('span', 'my-orders-muted', tx('pickup_code')), node('strong', '', OrderCode.format(result.displayKey)));
            card.append(codeWrap);
        }

        const timerBox = node('div', 'my-orders-placed-timer');
        const countdown = node('p', 'my-orders-placed-countdown');
        const trackBar = node('div', 'my-orders-placed-track');
        trackBar.setAttribute('aria-hidden', 'true');
        const fill = node('div', 'my-orders-placed-fill');
        trackBar.append(fill);
        timerBox.append(countdown, trackBar);
        card.append(timerBox);

        const transitionToDetail = () => {
            if (!dialog.open || generation !== view) return;
            exitPlacedMode();
            if (prefetched) {
                view++;
                selected = id;
                lastDetail = prefetched;
                backLabel.dataset.i18n = 'my_orders_back';
                backLabel.textContent = tx('back');
                setTab(terminal.has(prefetched.order.status) ? 'history' : 'current');
                renderDetail(prefetched);
                content.scrollTop = 0;
                return;
            }
            void loadDetail(id);
        };

        const viewNowBtn = action('placed_view_now', transitionToDetail, true);
        const backToMenuBtn = action('menu', close, false);
        backToMenuBtn.classList.add('my-orders-action--secondary');
        const actions = node('div', 'my-orders-placed-actions');
        actions.append(viewNowBtn, backToMenuBtn);
        card.append(actions);

        content.replaceChildren(card);
        content.scrollTop = 0;
        viewNowBtn.focus();

        let secondsLeft = PLACED_DURATION_SEC;
        const updateCountdown = () => {
            countdown.textContent = tx('placed_countdown', { n: secondsLeft });
            const pct = Math.max(0, Math.min(100, (secondsLeft / PLACED_DURATION_SEC) * 100));
            fill.style.width = pct + '%';
        };
        updateCountdown();

        placedTimer = window.setInterval(() => {
            if (!dialog.open || generation !== view) {
                clearPlacedTimer();
                return;
            }
            secondsLeft -= 1;
            if (secondsLeft <= 0) {
                transitionToDetail();
                return;
            }
            updateCountdown();
        }, 1000);
        return true;
    }

    headerButton.addEventListener('click', () => open(headerButton));
    back.addEventListener('click', () => (selected && dialog.dataset.mode !== 'placed') ? loadList(tab) : close());
    tabs.forEach(button => button.addEventListener('click', () => loadList(button.dataset.ordersTab)));
    dialog.addEventListener('close', closed);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
    window.addEventListener('pageshow', () => { void refresh(); });
    window.setInterval(() => { if (activeOrder || dialog.open) void refresh(); }, 30000);

    window.CustomerMyOrders = {
        setBrowserMode,
        addOnActive: () => Boolean(addOnDraft),
        addOnDirect,
        addOnPickup: () => addOnDraft?.detail.order.pickupTime,
        submitAddOn,
        track(result) {
            const id = result?.orderId || result?.key;
            if (!id || !accessToken()) return false;
            return showPlaced(id, result);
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
                else if (savedTab === 'current' || savedTab === 'history') open(headerButton, null, savedTab);
            }
            void refresh();
        });
    });
})();
