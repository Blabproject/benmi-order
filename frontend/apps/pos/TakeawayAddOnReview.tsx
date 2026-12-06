import { useEffect, useRef, useState } from 'react';
import type { DetailRound, HistoryOrderDto } from '@shared/contracts/api';
import { Badge } from '@shared/ui/badge';
import { Button } from '@shared/ui/button';
import { ChevronDownIcon, ClockIcon, PlusIcon } from '@shared/ui/PosIcons';
import { OrderRoundPreview } from './OrderDetailItems';

type DeclineReason = 'PICKUP_TOO_SOON' | 'UNAVAILABLE';

interface AddOnRequest {
  id: string;
  state: 'PENDING' | 'ACCEPTED';
  orderStatus: string;
  round: DetailRound;
  roundTotal: number;
  printState?: 'QUEUED' | 'CLAIMED' | 'UNKNOWN';
}

declare function t(key: string): string;
declare const TakeawayPOS: {
  reviewData(order: HistoryOrderDto): { rows: AddOnRequest[]; needsPairing: boolean };
  decide(row: AddOnRequest, state: 'ACCEPTED' | 'DECLINED', reason?: DeclineReason): Promise<void>;
  print(row: AddOnRequest, reprint: boolean): Promise<void>;
  tryPair(): void;
};

const message = (key: string) => t('takeawayAddOn' + key);

function ReviewRequest({ row }: { row: AddOnRequest }) {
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
        <h3>{message('Title')}</h3>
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

  async function print() {
    if (reprint && !window.confirm(message('ReprintConfirm'))) return;
    setBusy(true);
    try {
      await TakeawayPOS.print(row, reprint);
    } finally {
      setBusy(false);
    }
  }

  return <article className="takeaway-pos-print" aria-busy={busy}>
    <strong>{message(reprint ? 'PrintUnknown' : claimed ? 'Printing' : 'PrintQueued')}</strong>
    {!claimed && <Button className="btn-lifecycle-secondary" disabled={busy} onClick={() => void print()}>
      {message(reprint ? 'Reprint' : 'Print')}
    </Button>}
  </article>;
}

export function TakeawayAddOnReview({ order }: { order: HistoryOrderDto }) {
  const review = typeof TakeawayPOS !== 'undefined' ? TakeawayPOS.reviewData(order) : undefined;
  if (!review || (!review.needsPairing && !review.rows.length)) return null;
  return <section id="review-takeaway-add-ons" aria-label={message('Title')}>
    {review.needsPairing
      ? <Button className="btn-lifecycle-secondary" onClick={TakeawayPOS.tryPair}>{message('Pair')}</Button>
      : review.rows.map(row => row.state === 'PENDING'
        ? <ReviewRequest key={row.id} row={row} />
        : <PrintRequest key={row.id} row={row} />)}
  </section>;
}
