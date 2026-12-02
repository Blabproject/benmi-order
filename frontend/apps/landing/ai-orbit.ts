const TWO_PI = Math.PI * 2;
const BASE_PITCH = 1.08;
const BASE_YAW = -0.32;
const DEFAULT_STATIC_PHASE = 2.2;

const ORBIT_STAGES = [
  '語音提問',
  '即時查單',
  '營收排行',
  '售完提案',
  '確認套用',
] as const;

interface OrbitParticle {
  angle: number;
  radiusFactor: number;
  zOffset: number;
  speed: number;
  size: number;
  hue: number;
}

interface OrbitRipple {
  x: number;
  y: number;
  age: number;
}

interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
  scale: number;
}

interface PointerState {
  x: number;
  y: number;
  targetTiltX: number;
  targetTiltY: number;
  smoothTiltX: number;
  smoothTiltY: number;
}

function createParticles(count: number): OrbitParticle[] {
  let seed = 1337;
  const nextRand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  return Array.from({ length: count }, () => ({
    angle: nextRand() * TWO_PI,
    radiusFactor: 1 + (nextRand() - 0.5) * 0.2 * (0.3 + nextRand() * nextRand() * 2),
    zOffset: (nextRand() - 0.5) * 0.16,
    speed: 0.05 + nextRand() * 0.09,
    size: 0.5 + nextRand() * nextRand() * 2,
    hue: nextRand(),
  }));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Mounts the interactive 3D-projected orbital particle ring behind the
 * `/ai-assistant` hero and binds pause, visibility, and reduced-motion controls.
 */
export function initAiOrbit(hero: HTMLElement): () => void {
  const canvas = hero.querySelector<HTMLCanvasElement>('.ai-orbit-canvas');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return () => {};

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ripples: OrbitRipple[] = [];
  const pointer: PointerState = {
    x: -9999,
    y: -9999,
    targetTiltX: 0,
    targetTiltY: 0,
    smoothTiltX: 0,
    smoothTiltY: 0,
  };

  let width = 0;
  let height = 0;
  let centerX = 0;
  let centerY = 0;
  let radius = 0;
  let compactLayout = false;
  let particles: OrbitParticle[] = [];

  let phase = reducedMotionQuery.matches ? DEFAULT_STATIC_PHASE : 0;
  let rafId = 0;
  let running = false;
  let lastTick = performance.now();
  let inViewport = true;
  let contentSkipped = false;
  let reducedMotion = reducedMotionQuery.matches;

  const projectPoint = (angle: number, radiusFactor: number, zOffset: number): ProjectedPoint => {
    const pitch = BASE_PITCH + pointer.smoothTiltY * 0.18;
    const yaw = BASE_YAW + pointer.smoothTiltX * 0.3;

    let px = Math.cos(angle) * radiusFactor;
    let py = Math.sin(angle) * radiusFactor;
    let pz = zOffset;

    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const nextY = py * cosPitch - pz * sinPitch;
    pz = py * sinPitch + pz * cosPitch;
    py = nextY;

    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const nextX = px * cosYaw - py * sinYaw;
    py = px * sinYaw + py * cosYaw;
    px = nextX;

    const perspective = 1 / (1 + pz * 0.35);
    return {
      x: centerX + px * radius * perspective,
      y: centerY + py * radius * perspective * 0.92,
      depth: pz,
      scale: perspective,
    };
  };

  const stageAngle = (index: number): number => -Math.PI / 2 + (index / ORBIT_STAGES.length) * TWO_PI;

  const drawFrame = (dt: number): void => {
    if (!width || !height) return;
    phase += dt;
    const tiltLerp = Math.min(1, dt * 3);
    pointer.smoothTiltX += (pointer.targetTiltX - pointer.smoothTiltX) * tiltLerp;
    pointer.smoothTiltY += (pointer.targetTiltY - pointer.smoothTiltY) * tiltLerp;

    ctx.clearRect(0, 0, width, height);

    // 1. Dashed rotating orbital ring
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(192, 239, 178, 0.28)';
    ctx.setLineDash([2, 6]);
    ctx.lineDashOffset = -phase * 14;
    ctx.beginPath();
    for (let step = 0; step <= 160; step++) {
      const pt = projectPoint((step / 160) * TWO_PI, 1, 0);
      if (step === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Travelling comet trail along the orbit
    const cometAngle = -Math.PI / 2 + ((phase * 0.16) % 1) * TWO_PI;
    for (let k = 0; k < 40; k++) {
      const pt = projectPoint(cometAngle - k * 0.018, 1, 0);
      const decay = 1 - k / 40;
      ctx.fillStyle = `rgba(220, 249, 212, ${0.52 * decay})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.2 * decay + 0.4, 0, TWO_PI);
      ctx.fill();
    }

    // 3. Orbiting particles with 3D depth shading and pointer scatter
    for (const particle of particles) {
      particle.angle += particle.speed * dt;
      const pt = projectPoint(particle.angle, particle.radiusFactor, particle.zOffset);
      let drawX = pt.x;
      let drawY = pt.y;
      const dx = drawX - pointer.x;
      const dy = drawY - pointer.y;
      const distSq = dx * dx + dy * dy;
      let pointerBoost = 0;
      if (distSq < 14400) {
        const dist = Math.sqrt(distSq) || 1;
        const push = (1 - dist / 120) * 22;
        drawX += (dx / dist) * push;
        drawY += (dy / dist) * push;
        pointerBoost = 1 - dist / 120;
      }

      const alpha = clamp(0.22 + (1 - pt.depth) * 0.3 + pointerBoost * 0.4, 0.08, 0.95);
      ctx.fillStyle =
        particle.hue > 0.82 || pointerBoost > 0.3
          ? `rgba(228, 252, 224, ${alpha})`
          : `rgba(116, 206, 128, ${alpha})`;
      ctx.beginPath();
      ctx.arc(drawX, drawY, Math.max(0.4, particle.size * pt.scale), 0, TWO_PI);
      ctx.fill();
    }

    // 4. Five numbered workflow milestones around the ring
    ctx.font = `600 ${compactLayout ? 10 : 11}px ui-monospace, "PingFang TC", "Noto Sans TC", sans-serif`;
    ctx.textBaseline = 'middle';
    const currentYaw = BASE_YAW + pointer.smoothTiltX * 0.3;

    ORBIT_STAGES.forEach((label, index) => {
      const angle = stageAngle(index);
      const pt = projectPoint(angle, 1, 0);
      let angularDist = ((cometAngle - angle) % TWO_PI + TWO_PI) % TWO_PI;
      if (angularDist > Math.PI) angularDist = TWO_PI - angularDist;
      const highlight = Math.max(0, 1 - angularDist / 0.55);

      ctx.fillStyle = 'rgba(13, 41, 34, 1)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5.5, 0, TWO_PI);
      ctx.fill();

      ctx.lineWidth = 1.25;
      ctx.strokeStyle = `rgba(192, 239, 178, ${0.46 + highlight * 0.54})`;
      ctx.stroke();

      if (highlight > 0) {
        ctx.fillStyle = `rgba(220, 249, 212, ${highlight})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.6, 0, TWO_PI);
        ctx.fill();

        ctx.strokeStyle = `rgba(160, 235, 148, ${highlight * 0.36})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 9 + highlight * 7, 0, TWO_PI);
        ctx.stroke();
      }

      const text = `0${index + 1} ${label}`;
      ctx.fillStyle = `rgba(228, 246, 230, ${0.56 + highlight * 0.44})`;
      if (compactLayout) {
        ctx.textAlign = 'center';
        const clampedX = clamp(pt.x, 54, width - 54);
        const offsetY = pt.y < centerY ? -18 : 18;
        ctx.fillText(text, clampedX, pt.y + offsetY);
      } else {
        const alignRight = Math.cos(angle - currentYaw) >= 0;
        ctx.textAlign = alignRight ? 'left' : 'right';
        ctx.fillText(text, pt.x + (alignRight ? 18 : -18), pt.y);
      }
    });

    // 5. Pointer click ripples
    for (let i = ripples.length - 1; i >= 0; i--) {
      const ripple = ripples[i];
      if (!ripple) continue;
      ripple.age += dt;
      if (ripple.age > 1.2) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(192, 239, 178, ${0.5 * (1 - ripple.age / 1.2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, 8 + ripple.age * 140, 0, TWO_PI);
      ctx.stroke();
    }
  };

  const resize = (): void => {
    const rect = hero.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    compactLayout = width < 900;
    if (compactLayout) {
      radius = Math.min(width * 0.34, 165);
      centerX = width * 0.5;
      centerY = height - radius - 72;
    } else {
      centerX = Math.min(width * 0.74, width * 0.5 + 340);
      centerY = height * 0.45;
      radius = Math.min(width * 0.19, height * 0.34, 290);
    }

    particles = createParticles(compactLayout ? 260 : 520);
    if (!running) drawFrame(0);
  };

  const step = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0, (now - lastTick) / 1000));
    lastTick = now;
    drawFrame(dt);
    if (running) {
      rafId = window.requestAnimationFrame(step);
    }
  };

  const canAnimate = (): boolean => !reducedMotion && inViewport && !contentSkipped && !document.hidden;

  const start = (): void => {
    if (running || !canAnimate()) return;
    running = true;
    lastTick = performance.now();
    rafId = window.requestAnimationFrame(step);
  };

  const stop = (): void => {
    running = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const syncPlayback = (): void => {
    if (canAnimate()) start();
    else stop();
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!running) return;
    const rect = hero.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
    pointer.targetTiltX = (pointer.x / rect.width - 0.5) * 2;
    pointer.targetTiltY = (pointer.y / rect.height - 0.5) * 2;
  };

  const onPointerLeave = (): void => {
    pointer.x = -9999;
    pointer.y = -9999;
    pointer.targetTiltX = 0;
    pointer.targetTiltY = 0;
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!running) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('a, button')) return;
    const rect = hero.getBoundingClientRect();
    ripples.push({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      age: 0,
    });
  };

  const onVisibilityChange = (): void => {
    syncPlayback();
  };

  const onReducedMotionChange = (event: MediaQueryListEvent): void => {
    reducedMotion = event.matches;
    if (reducedMotion && phase === 0) {
      phase = DEFAULT_STATIC_PHASE;
    }
    syncPlayback();
    if (!running) drawFrame(0);
  };

  const onContentVisibilityChange = (event: Event): void => {
    const cvEvent = event as Event & { skipped?: boolean };
    contentSkipped = Boolean(cvEvent.skipped);
    syncPlayback();
  };

  hero.addEventListener('pointermove', onPointerMove);
  hero.addEventListener('pointerleave', onPointerLeave);
  hero.addEventListener('pointerdown', onPointerDown);
  hero.addEventListener('contentvisibilityautostatechange', onContentVisibilityChange);
  document.addEventListener('visibilitychange', onVisibilityChange);
  reducedMotionQuery.addEventListener('change', onReducedMotionChange);

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(hero);

  let intersectionObserver: IntersectionObserver | null = null;
  if (!('contentVisibility' in document.documentElement.style)) {
    intersectionObserver = new IntersectionObserver(
      entries => {
        inViewport = Boolean(entries[0]?.isIntersecting);
        syncPlayback();
      },
      { rootMargin: '160px' },
    );
    intersectionObserver.observe(hero);
  }

  document.fonts?.ready.then(() => {
    if (!running) drawFrame(0);
  });

  resize();
  if (!reducedMotion) {
    start();
  }

  return () => {
    stop();
    resizeObserver.disconnect();
    intersectionObserver?.disconnect();
    hero.removeEventListener('pointermove', onPointerMove);
    hero.removeEventListener('pointerleave', onPointerLeave);
    hero.removeEventListener('pointerdown', onPointerDown);
    hero.removeEventListener('contentvisibilityautostatechange', onContentVisibilityChange);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
  };
}
