import { getMyOrdersWindow, type MyOrdersApiError } from './types';

export function accessToken(): string | null {
  try {
    const liff = getMyOrdersWindow().liff;
    return liff?.isLoggedIn?.() ? (liff.getAccessToken?.() || null) : null;
  } catch {
    return null;
  }
}

export function getTenantId(): string {
  const w = getMyOrdersWindow();
  return typeof w.getTenantIdFromUrl === 'function' ? w.getTenantIdFromUrl() : '';
}

export async function request<T>(
  path: string,
  params: Record<string, string> = {},
  body?: unknown
): Promise<T> {
  const token = accessToken();
  if (!token) throw new Error('LINE_LOGIN_REQUIRED');
  const w = getMyOrdersWindow();
  const tenant = getTenantId();
  const query = new URLSearchParams({ tenant_id: tenant, ...params });
  const timeout = typeof w.createCheckoutTimeoutSignal === 'function'
    ? w.createCheckoutTimeoutSignal(12000)
    : (() => {
        const controller = new AbortController();
        const id = window.setTimeout(() => controller.abort(), 12000);
        return { signal: controller.signal, clear: () => window.clearTimeout(id) };
      })();
  const workerBase = w.WORKER_BASE || '';
  const response = await fetch(workerBase + '/api/customer/orders' + path + '?' + query, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + token,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: timeout.signal,
  }).finally(timeout.clear);
  const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (token !== accessToken() || tenant !== getTenantId()) throw new Error('LINE_LOGIN_REQUIRED');
  if (!response.ok) {
    const err = new Error(typeof result.code === 'string' ? result.code : 'ORDERS_UNAVAILABLE') as MyOrdersApiError;
    err.result = result;
    throw err;
  }
  return result as T;
}
