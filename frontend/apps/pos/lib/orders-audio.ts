export interface PosAudioContextLike {
  readonly state: AudioContextState | string;
  readonly destination: AudioDestinationNode;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
}

export interface PosAudioController {
  unlockSound: () => Promise<void>;
  stopContinuousAlarm: () => void;
  startContinuousAlarm: () => void;
  playNewOrderSound: () => Promise<void>;
  playAlarmCycle: () => void;
  playTone: (frequency: number, durationMs: number, type?: OscillatorType, volume?: number) => void;
  testSound: () => Promise<void>;
  isUnlocked: () => boolean;
  attachUnlockListeners: (target?: Pick<Document, 'addEventListener' | 'removeEventListener'>) => () => void;
}

export interface PosAudioControllerOptions {
  getAudioContextConstructor?: () => (new () => PosAudioContextLike) | undefined;
  onError?: (context: string, error: unknown) => void;
}

function defaultGetAudioContextConstructor(): (new () => PosAudioContextLike) | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as Window & {
    AudioContext?: new () => PosAudioContextLike;
    webkitAudioContext?: new () => PosAudioContextLike;
  };
  return win.AudioContext || win.webkitAudioContext;
}

export function createPosAudioController(options: PosAudioControllerOptions = {}): PosAudioController {
  const getAudioCtor = options.getAudioContextConstructor ?? defaultGetAudioContextConstructor;
  const onError = options.onError ?? ((context, error) => console.error(context, error));

  let soundUnlocked = false;
  let audioCtx: PosAudioContextLike | null = null;
  let alarmIntervalId: ReturnType<typeof setInterval> | null = null;
  let alarmTimeoutIds: Array<ReturnType<typeof setTimeout>> = [];

  function ensureAudioContext(): PosAudioContextLike | null {
    const AudioContextCtor = getAudioCtor();
    if (!AudioContextCtor) return null;
    if (!audioCtx) {
      audioCtx = new AudioContextCtor();
    }
    return audioCtx;
  }

  function clearAlarmTimeouts(): void {
    for (const id of alarmTimeoutIds) {
      clearTimeout(id);
    }
    alarmTimeoutIds = [];
  }

  function playTone(
    frequency: number,
    durationMs: number,
    type: OscillatorType = 'square',
    volume = 0.22
  ): void {
    if (!audioCtx || audioCtx.state !== 'running') return;
    const oscillator = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.value = volume;

    oscillator.connect(gain);
    gain.connect(audioCtx.destination);

    oscillator.start();
    setTimeout(() => {
      try {
        oscillator.stop();
      } catch {
        // Ignore already-stopped oscillator errors.
      }
    }, durationMs);
  }

  function playAlarmCycle(): void {
    clearAlarmTimeouts();
    playTone(880, 250, 'square', 0.22);
    alarmTimeoutIds.push(setTimeout(() => playTone(1040, 250, 'square', 0.22), 320));
    alarmTimeoutIds.push(setTimeout(() => playTone(880, 320, 'square', 0.24), 680));
  }

  async function unlockSound(): Promise<void> {
    soundUnlocked = true;
    try {
      const ctx = ensureAudioContext();
      if (ctx && ctx.state === 'suspended') {
        await ctx.resume();
      }
    } catch (error) {
      onError('unlockSound failed:', error);
    }
  }

  function stopContinuousAlarm(): void {
    if (alarmIntervalId !== null) {
      clearInterval(alarmIntervalId);
      alarmIntervalId = null;
    }
    clearAlarmTimeouts();
  }

  function startContinuousAlarm(): void {
    if (!soundUnlocked) return;
    try {
      const ctx = ensureAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    } catch (error) {
      onError('Failed to resume audioCtx:', error);
    }
    if (alarmIntervalId !== null) return;
    playAlarmCycle();
    alarmIntervalId = setInterval(() => {
      if (audioCtx && audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      playAlarmCycle();
    }, 2200);
  }

  async function playNewOrderSound(): Promise<void> {
    if (!soundUnlocked) return;
    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      playAlarmCycle();
    } catch (error) {
      onError('playNewOrderSound failed:', error);
    }
  }

  async function testSound(): Promise<void> {
    await unlockSound();
    await playNewOrderSound();
  }

  function attachUnlockListeners(
    target: Pick<Document, 'addEventListener' | 'removeEventListener'> | undefined =
      typeof document !== 'undefined' ? document : undefined
  ): () => void {
    if (!target) return () => {};
    const events: ReadonlyArray<'click' | 'touchstart' | 'keydown'> = ['click', 'touchstart', 'keydown'];
    const listener = () => {
      void unlockSound();
    };
    for (const eventName of events) {
      target.addEventListener(eventName, listener, { once: true });
    }
    return () => {
      for (const eventName of events) {
        target.removeEventListener(eventName, listener);
      }
    };
  }

  return {
    unlockSound,
    stopContinuousAlarm,
    startContinuousAlarm,
    playNewOrderSound,
    playAlarmCycle,
    playTone,
    testSound,
    isUnlocked: () => soundUnlocked,
    attachUnlockListeners
  };
}

export const posAudioController = createPosAudioController();
