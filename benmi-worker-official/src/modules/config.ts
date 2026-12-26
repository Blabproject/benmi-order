import { Env } from '../types/env';
import { json } from '../utils/http';
import { getTenantId } from './menu';
import { TenantContext, tenantHasFeature, normalizeDineInTableMode, normalizeStoreStatus, parseStoreNotice, STORE_NOTICE_TITLE_MAX, STORE_NOTICE_BODY_MAX } from '../types/tenant';
import { invalidateBootstrapCache, parseOperatingHours } from './bootstrap';
import { invalidateMarketplaceCache } from './marketplace';
import { customerOrderConfig } from '../utils/order-domain';
import { extractAndNormalizeGoogleMapsUrl, sanitizeStoredGoogleMapsUrl } from '../utils/google-maps';
import { createTenantRepository } from '../repositories/tenant.repository';
import { parseAISettings, validAISettingsPatch } from './ai-settings';
import { isAnalyticsChatEnabled } from './analytics-chat';
import { getCancellationConfig } from './order-cancellations';
import { isMultilingualCanaryEnabled, parseSupportedLocales } from './menu-i18n';
import {
  loadTenantOperatingShifts,
  loadTenantQrChannels,
  saveTenantOperatingShifts,
  parseFeaturesArray,
  readScheduleContext,
  ScheduleIntegrityError,
} from './operating-shifts';

async function resolveConfigFeatures(
  tenantCtx: TenantContext | null | undefined,
  tenantRepo: ReturnType<typeof createTenantRepository>,
  tenantId: string
): Promise<string[]> {
  if (Array.isArray(tenantCtx?.features)) return tenantCtx.features;
  const cur = await tenantRepo.getTenantConfigRow(tenantId);
  return parseFeaturesArray(cur?.features);
}

