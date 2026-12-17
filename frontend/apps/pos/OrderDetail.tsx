import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HistoryOrderDto } from '@shared/contracts/api';
import { extractOrderChannelLabel, isDeliveryOrder } from '@shared/contracts/history-model';
import { Button } from '@shared/ui/button';
import { OrderDetailItems, prepareOrderItems } from './OrderDetailItems';
import { TakeawayAddOnReview, type AddOnRequest, type TakeawayReviewData } from './TakeawayAddOnReview';
import { ClockIcon, CloseIcon, ModifyIcon, ReceiptIcon, TagIcon } from '@shared/ui/PosIcons';
import { openCancellationRequests, usePendingCancellation } from './cancellations/cancellations-store';
import { flushSyncSafe } from './core/flush-sync';

interface PrintItem { name?: string; price?: string | number; unitPrice?: string | number; quantity?: number }
type ActionVariant = 'primary' | 'change' | 'danger' | 'blue';

declare const OrderCode: { format(key: string): string };
declare const PrinterService: {
  parseOrderItems(order: HistoryOrderDto, includeStickers: boolean): PrintItem[];
  canPrintFullOrder(): boolean;
  printFullOrder(key: string): void;
  printManual(key: string, part: 'all'): void;
  printCashierOnly(key: string): void;
};
declare function t(key: string, params?: Record<string, string | number>): string;
declare function isOrderDineIn(order: HistoryOrderDto): boolean;
declare function getOrderTableNumber(order: HistoryOrderDto): string;
declare function formatOrderTotal(order: HistoryOrderDto): string;
declare function formatDineInTimeDisplay(order: HistoryOrderDto): string;
declare function formatPickupTimeDisplay(time: string, createdAt: number, content: string): string;
declare function formatSubmissionElapsedTime(order: HistoryOrderDto): string;
declare function formatEta(time: string): string;
declare function parsePickupTimeMs(time: string): number;
declare function lookupItemPrice(name: string): number | null;
declare function isOrderMetadataText(name: string): boolean;
declare function dismissReviewModal(): void;
declare function reviewOpenChange(): void;
declare function reviewOpenReject(): void;
declare function reviewAccept(): Promise<void>;
declare function markReadyFromReview(): Promise<void>;
declare function reviewForceCancel(): Promise<void>;
declare function completeOrderFromReview(): Promise<void> | undefined;
declare function cancelOrderFromReview(): Promise<void> | undefined;
declare function openQuickStickerModal(key: string): void;

const statusLabels: Record<string, string> = {
  NEW: 'statusPillNew', ACCEPTED: 'statusPillAccepted', DONE: 'statusPillDone', PICKED_UP: 'statusPillPicked',
  PAID: 'statusPillPaid', REJECTED: 'statusPillRejected', CANCELLED: 'statusPillRejected',
  WAITING_CUSTOMER_CHANGE: 'statusPillWaiting', WAITING_CUSTOMER_REJECT: 'statusPillWaiting',
};

function timing(order: HistoryOrderDto) {
  const { status, time } = order;
  const finished = ['PICKED_UP', 'PAID', 'CANCELLED', 'REJECTED'].includes(status);
  if (finished) {
    return {
      text: t(statusLabels[status] ?? status), className: '',
      color: status === 'PICKED_UP' || status === 'PAID' ? '#059669' : '#64748b',
    };
  }
  if (isOrderDineIn(order)) {
    return { text: formatSubmissionElapsedTime(order), className: 'timing-eta-dinein', color: '#7c3aed' };
  }
  const minutes = Math.round((parsePickupTimeMs(time) - Date.now()) / 60000);
  const urgent = minutes > 0 && minutes <= 15;
  return {
    text: formatEta(time), className: minutes <= 0 ? 'timing-eta-overdue' : urgent ? 'timing-eta-urgent' : '',
    color: urgent ? '#ea580c' : 'var(--brand-red, #dc2626)',
  };
}

