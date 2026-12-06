import type { HistoryOrderDto } from '@shared/contracts/api';
import {
  areAllDatesExpanded,
  buildHistoryGroups,
  createInitialHistoryExpandedKeys,
  toggleAllDatesExpanded,
  toggleDateExpanded,
  type DefaultHistoryExpandMode,
  type HistoryDateGroup,
  type HistoryFilterType
} from '@shared/contracts/history-model';
import { formatOrderCode } from '@shared/contracts/order-formatters';
import type { PosLocale } from '@shared/i18n/pos-dictionary';

export interface HistorySnapshot {
  orders: HistoryOrderDto[];
  locale: PosLocale;
  loading: boolean;
  searchQuery: string;
  filterType: HistoryFilterType;
  dineInSupported: boolean;
  expandedKeys: ReadonlySet<string>;
  initialized: boolean;
  nowMs?: number;
  groups: HistoryDateGroup[];
  filteredCount: number;
  isFiltering: boolean;
  isAllExpanded: boolean;
}

export interface FetchHistoryDependencies {
  workerBase: string;
  fetcher: typeof fetch;
  now?: () => number;
}

const HISTORY_CACHE_TTL_MS = 15_000;
const FINISHED_FALLBACK_STATUSES = new Set(['PICKED_UP', 'REJECTED', 'PAID']);

