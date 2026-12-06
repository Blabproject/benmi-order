/* A paired till can handle takeaway additions using its scoped device credential. */
window.TakeawayPOS = (function () {
  let requests = new Map();
  let loading = false;
  const printing = new Set();
  let currentSignature = '';
  let currentTenant;
  // The tab bootstrap can replace the hash before DOMContentLoaded.
  const pairingFragment = window.location.hash?.startsWith('#takeaway-pair=') ? window.location.hash : '';
  const tokenKey = () => 'pos_takeaway_device:' + getTenantIdFromUrl();
  const message = key => t('takeawayAddOn' + key);
  const ui = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  function token() {
    try { return localStorage.getItem(tokenKey()); }
    catch { return null; }
  }

  async function call(path, method = 'GET', body) {
    const tenant = getTenantIdFromUrl();
    const credential = token();
    const response = await fetch(WORKER_BASE + path + '?tenant_id=' + encodeURIComponent(tenant), {
      method, cache: 'no-store',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(credential ? { 'X-Takeaway-Device': credential } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000)
    });
    const result = await response.json().catch(() => ({}));
    if (tenant !== getTenantIdFromUrl()) throw new Error('TENANT_CHANGED');
    if (!response.ok) {
      if (response.status === 401 && credential && token() === credential) localStorage.removeItem(tokenKey());
      throw new Error(result.code || 'TAKEAWAY_UNAVAILABLE');
    }
    return result;
  }

  function pending(orderKey) {
    return [...requests.values()].find(row => row.orderKey === orderKey && row.state === 'PENDING');
  }

  function button(label, handler, primary = false) {
    const node = ui('button', message(label), 'btn ' + (primary ? 'btn-primary' : 'btn-secondary'));
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }

  function notify(key) {
    showToast(message(key), 'warning');
  }

  function tryPair() {
    const entered = window.prompt(message('PairPrompt'));
    if (entered) void pair(entered.trim());
  }

  async function pair(value) {
    const pairing = /^(?:[^\s]*#)?(?:takeaway-pair=)?([a-f0-9]{64})$/.exec(value);
    if (!pairing) return notify('PairFailed');
    try {
      const result = await call('/api/pos/takeaway-pair', 'POST', { token: pairing[1] });
      localStorage.setItem(tokenKey(), result.token);
      showToast(message('Paired'), 'success');
      await refresh();
      refreshOrders();
    } catch {
      notify('PairFailed');
    }
  }

  function refreshOrders() {
    lastOrdersETag = '';
    void fetchOrders().catch(console.error);
  }

  function toolbar() {
    const slot = document.getElementById('takeaway-pos-toolbar');
    if (!slot) return;
    const hasToken = Boolean(token());
    const needsPairing = !hasToken && (window.currentTenantFeatures?.includes('takeaway_add_ons')
      || latestOrders.some(order => order.takeawayAddOnManaged && ['NEW','ACCEPTED','DONE'].includes(order.status)));
    const rows = [...requests.values()].filter(row => row.state === 'PENDING' || row.printState === 'UNKNOWN');
    slot.hidden = !needsPairing && !rows.length;
    if (slot.hidden) {
      slot.replaceChildren();
      return;
    }
    const signature = JSON.stringify([needsPairing, rows.map(row => [row.id, row.state, row.printState]), t('btnClose')]);
    if (slot.dataset.signature === signature && slot.childNodes.length) return;
    slot.dataset.signature = signature;
    if (needsPairing) return slot.replaceChildren(button('Pair', tryPair));
    slot.replaceChildren(...rows.map(row => {
      const control = button(row.state === 'PENDING' ? 'Pending' : 'PrintUnknown', () => openReview(row.orderKey));
      control.append(' · ' + OrderCode.format(row.displayKey || row.orderKey));
      return control;
    }));
  }

  async function decide(row, state, reason, controls) {
    controls.forEach(control => { control.disabled = true; });
    try {
      await call('/api/pos/orders/' + encodeURIComponent(row.orderId) + '/add-ons/' + encodeURIComponent(row.id), 'PATCH', {
        expectedRevision: row.revision, state, ...(reason ? { reason } : {})
      });
      await refresh();
      refreshOrders();
    } catch (error) {
      const optionError = /^(OPTION_|PRODUCT_|ITEM_LIMIT_|INVALID_|MIN_ORDER_)/.test(error.message);
      notify(optionError ? 'Unavailable' : error.message === 'ACCEPT_ORDER_FIRST' ? 'AcceptBaseFirst' : 'Refresh');
      controls.forEach(control => { control.disabled = false; });
      await refresh();
      refreshOrders();
    }
  }

  function ensureKitchen() {
    const printer = window.PrinterService;
    const settings = printer?.getSettings();
    return settings && printer.isStationConfigured('kitchen', settings.kitchen) ? settings : null;
  }

  async function print(row, reprint = false) {
    if (printing.has(row.id)) return;
    const settings = ensureKitchen();
    if (!settings) return notify('PrinterRequired');
    printing.add(row.id);
    const path = '/api/pos/takeaway-add-ons/' + encodeURIComponent(row.id) + '/print';
    let claim;
    try {
      ({ claim } = await call(path, 'POST', { action: reprint ? 'reprint' : 'claim' }));
      const detailSnapshot = { schemaVersion: 1, rounds: [row.round], total: row.roundTotal };
      const result = await PrinterService.printKitchenTicket({
        key: row.orderKey, displayKey: row.displayKey, customer: row.customer, time: row.pickupTime,
        diningOption: 'takeaway', total: row.roundTotal, detailSnapshot, content: OrderDetailView.text(detailSnapshot),
        note: OrderDetailView.notes(detailSnapshot), takeawayAddOnRound: row.roundNumber,
      }, settings.kitchen);
      const outcomes = Array.isArray(result) ? result : [result];
      const sent = outcomes.length && outcomes.every(outcome => outcome && !outcome.simulated && outcome.success !== false);
      await call(path, 'POST', { action: sent ? 'sent' : 'uncertain', claim });
    } catch (error) {
      if (claim) await call(path, 'POST', { action: 'uncertain', claim }).catch(() => {});
      if (claim || (reprint && error.message !== 'PRINT_CONFLICT')) notify('PrintUnknown');
    } finally {
      printing.delete(row.id);
      void refresh();
    }
  }

  function mount(order) {
    const target = document.getElementById('review-takeaway-add-ons');
    if (!target) return;
    const rows = [...requests.values()].filter(row => row.orderKey === order.key);
    const needsPairing = order.takeawayAddOnManaged && !token() && ['NEW','ACCEPTED','DONE'].includes(order.status);
    const signature = JSON.stringify([rows, Boolean(needsPairing), t('btnClose')]);
    if (target.dataset.signature === signature) return;
    target.dataset.signature = signature;
    target.hidden = !rows.length && !needsPairing;
    target.replaceChildren();
    if (needsPairing) return target.append(button('Pair', tryPair));

    for (const row of rows) {
      const panel = ui('div', '', 'takeaway-pos-request');
      panel.append(ui('strong', message(row.state === 'PENDING' ? 'Pending' : row.printState === 'UNKNOWN' ? 'PrintUnknown' : 'PrintQueued')));
      if (row.state === 'PENDING') {
        const details = { schemaVersion: 1, rounds: [row.round], total: row.roundTotal };
        const list = ui('ul');
        for (const line of OrderDetailView.lines(details)) {
          const item = ui('li', line.quantity + ' × ' + line.name);
          const choices = line.options.map(option => option.choice).concat(line.note || []).filter(Boolean);
          if (choices.length) item.append(ui('small', choices.join(' · ')));
          list.append(item);
        }
        for (const choice of OrderDetailView.choices(row.round.groups)) list.append(ui('li', choice.label + ' · ' + choice.value));
        panel.append(list, ui('div', message('Total') + ' NT$' + row.roundTotal));
        if (row.round.note) panel.append(ui('p', row.round.note));
        const reason = ui('select');
        reason.setAttribute('aria-label', message('Reason'));
        reason.append(new Option(message('PickupTooSoon'), 'PICKUP_TOO_SOON'), new Option(message('Unavailable'), 'UNAVAILABLE'));
        const accept = button('Accept', () => decide(row, 'ACCEPTED', null, [accept, decline, reason]), true);
        accept.disabled = row.orderStatus !== 'ACCEPTED';
        if (accept.disabled) panel.append(ui('p', message('AcceptBaseFirst')));
        const decline = button('Decline', () => decide(row, 'DECLINED', reason.value, [accept, decline, reason]));
        const actions = ui('div', '', 'takeaway-pos-actions');
        actions.append(accept, reason, decline);
        panel.append(actions);
      } else if (row.printState === 'UNKNOWN') {
        panel.append(button('Reprint', () => { if (confirm(message('ReprintConfirm'))) void print(row, true); }));
      } else if (row.printState === 'QUEUED') {
        panel.append(button('Print', () => void print(row)));
      }
      target.append(panel);
    }
  }

  async function refresh() {
    if (loading) return;
    const tenant = getTenantIdFromUrl();
    if (currentTenant !== tenant) {
      currentTenant = tenant;
      requests = new Map();
      currentSignature = '';
    }
    if (!token()) { toolbar(); return; }
    loading = true;
    try {
      const result = await call('/api/pos/takeaway-add-ons');
      const signature = JSON.stringify(result.requests);
      requests = new Map(result.requests.map(row => [row.id, row]));
      if (signature !== currentSignature) {
        currentSignature = signature;
        toolbar();
        renderAll();
        if (typeof reviewingOrder !== 'undefined' && reviewingOrder) mount(reviewingOrder);
      }
      if (ensureKitchen()?.autoPrintNewOrders) {
        for (const row of requests.values()) {
          if (row.printState === 'QUEUED' && row.orderStatus === 'ACCEPTED' && !printing.size) void print(row);
        }
      }
    } catch {
      if (!token()) {
        requests.clear();
        currentSignature = '';
        toolbar();
        renderAll();
        if (typeof reviewingOrder !== 'undefined' && reviewingOrder) mount(reviewingOrder);
      }
    } finally {
      loading = false;
    }
  }

  window.addEventListener('DOMContentLoaded', function () {
    if (pairingFragment) {
      if (window.location.hash === pairingFragment) {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      }
      void pair(pairingFragment);
    }
    window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
  });
  return { refresh, mount, pending, token, tryPair };
})();
