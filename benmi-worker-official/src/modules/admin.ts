import { Env } from '../types/env';
import { json } from '../utils/http';
import { resolveSecret } from '../utils/secrets';
import { updateOrderDomain } from './order-domain';
import { createTenantRepository } from '../repositories/tenant.repository';
import { backfillImagesFromKvToR2 } from './image';
import { manageTakeawayDevice } from './takeaway-add-ons';
import { invalidateBootstrapCache } from './bootstrap';

async function verifyAdminAuth(request: Request, env: Env): Promise<boolean> {
  const adminKeyHeader = request.headers.get("X-Admin-Key");
  const expectedKey = (await resolveSecret(env.ADMIN_API_KEY)) || "benmi_admin_secret_2026";
  return adminKeyHeader === expectedKey;
}

export async function handleAdminRoute(request: Request, env: Env, path: string): Promise<Response> {
  const domainMatch = path.match(/^\/api\/admin\/tenants\/([a-zA-Z0-9_-]+)\/order-domain$/);
  if (request.method === 'PATCH' && domainMatch) {
    // This control never accepts the legacy hardcoded admin fallback key.
    const configuredKey = await resolveSecret(env.ORDER_DOMAIN_ADMIN_KEY) || await resolveSecret(env.ADMIN_API_KEY);
    if (!configuredKey || request.headers.get('X-Admin-Key') !== configuredKey) {
      return json({ error: 'Configured admin authentication required' }, 401, { 'Cache-Control': 'no-store' });
    }
    return updateOrderDomain(request, env, domainMatch[1]);
  }
  const deviceMatch = /^\/api\/admin\/tenants\/([\w-]+)\/takeaway-devices(?:\/([\w-]+))?$/.exec(path);
  if (deviceMatch) {
    const configuredKey = await resolveSecret(env.ADMIN_API_KEY);
    if (!configuredKey || request.headers.get('X-Admin-Key') !== configuredKey) {
      return json({ code: 'ADMIN_AUTH_REQUIRED' }, 401, { 'Cache-Control': 'no-store' });
    }
    return manageTakeawayDevice(request, env, deviceMatch[1], deviceMatch[2]);
  }
  if (!(await verifyAdminAuth(request, env))) {
    return json({ error: "Unauthorized: Invalid or missing X-Admin-Key header" }, 401);
  }

  // POST /api/admin/images/backfill-r2
  if (request.method === "POST" && path === "/api/admin/images/backfill-r2") {
    return backfillImagesFromKvToR2(request, env);
  }

  const tenantRepo = createTenantRepository(env.DB, env.ORDER_STATE, env);

  // GET /api/admin/tenants
  if (request.method === "GET" && path === "/api/admin/tenants") {
    try {
      const tenants = await tenantRepo.listAdminTenants();
      return json({ tenants });
    } catch (e: any) {
      return json({ error: e.message }, 500);
    }
  }

  // PATCH /api/admin/tenants/:id/features (Manage subscription package add-ons & quotas in DB)
  const featuresMatch = path.match(/^\/api\/admin\/tenants\/([a-zA-Z0-9_-]+)\/features$/);
  if (request.method === "PATCH" && featuresMatch) {
    const tenantId = featuresMatch[1];
    try {
      const body = (await request.json().catch(() => ({}))) as {
        features?: unknown;
        add?: unknown;
        remove?: unknown;
        analytics_chat_daily_quota?: unknown;
        analytics_chat_daily_token_limit?: unknown;
        analytics_chat_monthly_token_limit?: unknown;
        analytics_chat_voice_daily_quota?: unknown;
      };
      if (body.features !== undefined && !Array.isArray(body.features)) {
        return json({ error: "INVALID_FEATURES_ARRAY" }, 400);
      }
      if (body.add !== undefined && !Array.isArray(body.add)) {
        return json({ error: "INVALID_ADD_ARRAY" }, 400);
      }
      if (body.remove !== undefined && !Array.isArray(body.remove)) {
        return json({ error: "INVALID_REMOVE_ARRAY" }, 400);
      }
      const parseOptionalInt = (raw: unknown, minAllowed: number, errorCode: string): number | undefined => {
        if (raw === undefined || raw === null) return undefined;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed < minAllowed) {
          throw new Error(errorCode);
        }
        return Math.trunc(parsed);
      };

      let dailyQuota: number | undefined;
      let dailyTokenLimit: number | undefined;
      let monthlyTokenLimit: number | undefined;
      let voiceDailyQuota: number | undefined;
      try {
        dailyQuota = parseOptionalInt(body.analytics_chat_daily_quota, 1, "INVALID_ANALYTICS_CHAT_DAILY_QUOTA");
        dailyTokenLimit = parseOptionalInt(
          body.analytics_chat_daily_token_limit,
          0,
          "INVALID_ANALYTICS_CHAT_DAILY_TOKEN_LIMIT"
        );
        monthlyTokenLimit = parseOptionalInt(
          body.analytics_chat_monthly_token_limit,
          0,
          "INVALID_ANALYTICS_CHAT_MONTHLY_TOKEN_LIMIT"
        );
        voiceDailyQuota = parseOptionalInt(
          body.analytics_chat_voice_daily_quota,
          0,
          "INVALID_ANALYTICS_CHAT_VOICE_DAILY_QUOTA"
        );
      } catch (valErr: any) {
        return json({ error: valErr?.message || "INVALID_QUOTA_PARAMETER" }, 400);
      }

      const updated = await tenantRepo.updateTenantPackages(tenantId, {
        features: Array.isArray(body.features) ? body.features.map(String) : undefined,
        add: Array.isArray(body.add) ? body.add.map(String) : undefined,
        remove: Array.isArray(body.remove) ? body.remove.map(String) : undefined,
        analyticsChatDailyQuota: dailyQuota,
        analyticsChatDailyTokenLimit: dailyTokenLimit,
        analyticsChatMonthlyTokenLimit: monthlyTokenLimit,
        analyticsChatVoiceDailyQuota: voiceDailyQuota,
      });
      if (!updated) {
        return json({ error: "Tenant not found" }, 404);
      }

      await invalidateBootstrapCache(tenantId, env);
      return json({
        success: true,
        tenant_id: tenantId,
        features: updated.features,
        analytics_chat_daily_quota: updated.analyticsChatDailyQuota,
        analytics_chat_daily_token_limit: updated.analyticsChatDailyTokenLimit,
        analytics_chat_monthly_token_limit: updated.analyticsChatMonthlyTokenLimit,
        analytics_chat_voice_daily_quota: updated.analyticsChatVoiceDailyQuota,
      });
    } catch (e: any) {
      return json({ error: e.message }, 500);
    }
  }

  // GET /api/admin/tenants/:id/ai-usage?month=YYYY-MM (Read per-tenant AI token usage ledger)
  const usageMatch = path.match(/^\/api\/admin\/tenants\/([a-zA-Z0-9_-]+)\/ai-usage$/);
  if (request.method === "GET" && usageMatch) {
    const tenantId = usageMatch[1];
    try {
      const tenantCtx = await tenantRepo.getTenantContext(tenantId);
      if (!tenantCtx) {
        return json({ error: "Tenant not found" }, 404);
      }
      const url = new URL(request.url);
      const nowTw = new Date(Date.now() + 8 * 3600000);
      const defaultMonth = `${nowTw.getUTCFullYear()}-${String(nowTw.getUTCMonth() + 1).padStart(2, "0")}`;
      const requestedMonth = String(url.searchParams.get("month") || defaultMonth).trim();
      const month = /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : defaultMonth;
      const monthStart = `${month}-01`;
      const monthEnd = `${month}-31`;

      let dailyRows: Array<{
        usage_date: string;
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
        request_count: number;
        rejected_count: number;
        voice_count: number;
        updated_at: string;
      }> = [];
      try {
        const res = await env.DB.prepare(
          `SELECT usage_date, prompt_tokens, completion_tokens, total_tokens, request_count, rejected_count, voice_count, updated_at
           FROM ai_tenant_usage_daily
           WHERE tenant_id = ? AND usage_date >= ? AND usage_date <= ?
           ORDER BY usage_date DESC`
        )
          .bind(tenantId, monthStart, monthEnd)
          .all<any>();
        dailyRows = Array.isArray(res?.results)
          ? res.results.map((r: any) => ({
              usage_date: String(r.usage_date),
              prompt_tokens: Number(r.prompt_tokens || 0),
              completion_tokens: Number(r.completion_tokens || 0),
              total_tokens: Number(r.total_tokens || 0),
              request_count: Number(r.request_count || 0),
              rejected_count: Number(r.rejected_count || 0),
              voice_count: Number(r.voice_count || 0),
              updated_at: String(r.updated_at || ""),
            }))
          : [];
      } catch (dbErr: any) {
        if (!/no such table/i.test(String(dbErr?.message || ""))) {
          throw dbErr;
        }
      }

      const totals = dailyRows.reduce(
        (acc, row) => ({
          prompt_tokens: acc.prompt_tokens + row.prompt_tokens,
          completion_tokens: acc.completion_tokens + row.completion_tokens,
          total_tokens: acc.total_tokens + row.total_tokens,
          request_count: acc.request_count + row.request_count,
          rejected_count: acc.rejected_count + row.rejected_count,
          voice_count: acc.voice_count + row.voice_count,
        }),
        { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, request_count: 0, rejected_count: 0, voice_count: 0 }
      );

      return json({
        ok: true,
        tenant_id: tenantId,
        month,
        limits: {
          analytics_chat_daily_quota: tenantCtx.analyticsChatDailyQuota ?? 50,
          analytics_chat_daily_token_limit: tenantCtx.analyticsChatDailyTokenLimit ?? 150000,
          analytics_chat_monthly_token_limit: tenantCtx.analyticsChatMonthlyTokenLimit ?? 2000000,
          analytics_chat_voice_daily_quota: tenantCtx.analyticsChatVoiceDailyQuota ?? 100,
        },
        totals,
        daily: dailyRows,
      });
    } catch (e: any) {
      return json({ error: e.message }, 500);
    }
  }

  // GET /api/admin/tenants/:id
  const getMatch = path.match(/^\/api\/admin\/tenants\/([a-zA-Z0-9_-]+)$/);
  if (request.method === "GET" && getMatch) {
    const tenantId = getMatch[1];
    try {
      const detail = await tenantRepo.getAdminTenantDetail(tenantId);
      if (!detail) return json({ error: "Tenant not found" }, 404);
      return json(detail);
    } catch (e: any) {
      return json({ error: e.message }, 500);
    }
  }

  // POST /api/admin/tenants (Create or Update tenant)
  if (request.method === "POST" && path === "/api/admin/tenants") {
    try {
      const body: any = await request.json();
      const { tenant_id, brand_name } = body;

      if (!tenant_id || !brand_name) {
        return json({ error: "Missing required fields: tenant_id and brand_name" }, 400);
      }

      if (body.default_password !== undefined && body.default_password !== null) {
        if (typeof body.default_password !== "string") {
          return json({ error: "INVALID_NEW_PIN" }, 400);
        }
        const trimmedPin = body.default_password.trim();
        if (!trimmedPin) {
          body.default_password = undefined;
        } else {
          if (!/^[0-9]{4,8}$/.test(trimmedPin)) {
            return json({ error: "INVALID_NEW_PIN" }, 400);
          }
          body.default_password = trimmedPin;
        }
      }

      await tenantRepo.saveAdminTenant(body);
      return json({ success: true, tenant_id });
    } catch (e: any) {
      console.error("[Admin API] Failed to save tenant:", e);
      return json({ error: e.message }, 500);
    }
  }

  // DELETE /api/admin/tenants/:id (Deactivate tenant)
  const deleteMatch = path.match(/^\/api\/admin\/tenants\/([a-zA-Z0-9_-]+)$/);
  if (request.method === "DELETE" && deleteMatch) {
    const tenantId = deleteMatch[1];
    try {
      await tenantRepo.deactivateTenant(tenantId);
      return json({ success: true, message: `Tenant ${tenantId} deactivated` });
    } catch (e: any) {
      return json({ error: e.message }, 500);
    }
  }

  return json({ error: "Not Found" }, 404);
}
