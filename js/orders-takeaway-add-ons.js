/* A paired till can handle takeaway additions using its scoped device credential. */
window.TakeawayPOS = (function () {
  const pairingEnabled = false;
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
  const svgIcon = (paths) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  };

  function token() {
    if (!pairingEnabled) return null;
    try { return localStorage.getItem(tokenKey()); }
    catch { return null; }
  }

  function requiresPairing() {
    return pairingEnabled && !token();
  }

  function active() {
    if (pairingEnabled) return Boolean(token());
    return Boolean(
      ['takeaway_add_ons', 'dine_in_add_ons', 'delivery_add_ons', 'order_rounds_all']
        .some(feature => window.currentTenantFeatures?.includes(feature))
      || (typeof latestOrders !== 'undefined' && Array.isArray(latestOrders) && latestOrders.some(order => order?.takeawayAddOnManaged))
    );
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

  function pendingRequests() {
    return [...requests.values()].filter(row => row.state === 'PENDING');
  }

  const toolbarIcons = {
    pending: ['M12 5v14', 'M5 12h14'],
    print: ['M6 9V2h12v7', 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2', 'M6 14h12v8H6z'],
    pair: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
  };

  function button(label, handler, tone = 'pending', suffix = '') {
    const node = ui('button', '', `btn takeaway-toolbar-btn takeaway-toolbar-btn--${tone}`);
    node.type = 'button';
    node.append(svgIcon(toolbarIcons[tone] || toolbarIcons.pending), ui('span', message(label) + suffix));
    node.addEventListener('click', handler);
    return node;
  }

  function notify(key) {
    showToast(message(key), 'warning');
  }

  let pairDialogWired = false;
  function tryPair() {
    const dialog = document.getElementById('takeaway-pair-dialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
      const entered = window.prompt(message('PairPrompt'));
      if (entered) void pair(entered.trim());
      return;
    }
    const form = document.getElementById('takeaway-pair-form');
    const input = document.getElementById('takeaway-pair-input');
    const errorEl = document.getElementById('takeaway-pair-error');
    const submitBtn = document.getElementById('takeaway-pair-submit');
    const cancelBtn = document.getElementById('takeaway-pair-cancel');
    document.getElementById('takeaway-pair-title').textContent = message('Pair');
    document.getElementById('takeaway-pair-desc').textContent = message('PairDesc');
    document.getElementById('takeaway-pair-label').textContent = message('PairPrompt');
    if (input) {
      input.placeholder = message('PairPlaceholder');
      input.value = '';
    }
    if (cancelBtn) cancelBtn.textContent = t('btnCancel');
    if (submitBtn) {
      submitBtn.textContent = message('PairSubmit');
      submitBtn.disabled = false;
    }
    if (errorEl) {
      errorEl.hidden = true;
      errorEl.textContent = '';
    }
    dialog.querySelector('.takeaway-pos-dialog-close')?.setAttribute('aria-label', t('btnClose'));
    if (!pairDialogWired) {
      pairDialogWired = true;
      dialog.querySelectorAll('[data-dialog-close]').forEach(btn => {
        btn.addEventListener('click', () => dialog.close());
      });
      form?.addEventListener('submit', async event => {
        event.preventDefault();
        const raw = input?.value?.trim() || '';
        const err = document.getElementById('takeaway-pair-error');
        const btn = document.getElementById('takeaway-pair-submit');
        if (!raw) {
          if (err) {
            err.textContent = message('PairFailed');
            err.hidden = false;
          }
          input?.focus();
          return;
        }
        if (btn) btn.disabled = true;
        const ok = await pair(raw, { silentError: true });
        if (btn) btn.disabled = false;
        if (ok) {
          dialog.close();
        } else if (err) {
          err.textContent = message('PairFailed');
          err.hidden = false;
          input?.focus();
        }
      });
    }
    if (!dialog.open) dialog.showModal();
    input?.focus();
  }

  function confirmReprint() {
    const dialog = document.getElementById('takeaway-confirm-dialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
      return Promise.resolve(window.confirm(message('ReprintConfirm')));
    }
    document.getElementById('takeaway-confirm-title').textContent = message('ReprintTitle');
    document.getElementById('takeaway-confirm-desc').textContent = message('ReprintConfirm');
    document.getElementById('takeaway-confirm-cancel').textContent = t('btnCancel');
    document.getElementById('takeaway-confirm-ok').textContent = message('Reprint');
    dialog.querySelector('.takeaway-pos-dialog-close')?.setAttribute('aria-label', t('btnClose'));
    dialog.returnValue = '';
    return new Promise(resolve => {
      const onClose = () => {
        const confirmed = dialog.returnValue === 'confirm';
        dialog.returnValue = '';
        resolve(confirmed);
      };
      dialog.addEventListener('close', onClose, { once: true });
      dialog.showModal();
    });
  }

  async function pair(value, { silentError = false } = {}) {
    const pairing = /^(?:[^\s]*#)?(?:takeaway-pair=)?([a-f0-9]{64})$/.exec(value);
    if (!pairing) {
      if (!silentError) notify('PairFailed');
      return false;
    }
    try {
      const result = await call('/api/pos/takeaway-pair', 'POST', { token: pairing[1] });
      localStorage.setItem(tokenKey(), result.token);
      showToast(message('Paired'), 'success');
      await refresh();
      refreshOrders();
      return true;
    } catch {
      if (!silentError) notify('PairFailed');
      return false;
    }
  }

  function refreshOrders() {
    lastOrdersETag = '';
    void fetchOrders().catch(console.error);
  }

  function toolbar() {
    const slot = document.getElementById('takeaway-pos-toolbar');
    if (!slot) return;
    const needsPairing = requiresPairing() && (
      ['takeaway_add_ons', 'dine_in_add_ons', 'delivery_add_ons', 'order_rounds_all']
        .some(feature => window.currentTenantFeatures?.includes(feature))
      || latestOrders.some(order => order.takeawayAddOnManaged && ['NEW','ACCEPTED','DONE'].includes(order.status))
    );
    // Pending takeaway add-ons are surfaced via tile badges and audio alerts rather than a top banner.
    const rows = [...requests.values()].filter(row => row.printState === 'UNKNOWN');
    slot.hidden = !needsPairing && !rows.length;
    if (slot.hidden) {
      slot.replaceChildren();
      return;
    }
    const signature = JSON.stringify([needsPairing, rows.map(row => [row.id, row.state, row.printState]), t('btnClose')]);
    if (slot.dataset.signature === signature && slot.childNodes.length) return;
    slot.dataset.signature = signature;
    if (needsPairing) return slot.replaceChildren(button('Pair', tryPair, 'pair'));
    slot.replaceChildren(...rows.map(row => {
      const isPending = row.state === 'PENDING';
      return button(isPending ? 'Pending' : 'PrintUnknown', () => openReview(row.orderKey),
        isPending ? 'pending' : 'print', ' · ' + OrderCode.format(row.displayKey || row.orderKey));
    }));
  }

  async function decide(row, state, reason) {
    try {
      await call('/api/pos/orders/' + encodeURIComponent(row.orderId) + '/add-ons/' + encodeURIComponent(row.id), 'PATCH', {
        expectedRevision: row.revision, state, ...(reason ? { reason } : {})
      });
      await refresh();
      refreshOrders();
    } catch (error) {
      const optionError = /^(OPTION_|PRODUCT_|ITEM_LIMIT_|INVALID_|MIN_ORDER_|ITEM_)/.test(error.message);
      notify(optionError ? 'Unavailable' : error.message === 'ACCEPT_ORDER_FIRST' ? 'AcceptBaseFirst' : 'Refresh');
      await refresh();
      refreshOrders();
    }
  }

  async function decideAll(order, rows) {
    const orderId = order?.orderId || rows?.[0]?.orderId;
    const expectedRevision = rows?.[0]?.revision ?? order?.revision;
    if (!orderId || !Number.isInteger(expectedRevision)) return;
    try {
      await call('/api/pos/orders/' + encodeURIComponent(orderId) + '/add-ons/accept-all', 'POST', {
        expectedRevision,
      });
      await refresh();
      refreshOrders();
    } catch (error) {
      const optionError = /^(OPTION_|PRODUCT_|ITEM_LIMIT_|INVALID_|MIN_ORDER_|ITEM_)/.test(error.message);
      notify(optionError ? 'Unavailable' : error.message === 'ACCEPT_ORDER_FIRST' ? 'AcceptBaseFirst' : 'Refresh');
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
        diningOption: row.diningOption || 'takeaway', tableNumber: row.tableNumber || undefined,
        total: row.roundTotal, detailSnapshot, content: OrderDetailView.text(detailSnapshot),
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

  function reviewData(order) {
    const rows = [...requests.values()].filter(row => row.orderKey === order.key);
    const needsPairing = requiresPairing() && Boolean(order.takeawayAddOnManaged && ['NEW','ACCEPTED','DONE'].includes(order.status));
    return { rows, needsPairing };
  }

  async function refresh() {
    if (loading) return;
    const tenant = getTenantIdFromUrl();
    if (currentTenant !== tenant) {
      currentTenant = tenant;
      requests = new Map();
      currentSignature = '';
    }
    if (!active()) { toolbar(); return; }
    loading = true;
    try {
      const result = await call('/api/pos/takeaway-add-ons');
      const signature = JSON.stringify(result.requests);
      requests = new Map(result.requests.map(row => [row.id, row]));
      if (signature !== currentSignature) {
        currentSignature = signature;
        toolbar();
        renderAll();
        if (typeof updateNewAlert === 'function') updateNewAlert();
      }
      if (ensureKitchen()?.autoPrintNewOrders) {
        for (const row of requests.values()) {
          if (row.printState === 'QUEUED' && row.orderStatus === 'ACCEPTED' && !printing.size) void print(row);
        }
      }
    } catch {
      if (!active()) {
        requests.clear();
        currentSignature = '';
        toolbar();
        renderAll();
        if (typeof updateNewAlert === 'function') updateNewAlert();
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
      if (pairingEnabled) void pair(pairingFragment);
    }
    window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
  });
  return { refresh, reviewData, decide, decideAll, print, pending, pendingRequests, token, requiresPairing, tryPair, confirmReprint, renderToolbar: toolbar };
})();