function orderSubtotal(order: HistoryOrderDto) {
  if (typeof PrinterService === 'undefined') {
    return (order.items ?? []).reduce((sum, item) => {
      const quantity = Math.max(1, Number(item.quantity) || 1);
      return sum + (Number(item.subtotal) > 0 ? Number(item.subtotal) : (Number(item.price ?? item.unit_price) || 0) * quantity);
    }, 0);
  }
  const amount = (value: PrintItem['price']) => Number(String(value ?? '').replace(/[^0-9.]/g, '')) || 0;
  return (PrinterService.parseOrderItems(order, false) ?? []).reduce((sum, item) => {
    const linePrice = amount(item.price);
    const quantity = Math.max(1, Number(item.quantity) || 1);
    const unitPrice = amount(item.unitPrice) || (item.name && typeof lookupItemPrice === 'function' ? Number(lookupItemPrice(item.name)) || 0 : 0);
    return sum + (linePrice || Math.max(0, unitPrice) * quantity);
  }, 0);
}

function readDetail(order: HistoryOrderDto) {
  const items = typeof PrinterService !== 'undefined' ? PrinterService.parseOrderItems(order, true) ?? [] : [];
  const itemCount = items.filter(item => item?.name && !isOrderMetadataText(item.name)).length || 1;
  const legacyTotal = order.content?.match(/💰\s*總金額[：:]\s*\$?(\d+)/) ?? order.content?.match(/Tổng\s*(?:tiền)?[：:]\s*(\d+)/i);
  const total = Number(order.total) > 0 ? Number(order.total) : Number(legacyTotal?.[1]) || 0;
  const subtotal = orderSubtotal(order);
  return { items: prepareOrderItems(order), itemCount, subtotal, discount: total > 0 ? Math.max(0, subtotal - total) : 0 };
}

function CheckIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6" /></svg>;
}

