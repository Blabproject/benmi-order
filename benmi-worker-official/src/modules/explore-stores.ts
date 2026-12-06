import MenuSchedule from '../../../js/menu-schedule.js';
import type { Env } from '../types/env';
import { json } from '../utils/http';
import { customerOrderConfig, type OrderDomainRow } from '../utils/order-domain';
import { loadTenantOperatingShifts, parseFeaturesArray } from './operating-shifts';

interface PublicStoreRow extends OrderDomainRow {
  tenant_id: string;
  brand_name: string;
  store_address: string;
  locale: string | null;
  logo_url: string | null;
  operating_hours: string | null;
  features: string | null;
}

type WeeklyHours = Record<string, Array<{ start: string; end: string }>>;

const storePath = '/api/marketplace/stores';
const tenantIdPattern = /^[a-zA-Z0-9_-]+$/;
const publicHeaders = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

// Visibility is checked against D1 on every read so an unpublished profile stops serving immediately.
const publicStores = `
  FROM tenant_config c
  WHERE c.is_active = 1 AND COALESCE(c.is_marketplace_visible, 1) = 1
    AND TRIM(COALESCE(c.brand_name, ''), char(9, 10, 11, 12, 13, 32, 160, 12288)) <> ''
    AND TRIM(COALESCE(c.store_address, ''), char(9, 10, 11, 12, 13, 32, 160, 12288)) <> ''
    AND c.tenant_id <> '' AND c.tenant_id NOT GLOB '*[^a-zA-Z0-9_-]*'
    AND NOT EXISTS (
      SELECT 1 FROM tenant_lifecycle l WHERE l.tenant_id = c.tenant_id AND l.state <> 'active'
    )
    AND c.tenant_id NOT IN (SELECT value FROM json_each(?1))
    AND (?2 = 'public' OR c.tenant_id IN (SELECT value FROM json_each(?3)))`;

function configuredIds(value = '[]'): string {
  const ids: unknown = JSON.parse(value);
  if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && tenantIdPattern.test(id))) {
    throw new Error('Invalid Explore SEO tenant list');
  }
  return JSON.stringify(ids);
}

function storeSummary(row: Pick<PublicStoreRow, 'tenant_id' | 'brand_name' | 'store_address'>) {
  return { tenantId: row.tenant_id, brandName: row.brand_name.trim(), storeAddress: row.store_address.trim() };
}

async function publicHours(db: D1Database, row: PublicStoreRow): Promise<{ weeklyHours: WeeklyHours | null; hoursText: string | null }> {
  if (parseFeaturesArray(row.features).includes('menu_schedule')) {
    const shifts = await loadTenantOperatingShifts(db, row.tenant_id);
    if (shifts.some(shift => shift.isActive && shift.shiftType === 'operating')) {
      const projected = MenuSchedule.projectOperatingHoursMap(shifts);
      return { weeklyHours: MenuSchedule.normalizeBusinessHours(projected) as WeeklyHours, hoursText: null };
    }
  }

  const raw = row.operating_hours?.trim();
  if (!raw || !/^[\[{]/.test(raw)) return { weeklyHours: null, hoursText: raw || null };
  try {
    const parsed = JSON.parse(raw);
    const hours = Array.isArray(parsed)
      ? Object.fromEntries(Array.from({ length: 7 }, (_, day) => [day, parsed]))
      : parsed;
    return { weeklyHours: MenuSchedule.normalizeBusinessHours(hours) as WeeklyHours, hoursText: null };
  } catch {
    return { weeklyHours: null, hoursText: null };
  }
}

export async function getExploreStores(request: Request, env: Env, path: string): Promise<Response> {
  const headers = { ...publicHeaders, 'X-Explore-Environment': env.BUILD_ENVIRONMENT ?? 'unknown' };
  const tenantId = path === storePath ? null : path.slice(storePath.length + 1);
  if (tenantId !== null && !tenantIdPattern.test(tenantId)) return json({ error: 'STORE_NOT_FOUND' }, 404, headers);
  const mode = env.EXPLORE_SEO_MODE ?? 'off';
  if (mode === 'off') {
    return tenantId === null ? json({ stores: [] }, 200, headers) : json({ error: 'STORE_NOT_FOUND' }, 404, headers);
  }

  try {
    if (mode !== 'pilot' && mode !== 'public') throw new Error('Invalid Explore SEO mode');
    const filters = [configuredIds(env.EXPLORE_SEO_EXCLUDED_IDS), mode, configuredIds(env.EXPLORE_SEO_PILOT_IDS)];
    if (tenantId === null) {
      const { results } = await env.DB.prepare(`
        SELECT c.tenant_id, c.brand_name, c.store_address ${publicStores} ORDER BY c.tenant_id
      `).bind(...filters).all<PublicStoreRow>();
      return json({ stores: results.map(storeSummary) }, 200, headers);
    }

    const row = await env.DB.prepare(`
      SELECT c.tenant_id, c.brand_name, c.store_address, c.locale, c.logo_url, c.operating_hours,
             c.features, c.customer_order_domain, c.legacy_liff_endpoint_url
      ${publicStores} AND c.tenant_id = ?4
    `).bind(...filters, tenantId).first<PublicStoreRow>();
    if (!row) return json({ error: 'STORE_NOT_FOUND' }, 404, headers);

    const [hours, menu] = await Promise.all([
      publicHours(env.DB, row),
      env.DB.prepare(`
        SELECT TRIM(i.name) AS name FROM menu_items i
        JOIN menu_categories c ON c.id = i.category_id AND c.tenant_id = i.tenant_id
        WHERE i.tenant_id = ? AND COALESCE(i.staff_only, 0) = 0
          AND COALESCE(c.category_type, 'catalog') = 'catalog'
          AND COALESCE(c.availability_mode, 'all_shifts') = 'all_shifts'
          AND COALESCE(i.availability_mode, 'inherit') IN ('inherit', 'all_shifts')
          AND TRIM(i.name) <> ''
        ORDER BY c.sort_order, c.rowid, i.sort_order, i.rowid LIMIT 6
      `).bind(tenantId).all<{ name: string }>(),
    ]);
    return json({ store: {
      ...storeSummary(row), ...hours,
      locale: row.locale || 'zh-TW',
      logoUrl: row.logo_url,
      orderUrl: customerOrderConfig(tenantId, row, request.url).orderUrl,
      menuPreview: menu.results.map(item => item.name),
    } }, 200, headers);
  } catch (error) {
    console.error('[ExploreStores] Public data unavailable', { tenantId, error });
    return json({ error: 'STORE_DIRECTORY_UNAVAILABLE' }, 503, { ...headers, 'Retry-After': '60' });
  }
}
