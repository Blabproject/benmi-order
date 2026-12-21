const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Adds progressive scroll-reveal transitions to `[data-reveal-group]` and standalone
 * `[data-reveal]` targets while guaranteeing all content stays visible if JS or motion is disabled.
 */
export function initScrollReveals(): () => void {
  const groups = [...document.querySelectorAll<HTMLElement>('[data-reveal-group]')];
  const standalone = [...document.querySelectorAll<HTMLElement>('[data-reveal]')].filter(
    node => !node.closest('[data-reveal-group]'),
  );
  const allTargets = [...document.querySelectorAll<HTMLElement>('[data-reveal]')];
  if (!allTargets.length || !('IntersectionObserver' in window)) return () => {};

  const motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);
  const root = document.documentElement;
  let observer: IntersectionObserver | null = null;

  if (!CSS.supports('transition-delay: calc(sibling-index() * 0.08s)')) {
    for (const group of groups) {
      const items = [...group.querySelectorAll<HTMLElement>('[data-reveal]')];
      items.forEach((item, index) => {
        item.style.setProperty('--reveal-index', String(index + 1));
      });
    }
  }

  const revealGroup = (group: HTMLElement): void => {
    group.querySelectorAll<HTMLElement>('[data-reveal]').forEach(item => {
      item.classList.add('is-revealed');
    });
  };

  const revealAll = (): void => {
    root.classList.remove('has-reveal');
    allTargets.forEach(node => node.classList.add('is-revealed'));
    observer?.disconnect();
    observer = null;
  };

  const setup = (): void => {
    if (motionQuery.matches) {
      revealAll();
      return;
    }

    const vh = window.innerHeight || 900;
    const pendingGroups: HTMLElement[] = [];
    const pendingStandalone: HTMLElement[] = [];

    // Reveal above-the-fold targets synchronously before enabling `.has-reveal`
    // so hero headings and copy never paint at `opacity: 0` (preserving LCP).
    for (const group of groups) {
      if (group.getBoundingClientRect().top < vh * 0.96) {
        revealGroup(group);
      } else {
        pendingGroups.push(group);
      }
    }
    for (const node of standalone) {
      if (node.getBoundingClientRect().top < vh * 0.96) {
        node.classList.add('is-revealed');
      } else {
        pendingStandalone.push(node);
      }
    }

    if (!pendingGroups.length && !pendingStandalone.length) return;

    root.classList.add('has-reveal');
    observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target as HTMLElement;
          if (target.hasAttribute('data-reveal-group')) {
            revealGroup(target);
          } else {
            target.classList.add('is-revealed');
          }
          observer?.unobserve(target);
        }
      },
      { threshold: 0.05, rootMargin: '0px 0px -24px 0px' },
    );

    for (const group of pendingGroups) observer.observe(group);
    for (const node of pendingStandalone) observer.observe(node);
  };

  const onMotionChange = (event: MediaQueryListEvent): void => {
    if (event.matches) revealAll();
  };

  motionQuery.addEventListener('change', onMotionChange);
  setup();

  return () => {
    observer?.disconnect();
    motionQuery.removeEventListener('change', onMotionChange);
  };
}

/**
 * Cycles hero emphasis phrases vertically inside a clip-masked `inline-grid` slot
 * without causing layout shifts, pausing when off-screen or under reduced motion.
 */
export function initRotatingPhrases(): () => void {
  const targets = [...document.querySelectorAll<HTMLElement>('[data-rotating-phrases]')];
  if (!targets.length) return () => {};

  const motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);
  const cleanups: Array<() => void> = [];

  for (const el of targets) {
    const initial = el.textContent?.trim() ?? '';
    const rawList = (el.getAttribute('data-rotating-phrases') ?? '')
      .split('|')
      .map(item => item.trim())
      .filter(Boolean);
    const phrases = [initial, ...rawList.filter(item => item !== initial)].filter(Boolean);
    if (phrases.length < 2) continue;

    el.setAttribute('aria-label', initial);
    const visual = document.createElement('span');
    visual.className = 'rotating-phrase-track';
    visual.setAttribute('aria-hidden', 'true');

    const items = phrases.map((phrase, idx) => {
      const span = document.createElement('span');
      span.className = idx === 0 ? 'rotating-phrase-item is-active' : 'rotating-phrase-item';
      span.textContent = phrase;
      visual.append(span);
      return span;
    });

    el.textContent = '';
    el.append(visual);

    let activeIndex = 0;
    let timer = 0;
    let inView = true;

    const resetToFirst = (): void => {
      items.forEach((item, idx) => {
        item.classList.remove('is-leaving');
        item.classList.toggle('is-active', idx === 0);
      });
      activeIndex = 0;
    };

    const advance = (): void => {
      const prev = items[activeIndex];
      const nextIndex = (activeIndex + 1) % items.length;
      const next = items[nextIndex];
      if (!prev || !next) return;

      prev.classList.remove('is-active');
      prev.classList.add('is-leaving');
      next.classList.remove('is-leaving');
      // Force reflow so the entering item transitions cleanly from below.
      void next.offsetHeight;
      next.classList.add('is-active');
      activeIndex = nextIndex;
    };

    const stop = (): void => {
      if (timer) {
        window.clearInterval(timer);
        timer = 0;
      }
    };

    const sync = (): void => {
      if (motionQuery.matches) {
        stop();
        resetToFirst();
        return;
      }
      if (!inView || document.hidden) {
        stop();
        return;
      }
      if (!timer) {
        timer = window.setInterval(advance, 3200);
      }
    };

    let io: IntersectionObserver | null = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(entries => {
        inView = Boolean(entries[0]?.isIntersecting);
        sync();
      });
      io.observe(el);
    }

    const onVisibility = (): void => sync();
    const onMotionChange = (): void => sync();

    document.addEventListener('visibilitychange', onVisibility);
    motionQuery.addEventListener('change', onMotionChange);
    sync();

    cleanups.push(() => {
      stop();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      motionQuery.removeEventListener('change', onMotionChange);
    });
  }

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
