import { Env } from '../types/env';
import { json } from '../utils/http';
import { getTenantId } from './menu';
import { resolveTenantContext } from './tenant';
import { TenantContext } from '../types/tenant';
import { createTenantRepository } from '../repositories';
import {
  clearLoginFailures,
  extractClientIp,
  extractUserAgent,
  getPowerUserRateLimitScope,
  isCandidatePowerUserPassword,
  isLoginRateLimited,
  recordLoginFailure,
  recordPowerUserAuditLog,
  verifyPosPowerUserPassword,
} from './power-user-auth';

export const DEFAULT_PASSWORD = "88888888";

export async function getStoredPassword(env: Env, tenantId: string, tenantCtx?: TenantContext | null): Promise<string> {
  const repo = createTenantRepository(env.DB, env.ORDER_STATE, env);
  return repo.getStorePassword(tenantId, tenantCtx?.defaultPassword || DEFAULT_PASSWORD);
}

export async function handleAuth(request: Request, env: Env, url?: URL, tenantCtx?: TenantContext | null): Promise<Response> {
  const reqUrl = url || new URL(request.url);
  let password: string | null = null;
  let tenantId = reqUrl.searchParams.get("tenant_id") || reqUrl.searchParams.get("tenant") || tenantCtx?.tenantId || getTenantId(request);

  if (request.method === "GET") {
    password = reqUrl.searchParams.get("pw");
  } else {
    const body: any = await request.json().catch(() => ({}));
    password = body.password;
    if (body.tenant_id) tenantId = body.tenant_id;
  }
  if (!password) return json({ ok: false, error: "no_password", message: "請提供管理 PIN 碼" }, 400);
  if (!tenantId) return json({ ok: false, error: "no_tenant", message: "請提供門市代碼" }, 400);

  // 1. Mandatory Tenant Verification: Ensure tenant exists in D1 database and is active
  if (!tenantCtx || tenantCtx.tenantId !== tenantId) {
    tenantCtx = await resolveTenantContext(tenantId, env);
  }
  if (!tenantCtx) {
    return json({ ok: false, error: "invalid_tenant", message: `門市代碼 '${tenantId}' 不存在或已停用` }, 404);
  }

  // 2. Validate Password against Store PIN (and Power User ONLY on POST)
  const stored = await getStoredPassword(env, tenantId, tenantCtx);
  if (password !== stored) {
    if (request.method === 'POST' && typeof password === 'string' && isCandidatePowerUserPassword(password)) {
      const powerUserScope = getPowerUserRateLimitScope(request);
      if (await isLoginRateLimited(env, powerUserScope.scope, powerUserScope.windowKey)) {
        return json(
          { ok: false, error: "POS_LOGIN_RATE_LIMIT", message: "錯誤次數過多，請稍後再試" },
          429
        );
      }

      const powerResult = await verifyPosPowerUserPassword(env, password);
      if (powerResult.ok) {
        await clearLoginFailures(env, powerUserScope.scope);
        await recordPowerUserAuditLog(env, {
          event_type: 'login_success',
          tenant_id: tenantCtx.tenantId,
          endpoint: '/api/auth',
          ip_address: extractClientIp(request),
          user_agent: extractUserAgent(request),
          success: true,
        });
        return json({
          ok: true,
          tenant_id: tenantCtx.tenantId,
          brand_name: tenantCtx.brandName,
          auth_mode: 'power_user'
        });
      }

      await recordLoginFailure(env, powerUserScope.scope, powerUserScope.windowKey);
      if (powerResult.configuredEnabled) {
        await recordPowerUserAuditLog(env, {
          event_type: 'login_failed',
          tenant_id: tenantCtx.tenantId,
          endpoint: '/api/auth',
          ip_address: extractClientIp(request),
          user_agent: extractUserAgent(request),
          success: false,
        });
      }
    }
    return json({ ok: false, error: "invalid_password", message: "管理 PIN 碼錯誤" }, 401);
  }

  return json({
    ok: true,
    tenant_id: tenantCtx.tenantId,
    brand_name: tenantCtx.brandName,
    auth_mode: 'store_pin'
  });
}

