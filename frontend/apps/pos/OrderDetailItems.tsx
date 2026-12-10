import { memo, useState, type ReactNode } from 'react';
import type { DetailChoice, DetailGroup, DetailLine, DetailRound, HistoryOrderDto, OrderDetailSnapshot } from '@shared/contracts/api';
import { LegacyOrderItems, prepareLegacyOrderItems } from './LegacyOrderItems';
import { OrderDeliveryDetails } from './OrderDeliveryDetails';
import { StickerPrintButton } from './StickerPrintButton';
import { AddOnPrintHeader, type AddOnRequest } from './TakeawayAddOnPrintHeader';

declare function t(key: string, params?: Record<string, number>): string;
declare const OrderDetailView: {
  isSnapshot(value: unknown): value is OrderDetailSnapshot;
  choiceText(choice: DetailChoice): string;
  extra(choice: DetailChoice): number;
  choices(groups: DetailGroup[]): { label: string; value: string }[];
};
declare const PrinterService: {
  printSingleItemSticker(key: string, index: number): void;
  printItemRangeStickers(key: string, index: number, quantity: number, name: string): void;
};

function Note({ text, label }: { text: string; label: string }) {
  return text?.trim() ? <div className="detail-group-row detail-note-row">
    <span className="detail-group-label">{t(label)}</span><div className="detail-note-text">{text}</div>
  </div> : null;
}

function Group({ group }: { group: DetailGroup }) {
  if (!group.items?.length) return null;
  return <div className="detail-group-row">
    <span className="detail-group-label">{group.groupName || t('detailOptionGroup')}</span>
    <div className="detail-group-choices">
      {group.items.map((choice, index) => {
        const extra = OrderDetailView.extra(choice);
        return <span className="mod-chip detail-choice-chip" key={`${choice.optionId}-${index}`}>
          <span>{OrderDetailView.choiceText({ ...choice, quantity: 1 })}</span>
          {choice.quantity > 1 && <span className="detail-choice-qty">×{choice.quantity}</span>}
          {extra !== 0 && <span className="detail-choice-extra">+${extra}</span>}
        </span>;
      })}
    </div>
  </div>;
}

function OrderLine({ line, orderKey, index, stickerIndex }: { line: DetailLine; orderKey?: string; index: number; stickerIndex: number }) {
  const quantity = Math.max(1, line.quantity || 1);
  const label = quantity > 1 ? t('btnPrintAllPortionsShort', { n: quantity }) : t('btnPrintStickerShort');
  const hasPortionDetails = line.portions.some(portion => portion.note?.trim() || portion.groups.some(group => group.items?.length));

  return <div className="review-item-row" id={orderKey ? `review-item-${orderKey}-${index}` : undefined}>
    <div className="review-item-header">
      <div className="review-item-name">
        <span className="review-item-qty-badge">{quantity}×</span><span className="review-item-name-text">{line.name}</span>
      </div>
      <div className="review-item-meta-right">
        <span className="review-item-price">${line.subtotal}</span>
        {orderKey && <StickerPrintButton
          className="review-item-print-btn"
          label={label}
          withActionTitle
          onClick={() => quantity > 1
            ? PrinterService.printItemRangeStickers(orderKey, stickerIndex, quantity, line.name)
            : PrinterService.printSingleItemSticker(orderKey, stickerIndex)}
        />}
      </div>
    </div>
    {hasPortionDetails && line.portions.map(portion => {
      const groups = portion.groups.filter(group => group.items?.length);
      const hasNote = Boolean(portion.note?.trim());
      if (quantity === 1 && !groups.length && !hasNote) return null;
      return <section className="review-item-portion-row detail-portion-block" key={portion.portionIndex}>
        {quantity > 1 && <div className="detail-portion-heading"><span className="portion-badge">{t('detailPortion', { n: portion.portionIndex + 1 })}</span></div>}
        <div className="detail-portion-content">
          {groups.map((group, position) => <Group group={group} key={`${group.groupId}-${position}`} />)}
          <Note text={portion.note} label="detailPortionNote" />
          {!groups.length && !hasNote && <span className="portion-default-chip">—</span>}
        </div>
      </section>;
    })}
    <Note text={line.note} label="detailItemNote" />
  </div>;
}

