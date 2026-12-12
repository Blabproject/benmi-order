import { useState } from 'react';
import type { DetailRound, HistoryOrderDto } from '@shared/contracts/api';
import { Badge } from '@shared/ui/badge';
import { Button } from '@shared/ui/button';

export type DeclineReason = 'PICKUP_TOO_SOON' | 'UNAVAILABLE';

export interface AddOnRequest {
  id: string;
  orderId?: string;
  revision?: number;
  state: 'PENDING' | 'ACCEPTED';
  orderStatus: string;
  diningOption?: string;
  roundNumber?: number | null;
  round: DetailRound;
  roundTotal: number;
  printState?: 'QUEUED' | 'CLAIMED' | 'UNKNOWN';
}

export interface TakeawayReviewData {
  rows: AddOnRequest[];
  needsPairing: boolean;
}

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

export function AddOnPrintHeader({
  row,
  itemCount,
  roundTotal,
  inline = false,
  onBusyChange,
}: {
  row: AddOnRequest;
  itemCount?: number;
  roundTotal?: number;
  inline?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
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
    onBusyChange?.(true);
    try {
      await TakeawayPOS.print(row, reprint);
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return <div className={inline ? 'round-section-header takeaway-pos-print-header' : 'takeaway-pos-print-header'}>
    <div className="takeaway-pos-print-meta">
      <h3>{title}</h3>
      {typeof itemCount === 'number' && <span className="round-card-count">{t('tileItemCount', { count: itemCount })}</span>}
      <Badge variant={reprint ? 'destructive' : 'amber'} className="takeaway-pos-status">
        {message(reprint ? 'PrintUnknown' : claimed ? 'Printing' : 'PrintQueued')}
      </Badge>
    </div>
    <div className="takeaway-pos-print-actions">
      {typeof roundTotal === 'number' && Number.isFinite(roundTotal) && (
        <strong className="round-card-total">${Number(roundTotal).toLocaleString()}</strong>
      )}
      {!claimed && <Button className="btn-lifecycle-secondary" disabled={busy} onClick={() => void print()}>
        {message(reprint ? 'Reprint' : 'Print')}
      </Button>}
    </div>
  </div>;
}