export async function getConfig(
  request: Request,
  env: Env,
  tenantCtx?: TenantContext | null
): Promise<Response> {
  const tenantId = tenantCtx?.tenantId || getTenantId(request);
  const tenantRepo = createTenantRepository(env.DB, env.ORDER_STATE, env);

  let domainRow;
  try {
    domainRow = await tenantRepo.getTenantConfigRow(tenantId);
  } catch (e) {
    console.error('[getConfig] D1 configuration unavailable');
    return json({ error: 'Tenant configuration unavailable' }, 503, { 'Cache-Control': 'no-store' });
  }

  if (!domainRow) {
    return json({ error: 'Tenant not found' }, 404, { 'Cache-Control': 'no-store' });
  }

  const finalFeatures = parseFeaturesArray(domainRow.features).length > 0
    ? parseFeaturesArray(domainRow.features)
    : (tenantCtx?.features || []);
  const hasMenuSchedule = finalFeatures.includes('menu_schedule');

  const scheduleContext = hasMenuSchedule ? await readScheduleContext(env.DB, tenantId) : null;
  if (scheduleContext) domainRow.operating_hours = scheduleContext.hoursRaw;
  const operatingShifts = hasMenuSchedule ? await loadTenantOperatingShifts(env.DB, tenantId) : [];
  const qrChannels = await loadTenantQrChannels(env.DB, tenantId);
  const dineInTableMode = normalizeDineInTableMode(domainRow.dine_in_table_mode);
  let operatingHours = parseOperatingHours(domainRow.operating_hours, tenantId);
  if (!operatingHours) {
    operatingHours = parseOperatingHours(null, tenantId);
  }

  let allowScheduledPickup = true;
  if (domainRow.allow_scheduled_pickup !== undefined && domainRow.allow_scheduled_pickup !== null) {
    allowScheduledPickup = Boolean(domainRow.allow_scheduled_pickup);
  }

  let allowDineIn = true;
  if (domainRow.allow_dine_in !== undefined && domainRow.allow_dine_in !== null) {
    allowDineIn = Boolean(domainRow.allow_dine_in);
  }

  let orderConfig;
  try {
    orderConfig = customerOrderConfig(tenantId, domainRow, request.url);
  } catch {
    return json({ error: 'Invalid tenant endpoint configuration' }, 503, { 'Cache-Control': 'no-store' });
  }

  const autoOpenBeforeMinutes = (domainRow.auto_open_before_minutes !== undefined && domainRow.auto_open_before_minutes !== null)
    ? Number(domainRow.auto_open_before_minutes)
    : (tenantCtx?.autoOpenBeforeMinutes ?? 60);

  const primaryLocale = domainRow.locale || tenantCtx?.locale || 'zh-TW';
  const i18nEnabled = isMultilingualCanaryEnabled(tenantId, env, {
    features: finalFeatures
  });
  const defaultLocales = i18nEnabled
    ? (primaryLocale === 'vi' ? ['vi', 'en'] : ['zh-TW', 'en'])
    : [primaryLocale];
  const rawSupportedLocales =
    domainRow.supported_locales !== undefined && domainRow.supported_locales !== null
      ? domainRow.supported_locales
      : tenantCtx?.supportedLocales;
  const parsedSupported = parseSupportedLocales(rawSupportedLocales, defaultLocales);
  const supportedLocales = i18nEnabled
    ? (parsedSupported.includes(primaryLocale)
        ? parsedSupported
        : [primaryLocale, ...parsedSupported])
    : [primaryLocale];

  return json({
    tenantId,
    cancellationDetection: await getCancellationConfig(env, tenantId),
    cancellationDetectionAvailable: env.CANCELLATION_ENGINE_ENABLED === 'true' && (env.LINE_WEBHOOK_SKIP_SIGNATURE === 'true' || !!tenantCtx?.lineChannelSecret),
    aiSettings: parseAISettings(domainRow.ai_settings, domainRow.ai_order_redirect_enabled),
    liffId: domainRow.liff_id || null,
    ...orderConfig,
    operatingHours,
    operatingShifts,
    qrChannels,
    scheduleRevision: scheduleContext?.revision,
    allowScheduledPickup,
    allowDineIn,
    dineInTableMode,
    features: finalFeatures,
    locale: primaryLocale,
    supportedLocales,
    i18nEnabled,
    rawStoreStatus: domainRow.store_status || tenantCtx?.rawStoreStatus || tenantCtx?.storeStatus || 'open',
    analyticsChatEnabled: isAnalyticsChatEnabled(finalFeatures),
    analyticsChatDailyQuota:
      domainRow.analytics_chat_daily_quota !== undefined && domainRow.analytics_chat_daily_quota !== null
        ? Number(domainRow.analytics_chat_daily_quota)
        : (tenantCtx?.analyticsChatDailyQuota ?? 50),
    analyticsChatDailyTokenLimit:
      domainRow.analytics_chat_daily_token_limit !== undefined && domainRow.analytics_chat_daily_token_limit !== null
        ? Number(domainRow.analytics_chat_daily_token_limit)
        : (tenantCtx?.analyticsChatDailyTokenLimit ?? 150000),
    analyticsChatMonthlyTokenLimit:
      domainRow.analytics_chat_monthly_token_limit !== undefined && domainRow.analytics_chat_monthly_token_limit !== null
        ? Number(domainRow.analytics_chat_monthly_token_limit)
        : (tenantCtx?.analyticsChatMonthlyTokenLimit ?? 2000000),
    analyticsChatVoiceDailyQuota:
      domainRow.analytics_chat_voice_daily_quota !== undefined && domainRow.analytics_chat_voice_daily_quota !== null
        ? Number(domainRow.analytics_chat_voice_daily_quota)
        : (tenantCtx?.analyticsChatVoiceDailyQuota ?? 100),
    aiAssistantWriteEnabled:
      domainRow.ai_assistant_write_enabled !== undefined && domainRow.ai_assistant_write_enabled !== null
        ? Boolean(domainRow.ai_assistant_write_enabled)
        : (tenantCtx?.aiAssistantWriteEnabled ?? true),
    storeStatus: normalizeStoreStatus(domainRow.store_status || tenantCtx?.rawStoreStatus || tenantCtx?.storeStatus, new Date(), domainRow.operating_hours || tenantCtx?.operatingHours, autoOpenBeforeMinutes),
    autoOpenBeforeMinutes,
    prepTimeMinutes: (domainRow.prep_time_minutes !== undefined && domainRow.prep_time_minutes !== null) ? Number(domainRow.prep_time_minutes) : (tenantCtx?.prepTimeMinutes ?? 5),
    paymentMethods: domainRow.payment_methods ? (typeof domainRow.payment_methods === 'string' ? JSON.parse(domainRow.payment_methods) : domainRow.payment_methods) : (tenantCtx?.paymentMethods || ['line_pay']),
    logoUrl: domainRow.logo_url || tenantCtx?.logoUrl || null,
    storeAddress: domainRow.store_address || tenantCtx?.storeAddress || null,
    googleMapsUrl: sanitizeStoredGoogleMapsUrl(domainRow.google_maps_url ?? tenantCtx?.googleMapsUrl),
    announcement: domainRow.announcement !== undefined && domainRow.announcement !== null ? domainRow.announcement : (tenantCtx?.announcement || null),
    storeNotice: parseStoreNotice(domainRow.store_notice)
  }, 200, { 'Cache-Control': 'no-store' });
}