function RoundCard({
  round,
  lines,
  orderKey,
  showHeader,
  cardMode,
  afterOrderNote,
  printRow,
}: {
  round: DetailRound;
  lines: { line: DetailLine; index: number; stickerIndex: number }[];
  orderKey?: string;
  showHeader: boolean;
  cardMode: boolean;
  afterOrderNote?: ReactNode;
  printRow?: AddOnRequest;
}) {
  const [printBusy, setPrintBusy] = useState(false);
  const choices = OrderDetailView.choices(round.groups);
  const { legacyContent, note } = round;
  const itemCount = lines.reduce((sum, entry) => sum + Math.max(1, entry.line.quantity || 1), 0);
  const title = round.roundNumber === 1 ? t('detailOriginalRound') : t('detailRound', { n: round.roundNumber });
  const hasRoundTotal = typeof round.total === 'number' && Number.isFinite(round.total);
  const sectionClass = `round-section-block${cardMode ? ' round-card' : ''}${printRow ? ' takeaway-pos-print' : ''}`;

  return <section className={sectionClass} aria-busy={printRow ? printBusy : undefined}>
    {printRow ? (
      <AddOnPrintHeader
        row={printRow}
        itemCount={cardMode ? itemCount : undefined}
        roundTotal={cardMode && hasRoundTotal ? Number(round.total) : undefined}
        inline
        onBusyChange={setPrintBusy}
      />
    ) : showHeader && (
      <div className="round-section-header">
        <div className="round-card-title-wrap">
          <span className="round-card-title">{title}</span>
          {cardMode && <span className="round-card-count">{t('tileItemCount', { count: itemCount })}</span>}
        </div>
        {cardMode && hasRoundTotal && <strong className="round-card-total">${Number(round.total).toLocaleString()}</strong>}
      </div>
    )}
    <div className={cardMode ? 'round-card-body' : undefined}>
      {legacyContent === undefined && (choices.length > 0 || note?.trim()) && <div className="flavor-custom-card">
        <div className="flavor-chips-grid">
          {choices.map((choice, index) => <span className="flavor-chip" key={index}>
            <span className="flavor-label">{choice.label}:</span><strong className="flavor-val">{choice.value}</strong>
          </span>)}
        </div>
        <Note text={note} label="detailRoundNote" />
      </div>}
      {afterOrderNote}
      {legacyContent !== undefined ? <>
        <div>{t('detailLegacy')}</div>
        <div className="review-content-raw" style={{ whiteSpace: 'pre-wrap' }}>{legacyContent}</div>
      </> : lines.map(entry => <OrderLine key={entry.index} orderKey={orderKey} {...entry} />)}
    </div>
  </section>;
}

function OrderRounds({ orderKey, rounds: detailRounds, afterOrderNote, cardMode = false, printRowsByRound }: {
  orderKey?: string;
  rounds: DetailRound[];
  afterOrderNote?: ReactNode;
  cardMode?: boolean;
  printRowsByRound?: Map<number, AddOnRequest>;
}) {
  let index = 0;
  let stickerIndex = 0;
  const rounds = detailRounds.map(round => ({
    round,
    lines: round.items.map(line => {
      const entry = { line, index: index++, stickerIndex };
      stickerIndex += Math.max(1, line.quantity || 1);
      return entry;
    }),
  }));
  if (rounds.length === 0) return afterOrderNote;
  const showHeader = cardMode || rounds.length > 1;
  return <>{rounds.reverse().map(({ round, lines }, position) => (
    <RoundCard
      key={round.roundNumber}
      round={round}
      lines={lines}
      orderKey={orderKey}
      showHeader={showHeader}
      cardMode={cardMode}
      afterOrderNote={position === 0 ? afterOrderNote : undefined}
      printRow={printRowsByRound?.get(round.roundNumber)}
    />
  ))}</>;
}

export function OrderRoundPreview({ round }: { round: DetailRound }) {
  return <div className="takeaway-pos-items"><OrderRounds rounds={[round]} /></div>;
}

export function prepareOrderItems(order: HistoryOrderDto) {
  if (OrderDetailView.isSnapshot(order.detailSnapshot)) return { snapshot: order.detailSnapshot };
  return { legacy: prepareLegacyOrderItems(order) };
}

export const OrderDetailItems = memo(function OrderDetailItems({ orderKey, data, showDelivery, cardMode = false, printRowsByRound }: {
  orderKey: string;
  data: ReturnType<typeof prepareOrderItems>;
  showDelivery: boolean;
  cardMode?: boolean;
  printRowsByRound?: Map<number, AddOnRequest>;
}) {
  const afterOrderNote = showDelivery && <OrderDeliveryDetails key={orderKey} orderKey={orderKey} />;
  return <div className={`detail-content${cardMode ? ' detail-content--cards' : ''}`} id="review-content">
    {data.snapshot ? <OrderRounds orderKey={orderKey} rounds={data.snapshot.rounds} afterOrderNote={afterOrderNote} cardMode={cardMode} printRowsByRound={printRowsByRound} />
      : <LegacyOrderItems data={data.legacy} afterOrderNote={afterOrderNote} />}
  </div>;
});
