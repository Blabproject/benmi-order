/**
 * Synchronizes active section highlighting in the legal page sidebar TOC.
 * Uses native CSS scroll-target-group when available and falls back to
 * IntersectionObserver on browsers without scroll-target-group support.
 */
function initLegalTocScrollSpy(): void {
  const sidebarList = document.querySelector<HTMLElement>('.privacy-sidebar-list');
  if (!sidebarList) return;

  const links = Array.from(sidebarList.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'));
  if (links.length === 0) return;

  const linkById = new Map<string, HTMLAnchorElement>();
  const sections: HTMLElement[] = [];

  for (const link of links) {
    const hash = link.getAttribute('href');
    if (!hash || hash.length < 2) continue;
    const id = hash.slice(1);
    const section = document.getElementById(id);
    if (!section) continue;
    linkById.set(id, link);
    sections.push(section);
  }

  if (sections.length === 0) return;

  let activeId = '';

  const setActive = (id: string, useFallbackClass: boolean) => {
    if (!id || id === activeId) return;
    activeId = id;
    for (const [sectionId, link] of linkById.entries()) {
      const isCurrent = sectionId === id;
      if (isCurrent) {
        link.setAttribute('aria-current', 'location');
      } else {
        link.removeAttribute('aria-current');
      }
      if (useFallbackClass) {
        link.classList.toggle('target-current', isCurrent);
      }
    }
  };

  const supportsScrollTargetGroup =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('scroll-target-group: auto');

  if (supportsScrollTargetGroup) {
    const syncFromNative = () => {
      const current = sidebarList.querySelector<HTMLAnchorElement>('a:target-current');
      const id = current?.getAttribute('href')?.slice(1);
      if (id) setActive(id, false);
    };
    syncFromNative();
    document.addEventListener('scrollend', syncFromNative, { passive: true });
    for (const link of links) {
      link.addEventListener('click', () => {
        const id = link.getAttribute('href')?.slice(1);
        if (id) setActive(id, false);
      });
    }
    return;
  }

  // Fallback for Safari, Firefox, and older Chromium: pick the active section
  // crossing the upper reading band, handling top/bottom of page edges cleanly.
  let manualTargetUntil = 0;

  const updateFromScroll = () => {
    if (Date.now() < manualTargetUntil) return;
    const doc = document.documentElement;
    const scrollBottom = window.scrollY + window.innerHeight;
    if (scrollBottom >= doc.scrollHeight - 24) {
      const lastSection = sections[sections.length - 1];
      if (lastSection) setActive(lastSection.id, true);
      return;
    }

    const triggerY = Math.min(window.innerHeight * 0.28, 220);
    let current = sections[0];
    if (!current) return;
    for (const section of sections) {
      const top = section.getBoundingClientRect().top;
      if (top <= triggerY) {
        current = section;
      } else {
        break;
      }
    }
    setActive(current.id, true);
  };

  const visibleSections = new Set<string>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          visibleSections.add(entry.target.id);
        } else {
          visibleSections.delete(entry.target.id);
        }
      }
      if (Date.now() < manualTargetUntil) return;
      if (visibleSections.size > 0) {
        const firstVisible = sections.find((s) => visibleSections.has(s.id));
        if (firstVisible) {
          setActive(firstVisible.id, true);
          return;
        }
      }
      updateFromScroll();
    },
    {
      rootMargin: '-18% 0px -65% 0px',
      threshold: 0
    }
  );

  for (const section of sections) {
    observer.observe(section);
  }

  let rafPending = false;
  window.addEventListener(
    'scroll',
    () => {
      if (rafPending) return;
      rafPending = true;
      window.requestAnimationFrame(() => {
        rafPending = false;
        updateFromScroll();
      });
    },
    { passive: true }
  );

  for (const link of links) {
    link.addEventListener('click', () => {
      const id = link.getAttribute('href')?.slice(1);
      if (!id) return;
      manualTargetUntil = Date.now() + 650;
      setActive(id, true);
    });
  }

  updateFromScroll();
}

initLegalTocScrollSpy();
