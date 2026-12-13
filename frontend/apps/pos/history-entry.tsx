import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '@shared/ui/tokens.css';
import '@shared/ui/tailwind.css';
import './pos-history.css';
import type { HistoryOrderDto } from '@shared/contracts/api';
import type { PosLocale } from '@shared/i18n/pos-dictionary';
import { PosHistoryPanel } from './PosHistoryPanel';
import { createHistoryStore, type HistoryStore } from './history-store';

interface PosHistoryContext {
  tenantId: string;
  sessionVersion: number;
  locale: PosLocale;
  dineInSupported: boolean;
}

interface PosHistoryController {
  syncContext(): void;
  open(force?: boolean): void;
  receiveFinishedOrders(orders: readonly HistoryOrderDto[], historyVisible: boolean): void;
  findOrder(key: string): HistoryOrderDto | undefined;
}

interface PosHistoryHost {
  connect(controller: PosHistoryController): void;
  getContext(): PosHistoryContext;
  workerBase: string;
  fetcher: typeof fetch;
  resolveOptionLabel(id: string): string | undefined;
  openReview(key: string): void;
  openSupport(): void;
}

// The classic POS bootstrap owns this lexical binding until the rest of POS is modular.
declare const posHistoryHost: PosHistoryHost;

function PosHistoryWorkspace({ store, host, mountEl }: {
  store: HistoryStore;
  host: PosHistoryHost;
  mountEl: HTMLElement;
}) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  return (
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
      resolveOptionLabel={host.resolveOptionLabel}
      onSearchChange={value => store.setSearchQuery(value)}
      onClearSearch={() => {
        store.clearSearch();
        mountEl.querySelector<HTMLInputElement>('#history-search-input')?.focus();
      }}
      onFilterChange={type => store.setFilterType(type)}
      onClearAllFilters={() => store.clearAllFilters()}
      onToggleDate={date => store.toggleDateGroup(date)}
      onToggleAll={() => store.toggleAllGroups()}
      onSelectOrder={host.openReview}
      onOpenSupport={host.openSupport}
    />
  );
}


function mountHistory(mountEl: HTMLElement, host: PosHistoryHost): void {
  const store = createHistoryStore();
  const syncSession = () => {
    const context = host.getContext();
    store.setSession(context.tenantId, context.sessionVersion);
    return context;
  };
  const syncContext = () => {
    const context = syncSession();
    store.setContext(context.locale, context.dineInSupported);
  };
  const fetchDependencies = { workerBase: host.workerBase, fetcher: host.fetcher };

  const controller: PosHistoryController = {
    syncContext,
    open(force) {
      syncContext();
      void store.fetchHistoryOrders(fetchDependencies, force);
    },
    receiveFinishedOrders(orders, historyVisible) {
      syncSession();
      store.receiveFinishedOrders(orders);
      if (historyVisible && store.getSnapshot().orders.length === 0) {
        void store.fetchHistoryOrders(fetchDependencies);
      }
    },
    findOrder(key) {
      syncSession();
      return store.findOrder(key);
    }
  };
  (window as Window & { posHistoryController?: PosHistoryController }).posHistoryController = controller;
  host.connect(controller);
  syncContext();

  createRoot(mountEl).render(
    <StrictMode>
      <PosHistoryWorkspace store={store} host={host} mountEl={mountEl} />
    </StrictMode>
  );
}

const mountEl = document.getElementById('pos-history-react-root');
if (mountEl) mountHistory(mountEl, posHistoryHost);
