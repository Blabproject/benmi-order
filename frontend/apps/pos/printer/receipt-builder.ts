import { formatOrderCode, type OrderCodeFormatter } from './formatting';
import type {
  CanvasLike,
  PrinterGlobalCustomization,
  PrinterOrderContext,
  PrinterOrderItem,
} from './types';

export interface ReceiptCanvasDeps {
  createCanvas: () => CanvasLike;
  getBrandName: (order: PrinterOrderContext) => string;
  getGlobalCustomizations: (order: PrinterOrderContext) => PrinterGlobalCustomization[];
  parseOrderItems: (order: PrinterOrderContext, expand?: boolean) => PrinterOrderItem[];
  translate?: (key: string, params?: Record<string, string | number>) => string | undefined;
  orderCode?: OrderCodeFormatter | null;
}

interface TextOperation {
  line?: false;
  stamp?: false;
  text: string;
  x: number;
  y: number;
  font: string;
  align: CanvasTextAlign;
}

interface LineOperation {
  line: true;
  stamp?: false;
  y: number;
}

interface StampOperation {
  line?: false;
  stamp: true;
  style: 'square' | 'circle';
  x: number;
  y: number;
  paperWidth: number;
}

type PaintOperation = TextOperation | LineOperation | StampOperation;

// Measure first, then paint at the required height so large fonts never clip.
export function wrapPrintText(
  ctx: Pick<CanvasRenderingContext2D, 'font' | 'measureText'>,
  text: unknown,
  maxWidth: number
): string[] {
  const result: string[] = [];
  for (const paragraph of String(text ?? '').split('\n')) {
    let line = '';
    for (const char of paragraph) {
      const candidate = line + char;
      const width =
        typeof ctx.measureText === 'function'
          ? ctx.measureText(candidate).width
          : candidate.length * (parseFloat(ctx.font.match(/[\d.]+px/)?.[0] ?? '') || 24);
      if (line && width > maxWidth) {
        // Keep Latin words together when a previous space can wrap the row.
        const split = candidate.lastIndexOf(' ');
        if (split > 0 && /^[\x20-\x7e]+$/.test(candidate)) {
          result.push(candidate.slice(0, split + 1));
          line = candidate.slice(split + 1);
        } else {
          result.push(line);
          line = char;
        }
      } else {
        line = candidate;
      }
    }
    result.push(line);
  }
  return result;
}

export function drawRoundRectPath(
  ctx: Partial<CanvasRenderingContext2D>,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  if (typeof ctx.beginPath !== 'function') return;
  ctx.beginPath();
  if (typeof ctx.arcTo === 'function' && typeof ctx.moveTo === 'function') {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
  } else if (typeof ctx.rect === 'function') {
    ctx.rect(x, y, w, h);
  }
  if (typeof ctx.closePath === 'function') ctx.closePath();
}

