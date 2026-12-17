import { posLiveStore } from './store';
import { getWindowObject, resolveSymbol, type LiveMobileStation } from './types';

const LIVE_MOBILE_QUERY = '(max-width: 680px)';
const LIVE_MOBILE_LIST_IDS: Record<LiveMobileStation, string> = {
  pending: 'list-left',
  ready: 'list-right',
};

let liveMobileMedia: MediaQueryList | null = null;
let liveMobileAnimationTimer: ReturnType<typeof setTimeout> | null = null;

function getActiveTab(): string {
  return resolveSymbol<string>('activeTab') || 'live';
}

export function isLiveMobilePortrait(): boolean {
  if (typeof document === 'undefined') return false;
  const main = document.getElementById('main-layout');
  const win = getWindowObject();
  const scale =
    typeof win.getPOSTextScale === 'function' ? (win.getPOSTextScale as () => number)() : 1;
  const panels = document.querySelectorAll('#view-live .live-split > .live-panel');
  // Measure the actual content area, including the expanded sidebar. The active
  // UI has two queues; use the rendered count so future stations obey this rule.
  const requiredWidth = panels.length * 320 * scale + 48 + (panels.length - 1) * 16;
  return (
    Boolean(liveMobileMedia && liveMobileMedia.matches) ||
    Boolean(main && main.clientWidth > 0 && main.clientWidth < requiredWidth)
  );
}

export function captureLiveScrollPositions(): void {
  const { liveMobileMode, liveMobileScrollPositions } = posLiveStore.getState();
  if (!liveMobileMode || !isLiveMobilePortrait()) return;
  (Object.entries(LIVE_MOBILE_LIST_IDS) as Array<[LiveMobileStation, string]>).forEach(
    ([station, id]) => {
      const list = document.getElementById(id);
      // Hidden queues report zero; their saved position must survive re-renders.
      if (list && list.clientHeight > 0) {
        liveMobileScrollPositions[station] = list.scrollTop;
      }
    }
  );
}

export function restoreLiveScrollPositions(): void {
  if (!isLiveMobilePortrait()) return;
  const { liveMobileScrollPositions } = posLiveStore.getState();
  (Object.entries(LIVE_MOBILE_LIST_IDS) as Array<[LiveMobileStation, string]>).forEach(
    ([station, id]) => {
      const list = document.getElementById(id);
      if (list && list.clientHeight > 0) {
        list.scrollTop = liveMobileScrollPositions[station];
      }
    }
  );
}

export function resetLiveScrollPositions(): void {
  const { liveMobileScrollPositions } = posLiveStore.getState();
  (Object.entries(LIVE_MOBILE_LIST_IDS) as Array<[LiveMobileStation, string]>).forEach(
    ([station, id]) => {
      liveMobileScrollPositions[station] = 0;
      const list = document.getElementById(id);
      if (list) list.scrollTop = 0;
    }
  );
}

export function syncLiveMobileView(): void {
  if (typeof document === 'undefined') return;
  const mobile = isLiveMobilePortrait();
  const view = document.getElementById('view-live');
  const tabs = document.getElementById('live-mobile-tabs');
  const split = view ? view.querySelector('.live-split') : null;
  if (!view || !tabs) return;

  const activeTab = getActiveTab();
  const { liveMobileStation } = posLiveStore.getState();

  // The main switchTab uses inline display:block. Override it only in mobile Live.
  view.classList.toggle('live-mobile-visible', mobile && activeTab === 'live');
  view.classList.toggle('live-adaptive-stations', mobile);
  const focusWasOnTabs = tabs.contains(document.activeElement);
  tabs.hidden = !mobile;

  if (split) {
    split.classList.toggle('station-ready', mobile && liveMobileStation === 'ready');
    split.classList.toggle('station-pending', !mobile || liveMobileStation === 'pending');
  }

  (Object.keys(LIVE_MOBILE_LIST_IDS) as LiveMobileStation[]).forEach((station) => {
    const selected = station === liveMobileStation;
    const tab = document.getElementById(`live-mobile-tab-${station}`);
    const panel = document.getElementById(`live-panel-${station}`) as HTMLElement | null;
    if (!tab || !panel) return;
    const focusWillBeHidden = mobile && !selected && panel.contains(document.activeElement);
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panel.hidden = mobile && !selected;
    panel.inert = mobile && !selected;
    if (mobile) {
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      panel.tabIndex = 0;
    } else {
      panel.removeAttribute('role');
      panel.removeAttribute('aria-labelledby');
      panel.removeAttribute('tabindex');
    }
    if (focusWillBeHidden) {
      document.getElementById(`live-mobile-tab-${liveMobileStation}`)?.focus({
        preventScroll: true,
      });
    }
    if (!mobile && focusWasOnTabs && selected && activeTab === 'live') {
      panel.tabIndex = -1;
      panel.focus({ preventScroll: true });
      panel.removeAttribute('tabindex');
    }
  });
  restoreLiveScrollPositions();
  posLiveStore.setState({ liveMobileMode: mobile });
}

