export interface MenuAiTranslateHost {
  isTenantMultilingualEnabled?: () => boolean;
  currentTenantI18nEnabled?: boolean;
  getTenantAiTargetLocales?: () => string[];
}

export function getActiveMenuTargetLocales(host: MenuAiTranslateHost): string[] {
  if (typeof host.isTenantMultilingualEnabled === 'function' && !host.isTenantMultilingualEnabled()) {
    return [];
  }
  if (host.currentTenantI18nEnabled === false) {
    return [];
  }
  if (typeof host.getTenantAiTargetLocales === 'function') {
    const locales = host.getTenantAiTargetLocales();
    return Array.isArray(locales) ? locales : [];
  }
  return [];
}

export interface RunMenuAiTranslateOptions {
  tenantId: string;
  workerBase: string;
  targetLocales: string[];
  fetcher: (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

export async function requestMenuAiTranslate(options: RunMenuAiTranslateOptions): Promise<number> {
  const { tenantId, workerBase, targetLocales, fetcher } = options;
  const res = await fetcher(
    `${workerBase}/api/menu/ai-translate?tenant_id=${encodeURIComponent(tenantId)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': tenantId
      },
      body: JSON.stringify({
        tenant_id: tenantId,
        applyToDatabase: true,
        onlyMissing: true,
        targetLocales
      })
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    translatedCount?: number;
    persistedCount?: number;
  };
  if (!res.ok) {
    throw new Error(data.error || 'AI_TRANSLATION_FAILED');
  }
  return Number(data.translatedCount || data.persistedCount || 0);
}
