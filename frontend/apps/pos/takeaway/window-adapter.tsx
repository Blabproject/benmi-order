import { initTakeawayLifecycle, takeawayPosApi, type TakeawayPosApi } from './store';

export function installPosTakeawayWindowAdapter(): TakeawayPosApi {
  const win = window as unknown as Record<string, unknown>;
  win.TakeawayPOS = takeawayPosApi;
  initTakeawayLifecycle();
  return takeawayPosApi;
}

installPosTakeawayWindowAdapter();
