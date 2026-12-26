export const GOOGLE_MAPS_URL_MAX_LENGTH = 2048;

export type GoogleMapsUrlParseResult =
  | { ok: true; value: string | null }
  | { ok: false; error: 'INVALID_GOOGLE_MAPS_URL' };

/** Returns true only for HTTPS Google Maps URLs without embedded credentials. */
export function isAllowedGoogleMapsUrl(parsed: URL): boolean {
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || '';
  if (host === 'maps.app.goo.gl') return pathname.length > 1;
  if (host === 'goo.gl') return /^\/maps(\/|$)/i.test(pathname);
  if (host === 'g.page') return pathname.length > 1;
  if (/^maps\.google\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(host)) return true;
  if (/^(?:www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(host)) {
    return /^\/maps(\/|$)/i.test(pathname);
  }
  return false;
}

/**
 * Extracts and validates the first allowed Google Maps URL from user input
 * (including multi-line share text copied from the Google Maps mobile app).
 * Empty string, null, or undefined resolves to null to clear the stored URL.
 */
export function extractAndNormalizeGoogleMapsUrl(raw: unknown): GoogleMapsUrlParseResult {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: 'INVALID_GOOGLE_MAPS_URL' };
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (trimmed.length > GOOGLE_MAPS_URL_MAX_LENGTH) {
    return { ok: false, error: 'INVALID_GOOGLE_MAPS_URL' };
  }
  const candidates = trimmed.match(/https?:\/\/[^\s<>()'"\u3000]+/gi) || [];
  for (const candidate of candidates) {
    const cleaned = candidate
      .replace(/[.,;!?】）)」]+$/g, '')
      .replace(/^http:\/\//i, 'https://');
    try {
      const parsed = new URL(cleaned);
      if (isAllowedGoogleMapsUrl(parsed)) {
        return { ok: true, value: parsed.toString() };
      }
    } catch {
      // Try next candidate URL in share snippet.
    }
  }
  return { ok: false, error: 'INVALID_GOOGLE_MAPS_URL' };
}

/** Returns a safe normalized Google Maps URL or null. */
export function sanitizeGoogleMapsUrl(raw: unknown): string | null {
  const result = extractAndNormalizeGoogleMapsUrl(raw);
  return result.ok ? result.value : null;
}

/**
 * Builds a search query combining brand name and the first non-empty line of the address,
 * deduplicating when the address line already contains the brand name.
 */
export function buildStoreGoogleMapsQuery(
  storeAddress: string | null | undefined,
  brandName?: string | null | undefined
): string {
  const primaryLine = String(storeAddress || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || '';
  if (!primaryLine) return '';
  const brand = String(brandName || '').trim();
  if (brand && !primaryLine.toLowerCase().includes(brand.toLowerCase())) {
    return `${brand} ${primaryLine}`;
  }
  return primaryLine;
}

/** Resolves a direct Google Maps link if configured, otherwise falls back to a search URL. */
export function buildStoreGoogleMapsUrl(input: {
  googleMapsUrl?: string | null;
  storeAddress?: string | null;
  brandName?: string | null;
}): string {
  const direct = sanitizeGoogleMapsUrl(input.googleMapsUrl);
  if (direct) return direct;
  const query = buildStoreGoogleMapsQuery(input.storeAddress, input.brandName);
  if (!query) return '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
