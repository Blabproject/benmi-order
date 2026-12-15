export type RuntimeRecord = Record<string, unknown>;

export function getGlobalObj(): RuntimeRecord {
  return globalThis as unknown as RuntimeRecord;
}

export function getWindowObj(): RuntimeRecord {
  return (typeof window !== 'undefined' ? window : globalThis) as unknown as RuntimeRecord;
}

export function resolveSymbol<T = unknown>(name: string): T | undefined {
  const g = getGlobalObj();
  if (g[name] !== undefined) return g[name] as T;
  const w = getWindowObj();
  if (w !== g && w[name] !== undefined) return w[name] as T;
  return undefined;
}

export function writeSymbol(name: string, value: unknown): void {
  const g = getGlobalObj();
  g[name] = value;
  const w = getWindowObj();
  if (w !== g) {
    w[name] = value;
  }
}

export function callSymbol<T = unknown>(name: string, ...args: unknown[]): T | undefined {
  const fn = resolveSymbol<(...a: unknown[]) => T>(name);
  if (typeof fn === 'function') {
    return fn(...args);
  }
  return undefined;
}
