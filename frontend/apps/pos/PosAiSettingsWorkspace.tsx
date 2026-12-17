import { useEffect, useSyncExternalStore } from 'react';
import '@shared/ui/tokens.css';
import './pos-ai-settings.css';
import { resolveWorkerBase } from '@shared/infra/http';
import type { PosLocale } from '@shared/i18n/pos-dictionary';
import { flushSyncSafe } from './core/flush-sync';
import {
  createAiSettingsBridgeStore,
  type AiSettingsBridgeSnapshot,
  type AiSettingsBridgeStore,
  type AiSettingsFetchDependencies
} from './ai-settings-store';
import { PosAiSettingsPanel } from './PosAiSettingsPanel';

interface PosAiSettingsWindow extends Window {
  WORKER_BASE?: string;
  currentLang?: string;
  currentTenantId?: string;
  getTenantIdFromUrl?: () => string;
  posApiFetch?: typeof fetch;
  applyLanguageToDOM?: ((...args: unknown[]) => unknown) & {
    __benmiAiSettingsWrapped?: boolean;
  };
  posAISettings?: Omit<AiSettingsBridgeSnapshot, 'locale'>;
  loadAISettings?: () => Promise<void>;
  renderAISettings?: () => void;
}

function getPosWindow(): PosAiSettingsWindow {
  return window as unknown as PosAiSettingsWindow;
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

function buildFetchDeps(): AiSettingsFetchDependencies {
  const posWindow = getPosWindow();
  return {
    tenantId: readTenantId(),
    workerBase: readWorkerBase(),
    fetcher: posWindow.posApiFetch ?? window.fetch.bind(window),
    getCurrentTenantId: readTenantId
  };
}

let sharedAiSettingsStore: AiSettingsBridgeStore | null = null;
let aiSettingsInitialized = false;

export function initPosAiSettingsRuntime(): AiSettingsBridgeStore {
  if (sharedAiSettingsStore && aiSettingsInitialized) return sharedAiSettingsStore;

  const store = (sharedAiSettingsStore ??= createAiSettingsBridgeStore({
    initialLocale: typeof window !== 'undefined' ? readLocale() : 'zh-TW'
  }));
  aiSettingsInitialized = true;

  if (typeof window !== 'undefined') {
    const posWindow = getPosWindow();

    const legacyState: Omit<AiSettingsBridgeSnapshot, 'locale'> = {
      get tenantId() {
        return store.getSnapshot().tenantId;
      },
      get values() {
        return store.getSnapshot().values;
      },
      get analyticsChatEnabled() {
        return store.getSnapshot().analyticsChatEnabled;
      },
      get aiAssistantWriteEnabled() {
        return store.getSnapshot().aiAssistantWriteEnabled;
      },
      get cancellationDetection() {
        return store.getSnapshot().cancellationDetection;
      },
      get cancellationDetectionAvailable() {
        return store.getSnapshot().cancellationDetectionAvailable;
      },
      get busy() {
        return store.getSnapshot().busy;
      },
      get status() {
        return store.getSnapshot().status;
      },
      get request() {
        return store.getSnapshot().request;
      }
    };
    posWindow.posAISettings = legacyState;

    posWindow.loadAISettings = async () => {
      flushSyncSafe(() => {
        store.setLocale(readLocale());
      });
      await store.load(buildFetchDeps());
    };

    posWindow.renderAISettings = () => {
      flushSyncSafe(() => {
        store.setLocale(readLocale());
        store.triggerRender();
      });
    };

    const prevApply = posWindow.applyLanguageToDOM;
    if (typeof prevApply === 'function' && !prevApply.__benmiAiSettingsWrapped) {
      const wrappedApply = function patchedApplyLanguageToDOM(this: unknown, ...args: unknown[]) {
        const result = prevApply.apply(this, args);
        flushSyncSafe(() => {
          store.setLocale(readLocale());
        });
        return result;
      } as NonNullable<PosAiSettingsWindow['applyLanguageToDOM']>;
      wrappedApply.__benmiAiSettingsWrapped = true;
      posWindow.applyLanguageToDOM = wrappedApply;
    }
  }

  return store;
}

export function PosAiSettingsWorkspace() {
  const store = initPosAiSettingsRuntime();
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useEffect(() => {
    if (document.getElementById('setting-card-ai')?.classList.contains('active')) {
      void store.load(buildFetchDeps());
    }
  }, [store]);

  return (
    <div id="pos-ai-settings-react-root" className="pos-ai-settings-mount blab-modern-root">
      <PosAiSettingsPanel
        values={snapshot.values}
        busy={snapshot.busy}
        status={snapshot.status}
        locale={snapshot.locale}
        analyticsChatEnabled={snapshot.analyticsChatEnabled}
        aiAssistantWriteEnabled={snapshot.aiAssistantWriteEnabled}
        cancellationDetection={snapshot.cancellationDetection}
        cancellationDetectionAvailable={snapshot.cancellationDetectionAvailable}
        onToggleSetting={(key, checked) => {
          void store.toggle(buildFetchDeps(), key, checked);
        }}
        onToggleAssistantWrite={checked => {
          void store.toggleAssistantWrite(buildFetchDeps(), checked);
        }}
        onToggleCancellationDetection={checked => {
          void store.toggleCancellationDetection(buildFetchDeps(), checked);
        }}
        onRetry={() => {
          void store.load(buildFetchDeps());
        }}
      />
    </div>
  );
}
