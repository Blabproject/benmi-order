import { request } from './api';
import { code, money, tx } from './dom';
import type { CustomerOrder, LoadDetailOptions, OrderDetailResponse } from './types';

export interface CancellationControllerDeps {
  loadDetail: (id: string, options?: LoadDetailOptions) => void;
  getFromList: () => boolean;
  refresh: () => Promise<void>;
  showError: (error: Error, retry: () => void) => void;
}

export interface CancellationController {
  openDialog: (detail: OrderDetailResponse) => void;
  withdraw: (orderId: string, button: HTMLButtonElement, errNode: HTMLParagraphElement) => Promise<void>;
  getPendingEntryId: () => string | null;
  setPendingEntryId: (id: string | null) => void;
  consumeHighlight: () => boolean;
  setHighlight: (value: boolean) => void;
  reset: () => void;
}

export function createCancellationController(deps: CancellationControllerDeps): CancellationController {
  const cancelDialog = document.getElementById('my-orders-cancel-dialog') as HTMLDialogElement | null;
  const cancelTitle = document.getElementById('my-orders-cancel-title');
  const cancelOrderMeta = document.getElementById('my-orders-cancel-order-meta');
  const cancelDesc = document.getElementById('my-orders-cancel-desc');
  const cancelReasonLabel = document.getElementById('my-orders-cancel-reason-label');
  const cancelReasonButtons = cancelDialog
    ? [...cancelDialog.querySelectorAll<HTMLButtonElement>('[data-cancel-reason]')]
    : [];
  const cancelNoteInput = document.getElementById('my-orders-cancel-note') as HTMLTextAreaElement | null;
  const cancelError = document.getElementById('my-orders-cancel-error');
  const cancelKeepButton = document.getElementById('my-orders-cancel-keep') as HTMLButtonElement | null;
  const cancelSubmitButton = document.getElementById('my-orders-cancel-submit') as HTMLButtonElement | null;

  let pendingCancelEntryId: string | null = null;
  let highlightCancelTarget = false;
  let cancelDialogOrder: CustomerOrder | null = null;
  let cancelReasonCode = '';
  let cancelSubmitting = false;

  function syncCancelDialogCopy(): void {
    if (!cancelDialog) return;
    if (cancelTitle) cancelTitle.textContent = tx('cancel_dialog_title');
    if (cancelDesc) cancelDesc.textContent = tx('cancel_dialog_desc');
    if (cancelReasonLabel) cancelReasonLabel.textContent = tx('cancel_reason_label');
    for (const btn of cancelReasonButtons) {
      const key = btn.dataset.cancelReason || '';
      btn.textContent = tx('cancel_reason_' + key);
      btn.setAttribute('aria-pressed', String(cancelReasonCode === key));
    }
    if (cancelNoteInput) cancelNoteInput.placeholder = tx('cancel_note_placeholder');
    if (cancelKeepButton) cancelKeepButton.textContent = tx('cancel_keep_order');
    if (cancelSubmitButton) cancelSubmitButton.textContent = tx(cancelSubmitting ? 'cancel_submitting' : 'cancel_submit');
  }

  function openDialog(detail: OrderDetailResponse): void {
    if (!cancelDialog || typeof cancelDialog.showModal !== 'function' || !detail?.order) return;
    cancelDialogOrder = detail.order;
    cancelReasonCode = '';
    cancelSubmitting = false;
    if (cancelNoteInput) cancelNoteInput.value = '';
    if (cancelError) {
      cancelError.textContent = '';
      cancelError.hidden = true;
    }
    if (cancelOrderMeta) {
      const orderCode = code(detail.order);
      const metaText = [orderCode ? '#' + orderCode : '', money(detail.order.total)].filter(Boolean).join(' · ');
      cancelOrderMeta.textContent = metaText;
      cancelOrderMeta.hidden = !metaText;
    }
    if (cancelKeepButton) cancelKeepButton.disabled = false;
    if (cancelSubmitButton) cancelSubmitButton.disabled = false;
    syncCancelDialogCopy();
    cancelDialog.showModal();
  }

  async function submitCancellation(): Promise<void> {
    if (!cancelDialogOrder || cancelSubmitting) return;
    const targetId = cancelDialogOrder.id;
    const note = cancelNoteInput ? cancelNoteInput.value.trim() : '';
    cancelSubmitting = true;
    if (cancelError) cancelError.hidden = true;
    if (cancelKeepButton) cancelKeepButton.disabled = true;
    if (cancelSubmitButton) {
      cancelSubmitButton.disabled = true;
      cancelSubmitButton.textContent = tx('cancel_submitting');
    }
    try {
      await request('/' + encodeURIComponent(targetId) + '/cancellation', {}, {
        reasonCode: cancelReasonCode,
        note,
        locale: document.documentElement.lang || 'zh-TW',
      });
      cancelDialog?.close();
      await deps.loadDetail(targetId, { fromList: deps.getFromList() });
      void deps.refresh();
    } catch (error) {
      const err = error as Error;
      const errCode = err?.message || '';
      if (errCode === 'LINE_LOGIN_REQUIRED') {
        cancelDialog?.close();
        pendingCancelEntryId = targetId;
        deps.showError(err, () => deps.loadDetail(targetId, { fromList: deps.getFromList() }));
        return;
      }
      if (errCode === 'CANCELLATION_ALREADY_PENDING' || errCode === 'CANCELLATION_DECLINED') {
        cancelDialog?.close();
        await deps.loadDetail(targetId, { fromList: deps.getFromList() });
        void deps.refresh();
        return;
      }
      if (cancelError) {
        cancelError.textContent = tx('cancel_err_unavailable');
        cancelError.hidden = false;
      }
    } finally {
      cancelSubmitting = false;
      if (cancelKeepButton) cancelKeepButton.disabled = false;
      if (cancelSubmitButton) {
        cancelSubmitButton.disabled = false;
        cancelSubmitButton.textContent = tx('cancel_submit');
      }
    }
  }

  async function withdraw(orderId: string, button: HTMLButtonElement, errNode: HTMLParagraphElement): Promise<void> {
    if (!orderId || button.disabled) return;
    button.disabled = true;
    errNode.hidden = true;
    try {
      await request('/' + encodeURIComponent(orderId) + '/cancellation/withdraw', {}, {
        locale: document.documentElement.lang || 'zh-TW',
      });
      await deps.loadDetail(orderId, { fromList: deps.getFromList() });
      void deps.refresh();
    } catch (error) {
      const err = error as Error;
      if (err?.message === 'LINE_LOGIN_REQUIRED') {
        pendingCancelEntryId = orderId;
        deps.showError(err, () => deps.loadDetail(orderId, { fromList: deps.getFromList() }));
        return;
      }
      button.disabled = false;
      errNode.textContent = tx('cancel_withdraw_err');
      errNode.hidden = false;
    }
  }

  cancelReasonButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.cancelReason || '';
      cancelReasonCode = cancelReasonCode === key ? '' : key;
      cancelReasonButtons.forEach((other) => {
        other.setAttribute('aria-pressed', String(other.dataset.cancelReason === cancelReasonCode));
      });
    });
  });
  cancelKeepButton?.addEventListener('click', () => cancelDialog?.close());
  cancelSubmitButton?.addEventListener('click', () => { void submitCancellation(); });
  cancelDialog?.addEventListener('close', () => {
    cancelDialogOrder = null;
    cancelSubmitting = false;
  });

  return {
    openDialog,
    withdraw,
    getPendingEntryId: () => pendingCancelEntryId,
    setPendingEntryId: (id) => {
      pendingCancelEntryId = id;
    },
    consumeHighlight: () => {
      const val = highlightCancelTarget;
      highlightCancelTarget = false;
      return val;
    },
    setHighlight: (value) => {
      highlightCancelTarget = value;
    },
    reset: () => {
      pendingCancelEntryId = null;
      highlightCancelTarget = false;
      cancelDialogOrder = null;
    },
  };
}
