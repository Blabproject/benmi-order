import { useRef, useSyncExternalStore } from 'react';
import '@shared/ui/tokens.css';
import '@shared/ui/tailwind.css';
import './pos-history.css';
import type { HistoryOrderDto } from '@shared/contracts/api';
import type { PosLocale } from '@shared/i18n/pos-dictionary';
import { posHistoryHost } from './core/env-and-auth';
import { PosHistoryPanel } from './PosHistoryPanel';
import { createHistoryStore, type HistoryStore } from './history-store';

interface PosHistoryController {
  syncContext(): void;
  open(force?: boolean): void;
  receiveFinishedOrders(orders: readonly unknown[], historyVisible: boolean): void;
  findOrder(key: string): HistoryOrderDto | undefined;
}

let sharedHistoryStore: HistoryStore | null = null;
let historyInitialized = false;

function getHistoryStore(): HistoryStore {
  sharedHistoryStore ??= createHistoryStore();
  return sharedHistoryStore;
}

export function initPosHistoryRuntime(): HistoryStore {
  const store = getHistoryStore();
  if (historyInitialized) return store;
  historyInitialized = true;

  const syncSession = () => {
    const context = posHistoryHost.getContext();
    store.setSession(context.tenantId, context.sessionVersion);
    return context;
  };
  const syncContext = () => {
    const context = syncSession();
    store.setContext(context.locale as PosLocale, context.dineInSupported);
  };
  const getFetchDependencies = () => ({
    workerBase: posHistoryHost.workerBase,
    fetcher: posHistoryHost.fetcher
  });

  const controller: PosHistoryController = {
    syncContext,
    open(force) {
      syncContext();
      void store.fetchHistoryOrders(getFetchDependencies(), force);
    },
    receiveFinishedOrders(orders, historyVisible) {
      syncSession();
      store.receiveFinishedOrders(orders as readonly HistoryOrderDto[]);
      if (historyVisible && store.getSnapshot().orders.length === 0) {
        void store.fetchHistoryOrders(getFetchDependencies());
      }
    },
    findOrder(key) {
      syncSession();
      return store.findOrder(key);
    }
  };

  if (typeof window !== 'undefined') {
    (window as Window & { posHistoryController?: PosHistoryController }).posHistoryController = controller;
  }
  posHistoryHost.connect(controller);
  syncContext();
  return store;
}

export function PosHistoryWorkspace() {
  const store = initPosHistoryRuntime();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  return (
    <div id="pos-history-react-root" className="pos-history-mount blab-modern-root" ref={mountRef}>
      <PosHistoryPanel
        orders={snapshot.orders}
        groups={snapshot.groups}
        filteredCount={snapshot.filteredCount}
        locale={snapshot.locale}
        loading={snapshot.loading}
        searchQuery={snapshot.searchQuery}
        filterType={snapshot.filterType}
        dineInSupported={snapshot.dineInSupported}
        expandedKeys={snapshot.expandedKeys}
        isFiltering={snapshot.isFiltering}
        isAllExpanded={snapshot.isAllExpanded}
        nowMs={snapshot.nowMs}
        resolveOptionLabel={posHistoryHost.resolveOptionLabel}
        onSearchChange={value => store.setSearchQuery(value)}
        onClearSearch={() => {
          store.clearSearch();
          mountRef.current?.querySelector<HTMLInputElement>('#history-search-input')?.focus();
        }}
        onFilterChange={type => store.setFilterType(type)}
        onClearAllFilters={() => store.clearAllFilters()}
        onToggleDate={date => store.toggleDateGroup(date)}
        onToggleAll={() => store.toggleAllGroups()}
        onSelectOrder={key => {
          posHistoryHost.openReview(key);
        }}
        onOpenSupport={() => {
          posHistoryHost.openSupport();
        }}
      />
    </div>
  );
}
