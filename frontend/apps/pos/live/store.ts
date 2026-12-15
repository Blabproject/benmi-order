import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { LiveDiningFilter, LiveMobileStation, PosReturnContext } from './types';

export interface PosLiveState {
  currentDiningFilter: LiveDiningFilter;
  liveDiningFeatures: string[];
  liveMobileStation: LiveMobileStation;
  liveMobileMode: boolean;
  liveMobileScrollPositions: Record<LiveMobileStation, number>;
  posReturnContext: PosReturnContext | null;
  autoAcceptingOrders: boolean;
  attemptedAutoAcceptKeys: Set<string>;
}

export function createPosLiveStore() {
  return createStore<PosLiveState>(() => ({
    currentDiningFilter: 'all',
    liveDiningFeatures: [],
    liveMobileStation: 'pending',
    liveMobileMode: false,
    liveMobileScrollPositions: { pending: 0, ready: 0 },
    posReturnContext: null,
    autoAcceptingOrders: false,
    attemptedAutoAcceptKeys: new Set<string>(),
  }));
}

export const posLiveStore = createPosLiveStore();

export function usePosLiveStore<T>(selector: (state: PosLiveState) => T): T {
  return useStore(posLiveStore, selector);
}

export function resetPosLiveStoreForTest(): void {
  posLiveStore.setState({
    currentDiningFilter: 'all',
    liveDiningFeatures: [],
    liveMobileStation: 'pending',
    liveMobileMode: false,
    liveMobileScrollPositions: { pending: 0, ready: 0 },
    posReturnContext: null,
    autoAcceptingOrders: false,
    attemptedAutoAcceptKeys: new Set<string>(),
  });
}
