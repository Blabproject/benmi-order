import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPosAudioController, type PosAudioContextLike } from './orders-audio';

function createFakeAudioContext(initialState: 'suspended' | 'running' = 'suspended') {
  const start = vi.fn();
  const stop = vi.fn();
  const connect = vi.fn();
  const ctx: PosAudioContextLike & {
    state: string;
    resume: ReturnType<typeof vi.fn>;
    startSpy: ReturnType<typeof vi.fn>;
    stopSpy: ReturnType<typeof vi.fn>;
  } = {
    state: initialState,
    destination: {} as AudioDestinationNode,
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    createOscillator: () =>
      ({
        type: 'sine',
        frequency: { value: 0 },
        connect,
        start,
        stop
      }) as unknown as OscillatorNode,
    createGain: () =>
      ({
        gain: { value: 0 },
        connect
      }) as unknown as GainNode,
    startSpy: start,
    stopSpy: stop
  };
  return ctx;
}

describe('createPosAudioController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('unlocks suspended AudioContext and plays alarm tones safely', async () => {
    const fakeCtx = createFakeAudioContext('suspended');
    const controller = createPosAudioController({
      getAudioContextConstructor: () =>
        class {
          constructor() {
            return fakeCtx;
          }
        } as unknown as new () => PosAudioContextLike
    });

    expect(controller.isUnlocked()).toBe(false);
    await controller.unlockSound();
    expect(controller.isUnlocked()).toBe(true);
    expect(fakeCtx.resume).toHaveBeenCalledTimes(1);

    await controller.playNewOrderSound();
    expect(fakeCtx.startSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    expect(fakeCtx.startSpy).toHaveBeenCalledTimes(3);
    expect(fakeCtx.stopSpy).toHaveBeenCalledTimes(3);
  });

  it('starts and stops continuous alarm interval and pending timeouts', async () => {
    const fakeCtx = createFakeAudioContext('running');
    const controller = createPosAudioController({
      getAudioContextConstructor: () =>
        class {
          constructor() {
            return fakeCtx;
          }
        } as unknown as new () => PosAudioContextLike
    });

    controller.startContinuousAlarm();
    expect(fakeCtx.startSpy).not.toHaveBeenCalled();

    await controller.unlockSound();
    controller.startContinuousAlarm();
    // Second call while active should not create a duplicate interval
    controller.startContinuousAlarm();

    expect(fakeCtx.startSpy).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2200);
    // Cycle 1: 3 starts, Cycle 2 initial tone: 1 start -> total 4
    expect(fakeCtx.startSpy).toHaveBeenCalledTimes(4);

    controller.stopContinuousAlarm();
    vi.advanceTimersByTime(5000);
    expect(fakeCtx.startSpy).toHaveBeenCalledTimes(4);
  });

  it('is a safe no-op when AudioContext is unavailable', async () => {
    const controller = createPosAudioController({
      getAudioContextConstructor: () => undefined
    });

    await expect(controller.testSound()).resolves.toBeUndefined();
    expect(controller.isUnlocked()).toBe(true);
    controller.startContinuousAlarm();
    controller.stopContinuousAlarm();
  });
});
