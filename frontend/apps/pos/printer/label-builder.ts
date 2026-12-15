import { formatOrderCode, formatShortDateTime, type OrderCodeFormatter } from './formatting';
import { wrapPrintText } from './receipt-builder';
import type { CanvasLike, PrinterOrderContext, PrinterOrderItem } from './types';

export interface LabelCanvasDeps {
  createCanvas: () => CanvasLike;
  getBrandName: () => string;
  parseOrderItems: (order: PrinterOrderContext, expand?: boolean) => PrinterOrderItem[];
  orderCode?: OrderCodeFormatter | null;
}

// Fixed paper: grow typography to the requested target, then fit all text.
export function drawStickerLayout(
  header: string,
  body: string,
  footer: string,
  widthMm: number,
  heightMm: number,
  dpi: number,
  sizes: [number, number, number],
  createCanvas: () => CanvasLike
): string {
  const scale = dpi === 300 ? 300 / 203 : 1;
  const width = Math.round(widthMm * (dpi === 300 ? 11.811 : 8));
  const height = Math.round(heightMm * (dpi === 300 ? 11.811 : 8));
  const padding = Math.round(10 * scale);
  const canvas = createCanvas();
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  const available = width - padding * 2;
  const topHeight = Math.round((height - padding * 2) * 0.22);
  const bottomHeight = Math.round((height - padding * 2) * 0.18);
  const gap = Math.round(6 * scale);

  const draw = (
    text: string,
    top: number,
    boxHeight: number,
    target: number,
    weight = 'normal'
  ) => {
    let size = Math.round(target * scale);
    let lines: string[];
    do {
      ctx.font = `${weight} ${size}px sans-serif`;
      lines = wrapPrintText(ctx, text, available);
      if (lines.length * Math.ceil(size * 1.15) <= boxHeight) break;
      size--;
    } while (size > 1);
    const lineHeight = Math.ceil(size * 1.15);
    lines.forEach((line, i) => ctx.fillText(line, padding, top + i * lineHeight));
  };

  draw(header, padding, topHeight, sizes[0], 'normal');
  draw(
    body,
    padding + topHeight + gap,
    height - padding * 2 - topHeight - bottomHeight - gap * 2,
    sizes[1],
    'normal'
  );
  draw(footer, height - padding - bottomHeight, bottomHeight, sizes[2], 'normal');

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

export function drawOrderLabelToCanvas(
  order: PrinterOrderContext,
  isKitchen: boolean,
  widthMm = 100,
  heightMm = 150,
  dpi = 203,
  deps: LabelCanvasDeps
): string {
  const dining =
    order.diningOption === 'dine_in'
      ? `桌:${order.tableNumber || '-'}`
      : order.diningOption === 'delivery'
        ? '外送'
        : '外帶';
  const body = deps
    .parseOrderItems(order, false)
    .map((item) => [`${item.quantity} x ${item.name}`, item.options, item.note].filter(Boolean).join('\n'))
    .join('\n');
  const dateTime = formatShortDateTime(order.time, order.createdAt);
  const header = [
    deps.getBrandName(),
    formatOrderCode(order.displayKey || order.key, deps.orderCode),
    dining,
    order.takeawayAddOnRound ? `加點 ${order.takeawayAddOnRound}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return drawStickerLayout(
    header,
    [body, order.note].filter(Boolean).join('\n'),
    isKitchen ? dateTime : `應收總計：$${order.total ?? 0}`,
    widthMm,
    heightMm,
    dpi,
    [60, 36, 52],
    deps.createCanvas
  );
}

export function drawItemStickerToCanvas(
  item: PrinterOrderItem,
  orderContext: PrinterOrderContext,
  itemIdx: number,
  totalItems: number,
  widthMm = 40,
  heightMm = 30,
  dpi = 203,
  deps: Pick<LabelCanvasDeps, 'createCanvas' | 'orderCode'>
): string {
  const compact = widthMm <= 42;
  const dining =
    orderContext.diningOption === 'dine_in'
      ? `桌:${orderContext.tableNumber || '-'}`
      : orderContext.diningOption === 'delivery'
        ? '外送'
        : '外帶';
  const round = orderContext.takeawayAddOnRound ? ` 加點 ${orderContext.takeawayAddOnRound}` : '';
  const header = `${formatOrderCode(orderContext.displayKey || orderContext.key, deps.orderCode)} ${dining}${round} [${itemIdx}/${totalItems}]`;
  const body = [`${item.name} x${item.quantity}`, item.options, item.note].filter(Boolean).join('\n');
  const dateTime = formatShortDateTime(orderContext.time, orderContext.createdAt);

  return drawStickerLayout(
    header,
    body,
    dateTime,
    widthMm,
    heightMm,
    dpi,
    compact ? [28, 36, 22] : [34, 45, 26],
    deps.createCanvas
  );
}

export function drawQuickNoteStickerToCanvas(
  text: string,
  orderContext: Partial<PrinterOrderContext> | null = null,
  widthMm = 40,
  heightMm = 30,
  dpi = 203,
  deps: Pick<LabelCanvasDeps, 'createCanvas' | 'getBrandName' | 'orderCode'>
): string {
  const compact = widthMm <= 42;
  const context = orderContext || {};
  const dateTime = formatShortDateTime(context.time, context.createdAt);
  const header = context.key
    ? formatOrderCode(context.displayKey || context.key, deps.orderCode)
    : '備註';
  const footer = `${deps.getBrandName() || ''} ${dateTime}`;

  return drawStickerLayout(
    header,
    String(text || '').trim(),
    footer,
    widthMm,
    heightMm,
    dpi,
    compact ? [26, 72, 22] : [32, 90, 26],
    deps.createCanvas
  );
}
