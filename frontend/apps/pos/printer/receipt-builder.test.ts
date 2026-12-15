import { describe, expect, it } from 'vitest';
import {
  formatPrintOptions,
  formatShortDateTime,
  remainingItemNote,
  stripPrintOptionSurcharges,
} from './formatting';
import { drawReceiptToCanvas, wrapPrintText } from './receipt-builder';
import type { CanvasLike, PrinterOrderContext, PrinterOrderItem } from './types';

function createMockCanvas() {
  const drawnTexts: Array<{ text: string; x: number; y: number; font: string; align: string }> = [];
  const strokeRects: Array<[number, number, number, number]> = [];
  let dashedLines = 0;
  let lastHeight = 0;
  let lastWidth = 0;

  const ctxState = {
    font: 'normal 24px sans-serif',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    textAlign: 'left' as CanvasTextAlign,
    textBaseline: 'top' as CanvasTextBaseline,
    measureText(text: string) {
      const px = parseFloat(ctxState.font.match(/[\d.]+px/)?.[0] || '24') || 24;
      return { width: String(text).length * (px * 0.5) } as TextMetrics;
    },
    fillRect() {},
    fillText(text: string, x: number, y: number) {
      drawnTexts.push({ text: String(text), x, y, font: ctxState.font, align: ctxState.textAlign });
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      strokeRects.push([x, y, w, h]);
    },
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    setLineDash() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {
      dashedLines++;
    },
    closePath() {},
    arc() {},
    arcTo() {},
    rect() {},
  };
  const ctx = ctxState as unknown as CanvasRenderingContext2D;

  const canvas: CanvasLike = {
    get width() {
      return lastWidth;
    },
    set width(v: number) {
      if (v > 0) lastWidth = v;
    },
    get height() {
      return lastHeight;
    },
    set height(v: number) {
      if (v > 0) lastHeight = v;
    },
    getContext: () => ctx,
    toDataURL: () => 'data:image/png;base64,MOCK_RECEIPT',
  };

  return {
    canvas,
    drawnTexts,
    strokeRects,
    getDashedLines: () => dashedLines,
    getDimensions: () => ({ width: lastWidth, height: lastHeight }),
  };
}

describe('receipt-builder', () => {
  it('renders cashier receipt with brand, items, options, total, online paid stamp, and footer', () => {
    const mock = createMockCanvas();
    const order: PrinterOrderContext = {
      key: 'uuid-123',
      displayKey: 'B1215-T008',
      customer: '王小明',
      diningOption: 'dine_in',
      tableNumber: 'A5',
      time: '2026-12-15 12:30',
      total: 320,
      note: '不要香菜',
      payment: { status: 'PAID' },
    };
    const items: PrinterOrderItem[] = [
      { name: '招牌牛肉麵', quantity: 2, price: '$260', options: '大辣、加麵', note: '分開裝' },
      { name: '紅茶', quantity: 1, price: '$60' },
    ];

    const dataUrl = drawReceiptToCanvas(order, false, 80, {
      createCanvas: () => mock.canvas,
      getBrandName: () => '測試麵館',
      getGlobalCustomizations: () => [{ label: '餐具', value: '需要筷子' }],
      parseOrderItems: () => items,
      translate: (key) => (key === 'paymentPAID' ? '已付款' : key === 'flavorTitle' ? '口味與客製設定' : key),
      orderCode: { format: (v) => v.replace(/^B/, '') },
    });

    expect(dataUrl).toBe('data:image/png;base64,MOCK_RECEIPT');
    expect(mock.getDimensions().width).toBe(576);
    expect(mock.getDimensions().height).toBeGreaterThan(400);

    const texts = mock.drawnTexts.map((t) => t.text);
    expect(texts).toContain('測試麵館');
    expect(texts).toContain('1215-T008');
    expect(texts).toContain('內用 桌號：A5');
    expect(texts).toContain('顧客：王小明');
    expect(texts).toContain('【口味與客製設定】');
    expect(texts).toContain('  • 餐具：需要筷子');
    expect(texts).toContain('2 x 招牌牛肉麵');
    expect(texts).toContain('  ↳ 大辣、加麵');
    expect(texts).toContain('  * 分開裝');
    expect(texts).toContain('備註：不要香菜');
    expect(texts).toContain('應收總計');
    expect(texts).toContain('$320');
    expect(texts).toContain('LINE Pay · 已付款');
    expect(texts).toContain('已 付 款');
    expect(texts).toContain('謝謝光臨，祝您用餐愉快！');
    expect(texts).toContain('Powered by Blab');
    expect(mock.strokeRects.length).toBe(2);
    expect(mock.getDashedLines()).toBeGreaterThanOrEqual(5);
  });

  it('renders narrow 58mm kitchen ticket without prices, total, or footer', () => {
    const mock = createMockCanvas();
    const order: PrinterOrderContext = {
      key: 'ord-2',
      displayKey: 'F1215-T002',
      customer: '阿美',
      diningOption: 'dine_in',
      tableNumber: '12',
      time: '18:05',
      total: 150,
      takeawayAddOnRound: 2,
    };

    drawReceiptToCanvas(order, true, 58, {
      createCanvas: () => mock.canvas,
      getBrandName: () => '',
      getGlobalCustomizations: () => [],
      parseOrderItems: () => [{ name: '雞排', quantity: 1, price: '$90' }],
    });

    expect(mock.getDimensions().width).toBe(384);
    const texts = mock.drawnTexts.map((t) => t.text);
    expect(texts).toContain('加點 · 第 2 輪');
    expect(texts).toContain('內用 12');
    expect(texts).toContain('1 x 雞排');
    expect(texts).not.toContain('應收總計');
    expect(texts).not.toContain('$90');
    expect(texts).not.toContain('Powered by Blab');
  });

  it('wraps Latin words at spaces and CJK text by character width', () => {
    const mock = createMockCanvas();
    const ctx = mock.canvas.getContext('2d')!;
    ctx.font = 'normal 20px sans-serif';
    const lines = wrapPrintText(ctx, 'Hello World Thermal Printer', 120);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]).toMatch(/ $/);
  });

  it('strips surcharges, resolves option IDs, deduplicates notes, and formats short date time', () => {
    expect(stripPrintOptionSurcharges('加起司 (+$15)')).toBe('加起司');
    const optionMap = new Map([['opt_1', '微辣']]);
    expect(formatPrintOptions(['opt_1', 'opt_1', '不蔥 (+$0)'], optionMap)).toBe('微辣、不蔥');
    expect(remainingItemNote(['備註: 少鹽'], '少鹽')).toBe('');
    expect(remainingItemNote(['大辣'], '不要蔥')).toBe('不要蔥');
    expect(formatShortDateTime('2026-12-05 09:40', undefined)).toBe('12/5 09:40');
  });
});
