import {
  createScreenOrientationController,
  type PosOrientationMode,
  type PosOrientationState,
  type PosScreenOrientationPlugin
} from '../lib/screen-orientation';

function getRuntimeWindow(): Record<string, unknown> {
  return (typeof window !== 'undefined' ? window : globalThis) as unknown as Record<string, unknown>;
}

const orientationController = createScreenOrientationController({
  isNativeApp: () => {
    const w = getRuntimeWindow();
    if (typeof w.isNativeAppPlatform === 'function') {
      return Boolean((w.isNativeAppPlatform as () => unknown)());
    }
    return Boolean(w.IS_NATIVE_APP);
  },
  getPlatform: () => {
    const cap = getRuntimeWindow().Capacitor as { getPlatform?: () => string } | undefined;
    return cap?.getPlatform?.();
  },
  getPlugin: () => {
    const cap = getRuntimeWindow().Capacitor as
      | { Plugins?: { POSScreenOrientation?: PosScreenOrientationPlugin } }
      | undefined;
    return cap?.Plugins?.POSScreenOrientation;
  },
  onStateChange: () => {
    const sync = getRuntimeWindow().syncPOSSettingsView;
    if (typeof sync === 'function') {
      (sync as () => void)();
    }
  }
});

export function getPOSScreenOrientationSetting(): PosOrientationState {
  return orientationController.getState();
}

export async function loadPOSScreenOrientationSetting(): Promise<PosOrientationState> {
  return orientationController.load();
}

export async function selectPOSScreenOrientation(mode: PosOrientationMode): Promise<PosOrientationState> {
  return orientationController.select(mode);
}

export function installPosOrientationGlobals(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  const w = getRuntimeWindow();
  const bindings: Record<string, unknown> = {
    getPOSScreenOrientationSetting,
    loadPOSScreenOrientationSetting,
    selectPOSScreenOrientation
  };
  Object.assign(g, bindings);
  if (w !== g) {
    Object.assign(w, bindings);
  }
}
