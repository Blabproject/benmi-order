import { describe, expect, it } from 'vitest';
import { resolveLabelDimensions } from './formatting';
import {
  drawItemStickerToCanvas,
  drawOrderLabelToCanvas,
  drawQuickNoteStickerToCanvas,
} from './label-builder';
import type { CanvasLike, PrinterOrderContext } from './types';

function createStickerMockCanvas() {
  const texts: string[] = [];
  let width = 0;
  let height = 0;

  const ctxState = {
    font: 'normal 24px sans-serif',
    fillStyle: '#000',
    textAlign: 'left' as CanvasTextAlign,
    textBaseline: 'top' as CanvasTextBaseline,
    measureText(text: string) {
      const px = parseFloat(ctxState.font.match(/[\d.]+px/)?.[0] || '24') || 24;
      return { width: String(text).length * (px * 0.5) } as TextMetrics;
    },
    fillRect() {},
    fillText(text: string) {
      texts.push(String(text));
    },
  };
  const ctx = ctxState as unknown as CanvasRenderingContext2D;

  const canvas: CanvasLike = {
    get width() {
      return width;
    },
    set width(v: number) {
      if (v > 0) width = v;
    },
    get height() {
      return height;
    },
    set height(v: number) {
      if (v > 0) height = v;
    },
    getContext: () => ctx,
    toDataURL: () => 'data:image/png;base64,MOCK_STICKER',
  };

  return { canvas, texts, getSize: () => ({ width, height }) };
}

describe('label-builder', () => {
  it('resolves standard and custom TSPL dimensions with DPI and offsets', () => {
    expect(resolveLabelDimensions({ tspl_label_size: '40x30', tspl_dpi: 203 })).toEqual({
      widthMm: 40,
      heightMm: 30,
      dpi: 203,
      xOffsetMm: 0,
      yOffsetMm: 0,
    });
    expect(
      resolveLabelDimensions({
        tspl_label_size: 'custom',
        tspl_custom_width_mm: 60,
        tspl_custom_height_mm: 40,
        tspl_dpi: 300,
        tspl_x_offset_mm: 2,
        tspl_y_offset_mm: -1,
      })
    ).toEqual({
      widthMm: 60,
      heightMm: 40,
      dpi: 300,
      xOffsetMm: 2,
      yOffsetMm: -1,
    });
  });

  it('draws 40x30 item sticker with order code, dining, counter, item options, and short timestamp', () => {
    const mock = createStickerMockCanvas();
    const order: PrinterOrderContext = {
      key: 'uuid-1',
      displayKey: 'B1215-T009',
      customer: 'ShouldNotAppearOnSticker',
      diningOption: 'takeaway',
      time: '2026-12-15 14:25',
      takeawayAddOnRound: 2,
    };

    const png = drawItemStickerToCanvas(
      { name: '珍珠奶茶', quantity: 1, options: '微糖、去冰', note: '吸管' },
      order,
      2,
      4,
      40,
      30,
      203,
      {
        createCanvas: () => mock.canvas,
        orderCode: { format: (v) => v.replace(/^B/, '') },
      }
    );

    expect(png).toBe('data:image/png;base64,MOCK_STICKER');
    expect(mock.getSize()).toEqual({ width: 320, height: 240 });
    const joined = mock.texts.join('\n');
    expect(joined).toContain('1215-T009 外帶 加點 2 [2/4]');
    expect(joined).toContain('珍珠奶茶 x1');
    expect(joined).toContain('微糖、去冰');
    expect(joined).toContain('吸管');
    expect(joined).toContain('12/15 14:25');
    expect(joined).not.toContain('ShouldNotAppearOnSticker');
  });

  it('draws 100x150 order summary label for cashier and kitchen', () => {
    const cashierMock = createStickerMockCanvas();
    const kitchenMock = createStickerMockCanvas();
    const order: PrinterOrderContext = {
      key: 'ord-9',
      displayKey: 'F1215-T003',
      diningOption: 'dine_in',
      tableNumber: '7',
      time: '2026-12-15 19:00',
      total: 240,
      note: '一起出餐',
    };

    drawOrderLabelToCanvas(order, false, 100, 150, 203, {
      createCanvas: () => cashierMock.canvas,
      getBrandName: () => '本味',
      parseOrderItems: () => [{ name: '牛肉河粉', quantity: 2, options: '不蔥' }],
    });
    expect(cashierMock.getSize()).toEqual({ width: 800, height: 1200 });
    expect(cashierMock.texts.join('\n')).toContain('應收總計：$240');

    drawOrderLabelToCanvas(order, true, 100, 150, 300, {
      createCanvas: () => kitchenMock.canvas,
      getBrandName: () => '本味',
      parseOrderItems: () => [{ name: '牛肉河粉', quantity: 2, options: '不蔥' }],
    });
    expect(kitchenMock.getSize()).toEqual({ width: 1181, height: 1772 });
    expect(kitchenMock.texts.join('\n')).toContain('12/15 19:00');
    expect(kitchenMock.texts.join('\n')).not.toContain('應收總計');
  });

  it('draws quick note sticker with fallback header when no order context is given', () => {
    const mock = createStickerMockCanvas();
    drawQuickNoteStickerToCanvas('  辣醬另外放  ', null, 50, 30, 203, {
      createCanvas: () => mock.canvas,
      getBrandName: () => '測試店',
    });

    expect(mock.getSize()).toEqual({ width: 400, height: 240 });
    const joined = mock.texts.join('\n');
    expect(joined).toContain('備註');
    expect(joined).toContain('辣醬另外放');
    expect(joined).toContain('測試店');
  });
});
