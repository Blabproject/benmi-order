import { beforeEach, describe, expect, it } from 'vitest';
import { usePosSettingsStore } from './settings-store';

describe('usePosSettingsStore', () => {
  beforeEach(() => {
    usePosSettingsStore.getState().reset();
  });

  it('tracks settings section, store status, hours, and table state transitions', () => {
    const store = usePosSettingsStore.getState();
    store.setActiveCardId('setting-card-tables');
    store.setStoreStatus('busy');
    store.setPrepTimeMinutes(25);
    store.setAutoOpenBeforeMinutes(30);
    store.setScheduledPickupEnabled(true);
    store.setDineInAllowed(true);
    store.setOperatingHours({ 1: [{ start: '09:00', end: '21:00' }] });
    store.setTables([{ id: 't1', label: 'A1', sort_order: 1, is_active: 1 }]);
    store.setLoading(true);

    const next = usePosSettingsStore.getState();
    expect(next.activeCardId).toBe('setting-card-tables');
    expect(next.storeStatus).toBe('busy');
    expect(next.prepTimeMinutes).toBe(25);
    expect(next.autoOpenBeforeMinutes).toBe(30);
    expect(next.scheduledPickupEnabled).toBe(true);
    expect(next.dineInAllowed).toBe(true);
    expect(next.operatingHours[1]).toEqual([{ start: '09:00', end: '21:00' }]);
    expect(next.tables).toHaveLength(1);
    expect(next.loading).toBe(true);

    next.reset();
    expect(usePosSettingsStore.getState().activeCardId).toBe('setting-card-status');
    expect(usePosSettingsStore.getState().tables).toEqual([]);
  });
});