export async function handleAuthChange(request: Request, env: Env, tenantCtx?: TenantContext | null): Promise<Response> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ ok: false, error: "Missing fields" }, 400);
  }
  const current = "current" in body ? body.current : undefined;
  const newPassword = "newPassword" in body ? body.newPassword : undefined;
  const tenant_id = "tenant_id" in body ? body.tenant_id : undefined;
  if (typeof current !== "string" || !current) return json({ ok: false, error: "Missing fields" }, 400);
  if (typeof newPassword !== "string" || newPassword !== newPassword.trim() || !/^[0-9]{4,8}$/.test(newPassword)) {
    return json({ ok: false, error: "INVALID_NEW_PIN" }, 400);
  }
  if (tenant_id !== undefined && (typeof tenant_id !== "string" || !tenant_id)) {
    return json({ ok: false, error: "no_tenant" }, 400);
  }
  
  const tenantId = tenant_id || tenantCtx?.tenantId || getTenantId(request);
  if (!tenantCtx || tenantCtx.tenantId !== tenantId) {
    tenantCtx = await resolveTenantContext(tenantId, env);
  }
  if (!tenantCtx) {
    return json({ ok: false, error: "invalid_tenant", message: `門市代碼 '${tenantId}' 不存在或已停用` }, 404);
  }

  // The repository permits missing KV for read-only/default-password callers.
  // A PIN change must never report success without a persistent write.
  if (!env.ORDER_STATE) return json({ ok: false, error: "PIN_STORAGE_UNAVAILABLE" }, 503);
  const repo = createTenantRepository(env.DB, env.ORDER_STATE, env);
  try {
    const stored = await repo.getStorePassword(tenantId, tenantCtx.defaultPassword || DEFAULT_PASSWORD);
    if (current !== stored) return json({ ok: false, error: "Wrong current password" }, 401);
    await repo.setStorePassword(tenantId, newPassword);
  } catch {
    return json({ ok: false, error: "PIN_STORAGE_UNAVAILABLE" }, 503);
  }
  // Revoke all active store_pin sessions for this tenant when store PIN changes
  // (Power User sessions are independent and controlled from blab-admin)
  if (env.DB) {
    try {
      await env.DB.prepare(
        "UPDATE staff_sessions SET revoked_at = datetime('now') WHERE tenant_id = ? AND revoked_at IS NULL AND (auth_mode IS NULL OR auth_mode = 'store_pin')"
      ).bind(tenantId).run();
    } catch (e) {
      if (String(e).includes('no such column') && String(e).includes('auth_mode')) {
        await env.DB.prepare(
          "UPDATE staff_sessions SET revoked_at = datetime('now') WHERE tenant_id = ? AND revoked_at IS NULL"
        ).bind(tenantId).run();
      } else {
        console.warn(`[handleAuthChange] Failed to revoke staff sessions for ${tenantId}:`, e);
      }
    }
  }

  return json({ ok: true });
}

export async function handleCreateTempLink(request: Request, env: Env, tenantCtx?: TenantContext | null): Promise<Response> {
  const { password, hours = 24, tenant_id }: any = await request.json().catch(() => ({}));

  const tenantId = tenant_id || tenantCtx?.tenantId || getTenantId(request);
  if (!tenantCtx || tenantCtx.tenantId !== tenantId) {
    tenantCtx = await resolveTenantContext(tenantId, env);
  }
  if (!tenantCtx) {
    return json({ ok: false, error: "invalid_tenant" }, 404);
  }

  const repo = createTenantRepository(env.DB, env.ORDER_STATE, env);
  const stored = await repo.getStorePassword(tenantId, tenantCtx.defaultPassword || DEFAULT_PASSWORD);
  if (password !== stored) return json({ ok: false, error: "Wrong password" }, 401);

  const ttl = Math.min(Math.max(parseInt(hours) || 24, 1), 168);
  const token = Array.from(crypto.getRandomValues(new Uint8Array(12)))
    .map(b => b.toString(16).padStart(2, "0")).join("");

  await repo.createTempLinkToken(tenantId, token, ttl * 3600);
  return json({ ok: true, token, hours: ttl });
}

export async function handleVerifyTempLink(request: Request, env: Env, tenantCtx?: TenantContext | null): Promise<Response> {
  const url = new URL(request.url);
  const token = url.searchParams.get("t");
  if (!token) return json({ ok: false });

  const tenantId = url.searchParams.get("tenant_id") || tenantCtx?.tenantId || getTenantId(request);
  const repo = createTenantRepository(env.DB, env.ORDER_STATE, env);
  const ok = await repo.verifyTempLinkToken(tenantId, token);
  return json({ ok });
}

