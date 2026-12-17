import { useSyncExternalStore } from 'react';
import '@shared/ui/tokens.css';
import './pos-reports.css';
import type { ItemAnalyticsSummaryDto, ReportRange } from '@shared/contracts/api';
import { resolveWorkerBase } from '@shared/infra/http';
import type { PosLocale } from '@shared/i18n/pos-dictionary';
import { flushSyncSafe } from './core/flush-sync';
import { PosReportsPanel } from './PosReportsPanel';
import {
  createReportsBridgeStore,
  type FetchReportsDependencies,
  type ReportsBridgeStore
} from './reports-store';

interface PosReportsWindow extends Window {
  WORKER_BASE?: string;
  currentLang?: string;
  currentTenantId?: string;
  activeTab?: string;
  currentReportRange?: ReportRange;
  cachedReportData?: ItemAnalyticsSummaryDto | null;
  getTenantIdFromUrl?: () => string;
  openSettings?: () => void;
  posApiFetch?: typeof fetch;
  applyLanguageToDOM?: ((...args: unknown[]) => unknown) & {
    __benmiReportsWrapped?: boolean;
  };
  selectReportRange?: (range: string) => void;
  refreshReportData?: () => void;
  fetchReportData?: (range?: string, forceRefresh?: boolean) => Promise<void>;
  renderReports?: (data: ItemAnalyticsSummaryDto | null) => void;
}

function getPosWindow(): PosReportsWindow {
  return window as unknown as PosReportsWindow;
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

function buildFetchDeps(): FetchReportsDependencies {
  const posWindow = getPosWindow();
  return {
    tenantId: readTenantId(),
    workerBase: readWorkerBase(),
    fetcher: posWindow.posApiFetch ?? window.fetch.bind(window)
  };
}

let sharedReportsStore: ReportsBridgeStore | null = null;
let reportsInitialized = false;

export function initPosReportsRuntime(): ReportsBridgeStore {
  if (sharedReportsStore && reportsInitialized) return sharedReportsStore;

  const store = (sharedReportsStore ??= createReportsBridgeStore({
    initialLocale: typeof window !== 'undefined' ? readLocale() : 'zh-TW',
    initialRange: 'today'
  }));
  reportsInitialized = true;

  if (typeof window !== 'undefined') {
    const posWindow = getPosWindow();

    Object.defineProperty(posWindow, 'currentReportRange', {
      configurable: true,
      enumerable: true,
      get() {
        return store.getRange();
      },
      set(next: string) {
        flushSyncSafe(() => {
          void store.selectRange(buildFetchDeps(), next);
        });
      }
    });

    Object.defineProperty(posWindow, 'cachedReportData', {
      configurable: true,
      enumerable: true,
      get() {
        return store.getData();
      },
      set(next: ItemAnalyticsSummaryDto | null) {
        flushSyncSafe(() => {
          store.setCachedData(next);
        });
      }
    });

    posWindow.selectReportRange = (range: string) => {
      void store.selectRange(buildFetchDeps(), range);
    };

    posWindow.refreshReportData = () => {
      void store.fetchReports(buildFetchDeps(), store.getRange(), true);
    };

    posWindow.fetchReportData = async (range = 'today', forceRefresh = false) => {
      flushSyncSafe(() => {
        store.setLocale(readLocale());
      });
      await store.fetchReports(buildFetchDeps(), range, forceRefresh);
    };

    posWindow.renderReports = (data: ItemAnalyticsSummaryDto | null) => {
      flushSyncSafe(() => {
        store.setLocale(readLocale());
        store.renderReports(data);
      });
    };

    const prevApply = posWindow.applyLanguageToDOM;
    if (typeof prevApply === 'function' && !prevApply.__benmiReportsWrapped) {
      const wrappedApply = function patchedApplyLanguageToDOM(this: unknown, ...args: unknown[]) {
        const result = prevApply.apply(this, args);
        flushSyncSafe(() => {
          store.setLocale(readLocale());
        });
        return result;
      } as NonNullable<PosReportsWindow['applyLanguageToDOM']>;
      wrappedApply.__benmiReportsWrapped = true;
      posWindow.applyLanguageToDOM = wrappedApply;
    }

    if (posWindow.activeTab === 'reports') {
      void store.fetchReports(buildFetchDeps(), store.getRange(), false);
    }
  }

  return store;
}

export function PosReportsWorkspace() {
  const store = initPosReportsRuntime();
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const posWindow = getPosWindow();

  return (
    <div id="pos-reports-react-root" className="pos-reports-mount blab-modern-root">
      <PosReportsPanel
        range={snapshot.range}
        data={snapshot.data}
        rows={snapshot.rows}
        dateRangeLabel={snapshot.dateRangeLabel}
        locale={snapshot.locale}
        loading={snapshot.loading}
        error={snapshot.error}
        onSelectRange={nextRange => {
          void store.selectRange(buildFetchDeps(), nextRange);
        }}
        onRefresh={() => {
          void store.fetchReports(buildFetchDeps(), snapshot.range, true);
        }}
        onBackToSettings={() => posWindow.openSettings?.()}
      />
    </div>
  );
}
