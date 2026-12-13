import { describe, expect, it, vi } from 'vitest';
import { createScreenOrientationController } from './screen-orientation';

describe('createScreenOrientationController', () => {
  it('stays unavailable on web or desktop native wrappers', async () => {
    const webController = createScreenOrientationController({
      isNativeApp: () => false,
      getPlatform: () => 'web',
      getPlugin: () => undefined
    });
    expect((await webController.load()).available).toBe(false);

    const desktopController = createScreenOrientationController({
      isNativeApp: () => true,
      getPlatform: () => 'macos',
      getPlugin: () => ({ getMode: vi.fn(), setMode: vi.fn() })
    });
    expect((await desktopController.load()).available).toBe(false);
  });

  it('reports orientationUpdateRequired when native plugin methods are missing', async () => {
    const controller = createScreenOrientationController({
      isNativeApp: () => true,
      getPlatform: () => 'android',
      getPlugin: () => undefined
    });

    const state = await controller.load();
    expect(state).toEqual({
      available: true,
      selected: null,
      busy: false,
      status: 'orientationUpdateRequired'
    });
  });

  it('loads and updates orientation via native Capacitor plugin', async () => {
    const getMode = vi.fn(async () => ({ mode: 'auto' }));
    const setMode = vi.fn(async ({ mode }: { mode: string }) => ({ mode }));
    const onStateChange = vi.fn();

    const controller = createScreenOrientationController({
      isNativeApp: () => true,
      getPlatform: () => 'android',
      getPlugin: () => ({ getMode, setMode }),
      onStateChange
    });

    const loaded = await controller.load();
    expect(loaded).toEqual({
      available: true,
      selected: 'auto',
      busy: false,
      status: 'orientationDeviceHint'
    });

    const updated = await controller.select('landscape');
    expect(setMode).toHaveBeenCalledWith({ mode: 'landscape' });
    expect(updated).toEqual({
      available: true,
      selected: 'landscape',
      busy: false,
      status: 'orientationSaved'
    });
    expect(onStateChange).toHaveBeenCalled();
  });

  it('handles plugin errors gracefully', async () => {
    const controller = createScreenOrientationController({
      isNativeApp: () => true,
      getPlatform: () => 'android',
      getPlugin: () => ({
        getMode: async () => ({ mode: 'invalid' }),
        setMode: async () => ({ mode: 'portrait' })
      })
    });

    const loaded = await controller.load();
    expect(loaded.status).toBe('orientationLoadFailed');
    expect(loaded.selected).toBeNull();
  });
});
