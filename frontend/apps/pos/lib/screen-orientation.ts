export const POS_ORIENTATION_MODES = ['auto', 'portrait', 'landscape'] as const;

export type PosOrientationMode = (typeof POS_ORIENTATION_MODES)[number];

export type PosOrientationStatusKey =
  | 'orientationDeviceHint'
  | 'orientationUpdateRequired'
  | 'orientationLoadFailed'
  | 'orientationSaved'
  | 'orientationSaveFailed';

export interface PosOrientationState {
  available: boolean;
  selected: PosOrientationMode | null;
  busy: boolean;
  status: PosOrientationStatusKey;
}

export interface PosScreenOrientationPlugin {
  getMode?: () => Promise<{ mode?: string }>;
  setMode?: (options: { mode: PosOrientationMode }) => Promise<{ mode?: string }>;
}

export interface ScreenOrientationHost {
  isNativeApp: () => boolean;
  getPlatform: () => string | undefined;
  getPlugin: () => PosScreenOrientationPlugin | undefined;
  onStateChange?: (state: PosOrientationState) => void;
}

export interface ScreenOrientationController {
  getState: () => PosOrientationState;
  load: () => Promise<PosOrientationState>;
  select: (mode: PosOrientationMode) => Promise<PosOrientationState>;
}

function isValidOrientationMode(value: unknown): value is PosOrientationMode {
  return typeof value === 'string' && POS_ORIENTATION_MODES.includes(value as PosOrientationMode);
}

function defaultHost(): ScreenOrientationHost {
  const win = typeof window !== 'undefined'
    ? (window as Window & {
        isNativeAppPlatform?: () => boolean;
        IS_NATIVE_APP?: boolean;
        Capacitor?: {
          getPlatform?: () => string;
          Plugins?: {
            POSScreenOrientation?: PosScreenOrientationPlugin;
          };
        };
      })
    : undefined;

  return {
    isNativeApp: () =>
      typeof win?.isNativeAppPlatform === 'function' ? win.isNativeAppPlatform() : Boolean(win?.IS_NATIVE_APP),
    getPlatform: () => win?.Capacitor?.getPlatform?.(),
    getPlugin: () => win?.Capacitor?.Plugins?.POSScreenOrientation
  };
}

export function createScreenOrientationController(
  host: ScreenOrientationHost = defaultHost()
): ScreenOrientationController {
  let state: PosOrientationState = {
    available: false,
    selected: null,
    busy: false,
    status: 'orientationDeviceHint'
  };

  function update(patch: Partial<PosOrientationState>): PosOrientationState {
    state = { ...state, ...patch };
    host.onStateChange?.(state);
    return state;
  }

  async function load(): Promise<PosOrientationState> {
    if (state.busy) return state;
    const platform = host.getPlatform();
    const available =
      host.isNativeApp() &&
      !(typeof platform === 'string' && ['windows', 'macos', 'linux'].includes(platform));

    if (!available) {
      return update({ available: false });
    }

    const plugin = host.getPlugin();
    if (!plugin || typeof plugin.getMode !== 'function' || typeof plugin.setMode !== 'function') {
      return update({
        available: true,
        selected: null,
        status: 'orientationUpdateRequired'
      });
    }

    update({ available: true, busy: true });
    try {
      const result = await plugin.getMode();
      if (!isValidOrientationMode(result?.mode)) {
        throw new Error('Invalid orientation response');
      }
      return update({
        selected: result.mode,
        status: 'orientationDeviceHint',
        busy: false
      });
    } catch {
      return update({
        selected: null,
        status: 'orientationLoadFailed',
        busy: false
      });
    }
  }

  async function select(mode: PosOrientationMode): Promise<PosOrientationState> {
    if (!state.available || state.busy || !state.selected || !isValidOrientationMode(mode)) {
      return state;
    }
    const plugin = host.getPlugin();
    if (!plugin || typeof plugin.setMode !== 'function') {
      return update({ status: 'orientationUpdateRequired' });
    }

    update({ busy: true });
    try {
      const result = await plugin.setMode({ mode });
      if (!isValidOrientationMode(result?.mode)) {
        throw new Error('Invalid orientation response');
      }
      return update({
        selected: result.mode,
        status: 'orientationSaved',
        busy: false
      });
    } catch {
      return update({
        status: 'orientationSaveFailed',
        busy: false
      });
    }
  }

  return {
    getState: () => state,
    load,
    select
  };
}
