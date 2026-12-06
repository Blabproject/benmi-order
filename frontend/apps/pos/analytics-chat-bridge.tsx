import { StrictMode, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import '@shared/ui/tokens.css';
import './pos-analytics-chat.css';
import type { TenantPublicConfigDto } from '@shared/contracts/api';
import { translatePos, type PosLocale } from '@shared/i18n/pos-dictionary';
import { resolveWorkerBase } from '@shared/infra/http';
import { PosAnalyticsChatDrawer } from './PosAnalyticsChatDrawer';

const AI_ASSISTANT_FEATURE_KEY = 'ai_analytics_assistant';

interface PosAiBridgeWindow extends Window {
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

function getPosWindow(): PosAiBridgeWindow {
  return window as unknown as PosAiBridgeWindow;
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

function PosAiAssistantWorkspace() {
  const posWindow = getPosWindow();
  const [locale, setLocale] = useState<PosLocale>(() => readLocale());
  const [enabled, setEnabled] = useState<boolean>(() => hasAiAssistantFeature(posWindow.currentTenantFeatures));
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const syncFromWindow = (candidateFeatures?: unknown) => {
      const nextLocale = readLocale();
      const features = Array.isArray(candidateFeatures)
        ? candidateFeatures
        : posWindow.currentTenantFeatures;
      const nextEnabled = hasAiAssistantFeature(features);
      setLocale(nextLocale);
      setEnabled(nextEnabled);
      if (!nextEnabled) setOpen(false);
    };

    posWindow.openPosAiAssistant = () => {
      if (!hasAiAssistantFeature(posWindow.currentTenantFeatures)) {
        // Allow opening if config probe enabled it on state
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
          : (tenantObj?.analyticsChatEnabled ? [AI_ASSISTANT_FEATURE_KEY] : posWindow.currentTenantFeatures);
        syncFromWindow(feats);
        return res;
      } as NonNullable<PosAiBridgeWindow['applyTenantBranding']>;
      wrappedBranding.__benmiAiAssistantWrapped = true;
      posWindow.applyTenantBranding = wrappedBranding;
    }

    const prevApplyLang = posWindow.applyLanguageToDOM;
    if (typeof prevApplyLang === 'function' && !prevApplyLang.__benmiAiAssistantWrapped) {
      const wrappedLang = function patchedApplyLanguageToDOM(this: unknown, ...args: unknown[]) {
        const res = prevApplyLang.apply(this, args);
        setLocale(readLocale());
        return res;
      } as NonNullable<PosAiBridgeWindow['applyLanguageToDOM']>;
      wrappedLang.__benmiAiAssistantWrapped = true;
      posWindow.applyLanguageToDOM = wrappedLang;
    }

    syncFromWindow();

    // Fallback config check if legacy branding hasn't resolved yet
    let cancelled = false;
    if (!posWindow.__posFeaturesResolved) {
      const tenantId = readTenantId();
      const workerBase = readWorkerBase();
      const fetcher = posWindow.posApiFetch ?? window.fetch.bind(window);
      void fetcher(`${workerBase}/api/config?tenant_id=${encodeURIComponent(tenantId)}`, {
        headers: { Accept: 'application/json', 'X-Tenant-ID': tenantId },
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

  if (!enabled) return null;

  const tenantId = readTenantId();
  const workerBase = readWorkerBase();
  const fetcher = posWindow.posApiFetch ?? window.fetch.bind(window);

  return (
    <PosAnalyticsChatDrawer
      open={open}
      locale={locale}
      tenantId={tenantId}
      workerBase={workerBase}
      fetcher={fetcher}
      onClose={() => setOpen(false)}
    />
  );
}

let mountedRoot: Root | null = null;

export function mountPosAnalyticsChatBridge(
  mountEl: HTMLElement | null = document.getElementById('pos-analytics-chat-root')
): void {
  if (!mountEl) return;
  mountedRoot ??= createRoot(mountEl);
  flushSync(() => {
    mountedRoot?.render(
      <StrictMode>
        <PosAiAssistantWorkspace />
      </StrictMode>
    );
  });
}

if (typeof document !== 'undefined') {
  if (document.getElementById('pos-analytics-chat-root')) {
    mountPosAnalyticsChatBridge();
  } else {
    document.addEventListener('DOMContentLoaded', () => mountPosAnalyticsChatBridge(), { once: true });
  }
}
