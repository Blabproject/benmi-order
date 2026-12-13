import { describe, expect, it } from 'vitest';
import {
  getPosStoreBusinessDateStr,
  isStoreClosedExpired,
  parsePosClockToHours,
  parsePosOperatingHoursMap
} from './store-status-logic';

describe('store-status-logic', () => {
  it('parses clock strings and operating hours JSON or text ranges', () => {
    expect(parsePosClockToHours('09:30')).toBe(9.5);
    expect(parsePosClockToHours('bad')).toBeNull();

    const parsedText = parsePosOperatingHoursMap('9:00 ~ 21:30');
    expect(parsedText[0]).toEqual([{ start: '09:00', end: '21:30' }]);
    expect(parsedText[6]).toEqual([{ start: '09:00', end: '21:30' }]);
  });

  it('computes UTC+8 business date including overnight shift grace period', () => {
    // Saturday 01:00 UTC+8 (Friday 17:00 UTC) when Friday runs 18:00 -> 02:00
    const overnightHours = { 5: [{ start: '18:00', end: '02:00' }], 6: [{ start: '11:00', end: '22:00' }] };
    const satEarlyUtc = new Date('2026-12-11T17:00:00Z'); // 2026-12-12 01:00 TW
    expect(getPosStoreBusinessDateStr(satEarlyUtc, overnightHours)).toBe('2026-12-11');

    // Without overnight shift, it belongs to 2026-12-12
    expect(getPosStoreBusinessDateStr(satEarlyUtc, null)).toBe('2026-12-12');
  });

  it('evaluates closed store expiration against next shift lead window', () => {
    // Closed on 2026-12-11 (Friday); Saturday opens at 10:00 TW (02:00 UTC); lead 60m => reopens at 01:00 UTC
    const hours = { 6: [{ start: '10:00', end: '20:00' }] };
    expect(isStoreClosedExpired('2026-12-11', new Date('2026-12-12T00:59:00Z'), hours, 60)).toBe(false);
    expect(isStoreClosedExpired('2026-12-11', new Date('2026-12-12T01:00:00Z'), hours, 60)).toBe(true);
    expect(isStoreClosedExpired('', new Date('2026-12-12T00:00:00Z'), hours, 60)).toBe(true);
  });
});
