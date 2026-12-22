import { accessToken, getTenantId, request } from './api';
import { TERMINAL_STATUSES, code, money, tx } from './dom';
import {
  getMyOrdersWindow,
  type AddOnDraft,
  type CheckoutDraftSnapshot,
  type LoadDetailOptions,
  type MyOrdersApiError,
  type OrderDetailResponse,
  type OrdersTab,
} from './types';

export interface AddOnControllerDeps {
  dialog: HTMLDialogElement;
  headerButton: HTMLButtonElement;
  close: () => void;
  open: (opener?: HTMLElement | null, id?: string | null, next?: OrdersTab, options?: LoadDetailOptions) => boolean;
  openDetailImmediate: (id: string, detail: OrderDetailResponse) => void;
}

export interface AddOnController {
  isActive: () => boolean;
  isDirect: () => boolean;
  getPickup: () => string | null | undefined;
  beginAddOn: (detail: OrderDetailResponse) => void;
  submitAddOn: () => Promise<void>;
  enterFromDeepLink: (id: string) => Promise<void>;
  getPendingEntryId: () => string | null;
  clearPendingEntryId: () => void;
}

function checkoutDraft(): CheckoutDraftSnapshot {
  const w = getMyOrdersWindow();
  const noteEl = document.getElementById('note') as HTMLTextAreaElement | HTMLInputElement | null;
  return {
    cart: w.cart,
    customizeData: w.customizeData,
    comboDrinkData: w.comboDrinkData,
    bundleCartData: w.bundleCartData,
    note: noteEl?.value || '',
    checks: [...document.querySelectorAll<HTMLInputElement>('input[name^="opt-"], input.sub-opt-chk')].map((input) => ({
      name: input.name,
      value: input.value,
      checked: input.checked,
    })),
  };
}

function redrawDraft(): void {
  const w = getMyOrdersWindow();
  if (typeof w.renderDynamicCatalog === 'function') w.renderDynamicCatalog();
  w.updateTotal?.();
  w.updateFooterButtonState?.();
}

