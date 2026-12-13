import { describe, expect, it } from 'vitest';
import {
  buildQrDataUrl,
  generateCollectionQrUrl,
  generateTableQrUrl,
  getNextRestaurantTableSortOrder,
  getOrderPortalBaseUrl,
  sortRestaurantTables
} from './table-qr-logic';

describe('table-qr-logic', () => {
  it('sorts tables numerically by sort_order then naturally by label', () => {
    const sorted = sortRestaurantTables([
      { id: '3', label: 'A10', sort_order: 2 },
      { id: '2', label: 'A2', sort_order: 2 },
      { id: '1', label: 'B1', sort_order: 1 }
    ]);
    expect(sorted.map(t => t.id)).toEqual(['1', '2', '3']);
    expect(getNextRestaurantTableSortOrder(sorted)).toBe(3);
    expect(getNextRestaurantTableSortOrder([], true)).toBe(0);
    expect(getNextRestaurantTableSortOrder([], false)).toBe(1);
  });

  it('builds LIFF-first or blabfood portal QR URLs consistently', () => {
    expect(getOrderPortalBaseUrl({ tenantId: 'benmi', liffId: '2009560906-c5taZfiY' })).toBe(
      'https://liff.line.me/2009560906-c5taZfiY'
    );
    expect(getOrderPortalBaseUrl({ tenantId: 'benmi', liffId: '' })).toBe('https://order.blabfood.app/benmi');

    expect(generateTableQrUrl({ tenantId: 'benmi', liffId: '' }, 'A-01')).toBe(
      'https://order.blabfood.app/benmi?table=A-01'
    );
    expect(
      generateCollectionQrUrl(
        { tenantId: 'benmi', liffId: 'liff-1' },
        { shiftId: 'lunch', channelCode: 'dorm_a', lang: 'vi' }
      )
    ).toBe('https://liff.line.me/liff-1?collection=lunch&ch=dorm_a&lang=vi');
  });

  it('generates a valid QR image data URL via qrcode-generator', () => {
    const dataUrl = buildQrDataUrl('https://order.blabfood.app/benmi?table=A1');
    expect(dataUrl.startsWith('data:image/gif;base64,')).toBe(true);
    expect(buildQrDataUrl('')).toBe('');
  });
});
