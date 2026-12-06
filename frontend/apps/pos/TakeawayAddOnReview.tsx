import { useEffect, useRef, useState } from 'react';
import type { DetailRound, HistoryOrderDto } from '@shared/contracts/api';
import { Badge } from '@shared/ui/badge';
import { Button } from '@shared/ui/button';
import { ChevronDownIcon, ClockIcon, PlusIcon } from '@shared/ui/PosIcons';
import { OrderRoundPreview } from './OrderDetailItems';

type DeclineReason = 'PICKUP_TOO_SOON' | 'UNAVAILABLE';

interface AddOnRequest {
  id: string;
  orderId?: string;
  revision?: number;
  state: 'PENDING' | 'ACCEPTED';
  orderStatus: string;
  roundNumber?: number | null;
  round: DetailRound;
  roundTotal: number;
  printState?: 'QUEUED' | 'CLAIMED' | 'UNKNOWN';
}

declare function t(key: string, params?: Record<string, string | number>): string;
declare const TakeawayPOS: {
  reviewData(order: HistoryOrderDto): { rows: AddOnRequest[]; needsPairing: boolean };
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
  const canAccept = row.orderStatus === 'ACCEPTED';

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
  const reprint = row.printState === 'UNKNOWN';
  const claimed = row.printState === 'CLAIMED';
  const title = row.roundNumber ? message('PrintRoundTitle', { n: row.roundNumber }) : message('Title');

  async function print() {
    if (reprint) {
      const confirmed = TakeawayPOS.confirmReprint
        ? await TakeawayPOS.confirmReprint()
        : window.confirm(message('ReprintConfirm'));
      if (!confirmed) return;
    }
    setBusy(true);
    try {
      await TakeawayPOS.print(row, reprint);
    } finally {
      setBusy(false);
    }
  }

  return <article className="takeaway-pos-print" aria-busy={busy}>
    <div className="takeaway-pos-print-header">
      <div className="takeaway-pos-print-meta">
        <h3>{title}</h3>
        <Badge variant={reprint ? 'destructive' : 'amber'} className="takeaway-pos-status">
          {message(reprint ? 'PrintUnknown' : claimed ? 'Printing' : 'PrintQueued')}
        </Badge>
      </div>
      {!claimed && <Button className="btn-lifecycle-secondary" disabled={busy} onClick={() => void print()}>
        {message(reprint ? 'Reprint' : 'Print')}
      </Button>}
    </div>
    {row.round && <OrderRoundPreview round={row.round} />}
    <div className="takeaway-pos-subtotal">
      <span>{message('Total')}</span><strong>${row.roundTotal.toLocaleString()}</strong>
    </div>
  </article>;
}

export interface TakeawayReviewData {
  rows: AddOnRequest[];
  needsPairing: boolean;
}

export function TakeawayAddOnReview({ order, review: providedReview }: { order: HistoryOrderDto; review?: TakeawayReviewData }) {
  const [batchBusy, setBatchBusy] = useState(false);
  const review = providedReview ?? (typeof TakeawayPOS !== 'undefined' ? TakeawayPOS.reviewData(order) : undefined);
  if (!review || (!review.needsPairing && !review.rows.length)) return null;
  const pendingRows = review.rows.filter(row => row.state === 'PENDING');
  const printRows = review.rows.filter(row => row.state !== 'PENDING');
  const canAcceptAll = pendingRows.length >= 2 && order.status === 'ACCEPTED' && typeof TakeawayPOS.decideAll === 'function';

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