export function setLiveMobileStation(station: LiveMobileStation): void {
  if (!isLiveMobilePortrait() || !Object.prototype.hasOwnProperty.call(LIVE_MOBILE_LIST_IDS, station)) {
    return;
  }
  if (posLiveStore.getState().liveMobileStation === station) return;
  captureLiveScrollPositions();
  const split = document.querySelector('#view-live .live-split');
  if (split) {
    split.classList.add('is-animating');
    if (liveMobileAnimationTimer) clearTimeout(liveMobileAnimationTimer);
    liveMobileAnimationTimer = setTimeout(() => {
      split.classList.remove('is-animating');
    }, 320);
  }
  posLiveStore.setState({ liveMobileStation: station });
  syncLiveMobileView();
}

interface SwipeGesture {
  id: number;
  x: number;
  y: number;
  startedAt: number;
  station: LiveMobileStation;
  target: Element;
  horizontal: boolean;
  moved: boolean;
  withinTapBounds: boolean;
}

export function initLiveMobileSwipe(): void {
  if (typeof document === 'undefined') return;
  const view = document.getElementById('view-live');
  if (!view) return;
  const tileSelector = '.tile[data-order-key]';
  const interactiveSelector =
    'button, a, input, select, textarea, [role="button"], [contenteditable]';
  const maxTapHorizontalDrift = 24;
  const maxTapVerticalDrift = 12;
  const maxTapDuration = 350;
  let gesture: SwipeGesture | null = null;
  let touchTarget: EventTarget | null = null;
  let suppressedClickTarget: Element | null = null;
  let suppressClickUntil = 0;

  function getSplit(): Element | null {
    return view?.querySelector('.live-split') ?? null;
  }

  function scheduleSplitAnimationCleanup(split: Element | null): void {
    if (!split) return;
    split.classList.add('is-animating');
    if (liveMobileAnimationTimer) clearTimeout(liveMobileAnimationTimer);
    liveMobileAnimationTimer = setTimeout(() => {
      split.classList.remove('is-animating');
    }, 320);
  }

  function clearGesture(): void {
    const split = getSplit();
    if (split && (gesture?.horizontal || split.classList.contains('is-swiping'))) {
      split.classList.remove('is-swiping');
      const p = document.getElementById('live-panel-pending');
      const r = document.getElementById('live-panel-ready');
      if (p) p.style.transform = '';
      if (r) r.style.transform = '';
    }
    if (touchTarget) {
      touchTarget.removeEventListener('touchmove', onTouchMove as EventListener);
      touchTarget.removeEventListener('touchend', onTouchEnd as EventListener);
      touchTarget.removeEventListener('touchcancel', clearGesture);
      touchTarget.removeEventListener('pointercancel', onPointerCancel as EventListener);
    }
    touchTarget = null;
    gesture = null;
  }

  function onPointerCancel(event: PointerEvent): void {
    if (event.pointerType === 'touch') clearGesture();
  }

  function onTouchMove(event: TouchEvent): void {
    if (!gesture) return;
    if (!isLiveMobilePortrait() || getActiveTab() !== 'live' || event.touches.length !== 1) {
      clearGesture();
      return;
    }
    const touch = event.touches[0];
    if (!touch || touch.identifier !== gesture.id) return;
    const diffX = touch.clientX - gesture.x;
    const diffY = touch.clientY - gesture.y;
    const dx = Math.abs(diffX);
    const dy = Math.abs(diffY);
    if (dy > maxTapVerticalDrift && dy >= dx) {
      clearGesture();
      return;
    }
    gesture.moved = true;
    if (dx > maxTapHorizontalDrift || dy > maxTapVerticalDrift) gesture.withinTapBounds = false;
    if ((gesture.horizontal || dx > maxTapHorizontalDrift) && dx >= dy * 1.5) {
      gesture.horizontal = true;
      if (event.cancelable) event.preventDefault();

      const split = getSplit();
      const p = document.getElementById('live-panel-pending');
      const r = document.getElementById('live-panel-ready');
      if (split && p && r) {
        split.classList.add('is-swiping', 'is-animating');
        const panelWidth = p.clientWidth || split.clientWidth || window.innerWidth;
        if (gesture.station === 'pending') {
          const offset = diffX < 0 ? diffX : diffX * 0.25;
          p.style.transform = `translate3d(${offset}px, 0, 0)`;
          r.style.transform = `translate3d(${panelWidth + offset}px, 0, 0)`;
        } else if (gesture.station === 'ready') {
          const offset = diffX > 0 ? diffX : diffX * 0.25;
          p.style.transform = `translate3d(${-panelWidth + offset}px, 0, 0)`;
          r.style.transform = `translate3d(${offset}px, 0, 0)`;
        }
      }
    }
  }

  function onTouchEnd(event: TouchEvent): void {
    const completed = gesture;
    clearGesture();
    if (!completed || event.touches.length !== 0) return;
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === completed.id);
    if (!touch) return;
    const dx = touch.clientX - completed.x;
    const dy = touch.clientY - completed.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const horizontal = absX >= absY * 1.5;
    const swipe = horizontal && absX >= 48;
    const now = Date.now();
    const elapsed = now - completed.startedAt;
    // A short horizontal drift can lose its native click before it becomes a swipe.
    const tap =
      completed.moved &&
      completed.withinTapBounds &&
      horizontal &&
      absX > 0 &&
      absX <= maxTapHorizontalDrift &&
      absY <= maxTapVerticalDrift &&
      elapsed <= maxTapDuration;
    const currentStation = posLiveStore.getState().liveMobileStation;
    const sameStation =
      (tap || swipe) &&
      getActiveTab() === 'live' &&
      currentStation === completed.station &&
      isLiveMobilePortrait();
    let tapTarget: HTMLElement | null = null;
    if (tap && sameStation && completed.target.matches(tileSelector)) {
      const releaseTarget = document.elementFromPoint(touch.clientX, touch.clientY);
      if (
        releaseTarget?.closest(tileSelector) === completed.target &&
        !releaseTarget.closest(interactiveSelector)
      ) {
        tapTarget = completed.target as HTMLElement;
      }
    }
    if (tapTarget || completed.horizontal || swipe) {
      // Suppress the native click after a handled tap or swipe.
      suppressedClickTarget = completed.target;
      suppressClickUntil = now + 400;
      if (event.cancelable) event.preventDefault();
    }
    if (tapTarget) {
      tapTarget.click();
      return;
    }
    if (!swipe || elapsed > 800 || !sameStation) {
      // Only animate snap-back when a horizontal drag actually moved the panels.
      // Toggling `is-animating` on a normal tap flips the hidden sibling panel's
      // visibility during `touchend`, which causes iOS Safari/WebKit to suppress
      // the first tap's synthetic `click` event (requiring a double-tap).
      if (completed.horizontal) {
        scheduleSplitAnimationCleanup(getSplit());
      }
      return;
    }
    const nextStation: LiveMobileStation = dx < 0 ? 'ready' : 'pending';
    if (nextStation !== currentStation) {
      setLiveMobileStation(nextStation);
    } else if (completed.horizontal) {
      scheduleSplitAnimationCleanup(getSplit());
    }
  }

  view.addEventListener(
    'touchstart',
    (event: TouchEvent) => {
      clearGesture();
      suppressedClickTarget = null;
      if (!isLiveMobilePortrait() || getActiveTab() !== 'live' || event.touches.length !== 1) return;
      const target = event.target as Element | null;
      if (!target || !target.closest('.live-panel-body') || target.closest(interactiveSelector)) {
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      // Reserve screen edges for the browser/system back gesture.
      if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) return;
      gesture = {
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        startedAt: Date.now(),
        station: posLiveStore.getState().liveMobileStation,
        target: target.closest(tileSelector) || target,
        horizontal: false,
        moved: false,
        withinTapBounds: true,
      };
      // Touch events retain their original target, even if polling replaces its card.
      touchTarget = target;
      touchTarget.addEventListener('touchmove', onTouchMove as EventListener, { passive: false });
      touchTarget.addEventListener('touchend', onTouchEnd as EventListener, { passive: false });
      touchTarget.addEventListener('touchcancel', clearGesture, { passive: true });
      touchTarget.addEventListener('pointercancel', onPointerCancel as EventListener, {
        passive: true,
      });
    },
    { passive: true }
  );

  view.addEventListener(
    'click',
    (event: MouseEvent) => {
      if (
        event.detail !== 0 &&
        suppressedClickTarget &&
        Date.now() < suppressClickUntil &&
        suppressedClickTarget.contains(event.target as Node | null)
      ) {
        event.preventDefault();
        event.stopPropagation();
        suppressedClickTarget = null;
      }
    },
    { capture: true }
  );
}

