import { useEffect, useState } from 'react';

const cycleMs = 4_500;

export function Workflow({ section, stage }: {
  section: HTMLElement;
  stage: HTMLElement;
}) {
  const [motionPreference] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)'));
  const [reducedMotion, setReducedMotion] = useState(() => motionPreference.matches);
  const [visible, setVisible] = useState(false);
  const [activeStep, setActiveStep] = useState(1);
  const [selectionRevision, setSelectionRevision] = useState(0);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setVisible(entry.isIntersecting);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stage]);

  useEffect(() => {
    const updatePreference = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    if (typeof motionPreference.addEventListener === 'function') {
      motionPreference.addEventListener('change', updatePreference);
      return () => motionPreference.removeEventListener('change', updatePreference);
    }
    motionPreference.addListener(updatePreference);
    return () => motionPreference.removeListener(updatePreference);
  }, [motionPreference]);

  useEffect(() => {
    if (reducedMotion || !visible) return;
    const timer = window.setInterval(() => setActiveStep(step => step % 3 + 1), cycleMs);
    return () => window.clearInterval(timer);
  }, [reducedMotion, visible, selectionRevision]);

  useEffect(() => {
    const cards = Array.from(section.querySelectorAll<HTMLButtonElement>('.workflow-step-card'));
    const badges = Array.from(stage.querySelectorAll<SVGGElement>('[data-badge-step]'));
    cards.forEach(card => { card.disabled = false; });
    badges.forEach(badge => { badge.setAttribute('tabindex', '0'); });

    function selectFrom(target: EventTarget | null) {
      if (!(target instanceof Element)) return;
      const control = target.closest<HTMLElement | SVGElement>('.workflow-step-card, [data-badge-step]');
      if (!control) return;
      const step = Number(control.dataset.step ?? control.dataset.badgeStep);
      if (step < 1 || step > 3 || !Number.isInteger(step)) return;
      setActiveStep(step);
      setSelectionRevision(revision => revision + 1);
    }

    const onClick = (event: MouseEvent) => selectFrom(event.target);
    const onFocus = (event: FocusEvent) => selectFrom(event.target);
    const onHover = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.target instanceof Element &&
          event.target.matches('.workflow-step-card')) selectFrom(event.target);
    };
    function onKey(event: KeyboardEvent) {
      if ((event.key === 'Enter' || event.key === ' ') &&
          event.target instanceof SVGElement && event.target.closest('[data-badge-step]')) {
        event.preventDefault();
        selectFrom(event.target);
      }
    }
    section.addEventListener('click', onClick);
    section.addEventListener('focusin', onFocus);
    section.addEventListener('pointerenter', onHover, true);
    section.addEventListener('keydown', onKey);
    return () => {
      section.removeEventListener('click', onClick);
      section.removeEventListener('focusin', onFocus);
      section.removeEventListener('pointerenter', onHover, true);
      section.removeEventListener('keydown', onKey);
    };
  }, [section, stage]);

  useEffect(() => {
    stage.dataset.activeStep = String(activeStep);
    stage.classList.toggle('is-paused', reducedMotion || !visible);
    for (const card of section.querySelectorAll<HTMLElement>('.workflow-step-card')) {
      const active = Number(card.dataset.step) === activeStep;
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-pressed', String(active));
    }
    for (const badge of stage.querySelectorAll<SVGElement>('[data-badge-step]')) {
      badge.setAttribute('aria-pressed', String(Number(badge.dataset.badgeStep) === activeStep));
    }
  }, [activeStep, reducedMotion, section, stage, visible]);

  return null;
}