function PlusIcon({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
}

function PrintIcon({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 14h12v8H6z" /></svg>;
}

function DetailActions({
  order,
  status,
  dineIn,
  hasPendingAddOn,
  hasPendingCancellation,
}: {
  order: HistoryOrderDto;
  status: string;
  dineIn: boolean;
  hasPendingAddOn?: boolean;
  hasPendingCancellation?: boolean;
}) {
  const [active, setActive] = useState('');
  const pending = useRef(false);
  const posWin = window as Window & {
    staffOrderingCapabilities?: { append?: boolean };
    isStaffOrderingEnabled?: boolean;
    openStaffAddRoundForOrder?: (target: HistoryOrderDto) => void;
  };
  const canStaffAddRound = Boolean(
    (
      !['DONE', 'PICKED_UP', 'PAID', 'CANCELLED', 'REJECTED', 'EXPIRED', 'FORCE_REJECT', 'WAITING_CUSTOMER_CHANGE', 'WAITING_CUSTOMER_REJECT'].includes(status)
      || (status === 'DONE' && (dineIn || order.source === 'staff'))
    )
    && !hasPendingAddOn
    && order.payment?.status !== 'PAID'
    && (posWin.staffOrderingCapabilities?.append || posWin.isStaffOrderingEnabled || order.source === 'staff')
    && typeof posWin.openStaffAddRoundForOrder === 'function'
  );

  function action(id: string, label: string, icon: ReactNode, run: () => void | Promise<void>, variant: ActionVariant = 'primary') {
    const style = variant === 'change' ? 'yellow' : variant === 'danger' ? 'danger' : 'primary';
    const lifecycle = variant === 'blue' ? 'primary btn-lifecycle-blue' : variant;
    return <Button id={id} className={`btn btn-${style} btn-lifecycle-${lifecycle}`} disabled={Boolean(active) || Boolean(hasPendingCancellation)} aria-busy={active === id || undefined} title={hasPendingCancellation ? t('cancelHold') : undefined}
      onClick={async () => {
        if (pending.current) return;
        pending.current = true;
        setActive(id);
        try { await run(); } finally { pending.current = false; setActive(''); }
      }}>
      {icon}<span>{t(active === id ? 'processing' : label)}</span>
    </Button>;
  }

  let controls;
  switch (status) {
    case 'NEW':
      controls = <div className="modal-actions" id="review-actions">
        {action('btn-review-accept', 'btnAccept', <CheckIcon />, reviewAccept)}
        {action('btn-review-change', 'btnChange', <ClockIcon size={16} />, reviewOpenChange, 'change')}
        {action('btn-review-reject', 'btnReject', <CloseIcon size={16} />, reviewOpenReject, 'danger')}
      </div>;
      break;
    case 'ACCEPTED':
      controls = <div className="modal-actions" id="review-actions-accepted">
        {action('btn-review-ready', 'btnReady', <CheckIcon />, markReadyFromReview)}
        {action('btn-review-cancel-1', 'btnCancelOrder', <CloseIcon size={16} />, cancelOrderFromReview, 'danger')}
      </div>;
      break;
    case 'DONE':
      controls = <div className="modal-actions" id="review-actions-done">
        {action('btn-review-picked', dineIn ? 'reviewCompleteDineIn' : 'btnPickedUp', <CheckIcon />, completeOrderFromReview, 'blue')}
        {action('btn-review-cancel-2', 'btnCancelOrder', <CloseIcon size={16} />, cancelOrderFromReview, 'danger')}
      </div>;
      break;
    case 'WAITING_CUSTOMER_CHANGE':
    case 'WAITING_CUSTOMER_REJECT':
      controls = <div className="modal-actions" id="review-actions-waiting">
        {action('btn-review-accept-wait', 'btnAccept', <CheckIcon />, reviewAccept)}
        {action('btn-review-force-cancel', 'btnCancelOrder', <CloseIcon size={16} />, reviewForceCancel, 'danger')}
      </div>;
      break;
  }
  return <div className="modal-lifecycle-footer">
    {controls}
    {canStaffAddRound && (
      <Button
        id="btn-review-add-round"
        className="btn-staff-add-round"
        onClick={() => posWin.openStaffAddRoundForOrder?.(order)}
      >
        <PlusIcon size={16} /><span>{t('btnStaffAddRound')}</span>
      </Button>
    )}
    {(status === 'ACCEPTED' || (status === 'DONE' && dineIn)) && hasPendingAddOn && (
      <p className="takeaway-lifecycle-hint"><ClockIcon size={15} aria-hidden="true" /><span>{t('takeawayAddOnResolveBeforeReady')}</span></p>
    )}
  </div>;
}

function OrderDetail({ order, etaOrder, detail }: { order: HistoryOrderDto; etaOrder: HistoryOrderDto; detail: ReturnType<typeof readDetail> }) {
  const dineIn = isOrderDineIn(order);
  const pendingCancellation = usePendingCancellation(order.key);
  const table = getOrderTableNumber(order);
  const channelLabel = extractOrderChannelLabel(order);
  const takeawayPos = (window as Window & {
    TakeawayPOS?: { pending: (key: string) => unknown; reviewData?: (order: HistoryOrderDto) => TakeawayReviewData };
  }).TakeawayPOS;
  const addOnReview = takeawayPos?.reviewData?.(etaOrder);
  const hasPendingAddOn = Boolean(etaOrder.takeawayAddOnManaged && takeawayPos?.pending(order.key));
  const committedRounds = new Set(detail.items.snapshot?.rounds.map(r => r.roundNumber) ?? []);
  const printRowsByRound = new Map<number, AddOnRequest>();
  const suppressPrintRowIds = new Set<string>();
  for (const row of addOnReview?.rows ?? []) {
    if (row.state !== 'PENDING' && row.roundNumber && committedRounds.has(row.roundNumber)) {
      printRowsByRound.set(row.roundNumber, row);
      suppressPrintRowIds.add(row.id);
    }
  }
  const hasTopAddOnCards = Boolean(addOnReview && (
    addOnReview.needsPairing
    || addOnReview.rows.some(row => row.state === 'PENDING' || !suppressPrintRowIds.has(row.id))
  ));
  const hasMultipleRounds = Boolean(detail.items.snapshot && detail.items.snapshot.rounds.length > 1);
  const cardMode = hasTopAddOnCards || hasMultipleRounds || printRowsByRound.size > 0;
  const appended = (Number(order.round_count || order.roundCount) || 1) > 1 || Boolean(order.lastAppendedAt || order.last_appended_at);
  const customer = order.customer?.trim();
  const name = customer || t('defaultCustomer');
  const delivery = isDeliveryOrder(order);
  const dining = delivery ? t('badgeDelivery') : dineIn ? (table ? t('reviewTable', { table }) : t('dineIn')) : t('takeaway');
  const eta = timing(etaOrder);
  const statusLabel = statusLabels[order.status];

  return <div className="order-detail-page-container">
    <div className="order-detail-topbar">
      <div className="order-detail-topbar-left">
        <Button className="order-detail-circle-btn" onClick={() => dismissReviewModal()} aria-label={t('btnClose')} title={t('btnClose')}><CloseIcon size={20} /></Button>
        <div className="order-detail-header-text">
          <h1 className="order-detail-title" id="review-header-title">
            <span id="review-customer-header">{name}</span><span className="order-title-dot" aria-hidden="true">•</span>
            <span className="order-title-key" id="review-order-key-badge">{OrderCode.format(order.displayKey || order.key || '-')}</span>
          </h1>
        </div>
      </div>
      <div className="order-detail-topbar-right">
        <Button className="order-detail-circle-btn" id="btn-review-quick-print" title={t('btnPrint')} aria-label={t('btnPrint')}
          onClick={() => PrinterService.canPrintFullOrder() ? PrinterService.printFullOrder(order.key) : PrinterService.printManual(order.key, 'all')}><PrintIcon size={20} /></Button>
      </div>
    </div>
    <div className="order-detail-grid">
      <div className="order-detail-main-col">
        {!cardMode && <div className="order-detail-meta-bar"><span className="order-detail-items-count" id="review-items-count">{t('tileItemCount', { count: detail.itemCount })}</span></div>}
        <TakeawayAddOnReview key={order.key} order={etaOrder} review={addOnReview} suppressPrintRowIds={suppressPrintRowIds} />
        <OrderDetailItems orderKey={order.key} data={detail.items} showDelivery={delivery} cardMode={cardMode} printRowsByRound={printRowsByRound} />
        <div className="order-detail-totals-block">
          {detail.discount > 0 && <>
            <div className="order-detail-total-row subtotal-row" id="review-subtotal-row">
              <span className="total-label">{t('labelSubtotal')}</span><span className="total-val" id="review-subtotal">${detail.subtotal.toLocaleString()}</span>
            </div>
            <div className="order-detail-total-row discount-row" id="review-discount-row">
              <span className="total-label">{t('labelDiscount')}</span><span className="total-val" id="review-discount">-${detail.discount.toLocaleString()}</span>
            </div>
          </>}
          <div className="order-detail-total-row grand-total-row" id="review-grandtotal-row">
            <span className="total-label">{t('labelGrandtotal')}</span><span className="total-val" id="review-total">{formatOrderTotal(order)}</span>
          </div>
          <section id="review-payment" className="payment-panel" />
        </div>
      </div>
      <div className="order-detail-side-col">
        <div className="order-detail-status-header"><h2 className="order-detail-status-title" id="review-status-title">{statusLabel ? t(statusLabel) : order.status || '-'}</h2></div>
        <div className="order-detail-timing-card" id="review-timing-card">
          <div className="timing-card-box pickup-box">
            <div className="timing-card-label">{t(dineIn ? (appended ? 'dineInAppendedTimeLabel' : 'dineInTimeLabel') : delivery ? 'deliveryTimeLabel' : 'labelPickup')}</div>
            <div className="timing-card-val" id="review-pickup"><ClockIcon /><span>{dineIn ? formatDineInTimeDisplay(order) : formatPickupTimeDisplay(order.time, order.createdAt, order.content)}</span></div>
          </div>
          <div className="timing-card-divider" />
          <div className="timing-card-box eta-box">
            <div className="timing-card-label">{t(dineIn ? 'dineInElapsedHeader' : 'labelEta')}</div>
            <div className={`timing-card-val ${eta.className}`} id="review-eta" style={{ color: eta.color }}>{eta.text}</div>
          </div>
        </div>
        <div className="order-detail-customer-card">
          <div className="customer-card-header">
            <div className="customer-avatar-circle" id="review-customer-avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</div>
            <div className="customer-card-info">
              <span className="customer-card-name" id="review-customer">{customer || '-'}</span>
              <span className="customer-card-sub" id="review-customer-sub">{dining}{order.phone ? ` · ${order.phone}` : ''}</span>
              {channelLabel && (
                <span className="order-detail-channel-badge" id="review-channel-badge" title={channelLabel}>
                  <TagIcon size={12} />
                  <span>Tag: {channelLabel}</span>
                </span>
              )}
            </div>
          </div>
          <div id="review-cancellation-summary" className="cancel-review-summary" hidden={!pendingCancellation}>
            {pendingCancellation ? (
              <>
                <span>{t('cancelHold')}</span>
                <Button
                  type="button"
                  className="btn"
                  data-cancel-request={pendingCancellation.id}
                  onClick={() => openCancellationRequests(pendingCancellation.id)}
                >
                  {t('cancelOpen')}
                </Button>
              </>
            ) : null}
          </div>
          <DetailActions key={order.key} order={order} status={order.status} dineIn={dineIn} hasPendingAddOn={hasPendingAddOn} hasPendingCancellation={Boolean(pendingCancellation)} />
        </div>
        <div className="modal-print-toolbar">
          <div className="printer-reports" data-printer-reports="current" role="status" aria-live="polite" />
          <div className="print-toolbar-header"><PrintIcon size={14} /><span>{t('printToolsLabel')}</span></div>
          <div className="review-print-macro-bar" id="review-print-macro-bar">
            <Button className="btn btn-print-full" id="btn-review-print-full" data-print-action="full" onClick={() => PrinterService.printFullOrder(order.key)}>
              <PrintIcon /><span id="i18n-btn-print-full">{t('btnPrintFullOrder')}<span className="print-action-summary">{t('reviewPrintFullSummary', { n: detail.itemCount })}</span></span>
            </Button>
            <Button className="btn btn-print-bill" id="btn-review-print-bill" data-print-action="bill" onClick={() => PrinterService.printCashierOnly(order.key)}>
              <ReceiptIcon size={14} /><span>{t('btnPrintBillOnly')}</span>
            </Button>
            <Button className="btn btn-print-custom" id="btn-review-print-custom" data-print-action="stickers" onClick={() => openQuickStickerModal(order.key)}>
              <ModifyIcon size={14} /><span>{t('btnPrintCustomOption')}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  </div>;
}

interface OrderDetailSnapshot {
  order: HistoryOrderDto;
  etaOrder: HistoryOrderDto;
  detail: ReturnType<typeof readDetail>;
  revision: number;
}

let detailState: OrderDetailSnapshot | null = null;
let cachedDetailModel: ReturnType<typeof readDetail> | null = null;
let detailRevision = 0;
const detailListeners = new Set<() => void>();

function emitDetail(next: OrderDetailSnapshot | null): void {
  detailState = next;
  flushSyncSafe(() => {
    for (const listener of detailListeners) listener();
  });
}

function subscribeDetail(listener: () => void): () => void {
  detailListeners.add(listener);
  return () => {
    detailListeners.delete(listener);
  };
}

function getDetailSnapshot(): OrderDetailSnapshot | null {
  return detailState;
}

export function installPosOrderDetailApi(): void {
  if (typeof window === 'undefined') return;
  Object.assign(window, {
    PosOrderDetail: {
      render(order: HistoryOrderDto, etaOrder = order, refreshItems = true) {
        if (refreshItems || !cachedDetailModel) {
          cachedDetailModel = readDetail(order);
        }
        emitDetail({
          order,
          etaOrder,
          detail: cachedDetailModel,
          revision: ++detailRevision
        });
      },
      clear() {
        emitDetail(null);
      }
    }
  });
}

export function PosOrderDetailSlot() {
  const snapshot = useSyncExternalStore(subscribeDetail, getDetailSnapshot, getDetailSnapshot);
  if (!snapshot) return null;
  return <OrderDetail order={snapshot.order} etaOrder={snapshot.etaOrder} detail={snapshot.detail} />;
}
