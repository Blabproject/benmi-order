export type RuntimeEnvironment = 'dev' | 'staging' | 'prod';

export class ApiClientError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(message: string, status: number, payload: unknown = null) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.payload = payload;
  }
}

const WORKER_URLS: Record<RuntimeEnvironment, string> = {
  dev: 'https://platform-worker-dev.thuanmnc.workers.dev',
  staging: 'https://platform-worker-staging.thuanmnc.workers.dev',
  prod: 'https://benmi-worker-official.thuanmnc.workers.dev'
};

/** Resolves Worker API origin using query override or preview hostname. */
export function resolveWorkerBase(locationLike?: { hostname?: string; search?: string }): string {
  const loc = locationLike ?? (typeof window !== 'undefined' ? window.location : undefined);
  const search = String(loc?.search || '');
  const hostname = String(loc?.hostname || '');
  const params = typeof URLSearchParams === 'function' ? new URLSearchParams(search) : null;
  const envParam = params?.get('env');
  if (envParam === 'dev' || envParam === 'staging' || envParam === 'prod') {
    return WORKER_URLS[envParam];
  }
  if (hostname.startsWith('staging.') || hostname.includes('-staging.')) {
    return WORKER_URLS.staging;
  }
  if (hostname.startsWith('dev.') || hostname.includes('-dev.')) {
    return WORKER_URLS.dev;
  }
  return WORKER_URLS.prod;
}

/** Creates a timeout AbortSignal with AbortController fallback for Android WebView < 103. */
export function createTimeoutSignal(timeoutMs: number): { signal: AbortSignal | undefined; clear: () => void } {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(timeoutMs), clear: () => {} };
  }
  if (typeof AbortController === 'undefined') {
    return { signal: undefined, clear: () => {} };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/** Generates a client UUID with fallback for Android WebView < 92 or non-secure contexts. */
export function createClientUuid(prefix = 'id'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Clears child nodes without calling Element.prototype.replaceChildren (Android WebView < 86). */
export function clearElementChildren(element: Element): void {
  element.textContent = '';
}

/** Settles all promises without requiring Promise.allSettled (Android WebView < 76). */
export function allSettledSafe<T>(promises: ReadonlyArray<Promise<T>>): Promise<Array<PromiseSettledResult<T>>> {
  if (typeof Promise.allSettled === 'function') {
    return Promise.allSettled(promises);
  }
  return Promise.all(
    promises.map(promise =>
      Promise.resolve(promise).then(
        (value): PromiseFulfilledResult<T> => ({ status: 'fulfilled', value }),
        (reason: unknown): PromiseRejectedResult => ({ status: 'rejected', reason })
      )
    )
  );
}

/** Fetches JSON with timeout and structured HTTP error normalization. */
export async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<T> {
  const timeout = init.signal ? null : createTimeoutSignal(timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: init.signal ?? timeout?.signal
    });
  } finally {
    timeout?.clear();
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `HTTP_${response.status}`;
    throw new ApiClientError(errMsg, response.status, parsed);
  }

  return parsed as T;
}
