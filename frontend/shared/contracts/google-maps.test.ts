import { describe, expect, it } from 'vitest';
import {
  buildStoreGoogleMapsQuery,
  buildStoreGoogleMapsUrl,
  extractAndNormalizeGoogleMapsUrl,
  sanitizeGoogleMapsUrl
} from './google-maps';

describe('google-maps contract', () => {
  it('accepts valid Google Maps domains and normalizes http to https', () => {
    const cases: Array<[string, string]> = [
      ['https://maps.app.goo.gl/AbCdEf123', 'https://maps.app.goo.gl/AbCdEf123'],
      ['http://maps.app.goo.gl/AbCdEf123', 'https://maps.app.goo.gl/AbCdEf123'],
      ['https://goo.gl/maps/xyz789', 'https://goo.gl/maps/xyz789'],
      ['https://g.page/benmi-tucheng?share', 'https://g.page/benmi-tucheng?share'],
      ['https://maps.google.com/?cid=12345', 'https://maps.google.com/?cid=12345'],
      ['https://maps.google.com.tw/maps?q=benmi', 'https://maps.google.com.tw/maps?q=benmi'],
      ['https://www.google.com/maps/place/Benmi/@24.9,121.4,17z', 'https://www.google.com/maps/place/Benmi/@24.9,121.4,17z'],
      ['https://google.com.vn/maps/search/?api=1&query=pho', 'https://google.com.vn/maps/search/?api=1&query=pho']
    ];
    for (const [input, expected] of cases) {
      expect(extractAndNormalizeGoogleMapsUrl(input)).toEqual({ ok: true, value: expected });
    }
  });

  it('extracts clean Google Maps URL from mobile share text and trims trailing punctuation', () => {
    const shareText = '本米 越式法國麵包\n新北市土城區中央路二段135號\nhttps://maps.app.goo.gl/AbCd1234）';
    expect(extractAndNormalizeGoogleMapsUrl(shareText)).toEqual({
      ok: true,
      value: 'https://maps.app.goo.gl/AbCd1234'
    });
  });

  it('returns null for blank, null, or undefined values', () => {
    expect(extractAndNormalizeGoogleMapsUrl('')).toEqual({ ok: true, value: null });
    expect(extractAndNormalizeGoogleMapsUrl('   \n  ')).toEqual({ ok: true, value: null });
    expect(extractAndNormalizeGoogleMapsUrl(null)).toEqual({ ok: true, value: null });
    expect(extractAndNormalizeGoogleMapsUrl(undefined)).toEqual({ ok: true, value: null });
  });

  it('rejects disallowed domains, credentials, non-maps paths, and javascript URLs', () => {
    const badInputs = [
      'javascript:alert(1)',
      'https://evil.example.com/maps/place/foo',
      'https://www.google.com/search?q=benmi',
      'https://maps.app.goo.gl/',
      'https://goo.gl/abc123',
      'https://user:pass@maps.google.com/?q=x',
      'not a url at all',
      'https://maps.app.goo.gl/' + 'a'.repeat(2100)
    ];
    for (const input of badInputs) {
      expect(extractAndNormalizeGoogleMapsUrl(input)).toEqual({
        ok: false,
        error: 'INVALID_GOOGLE_MAPS_URL'
      });
      expect(sanitizeGoogleMapsUrl(input)).toBeNull();
    }
  });

  it('builds deduplicated brand + first-line address query and prioritizes direct maps URL', () => {
    expect(buildStoreGoogleMapsQuery('台中市南屯區干城街302號\n近捷運站', '小店')).toBe(
      '小店 台中市南屯區干城街302號'
    );
    expect(buildStoreGoogleMapsQuery('Benmi 新北市土城區中央路二段135號', 'benmi')).toBe(
      'Benmi 新北市土城區中央路二段135號'
    );
    expect(
      buildStoreGoogleMapsUrl({
        googleMapsUrl: 'https://maps.app.goo.gl/Place123',
        storeAddress: '台中市南屯區干城街302號',
        brandName: '小店'
      })
    ).toBe('https://maps.app.goo.gl/Place123');
    expect(
      buildStoreGoogleMapsUrl({
        googleMapsUrl: null,
        storeAddress: '台中市南屯區干城街302號\n2F',
        brandName: '小店'
      })
    ).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('小店 台中市南屯區干城街302號')}`
    );
    expect(buildStoreGoogleMapsUrl({ storeAddress: '   ', brandName: '小店' })).toBe('');
  });
});
