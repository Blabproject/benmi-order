import { useEffect, useRef, useState } from 'react';
import type { HistoryOrderDto } from '@shared/contracts/api';
import { Badge } from '@shared/ui/badge';
import { Button } from '@shared/ui/button';
import { ChevronDownIcon, ClockIcon, PlusIcon } from '@shared/ui/PosIcons';
import { OrderRoundPreview } from './OrderDetailItems';
import {
  AddOnPrintHeader,
  type AddOnRequest,
  type DeclineReason,
  type TakeawayReviewData,
} from './TakeawayAddOnPrintHeader';

export type { AddOnRequest, TakeawayReviewData };

declare function t(key: string, params?: Record<string, string | number>): string;
declare const TakeawayPOS: {
  reviewData(order: HistoryOrderDto): TakeawayReviewData;
  decide(row: AddOnRequest, state: 'ACCEPTED' | 'DECLINED', reason?: DeclineReason): Promise<void>;
  decideAll?(order: HistoryOrderDto, rows: AddOnRequest[]): Promise<void>;
  print(row: AddOnRequest, reprint: boolean): Promise<void>;
  tryPair(): void;
  confirmReprint?: () => Promise<boolean>;
};

const message = (key: string, params?: Record<string, string | number>) => t('takeawayAddOn' + key, params);

function ReviewRequest({ row, pendingIndex }: { row: AddOnRequest; pendingIndex?: number }) {
  const [choosingReason, setChoosingReason] = useState(false);
  const [reason, setReason] = useState<DeclineReason | ''>('');
  const [busy, setBusy] = useState(false);
  const declineButton = useRef<HTMLButtonElement>(null);
  const reasonInput = useRef<HTMLSelectElement>(null);
  const canAccept = row.orderStatus === 'ACCEPTED' || (row.orderStatus === 'DONE' && row.diningOption === 'dine_in');

  async function decide(state: 'ACCEPTED' | 'DECLINED', selectedReason?: DeclineReason) {
    setBusy(true);
    try {
      await TakeawayPOS.decide(row, state, selectedReason);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (choosingReason) reasonInput.current?.focus();
  }, [choosingReason]);

  function toggleDecline() {
    if (choosingReason) {
      setReason('');
      declineButton.current?.focus();
    }
    setChoosingReason(!choosingReason);
  }

  return <article className="takeaway-pos-request" aria-busy={busy}>
    <div className="takeaway-pos-heading">
      <div className="takeaway-pos-title">
        <span className="takeaway-pos-icon"><PlusIcon size={18} aria-hidden="true" /></span>
        <h3>{pendingIndex ? message('PendingRoundIndex', { n: pendingIndex }) : message('Title')}</h3>
      </div>
      <Badge variant="amber" className="takeaway-pos-status">{message('Pending')}</Badge>
    </div>
    <OrderRoundPreview round={row.round} />
    <div className="takeaway-pos-subtotal">
      <span>{message('Total')}</span><strong>${row.roundTotal.toLocaleString()}</strong>
    </div>
    {!canAccept && <p className="takeaway-pos-hint"><ClockIcon size={16} aria-hidden="true" />{message('AcceptBaseFirst')}</p>}
    <div className="takeaway-pos-actions">
      <Button className="btn-lifecycle-primary" disabled={!canAccept || busy || choosingReason} onClick={() => void decide('ACCEPTED')}>
        {message('Accept')}
      </Button>
      <Button className="btn-lifecycle-secondary" ref={declineButton} disabled={busy} aria-expanded={choosingReason}
        aria-controls={choosingReason ? `takeaway-decline-${row.id}` : undefined}
        onClick={toggleDecline}>
        {message('Decline')}
      </Button>
    </div>
    {choosingReason && <form className="takeaway-pos-decline" id={`takeaway-decline-${row.id}`} onSubmit={event => {
      event.preventDefault();
      if (reason && !busy) void decide('DECLINED', reason);
    }}>
      <label htmlFor={`takeaway-reason-${row.id}`}>{message('Reason')}</label>
      <div className="takeaway-pos-reason">
        <select ref={reasonInput} id={`takeaway-reason-${row.id}`} required value={reason} disabled={busy}
          onChange={event => setReason(event.currentTarget.value as DeclineReason | '')}>
          <option value="" disabled>{message('Reason')}</option>
          <option value="PICKUP_TOO_SOON">{message('PickupTooSoon')}</option>
          <option value="UNAVAILABLE">{message('Unavailable')}</option>
        </select>
        <ChevronDownIcon aria-hidden="true" />
      </div>
      <Button type="submit" className="btn-lifecycle-danger" disabled={!reason || busy}>{message('DeclineConfirm')}</Button>
    </form>}
  </article>;
}

function PrintRequest({ row }: { row: AddOnRequest }) {
  const [busy, setBusy] = useState(false);

  return <article className="takeaway-pos-print" aria-busy={busy}>
    <AddOnPrintHeader row={row} onBusyChange={setBusy} />
    {row.round && <OrderRoundPreview round={row.round} />}
    <div className="takeaway-pos-subtotal">
      <span>{message('Total')}</span><strong>${row.roundTotal.toLocaleString()}</strong>
    </div>
  </article>;
}

export function TakeawayAddOnReview({
  order,
  review: providedReview,
  suppressPrintRowIds,
}: {
  order: HistoryOrderDto;
  review?: TakeawayReviewData;
  suppressPrintRowIds?: Set<string>;
}) {
  const [batchBusy, setBatchBusy] = useState(false);
  const review = providedReview ?? (typeof TakeawayPOS !== 'undefined' ? TakeawayPOS.reviewData(order) : undefined);
  if (!review) return null;
  const visibleRows = suppressPrintRowIds?.size
    ? review.rows.filter(row => row.state === 'PENDING' || !suppressPrintRowIds.has(row.id))
    : review.rows;
  if (!review.needsPairing && !visibleRows.length) return null;
  const pendingRows = visibleRows.filter(row => row.state === 'PENDING');
  const printRows = visibleRows.filter(row => row.state !== 'PENDING');
  const canAcceptOrder = order.status === 'ACCEPTED'
    || (order.status === 'DONE' && (order.diningOption === 'dine_in' || (order as { dining_option?: string }).dining_option === 'dine_in'));
  const canAcceptAll = pendingRows.length >= 2 && canAcceptOrder && typeof TakeawayPOS.decideAll === 'function';

  async function acceptAll() {
    if (!TakeawayPOS.decideAll) return;
    setBatchBusy(true);
    try {
      await TakeawayPOS.decideAll(order, pendingRows);
    } finally {
      setBatchBusy(false);
    }
  }

  return <section id="review-takeaway-add-ons" aria-label={message('Title')}>
    {review.needsPairing
      ? <div className="takeaway-pos-pair-notice">
        <p>{message('PairHint')}</p>
        <Button className="btn-lifecycle-secondary" onClick={TakeawayPOS.tryPair}>{message('Pair')}</Button>
      </div>
      : <>
        {pendingRows.length >= 2 && <div className="takeaway-pos-batch">
          <span className="takeaway-pos-batch-count">{message('PendingCount', { n: pendingRows.length })}</span>
          <Button className="btn-lifecycle-primary" disabled={!canAcceptAll || batchBusy} onClick={() => void acceptAll()}>
            {message('AcceptAll')}
          </Button>
        </div>}
        {pendingRows.map((row, index) => (
          <ReviewRequest key={row.id} row={row} pendingIndex={pendingRows.length > 1 ? index + 1 : undefined} />
        ))}
        {printRows.map(row => <PrintRequest key={row.id} row={row} />)}
      </>}
  </section>;
}
