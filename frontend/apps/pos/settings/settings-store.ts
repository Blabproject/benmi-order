import { create } from 'zustand';
import type { OperatingShift } from './store-status-logic';
import type { RestaurantTableItem } from './table-qr-logic';

export type PosStoreStatus = 'open' | 'busy' | 'paused' | 'closed';

export interface PosSettingsSnapshot {
  activeCardId: string;
  storeStatus: PosStoreStatus;
  prepTimeMinutes: number;
  autoOpenBeforeMinutes: number;
  scheduledPickupEnabled: boolean;
  dineInAllowed: boolean;
  operatingHours: Record<number, OperatingShift[]>;
  tables: readonly RestaurantTableItem[];
  loading: boolean;
}

export interface PosSettingsStoreState extends PosSettingsSnapshot {
  setActiveCardId: (cardId: string) => void;
  setStoreStatus: (status: PosStoreStatus) => void;
  setPrepTimeMinutes: (minutes: number) => void;
  setAutoOpenBeforeMinutes: (minutes: number) => void;
  setScheduledPickupEnabled: (enabled: boolean) => void;
  setDineInAllowed: (allowed: boolean) => void;
  setOperatingHours: (hours: Record<number, OperatingShift[]>) => void;
  setTables: (tables: readonly RestaurantTableItem[]) => void;
  setLoading: (loading: boolean) => void;
  reset: () => void;
}

const INITIAL_SETTINGS_SNAPSHOT: PosSettingsSnapshot = {
  activeCardId: 'setting-card-status',
  storeStatus: 'open',
  prepTimeMinutes: 15,
  autoOpenBeforeMinutes: 60,
  scheduledPickupEnabled: false,
  dineInAllowed: false,
  operatingHours: {},
  tables: [],
  loading: false
};

export const usePosSettingsStore = create<PosSettingsStoreState>(set => ({
  ...INITIAL_SETTINGS_SNAPSHOT,
  setActiveCardId: activeCardId => set({ activeCardId }),
  setStoreStatus: storeStatus => set({ storeStatus }),
  setPrepTimeMinutes: prepTimeMinutes => set({ prepTimeMinutes }),
  setAutoOpenBeforeMinutes: autoOpenBeforeMinutes => set({ autoOpenBeforeMinutes }),
  setScheduledPickupEnabled: scheduledPickupEnabled => set({ scheduledPickupEnabled }),
  setDineInAllowed: dineInAllowed => set({ dineInAllowed }),
  setOperatingHours: operatingHours => set({ operatingHours }),
  setTables: tables => set({ tables: [...tables] }),
  setLoading: loading => set({ loading }),
  reset: () => set(INITIAL_SETTINGS_SNAPSHOT)
}));
