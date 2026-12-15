import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { TakeawayDialogs } from './TakeawayDialogs';
import { initTakeawayLifecycle, takeawayPosApi, type TakeawayPosApi } from './store';

let dialogRoot: Root | null = null;

export function mountTakeawayDialogs(): void {
  if (typeof document === 'undefined') return;
  const mountEl = document.getElementById('pos-takeaway-dialogs-root');
  if (!mountEl) return;
  flushSync(() => {
    dialogRoot ??= createRoot(mountEl);
    dialogRoot.render(<TakeawayDialogs />);
  });
}

export function installPosTakeawayWindowAdapter(): TakeawayPosApi {
  const win = window as unknown as Record<string, unknown>;
  win.TakeawayPOS = takeawayPosApi;
  mountTakeawayDialogs();
  initTakeawayLifecycle();
  return takeawayPosApi;
}

installPosTakeawayWindowAdapter();