/**
 * Normalize a POS-submitted notice into its stored string form.
 * Returns undefined when absent, '' to clear, or JSON. The version is kept when
 * title/body are unchanged so customers who dismissed it are not shown it again.
 */
export function serializeStoreNotice(input: unknown, existingRaw: string | null | undefined): string | undefined {
  if (input === undefined) return undefined;
  if (input === null || typeof input !== 'object') return '';
  const raw = input as Record<string, unknown>;
  const title = (typeof raw.title === 'string' ? raw.title : '').replace(/\r\n/g, '\n').trim();
  const body = (typeof raw.body === 'string' ? raw.body : '').replace(/\r\n/g, '\n').trim();
  if (title.length > STORE_NOTICE_TITLE_MAX || body.length > STORE_NOTICE_BODY_MAX) {
    throw new HttpError(400, 'STORE_NOTICE_TOO_LONG');
  }
  if (!title && !body) return '';
  const existing = parseStoreNotice(existingRaw);
  const unchanged = existing && existing.title === title && existing.body === body && existing.version;
  return JSON.stringify({
    enabled: raw.enabled !== false,
    title,
    body,
    version: unchanged ? existing!.version : new Date().toISOString()
  });
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function updateConfig(
  request: Request,
  env: Env,
  tenantCtx?: TenantContext | null
): Promise<Response> {
  try {
    const tenantId = tenantCtx?.tenantId || getTenantId(request);
    const payload: any = await request.json();
    const dineInTableMode: unknown = payload.dineInTableMode;
    if (dineInTableMode !== undefined && dineInTableMode !== 'required' && dineInTableMode !== 'none') {
      return json({ error: 'INVALID_DINE_IN_TABLE_MODE' }, 400);
    }
    if (payload.storeStatus !== undefined) {
      const rawStatus = typeof payload.storeStatus === 'string' ? payload.storeStatus.split(':')[0].trim() : '';
      if (!['open', 'busy', 'paused', 'closed'].includes(rawStatus)) {
        return json({ error: 'INVALID_STORE_STATUS' }, 400);
      }
    }
    const tenantRepo = createTenantRepository(env.DB, env.ORDER_STATE, env);

    const cancellation = payload.cancellationDetection;
    if (cancellation !== undefined) {
      if (
        !cancellation ||
        typeof cancellation.enabled !== 'boolean' ||
        typeof cancellation.review !== 'number' ||
        typeof cancellation.clear !== 'number' ||
        !Number.isFinite(cancellation.review) ||
        !Number.isFinite(cancellation.clear) ||
        cancellation.review <= 0 ||
        cancellation.review >= cancellation.clear ||
        cancellation.clear > 1
      ) {
        return json({ error: 'Invalid cancellation thresholds' }, 400);
      }
      if (
        cancellation.enabled &&
        (env.CANCELLATION_ENGINE_ENABLED !== 'true' ||
          (env.LINE_WEBHOOK_SKIP_SIGNATURE !== 'true' && !tenantCtx?.lineChannelSecret))
      ) {
        return json({ error: 'Cancellation detection requires an enabled engine and configured LINE channel secret' }, 400);
      }
    }

    let aiSettings: string | undefined;
    let aiOrderRedirectEnabled: boolean | undefined;
    if (payload.aiSettings !== undefined) {
      if (!validAISettingsPatch(payload.aiSettings)) return json({ error: 'INVALID_AI_SETTINGS' }, 400);
      const current = await tenantRepo.getTenantConfigRow(tenantId);
      if (!current) return json({ error: 'Tenant not found' }, 404);
      // Persist only changed keys; JSON patch in D1 preserves switches changed by another POS.
      const { orderRedirect, ...settingsPatch } = payload.aiSettings;
      aiSettings = JSON.stringify(settingsPatch);
      aiOrderRedirectEnabled = orderRedirect;
    }

    const hasDineInFeature = tenantCtx ? tenantHasFeature(tenantCtx, 'dine_in') : true;
    let allowDineInVal = payload.allowDineIn !== undefined ? payload.allowDineIn : null;
    if (allowDineInVal && !hasDineInFeature) {
      console.warn(`[updateConfig] Tenant ${tenantId} tried to enable allowDineIn without 'dine_in' feature.`);
      allowDineInVal = false;
    }

    const brandName = tenantCtx?.brandName || (tenantId === 'benmi' ? 'Benmi 越式法國麵包' : tenantId);

    let storeNotice: string | undefined;
    if (payload.storeNotice !== undefined) {
      const current = await tenantRepo.getTenantConfigRow(tenantId);
      storeNotice = serializeStoreNotice(payload.storeNotice, current?.store_notice);
    }

    const needsFeatureCheck =
      payload.supportedLocales !== undefined ||
      payload.i18n !== undefined ||
      payload.operatingShifts !== undefined ||
      payload.operatingHours !== undefined;
    const existingFeatures = needsFeatureCheck
      ? await resolveConfigFeatures(tenantCtx, tenantRepo, tenantId)
      : [];
    const hasMenuSchedule = existingFeatures.includes('menu_schedule');

    if (payload.supportedLocales !== undefined || payload.i18n !== undefined) {
      if (!isMultilingualCanaryEnabled(tenantId, env, { features: existingFeatures })) {
        return json({ error: 'FEATURE_LOCKED', feature: 'multilingual' }, 403);
      }
    }

    if (payload.operatingShifts !== undefined && !hasMenuSchedule) {
      return json({ error: 'FEATURE_LOCKED', feature: 'menu_schedule' }, 403);
    }

    let normalizedSupportedLocales: string[] | undefined;
    if (payload.supportedLocales !== undefined) {
      if (!Array.isArray(payload.supportedLocales)) {
        return json({ error: 'INVALID_SUPPORTED_LOCALES' }, 400);
      }
      const primaryLocale = tenantCtx?.locale || 'zh-TW';
      const cleaned = Array.from(
        new Set(
          payload.supportedLocales
            .map((loc: unknown) => (typeof loc === 'string' ? loc.trim() : ''))
            .filter((loc: string) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(loc))
        )
      ) as string[];
      if (cleaned.length === 0 && payload.supportedLocales.length > 0) {
        return json({ error: 'INVALID_SUPPORTED_LOCALES' }, 400);
      }
      normalizedSupportedLocales = cleaned.includes(primaryLocale)
        ? [primaryLocale, ...cleaned.filter((l) => l !== primaryLocale)]
        : [primaryLocale, ...cleaned];
    }

    let normalizedTenantI18n: Record<string, any> | undefined;
    if (payload.i18n !== undefined) {
      if (!payload.i18n || typeof payload.i18n !== 'object' || Array.isArray(payload.i18n)) {
        return json({ error: 'INVALID_TENANT_I18N' }, 400);
      }
      normalizedTenantI18n = payload.i18n;
    }

    if (payload.operatingShifts !== undefined && payload.operatingHours !== undefined) return json({ error: 'SAVE_HOURS_AND_SHIFTS_SEPARATELY' }, 400);

    if (payload.operatingShifts !== undefined) {
      if (Object.keys(payload).some(k => !['operatingShifts', 'scheduleRevision'].includes(k))) return json({ error: 'INVALID_SHIFT_PATCH' }, 400);
      try {
        const saved = await saveTenantOperatingShifts(env.DB, tenantId, payload.operatingShifts, payload.scheduleRevision);
        await invalidateBootstrapCache(tenantId, env);
        return json({ success: true, operatingShifts: saved.shifts });
      } catch (error: any) {
        if (error instanceof ScheduleIntegrityError) throw error;
        return json({ error: error?.message || 'INVALID_OPERATING_SHIFTS' }, 400);
      }
    }

    let parsedGoogleMapsUrl: string | null | undefined;
    if (payload.googleMapsUrl !== undefined) {
      const mapsResult = extractAndNormalizeGoogleMapsUrl(payload.googleMapsUrl);
      if (!mapsResult.ok) {
        return json({ error: mapsResult.error }, 400);
      }
      parsedGoogleMapsUrl = mapsResult.value;
    }

    await tenantRepo.updateTenantConfig(tenantId, {
      operatingHours: payload.operatingHours,
      scheduleRevision: payload.scheduleRevision,
      allowScheduledPickup: payload.allowScheduledPickup,
      allowDineIn: allowDineInVal,
      dineInTableMode,
      storeStatus: payload.storeStatus,
      autoOpenBeforeMinutes: payload.autoOpenBeforeMinutes !== undefined ? Number(payload.autoOpenBeforeMinutes) : undefined,
      prepTimeMinutes: payload.prepTimeMinutes !== undefined ? Number(payload.prepTimeMinutes) : undefined,
      paymentMethods: payload.paymentMethods !== undefined ? payload.paymentMethods : undefined,
      liffId: payload.liffId,
      logoUrl: payload.logoUrl,
      storeAddress: payload.storeAddress,
      ...(payload.googleMapsUrl !== undefined ? { googleMapsUrl: parsedGoogleMapsUrl } : {}),
      announcement: payload.announcement,
      storeNotice,
      aiSettings,
      aiOrderRedirectEnabled,
      ...(payload.aiAssistantWriteEnabled !== undefined
        ? { aiAssistantWriteEnabled: Boolean(payload.aiAssistantWriteEnabled) }
        : {}),
      ...(normalizedSupportedLocales !== undefined ? { supportedLocales: normalizedSupportedLocales } : {}),
      ...(normalizedTenantI18n !== undefined ? { i18n: normalizedTenantI18n } : {}),
      brandName
    });

    if (cancellation !== undefined) {
      await env.DB.prepare(
        `UPDATE tenant_config SET cancellation_detection_enabled=?, cancellation_review_threshold=?, cancellation_clear_threshold=?, updated_at=datetime('now') WHERE tenant_id=?`
      ).bind(cancellation.enabled ? 1 : 0, cancellation.review, cancellation.clear, tenantId).run();
      await env.ORDER_STATE.delete(`tenant:${tenantId}:config_cache`);
    }

    await invalidateBootstrapCache(tenantId, env);
    await invalidateMarketplaceCache(env);

    const responseBody: Record<string, any> = { success: true };
    if (cancellation !== undefined) {
      responseBody.cancellationDetection = await getCancellationConfig(env, tenantId);
    }
    if (payload.operatingHours !== undefined) {
      const snapshot = hasMenuSchedule ? await readScheduleContext(env.DB, tenantId) : null;
      responseBody.scheduleRevision = snapshot?.revision;
      responseBody.operatingHours = parseOperatingHours(snapshot ? snapshot.hoursRaw : payload.operatingHours, tenantId);
    }
    if (normalizedSupportedLocales !== undefined) {
      responseBody.supportedLocales = normalizedSupportedLocales;
    }
    if (aiSettings) {
      const current = await tenantRepo.getTenantConfigRow(tenantId);
      responseBody.aiSettings = parseAISettings(current?.ai_settings, current?.ai_order_redirect_enabled);
    }
    if (payload.storeStatus !== undefined) {
      const current = await tenantRepo.getTenantConfigRow(tenantId);
      const rawStatus = current?.store_status || payload.storeStatus;
      const autoMins = (current?.auto_open_before_minutes !== undefined && current?.auto_open_before_minutes !== null)
        ? Number(current.auto_open_before_minutes)
        : (tenantCtx?.autoOpenBeforeMinutes ?? 60);
      responseBody.rawStoreStatus = rawStatus;
      responseBody.storeStatus = normalizeStoreStatus(rawStatus, new Date(), current?.operating_hours || tenantCtx?.operatingHours, autoMins);
    }
    const aiAssistantWriteEnabled =
      payload.aiAssistantWriteEnabled !== undefined ? Boolean(payload.aiAssistantWriteEnabled) : undefined;
    if (aiAssistantWriteEnabled !== undefined) {
      responseBody.aiAssistantWriteEnabled = aiAssistantWriteEnabled;
    }
    return json(responseBody);
  } catch (e: any) {
    if (e instanceof ScheduleIntegrityError) return json({ error: e.message, conflicts: e.conflicts }, e.status);
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error('[updateConfig] Error:', e);
    return json({ error: e.message }, 500);
  }
}
