import { posAudioController } from '../lib/orders-audio';

function getRuntimeGlobal(): Record<string, unknown> {
  return globalThis as unknown as Record<string, unknown>;
}

function getRuntimeWindow(): Record<string, unknown> {
  return (typeof window !== 'undefined' ? window : globalThis) as unknown as Record<string, unknown>;
}

function callGlobalFn(name: string, ...args: unknown[]): unknown {
  const g = getRuntimeGlobal();
  if (typeof g[name] === 'function') {
    return (g[name] as (...a: unknown[]) => unknown)(...args);
  }
  const w = getRuntimeWindow();
  if (typeof w[name] === 'function') {
    return (w[name] as (...a: unknown[]) => unknown)(...args);
  }
  return undefined;
}

export async function startOrderShift(): Promise<void> {
  const w = getRuntimeWindow();
  const g = getRuntimeGlobal();
  w.__posShiftStarted = true;
  if (g !== w) g.__posShiftStarted = true;
  await posAudioController.unlockSound();
  posAudioController.playAlarmCycle();
  if (typeof document !== 'undefined') {
    const modal = document.getElementById('startShiftModal');
    if (modal) modal.style.display = 'none';
  }
  callGlobalFn('updateNewAlert');
}

export function checkInitialSessionModal(): void {
  const isLocked = callGlobalFn('isPosAuthLocked');
  if (isLocked) return;
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('startShiftModal');
  if (modal) {
    modal.style.display = 'flex';
    const btn = document.getElementById('i18n-btn-start-shift');
    if (btn && typeof btn.focus === 'function') btn.focus();
  }
}

let unlockListenersAttached = false;

export function installPosAudioGlobals(): void {
  if (!unlockListenersAttached && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    unlockListenersAttached = true;
    posAudioController.attachUnlockListeners(document);
  }

  const bindings: Record<string, unknown> = {
    unlockSound: () => posAudioController.unlockSound(),
    stopContinuousAlarm: () => posAudioController.stopContinuousAlarm(),
    startContinuousAlarm: () => posAudioController.startContinuousAlarm(),
    playNewOrderSound: () => posAudioController.playNewOrderSound(),
    playAlarmCycle: () => posAudioController.playAlarmCycle(),
    playTone: (freq: number, dur: number, type?: OscillatorType, vol?: number) =>
      posAudioController.playTone(freq, dur, type, vol),
    testSound: () => posAudioController.testSound(),
    startOrderShift,
    checkInitialSessionModal
  };

  const g = getRuntimeGlobal();
  const w = getRuntimeWindow();
  Object.assign(g, bindings);
  if (w !== g) {
    Object.assign(w, bindings);
  }
}