export function createHistoryStore(options: {
  initialLocale?: PosLocale;
  initialDineInSupported?: boolean;
  expandMode?: DefaultHistoryExpandMode;
  nowMs?: number;
} = {}) {
  const expandMode: DefaultHistoryExpandMode = options.expandMode ?? 'latest';
  let orders: HistoryOrderDto[] = [];
  let locale: PosLocale = options.initialLocale ?? 'zh-TW';
  let loading = false;
  let searchQuery = '';
  let filterType: HistoryFilterType = 'all';
  let dineInSupported = options.initialDineInSupported ?? true;
  let expandedKeys = new Set<string>();
  let initialized = false;
  let tenantId = '';
  let sessionVersion = 0;
  let lastFetchedAt: number | undefined;
  let pending: { controller: AbortController; promise: Promise<void> } | undefined;
  let archivedOrders = new Map<string, HistoryOrderDto>();
  const recentOrders = new Map<string, HistoryOrderDto>();

  const listeners = new Set<() => void>();
  let currentSnapshot = buildSnapshot();

  function buildSnapshot(): HistorySnapshot {
    const isFiltering = Boolean(searchQuery.trim() || filterType !== 'all');
    const { filtered, groups } = buildHistoryGroups(orders, {
      filterType,
      searchQuery,
      nowMs: options.nowMs,
      formatDisplayCode: formatOrderCode
    });
    const dates = groups.map(group => group.date);
    return {
      orders,
      locale,
      loading,
      searchQuery,
      filterType,
      dineInSupported,
      expandedKeys,
      initialized,
      nowMs: options.nowMs,
      groups,
      filteredCount: filtered.length,
      isFiltering,
      isAllExpanded: areAllDatesExpanded(dates, expandedKeys, isFiltering)
    };
  }

  function emit(): void {
    currentSnapshot = buildSnapshot();
    for (const listener of listeners) {
      listener();
    }
  }

  function ensureInitialExpansion(nextOrders: readonly HistoryOrderDto[]): void {
    if (initialized) return;
    const { groups } = buildHistoryGroups(nextOrders, {
      filterType,
      searchQuery,
      nowMs: options.nowMs,
      formatDisplayCode: formatOrderCode
    });
    if (groups.length > 0) {
      expandedKeys = new Set(createInitialHistoryExpandedKeys(groups.map(g => g.date), expandMode));
      initialized = true;
    }
  }

  function updateOrders(): void {
    orders = [...archivedOrders.values(), ...recentOrders.values()];
    ensureInitialExpansion(orders);
    emit();
  }

  function setArchivedOrders(nextOrders: readonly HistoryOrderDto[]): void {
    archivedOrders = new Map(nextOrders.filter(order => order?.key).map(order => [order.key, order]));
    for (const key of archivedOrders.keys()) recentOrders.delete(key);
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getSnapshot(): HistorySnapshot {
      return currentSnapshot;
    },

    setSession(nextTenantId: string, nextSessionVersion: number): void {
      if (tenantId === nextTenantId && sessionVersion === nextSessionVersion) return;
      pending?.controller.abort();
      pending = undefined;
      tenantId = nextTenantId;
      sessionVersion = nextSessionVersion;
      lastFetchedAt = undefined;
      archivedOrders.clear();
      recentOrders.clear();
      loading = false;
      searchQuery = '';
      filterType = 'all';
      expandedKeys = new Set();
      initialized = false;
      updateOrders();
    },

    findOrder(key: string): HistoryOrderDto | undefined {
      return archivedOrders.get(key) ?? recentOrders.get(key);
    },

    receiveFinishedOrders(nextOrders: readonly HistoryOrderDto[]): void {
      if (!tenantId) return;
      let changed = false;
      for (const order of nextOrders) {
        if (!order?.key || !FINISHED_FALLBACK_STATUSES.has(order.status)) continue;
        if (archivedOrders.has(order.key) || recentOrders.get(order.key) === order) continue;
        recentOrders.set(order.key, order);
        changed = true;
      }
      if (changed) updateOrders();
    },

    setContext(nextLocale: PosLocale, isDineInSupported: boolean): void {
      locale = nextLocale;
      dineInSupported = isDineInSupported;
      if (!dineInSupported) filterType = 'all';
      emit();
    },

    setSearchQuery(value: string): void {
      const normalized = String(value ?? '');
      if (searchQuery === normalized) return;
      searchQuery = normalized;
      emit();
    },

    clearSearch(): void {
      if (!searchQuery) return;
      searchQuery = '';
      emit();
    },

    setFilterType(type: HistoryFilterType | string): void {
      const target: HistoryFilterType =
        type === 'dine_in' || type === 'takeaway' ? type : 'all';
      const next = filterType === target && target !== 'all' ? 'all' : target;
      if (filterType === next) return;
      filterType = next;
      emit();
    },

    clearAllFilters(): void {
      if (!searchQuery && filterType === 'all') return;
      searchQuery = '';
      filterType = 'all';
      emit();
    },

    toggleDateGroup(date: string): void {
      const isFiltering = Boolean(searchQuery.trim() || filterType !== 'all');
      expandedKeys = toggleDateExpanded(expandedKeys, date, isFiltering);
      initialized = true;
      emit();
    },

    toggleAllGroups(): void {
      const isFiltering = Boolean(searchQuery.trim() || filterType !== 'all');
      const dates = currentSnapshot.groups.map(group => group.date);
      expandedKeys = toggleAllDatesExpanded(expandedKeys, dates, isFiltering);
      initialized = true;
      emit();
    },

    fetchHistoryOrders(deps: FetchHistoryDependencies, force = false): Promise<void> {
      if (!tenantId) return Promise.resolve();
      if (pending) return pending.promise;

      const now = (deps.now ?? Date.now)();
      if (!force && lastFetchedAt !== undefined && now - lastFetchedAt < HISTORY_CACHE_TTL_MS) {
        return Promise.resolve();
      }

      const controller = new AbortController();
      const url = `${deps.workerBase}/api/orders/history-all?tenant_id=${encodeURIComponent(tenantId)}&_t=${now}`;
      const promise = Promise.resolve().then(async () => {
        if (controller.signal.aborted) return;
        try {
          const response = await deps.fetcher(url, { signal: controller.signal });
          if (!response.ok || controller.signal.aborted) return;
          const data: unknown = await response.json();
          if (controller.signal.aborted) return;

          const list = Array.isArray(data)
            ? data
            : data && typeof data === 'object' && 'orders' in data && Array.isArray(data.orders)
              ? data.orders
              : null;
          if (list) {
            setArchivedOrders(list);
            lastFetchedAt = (deps.now ?? Date.now)();
          }
        } catch (error) {
          if (!controller.signal.aborted) console.error('[History] Failed to fetch orders:', error);
        } finally {
          if (pending?.controller === controller) {
            pending = undefined;
            loading = false;
            updateOrders();
          }
        }
      });

      pending = { controller, promise };
      if (orders.length === 0) {
        loading = true;
        emit();
      }
      return promise;
    }
  };
}

export type HistoryStore = ReturnType<typeof createHistoryStore>;
