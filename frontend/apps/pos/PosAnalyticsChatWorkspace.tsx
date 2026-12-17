import { useEffect, useState } from 'react';
import '@shared/ui/tokens.css';
import './pos-analytics-chat.css';
import type { TenantPublicConfigDto } from '@shared/contracts/api';
import { translatePos, type PosLocale } from '@shared/i18n/pos-dictionary';
import { resolveWorkerBase } from '@shared/infra/http';
import { PosAnalyticsChatDrawer } from './PosAnalyticsChatDrawer';

const AI_ASSISTANT_FEATURE_KEY = 'ai_analytics_assistant';

interface PosAiWindow extends Window {
  WORKER_BASE?: string;
  currentLang?: string;
  currentTenantId?: string;
  currentTenantFeatures?: string[];
  __posFeaturesResolved?: boolean;
  getTenantIdFromUrl?: () => string;
  posApiFetch?: typeof fetch;
  openPosAiAssistant?: () => void;
  closePosAiAssistant?: () => void;
  togglePosAiAssistant?: () => void;
  applyTenantBranding?: ((tenant: unknown) => unknown) & {
    __benmiAiAssistantWrapped?: boolean;
  };
  applyLanguageToDOM?: ((...args: unknown[]) => unknown) & {
    __benmiAiAssistantWrapped?: boolean;
  };
}

function getPosWindow(): PosAiWindow {
  return window as unknown as PosAiWindow;
}

function readLocale(): PosLocale {
  return getPosWindow().currentLang === 'vi' ? 'vi' : 'zh-TW';
}

function readTenantId(): string {
  const posWindow = getPosWindow();
  if (typeof posWindow.getTenantIdFromUrl === 'function') {
    const fromUrl = String(posWindow.getTenantIdFromUrl() || '').trim();
    if (fromUrl) return fromUrl;
  }
  const fromGlobal = typeof posWindow.currentTenantId === 'string' ? posWindow.currentTenantId.trim() : '';
  if (fromGlobal) return fromGlobal;
  const params = new URLSearchParams(window.location.search);
  return (params.get('tenant') || params.get('tenant_id') || 'benmi').trim() || 'benmi';
}

function readWorkerBase(): string {
  const posWindow = getPosWindow();
  if (typeof posWindow.WORKER_BASE === 'string' && posWindow.WORKER_BASE.trim()) {
    return posWindow.WORKER_BASE.trim();
  }
  return resolveWorkerBase(window.location);
}

function hasAiAssistantFeature(features?: unknown): boolean {
  return Array.isArray(features) && features.includes(AI_ASSISTANT_FEATURE_KEY);
}

function syncSidebarNavEntry(enabled: boolean, open: boolean, locale: PosLocale): void {
  const nav = document.getElementById('tab-ai-assistant');
  if (!nav) return;
  const label = translatePos(locale, 'analyticsChatBtn');
  nav.hidden = !enabled;
  nav.classList.toggle('active', enabled && open);
  nav.setAttribute('aria-label', label);
  const labelEl = document.getElementById('i18n-tab-ai-assistant');
  if (labelEl && labelEl.textContent !== label) {
    labelEl.textContent = label;
  }
}

export function PosAnalyticsChatWorkspace() {
  const posWindow = getPosWindow();
  const [locale, setLocale] = useState<PosLocale>(() => readLocale());
  const [enabled, setEnabled] = useState<boolean>(() => hasAiAssistantFeature(posWindow.currentTenantFeatures));
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const syncFromWindow = (candidateFeatures?: unknown) => {
      const nextLocale = readLocale();
      const features = Array.isArray(candidateFeatures) ? candidateFeatures : posWindow.currentTenantFeatures;
      const nextEnabled = hasAiAssistantFeature(features);
      setLocale(nextLocale);
      setEnabled(nextEnabled);
      if (!nextEnabled) setOpen(false);
    };

    posWindow.openPosAiAssistant = () => {
      if (!hasAiAssistantFeature(posWindow.currentTenantFeatures)) {
        setEnabled((prev) => {
          if (prev) setOpen(true);
          return prev;
        });
        return;
      }
      setOpen(true);
    };
    posWindow.closePosAiAssistant = () => setOpen(false);
    posWindow.togglePosAiAssistant = () => {
      setOpen((prev) => !prev);
    };

    const prevApplyBranding = posWindow.applyTenantBranding;
    if (typeof prevApplyBranding === 'function' && !prevApplyBranding.__benmiAiAssistantWrapped) {
      const wrappedBranding = function patchedApplyTenantBranding(this: unknown, tenant: unknown) {
        const res = prevApplyBranding.apply(this, [tenant]);
        const tenantObj = tenant as { features?: unknown; analyticsChatEnabled?: boolean } | null;
        const feats = Array.isArray(tenantObj?.features)
          ? tenantObj?.features
          : tenantObj?.analyticsChatEnabled
            ? [AI_ASSISTANT_FEATURE_KEY]
            : posWindow.currentTenantFeatures;
        syncFromWindow(feats);
        return res;
      } as NonNullable<PosAiWindow['applyTenantBranding']>;
      wrappedBranding.__benmiAiAssistantWrapped = true;
      posWindow.applyTenantBranding = wrappedBranding;
    }

    const prevApplyLang = posWindow.applyLanguageToDOM;
    if (typeof prevApplyLang === 'function' && !prevApplyLang.__benmiAiAssistantWrapped) {
      const wrappedLang = function patchedApplyLanguageToDOM(this: unknown, ...args: unknown[]) {
        const res = prevApplyLang.apply(this, args);
        setLocale(readLocale());
        return res;
      } as NonNullable<PosAiWindow['applyLanguageToDOM']>;
      wrappedLang.__benmiAiAssistantWrapped = true;
      posWindow.applyLanguageToDOM = wrappedLang;
    }

    syncFromWindow();

    let cancelled = false;
    if (!posWindow.__posFeaturesResolved) {
      const tenantId = readTenantId();
      const workerBase = readWorkerBase();
      const fetcher = posWindow.posApiFetch ?? window.fetch.bind(window);
      void fetcher(`${workerBase}/api/config?tenant_id=${encodeURIComponent(tenantId)}`, {
        headers: { Accept: 'application/json', 'X-Tenant-ID': tenantId }
      })
        .then((res) => (res.ok ? (res.json() as Promise<TenantPublicConfigDto>) : null))
        .then((cfg) => {
          if (cancelled || !cfg) return;
          if (Array.isArray(cfg.features) && !posWindow.__posFeaturesResolved) {
            posWindow.currentTenantFeatures = cfg.features;
          }
          const ok = Boolean(cfg.analyticsChatEnabled) || hasAiAssistantFeature(cfg.features);
          setEnabled(ok);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [posWindow]);

  useEffect(() => {
    syncSidebarNavEntry(enabled, open, locale);
  }, [enabled, open, locale]);

  return (
    <div id="pos-analytics-chat-root" className="blab-modern-root">
      {enabled ? (
        <PosAnalyticsChatDrawer
          open={open}
          locale={locale}
          tenantId={readTenantId()}
          workerBase={readWorkerBase()}
          fetcher={posWindow.posApiFetch ?? window.fetch.bind(window)}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}