export function initLiveMobileView(): void {
  if (liveMobileMedia || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return;
  }
  liveMobileMedia = window.matchMedia(LIVE_MOBILE_QUERY);
  if (typeof liveMobileMedia.addEventListener === 'function') {
    liveMobileMedia.addEventListener('change', syncLiveMobileView);
  } else if (typeof liveMobileMedia.addListener === 'function') {
    liveMobileMedia.addListener(syncLiveMobileView);
  }

  let isWindowResizing = false;
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  const onLiveResponsiveResize = () => {
    isWindowResizing = true;
    if (resizeTimer) clearTimeout(resizeTimer);
    syncLiveMobileView();
    resizeTimer = setTimeout(() => {
      isWindowResizing = false;
    }, 350);
  };

  (Object.entries(LIVE_MOBILE_LIST_IDS) as Array<[LiveMobileStation, string]>).forEach(
    ([station, id]) => {
      const list = document.getElementById(id);
      if (list) {
        list.addEventListener(
          'scroll',
          () => {
            const state = posLiveStore.getState();
            // Ignore resize-generated scroll events while the responsive mode changes.
            if (
              !isWindowResizing &&
              state.liveMobileMode &&
              isLiveMobilePortrait() &&
              station === state.liveMobileStation &&
              list.clientHeight > 0
            ) {
              state.liveMobileScrollPositions[station] = list.scrollTop;
            }
          },
          { passive: true }
        );
      }
    }
  );

  const tabs = document.getElementById('live-mobile-tabs');
  if (tabs) {
    tabs.addEventListener('keydown', (event: KeyboardEvent) => {
      const stations = Object.keys(LIVE_MOBILE_LIST_IDS) as LiveMobileStation[];
      const current = posLiveStore.getState().liveMobileStation;
      let station: LiveMobileStation | undefined;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        station = stations[1 - stations.indexOf(current)];
      } else if (event.key === 'Home') {
        station = stations[0];
      } else if (event.key === 'End') {
        station = stations[stations.length - 1];
      } else {
        return;
      }
      if (!station) return;
      event.preventDefault();
      setLiveMobileStation(station);
      document.getElementById(`live-mobile-tab-${station}`)?.focus({ preventScroll: true });
    });
  }
  initLiveMobileSwipe();
  window.addEventListener('resize', onLiveResponsiveResize, { passive: true });
  if (typeof ResizeObserver === 'function') {
    const main = document.getElementById('main-layout');
    if (main) new ResizeObserver(onLiveResponsiveResize).observe(main);
  }
  syncLiveMobileView();
}