export function createAddOnController(deps: AddOnControllerDeps): AddOnController {
  let addOnDraft: AddOnDraft | null = null;
  let pendingAddOnEntryId: string | null = null;

  const isActive = () => Boolean(addOnDraft);
  const isDirect = () => addOnDraft?.detail.order.status === 'NEW';
  const getPickup = () => addOnDraft?.detail.order.pickupTime;

  function syncAddOnMode(): void {
    document.body.dataset.takeawayAddon = isDirect() ? 'direct' : 'request';
  }

  function alertUser(message: string): void {
    getMyOrdersWindow().customAlert?.(message);
  }

  function beginAddOn(detail: OrderDetailResponse): void {
    const w = getMyOrdersWindow();
    if (w.isAppendMode || w.isEditOrderMode || w.LinePayCheckout?.blocked?.() || addOnDraft) {
      alertUser(tx('addon_busy'));
      return;
    }
    const banner = document.getElementById('takeaway-addon-banner');
    if (!banner) return;
    addOnDraft = { detail, regular: checkoutDraft(), token: accessToken(), tenant: getTenantId() };
    Object.assign(w, { cart: {}, customizeData: {}, comboDrinkData: {}, bundleCartData: {} });
    const noteEl = document.getElementById('note') as HTMLTextAreaElement | HTMLInputElement | null;
    if (noteEl) noteEl.value = '';
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name^="opt-"], input.sub-opt-chk')) {
      input.checked = input.defaultChecked;
    }
    const orderCode = code(detail.order);
    const codeEl = document.getElementById('takeaway-addon-code');
    if (codeEl) codeEl.textContent = orderCode;
    const footerCode = document.getElementById('takeaway-addon-footer-code');
    if (footerCode) footerCode.textContent = orderCode ? ' · ' + orderCode : '';
    const timeEl = document.getElementById('takeaway-addon-time');
    if (timeEl) timeEl.textContent = detail.order.pickupTime || '';
    const pickupEl = document.getElementById('takeaway-addon-pickup');
    if (pickupEl) pickupEl.hidden = !detail.order.pickupTime;
    banner.hidden = false;
    syncAddOnMode();
    deps.close();
    redrawDraft();
    banner.scrollIntoView({ block: 'nearest' });
    document.getElementById('takeaway-addon-title')?.focus({ preventScroll: true });
  }

  function finishAddOn(): void {
    const draft = addOnDraft;
    if (!draft || draft.submitting) return;
    const { regular, detail } = draft;
    addOnDraft = null;
    const w = getMyOrdersWindow();
    Object.assign(w, {
      cart: regular.cart,
      customizeData: regular.customizeData,
      comboDrinkData: regular.comboDrinkData,
      bundleCartData: regular.bundleCartData,
    });
    const noteEl = document.getElementById('note') as HTMLTextAreaElement | HTMLInputElement | null;
    if (noteEl) noteEl.value = regular.note;
    const saved = new Map(regular.checks.map((input) => [JSON.stringify([input.name, input.value]), input.checked]));
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name^="opt-"], input.sub-opt-chk')) {
      input.checked = saved.get(JSON.stringify([input.name, input.value])) ?? input.defaultChecked;
    }
    const banner = document.getElementById('takeaway-addon-banner');
    if (banner) banner.hidden = true;
    const footerCode = document.getElementById('takeaway-addon-footer-code');
    if (footerCode) footerCode.textContent = '';
    delete document.body.dataset.takeawayAddon;
    redrawDraft();
    deps.open(deps.headerButton, detail.order.id);
  }

  function requestCancelAddOn(): void {
    if (!addOnDraft || addOnDraft.submitting) return;
    const w = getMyOrdersWindow();
    const hasDraftItems = Object.values(w.cart || {}).some((qty) => Number(qty) > 0);
    const cancelDialog = document.getElementById('takeaway-cancel-dialog') as HTMLDialogElement | null;
    if (!hasDraftItems || !cancelDialog || typeof cancelDialog.showModal !== 'function') {
      finishAddOn();
      return;
    }
    const titleEl = document.getElementById('takeaway-cancel-title');
    const descEl = document.getElementById('takeaway-cancel-desc');
    const keepEl = document.getElementById('takeaway-cancel-keep');
    const discardEl = document.getElementById('takeaway-cancel-discard');
    if (titleEl) titleEl.textContent = tx('addon_cancel');
    if (descEl) descEl.textContent = tx('addon_cancel_confirm');
    if (keepEl) keepEl.textContent = tx('addon_cancel_keep');
    if (discardEl) discardEl.textContent = tx('addon_cancel');
    cancelDialog.returnValue = '';
    cancelDialog.addEventListener(
      'close',
      () => {
        const shouldDiscard = cancelDialog.returnValue === 'discard';
        cancelDialog.returnValue = '';
        if (shouldDiscard) finishAddOn();
      },
      { once: true }
    );
    cancelDialog.showModal();
  }

  document.getElementById('takeaway-addon-cancel')?.addEventListener('click', requestCancelAddOn);

  async function submitAddOn(): Promise<void> {
    const draft = addOnDraft;
    if (!draft || draft.submitting) return;
    if (draft.token !== accessToken() || draft.tenant !== getTenantId()) {
      finishAddOn();
      alertUser(tx('login'));
      return;
    }
    const w = getMyOrdersWindow();
    const detailCheckout = w.DetailCheckout;
    if (!detailCheckout) return;
    const items = detailCheckout.items();
    if (!items.length) {
      alertUser(tx('addon_empty'));
      return;
    }
    const noteEl = document.getElementById('note') as HTMLTextAreaElement | HTMLInputElement | null;
    const body = { items, orderSelections: detailCheckout.selections(), note: noteEl?.value || '' };
    const fingerprint = JSON.stringify(body);
    let total: number;
    if (draft.quote?.fingerprint === fingerprint) {
      total = draft.quote.total;
    } else {
      const legacyTotal = w.updateTotal ? w.updateTotal() : 0;
      const v2Quote = w.__ClientOrderV2?.quoteAddOnRound?.({
        items,
        orderSelections: body.orderSelections,
        legacyTotal,
        stage: 'takeaway_addon_submit',
      });
      total = v2Quote && Number.isFinite(v2Quote.total) ? v2Quote.total : legacyTotal;
    }
    const identity = JSON.stringify({ fingerprint, total });
    if (draft.pending?.identity !== identity) draft.pending = { identity, operationId: crypto.randomUUID() };
    draft.submitting = true;
    const buttons = w.getAllSubmitButtons ? w.getAllSubmitButtons() : [];
    buttons.forEach((button) => { button.disabled = true; });
    let submitted = false;
    try {
      await request('/' + encodeURIComponent(draft.detail.order.id) + '/add-ons', {}, {
        ...body,
        total,
        expectedRevision: draft.detail.addOn?.revision,
        operationId: draft.pending.operationId,
      });
      submitted = true;
    } catch (error) {
      const apiErr = error as MyOrdersApiError;
      const serverTotal = apiErr.result?.total;
      if (apiErr.message === 'ORDER_PRICE_CHANGED' && typeof serverTotal === 'number' && Number.isFinite(serverTotal)) {
        draft.quote = { fingerprint, total: serverTotal };
        alertUser(tx('addon_repriced', { amount: money(serverTotal) }));
      } else if (
        ['ORDER_CONFLICT', 'ORDER_LOCKED', 'ADD_ON_PENDING', 'ADD_ON_LIMIT_REACHED', 'FEATURE_UNAVAILABLE'].includes(
          apiErr.message
        )
      ) {
        const detail = await request<OrderDetailResponse>('/detail', { id: draft.detail.order.id }).catch(() => null);
        if (detail?.addOn) {
          draft.detail = detail;
          syncAddOnMode();
        }
        const noticeKey = apiErr.message === 'ADD_ON_LIMIT_REACHED'
          ? 'addon_limit_reached'
          : detail?.addOn?.canAppend ? 'addon_conflict' : 'addon_locked';
        alertUser(tx(noticeKey));
      } else {
        const menuIssue = /^(OPTION_|PRODUCT_|ITEM_LIMIT_|INVALID_|MIN_ORDER_)/.test(apiErr.message);
        alertUser(tx(menuIssue ? 'addon_invalid' : 'addon_retry'));
      }
    } finally {
      draft.submitting = false;
      buttons.forEach((button) => { button.disabled = false; });
      w.updateFooterButtonState?.();
    }
    if (submitted) finishAddOn();
  }

  async function enterFromDeepLink(id: string): Promise<void> {
    if (!id || deps.dialog.open || addOnDraft) return;
    pendingAddOnEntryId = id;
    if (!accessToken()) {
      deps.open(null, id);
      return;
    }
    const w = getMyOrdersWindow();
    try {
      const detail = await request<OrderDetailResponse>('/detail', { id });
      if (deps.dialog.open || addOnDraft) return;
      if (detail?.addOn?.canAppend && !w.isAppendMode && !w.isEditOrderMode && !w.LinePayCheckout?.blocked?.()) {
        pendingAddOnEntryId = null;
        beginAddOn(detail);
        return;
      }
      if (detail?.order) {
        pendingAddOnEntryId = null;
        if (typeof deps.dialog.showModal !== 'function') return;
        deps.openDetailImmediate(id, detail);
        return;
      }
    } catch {
      pendingAddOnEntryId = null;
      if (!deps.dialog.open) deps.open(null, id);
      return;
    }
    pendingAddOnEntryId = null;
  }

  return {
    isActive,
    isDirect,
    getPickup,
    beginAddOn,
    submitAddOn,
    enterFromDeepLink,
    getPendingEntryId: () => pendingAddOnEntryId,
    clearPendingEntryId: () => {
      pendingAddOnEntryId = null;
    },
  };
}

export function isOrderTerminal(statusValue: string): boolean {
  return TERMINAL_STATUSES.has(statusValue);
}