export function drawDashedLine(
  ctx: Pick<
    CanvasRenderingContext2D,
    'save' | 'restore' | 'lineWidth' | 'setLineDash' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke'
  >,
  x1: number,
  x2: number,
  y: number
): void {
  ctx.save();
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

export function drawPaidStamp(
  ctx: Partial<CanvasRenderingContext2D>,
  cx: number,
  cy: number,
  paperWidth = 80,
  style: 'square' | 'circle' = 'square'
): void {
  if (typeof ctx.save === 'function') ctx.save();
  if (typeof ctx.translate === 'function') ctx.translate(cx, cy);
  if (typeof ctx.rotate === 'function') ctx.rotate((-5 * Math.PI) / 180);

  const is58 = Number(paperWidth) === 58;
  const scale = is58 ? 0.75 : 1.0;

  if (style === 'circle') {
    const r = Math.round(62 * scale);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.round(4 * scale);
    if (typeof ctx.beginPath === 'function') ctx.beginPath();
    if (typeof ctx.arc === 'function') ctx.arc(0, 0, r, 0, Math.PI * 2);
    if (typeof ctx.stroke === 'function') ctx.stroke();

    ctx.lineWidth = Math.max(1, Math.round(1.5 * scale));
    const inset = Math.round(6 * scale);
    if (typeof ctx.beginPath === 'function') ctx.beginPath();
    if (typeof ctx.arc === 'function') ctx.arc(0, 0, r - inset, 0, Math.PI * 2);
    if (typeof ctx.stroke === 'function') ctx.stroke();

    ctx.fillStyle = '#000000';
    ctx.font = `900 ${Math.round(30 * scale)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (typeof ctx.fillText === 'function') ctx.fillText('已 付 款', 0, Math.round(-6 * scale));

    ctx.font = `bold ${Math.round(14 * scale)}px sans-serif`;
    if (typeof ctx.fillText === 'function') ctx.fillText('★ PAID ★', 0, Math.round(22 * scale));
  } else {
    // Default: Compact Square / Rectangular double border stamp (方印)
    const w = Math.round(140 * scale);
    const h = Math.round(42 * scale);

    // Outer border
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.round(3 * scale);
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    } else if (typeof ctx.stroke === 'function') {
      drawRoundRectPath(ctx, -w / 2, -h / 2, w, h, 0);
      ctx.stroke();
    }

    // Inner border
    ctx.lineWidth = Math.max(1, Math.round(1.2 * scale));
    const inset = Math.round(3.5 * scale);
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeRect(-w / 2 + inset, -h / 2 + inset, w - inset * 2, h - inset * 2);
    } else if (typeof ctx.stroke === 'function') {
      drawRoundRectPath(ctx, -w / 2 + inset, -h / 2 + inset, w - inset * 2, h - inset * 2, 0);
      ctx.stroke();
    }

    // Text "已 付 款"
    ctx.fillStyle = '#000000';
    ctx.font = `900 ${Math.round(23 * scale)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (typeof ctx.fillText === 'function') ctx.fillText('已 付 款', 0, 1);
  }

  if (typeof ctx.restore === 'function') ctx.restore();
}

export function drawReceiptToCanvas(
  order: PrinterOrderContext,
  isKitchen: boolean,
  paperWidth = 80,
  deps: ReceiptCanvasDeps
): string {
  const isNarrow = Number(paperWidth) === 58;
  const width = isNarrow ? 384 : 576;
  // Keep only a small top/bottom quiet zone. The cutter feed is handled
  // after the raster payload, so a large canvas padding here wastes paper
  // at the beginning of every receipt.
  const padding = 1;
  const available = width - padding * 2;
  const canvas = deps.createCanvas();
  canvas.width = width;
  const ctx = canvas.getContext('2d')!;
  const operations: PaintOperation[] = [];
  let y = padding;

  const row = (
    left: string,
    size: number,
    right = '',
    weight = 'normal',
    centered = false,
    rightSize: number | null = null,
    rightWeight: string | null = null
  ) => {
    const font = `${weight} ${size}px sans-serif`;
    const rWeight = rightWeight || weight;
    const rSize = rightSize || size;
    const rFont = `${rWeight} ${rSize}px sans-serif`;
    ctx.font = rFont;
    const gap = 16;
    const maxRightWidth = available * 0.52;
    const rightWidth = right
      ? Math.min(
          maxRightWidth,
          typeof ctx.measureText === 'function' ? ctx.measureText(String(right)).width : maxRightWidth
        )
      : 0;
    ctx.font = font;
    const leftLines = wrapPrintText(ctx, left, available - (right ? rightWidth + gap : 0));
    ctx.font = rFont;
    const rightLines = right ? wrapPrintText(ctx, right, rightWidth) : [];
    const lineHeight = Math.ceil(Math.max(size, rSize) * 1.25);
    leftLines.forEach((text, i) =>
      operations.push({
        text,
        x: centered ? width / 2 : padding,
        y: y + i * lineHeight,
        font,
        align: centered ? 'center' : 'left',
      })
    );
    rightLines.forEach((text, i) =>
      operations.push({
        text,
        x: width - padding,
        y: y + i * lineHeight,
        font: rFont,
        align: 'right',
      })
    );
    y += Math.max(leftLines.length, rightLines.length) * lineHeight + 6;
  };

  const divider = () => {
    y += 8;
    operations.push({ line: true, y });
    y += 16;
  };

  const brand = deps.getBrandName(order);
  if (brand) row(brand, 51, '', 'normal', true);
  if (isKitchen) {
    row(
      order.takeawayAddOnRound ? `加點 · 第 ${order.takeawayAddOnRound} 輪` : '廚房出餐聯',
      45,
      '',
      'normal',
      true
    );
  } else if (order.takeawayAddOnRound) {
    row(`加點 · 第 ${order.takeawayAddOnRound} 輪`, 45, '', 'normal', true);
  }
  divider();

  const tableLabel = order.tableNumber ? ` ${isNarrow ? '' : '桌號：'}${order.tableNumber}` : '';
  const diningText =
    order.diningOption === 'dine_in'
      ? `內用${tableLabel}`
      : order.diningOption === 'delivery'
        ? '外送'
        : '外帶自取';
  row(formatOrderCode(order.displayKey || order.key, deps.orderCode), 36, diningText, 'bold', false, 32, 'bold');
  row(`顧客：${order.customer || '顧客'}`, 29, '', 'normal');
  row(`時間：${order.time || ''}`, 29, '', 'normal');
  divider();

  const globalCustomizations = deps.getGlobalCustomizations(order);
  if (globalCustomizations && globalCustomizations.length > 0) {
    const flavorTitle = (deps.translate && deps.translate('flavorTitle')) || '口味與客製設定';
    row(`【${flavorTitle}】`, 32, '', 'bold');
    for (const gc of globalCustomizations) {
      const text = gc.label ? `${gc.label}：${gc.value}` : `${gc.value}`;
      row(`  • ${text}`, 29, '', 'normal');
    }
    divider();
  }

  for (const item of deps.parseOrderItems(order, false)) {
    if (item.round) row(item.round, 30, '', 'normal');
    row(
      `${item.quantity} x ${item.name}`,
      isKitchen ? 42 : 36,
      isKitchen ? '' : String(item.price || '—'),
      'normal'
    );
    if (item.options) {
      const optLines = String(item.options)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      optLines.forEach((l) => {
        const clean = l.replace(/^[↳\-+•－]\s*/, '').trim();
        row(`  ↳ ${clean}`, 30, '', 'normal');
      });
    }
    if (item.note) {
      const noteLines = String(item.note)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      noteLines.forEach((l) => {
        const clean = l.replace(/^[↳\-+•－*]\s*/, '').trim();
        row(`  * ${clean}`, 30, '', 'normal');
      });
    }
  }

  if (order.note?.trim()) {
    divider();
    row(`備註：${order.note}`, 29, '', 'normal');
  }

  if (!isKitchen) {
    divider();
    row('應收總計', 48, `$${order.total ?? 0}`, 'bold');

    // --- Con dấu vuông đã thanh toán online (Square Stamp Inline Right) ---
    const isOnlinePaid = Boolean(
      (order?.payment && String(order.payment.status).toUpperCase() === 'PAID') ||
        (order?.payment_status && String(order.payment_status).toUpperCase() === 'PAID') ||
        (order?.paymentStatus && String(order.paymentStatus).toUpperCase() === 'PAID')
    );

    const paymentText = order.payment
      ? `LINE Pay · ${(deps.translate && deps.translate(`payment${order.payment.status}`)) || order.payment.status}`
      : isOnlinePaid
        ? '線上支付 · 已付款'
        : '';

    if (paymentText || isOnlinePaid) {
      if (isOnlinePaid) {
        const is58 = Number(paperWidth) === 58;
        const scale = is58 ? 0.75 : 1.0;
        const stampW = Math.round(140 * scale);
        const stampH = Math.round(42 * scale);
        const textH = Math.ceil(29 * 1.25);
        const rowH = Math.max(textH, stampH);

        const textY = y + 4;
        if (paymentText) {
          operations.push({
            text: paymentText,
            x: padding,
            y: textY,
            font: 'normal 29px sans-serif',
            align: 'left',
          });
        }

        const stampCx = width - padding - Math.round(stampW / 2) - 6;
        const stampCy = textY + Math.round(textH / 2) - 3;
        operations.push({
          stamp: true,
          style: 'square',
          x: stampCx,
          y: stampCy,
          paperWidth: Number(paperWidth) || 80,
        });

        y += rowH + 16;
      } else {
        row(paymentText, 29, '', 'normal');
      }
    }

    divider();
    // Keep the Chinese greeting and attribution on separate centered rows.
    // Sharing one row made both strings wrap on narrow 58 mm paper.
    row('謝謝光臨，祝您用餐愉快！', 25, '', 'normal', true);
    row('Powered by Blab', 22, '', 'normal', true);
  }

  canvas.height = Math.ceil(y + padding);
  const paint = canvas.getContext('2d')!;
  paint.fillStyle = '#fff';
  paint.fillRect(0, 0, width, canvas.height);
  paint.fillStyle = '#000';
  paint.textBaseline = 'top';
  for (const op of operations) {
    if (op.line) {
      drawDashedLine(paint, padding, width - padding, op.y);
    } else if (op.stamp) {
      drawPaidStamp(paint, op.x, op.y, op.paperWidth, op.style);
    } else {
      paint.font = op.font;
      paint.textAlign = op.align;
      paint.fillText(op.text, op.x, op.y);
    }
  }
  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}
