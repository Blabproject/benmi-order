import { Env } from '../types/env';

export const POWER_USER_AUTH_ID = 'pos_power_user';
export const POWER_USER_MIN_LENGTH = 12;
export const POWER_USER_MAX_LENGTH = 128;
export const POWER_USER_PBKDF2_ITERATIONS = 100000;
export const POWER_USER_SESSION_TTL_MS = 4 * 3600 * 1000;
export const POWER_USER_PIN_HASH_PREFIX = 'power_user:v';
export const POWER_USER_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const POWER_USER_RATE_LIMIT_MAX_FAILURES = 10;

export interface PowerUserAuthConfig {
  id: string;
  password_hash: string;
  password_salt: string;
  hash_iterations: number;
  hash_version: number;
  is_enabled: number;
  updated_by: string;
  updated_at: string;
  created_at: string;
}

export interface PowerUserAuditLogInput {
  event_type:
    | 'login_success'
    | 'login_failed'
    | 'password_rotated'
    | 'status_changed'
    | 'sessions_revoked';
  tenant_id?: string | null;
  endpoint?: string | null;
  ip_address?: string | null;
  user_agent?: string | null;
  actor_email?: string | null;
  success?: boolean;
  detail?: Record<string, unknown> | null;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  const normalized = hex.trim().toLowerCase();
  if (!normalized || normalized.length % 2 !== 0 || !/^[0-9a-f]+$/.test(normalized)) {
    return null;
  }
  const bytes = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Constant-time byte/string equality check to avoid timing side channels. */
export function constantTimeEqualHex(a: string, b: string): boolean {
  const bytesA = hexToBytes(a);
  const bytesB = hexToBytes(b);
  if (!bytesA || !bytesB || bytesA.length !== bytesB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export function formatPowerUserSessionPinHash(hashVersion: number): string {
  return `${POWER_USER_PIN_HASH_PREFIX}${hashVersion}`;
}

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  return request.headers.get('CF-Connecting-IP') || forwarded || 'unknown';
}

export function extractUserAgent(request: Request): string {
  const ua = request.headers.get('User-Agent') || '';
  return ua.length > 512 ? ua.slice(0, 512) : ua;
}

/** Derives a PBKDF2-HMAC-SHA256 hash using Web Crypto API. */
export async function hashPowerUserPassword(
  plain: string,
  saltHex?: string,
  iterations: number = POWER_USER_PBKDF2_ITERATIONS
): Promise<{ hashHex: string; saltHex: string; iterations: number }> {
  const saltBytes = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  if (!saltBytes || saltBytes.length < 8) {
    throw new Error('INVALID_SALT');
  }
  const resolvedIterations = Math.max(1000, Math.min(Number(iterations) || POWER_USER_PBKDF2_ITERATIONS, 500000));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(plain),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations: resolvedIterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    hashHex: bytesToHex(new Uint8Array(derivedBits)),
    saltHex: bytesToHex(saltBytes),
    iterations: resolvedIterations,
  };
}

export async function verifyPowerUserPassword(
  plain: string,
  saltHex: string,
  expectedHashHex: string,
  iterations: number = POWER_USER_PBKDF2_ITERATIONS
): Promise<boolean> {
  if (!plain || !saltHex || !expectedHashHex) return false;
  try {
    const derived = await hashPowerUserPassword(plain, saltHex, iterations);
    return constantTimeEqualHex(derived.hashHex, expectedHashHex);
  } catch {
    return false;
  }
}

export function isCandidatePowerUserPassword(candidate: string): boolean {
  return (
    typeof candidate === 'string' &&
    candidate.length >= POWER_USER_MIN_LENGTH &&
    candidate.length <= POWER_USER_MAX_LENGTH
  );
}

/** Loads the singleton platform_power_user_auth row from D1. Returns null if unmigrated or missing. */
export async function getPowerUserAuthConfig(env: Env): Promise<PowerUserAuthConfig | null> {
  if (!env.DB) return null;
  try {
    const row = await env.DB.prepare(
      `SELECT id, password_hash, password_salt, hash_iterations, hash_version, is_enabled, updated_by, updated_at, created_at
       FROM platform_power_user_auth
       WHERE id = ?`
    ).bind(POWER_USER_AUTH_ID).first<PowerUserAuthConfig>();
    return row || null;
  } catch (err) {
    if (String(err).includes('no such table')) return null;
    throw err;
  }
}

export async function verifyPosPowerUserPassword(
  env: Env,
  candidate: string
): Promise<{ ok: true; hashVersion: number } | { ok: false; configuredEnabled: boolean }> {
  if (!isCandidatePowerUserPassword(candidate)) {
    return { ok: false, configuredEnabled: false };
  }
  const config = await getPowerUserAuthConfig(env);
  if (!config || Number(config.is_enabled) !== 1) {
    return { ok: false, configuredEnabled: false };
  }
  const matched = await verifyPowerUserPassword(
    candidate,
    config.password_salt,
    config.password_hash,
    Number(config.hash_iterations) || POWER_USER_PBKDF2_ITERATIONS
  );
  if (!matched) {
    return { ok: false, configuredEnabled: true };
  }
  return { ok: true, hashVersion: Number(config.hash_version) || 1 };
}

export async function recordPowerUserAuditLog(env: Env, input: PowerUserAuditLogInput): Promise<void> {
  if (!env.DB) return;
  try {
    const detailJson = input.detail ? JSON.stringify(input.detail) : null;
    await env.DB.prepare(
      `INSERT INTO pos_power_user_audit_logs
         (event_type, tenant_id, endpoint, ip_address, user_agent, actor_email, success, detail_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    ).bind(
      input.event_type,
      input.tenant_id ?? null,
      input.endpoint ?? null,
      input.ip_address ?? null,
      input.user_agent ?? null,
      input.actor_email ?? null,
      input.success === false ? 0 : 1,
      detailJson
    ).run();
  } catch (err) {
    if (!String(err).includes('no such table')) {
      console.warn('[PowerUserAuth] Failed to write audit log:', err);
    }
  }
}

export function getPowerUserRateLimitScope(request: Request): { scope: string; windowKey: number } {
  const ip = extractClientIp(request);
  return {
    scope: `pos_power_login:${ip}`,
    windowKey: Math.floor(Date.now() / POWER_USER_RATE_LIMIT_WINDOW_MS),
  };
}

export async function isLoginRateLimited(
  env: Env,
  scope: string,
  windowKey: number,
  maxFailures: number = POWER_USER_RATE_LIMIT_MAX_FAILURES
): Promise<boolean> {
  if (!env.DB) return false;
  try {
    const row = await env.DB.prepare(
      'SELECT window, count FROM payment_rate_limits WHERE scope = ?'
    ).bind(scope).first<{ window: number; count: number }>();
    return Boolean(row && Number(row.window) === windowKey && Number(row.count) >= maxFailures);
  } catch (err) {
    if (String(err).includes('no such table')) return false;
    throw err;
  }
}

export async function recordLoginFailure(env: Env, scope: string, windowKey: number): Promise<void> {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      `INSERT INTO payment_rate_limits(scope, window, count) VALUES (?, ?, 1)
       ON CONFLICT(scope) DO UPDATE SET
         count = CASE WHEN window = excluded.window THEN count + 1 ELSE 1 END,
         window = excluded.window`
    ).bind(scope, windowKey).run();
  } catch (err) {
    if (!String(err).includes('no such table')) throw err;
  }
}

export async function clearLoginFailures(env: Env, scope: string): Promise<void> {
  if (!env.DB) return;
  try {
    await env.DB.prepare('DELETE FROM payment_rate_limits WHERE scope = ?').bind(scope).run();
  } catch (err) {
    if (!String(err).includes('no such table')) throw err;
  }
}
