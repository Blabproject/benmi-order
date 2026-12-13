import qrcode from 'qrcode-generator';

export interface RestaurantTableItem {
  id: string;
  label: string;
  sort_order?: number | null;
  is_active?: number | boolean | null;
}

export interface OrderPortalConfig {
  tenantId: string;
  liffId?: string | null;
}

export interface CollectionQrParams {
  shiftId?: string | number | null;
  channelCode?: string | null;
  lang?: string | null;
}

export function sortRestaurantTables<T extends RestaurantTableItem>(tables: readonly T[] | null | undefined): T[] {
  const collator =
    typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
      ? new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
      : null;

  return [...(Array.isArray(tables) ? tables : [])].sort((a, b) => {
    const sortA = Number(a?.sort_order) || 0;
    const sortB = Number(b?.sort_order) || 0;
    if (sortA !== sortB) return sortA - sortB;
    const labelA = String(a?.label ?? '');
    const labelB = String(b?.label ?? '');
    if (collator) {
      const cmp = collator.compare(labelA, labelB);
      if (cmp !== 0) return cmp;
    }
    return labelA < labelB ? -1 : labelA > labelB ? 1 : 0;
  });
}

export function getNextRestaurantTableSortOrder(
  tables: readonly RestaurantTableItem[] | null | undefined,
  fallbackZero = true
): number {
  const list = Array.isArray(tables) ? tables : [];
  const maxSort = list.reduce((max, row) => Math.max(max, Number(row?.sort_order) || 0), 0);
  if (maxSort > 0) return maxSort + 1;
  return fallbackZero ? 0 : 1;
}

export function getOrderPortalBaseUrl({ tenantId, liffId }: OrderPortalConfig): string {
  const trimmedLiff = typeof liffId === 'string' ? liffId.trim() : '';
  if (trimmedLiff) {
    return `https://liff.line.me/${encodeURIComponent(trimmedLiff)}`;
  }
  return `https://order.blabfood.app/${encodeURIComponent(tenantId.trim())}`;
}

export function generateTableQrUrl(config: OrderPortalConfig, tableLabel: string): string {
  return `${getOrderPortalBaseUrl(config)}?table=${encodeURIComponent(tableLabel)}`;
}

export function generateCollectionQrUrl(
  config: OrderPortalConfig,
  { shiftId, channelCode, lang }: CollectionQrParams = {}
): string {
  const baseUrl = getOrderPortalBaseUrl(config);
  const params = new URLSearchParams();
  if (shiftId !== undefined && shiftId !== null && String(shiftId).trim() !== '') {
    params.set('collection', String(shiftId));
  }
  if (channelCode && channelCode.trim()) {
    params.set('ch', channelCode.trim());
  }
  if (lang && lang.trim()) {
    params.set('lang', lang.trim());
  }
  const query = params.toString();
  return query ? `${baseUrl}?${query}` : baseUrl;
}

export function buildQrDataUrl(qrUrl: string, cellSize = 10, margin = 2): string {
  if (!qrUrl) return '';
  const qr = qrcode(0, 'M');
  qr.addData(qrUrl);
  qr.make();
  return qr.createDataURL(cellSize, margin);
}
