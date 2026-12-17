import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Tabs, TabsList, TabsTrigger } from '@shared/ui/tabs';
import { ChevronRightIcon } from '@shared/ui/PosIcons';
import { flushSyncSafe } from '../core/flush-sync';
import { PosDisplaySettings, type PosOrientationSetting } from '../PosDisplaySettings';
import { HoursRows, type WeeklyHours } from './HoursRows';
import { settingsSections } from '../settings-sections';
import { usePosSettingsStore } from './settings-store';
import { installSettingsGlobals } from './controllers';
import { usePosSessionStore } from '../stores/pos-session-store';
import '@shared/ui/tailwind.css';
import '../pos-settings.css';

interface PosSettingsWindow extends Window {
  currentTenantFeatures?: string[];
  t: (key: string) => string;
  switchSettingTab: (cardId: string) => void;
  isPOSSettingAvailable: (cardId: string) => boolean;
  syncPOSSettingsView?: () => void;
  renderPOSOperatingHours?: (days: string[], hours: WeeklyHours) => void;
  getPOSTextSize: () => string;
  selectPOSTextSize: (value: string) => void;
  getPOSScreenOrientationSetting: () => PosOrientationSetting;
  selectPOSScreenOrientation: (value: string) => Promise<void>;
}

interface SettingsViewSnapshot {
  activeCardId: string;
  revision: number;
  hours: { revision: number; days: string[]; data: WeeklyHours } | null;
}

let settingsViewState: SettingsViewSnapshot = {
  activeCardId: 'setting-card-status',
  revision: 0,
  hours: null
};
const settingsViewListeners = new Set<() => void>();
let settingsRuntimeInitialized = false;

function subscribeSettingsView(listener: () => void): () => void {
  settingsViewListeners.add(listener);
  return () => {
    settingsViewListeners.delete(listener);
  };
}

function getSettingsViewSnapshot(): SettingsViewSnapshot {
  return settingsViewState;
}

function emitSettingsView(next: SettingsViewSnapshot): void {
  settingsViewState = next;
  flushSyncSafe(() => {
    for (const listener of settingsViewListeners) listener();
  });
}

function getPosWindow(): PosSettingsWindow {
  return window as unknown as PosSettingsWindow;
}

export function initPosSettingsRuntime(): void {
  if (settingsRuntimeInitialized) return;
  settingsRuntimeInitialized = true;

  installSettingsGlobals();

  if (typeof window === 'undefined') return;
  const pos = getPosWindow();

  pos.renderPOSOperatingHours = (days, operatingHours) => {
    const nextRevision = (settingsViewState.hours?.revision ?? 0) + 1;
    emitSettingsView({
      ...settingsViewState,
      hours: { revision: nextRevision, days: [...days], data: operatingHours }
    });
  };

  pos.syncPOSSettingsView = () => {
    usePosSessionStore.getState().syncFromLegacyWindow();
    const content = typeof document !== 'undefined' ? document.getElementById('settings-scroll-container') : null;
    const activeId = content?.querySelector('.settings-card.active')?.id || 'setting-card-status';
    usePosSettingsStore.getState().setActiveCardId(activeId);
    if (typeof window !== 'undefined' && typeof Event === 'function') {
      window.dispatchEvent(new Event('pos-auth-change'));
    }
    emitSettingsView({
      ...settingsViewState,
      activeCardId: activeId,
      revision: settingsViewState.revision + 1
    });
  };
}

const mobileMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(max-width: 680px)')
  : null;
const isMobileLayout = () => Boolean(mobileMedia?.matches);

function subscribeToLayout(update: () => void) {
  if (!mobileMedia) return () => {};
  if (typeof mobileMedia.addEventListener === 'function') {
    mobileMedia.addEventListener('change', update);
    return () => mobileMedia.removeEventListener('change', update);
  }
  mobileMedia.addListener(update);
  return () => mobileMedia.removeListener(update);
}

export function PosSettingsNavigationSlot() {
  initPosSettingsRuntime();
  const state = useSyncExternalStore(subscribeSettingsView, getSettingsViewSnapshot, getSettingsViewSnapshot);
  const horizontal = useSyncExternalStore(subscribeToLayout, isMobileLayout, () => false);
  const pos = getPosWindow();
  const title = pos.t('tocSettingsTitle');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector('[aria-selected="true"]');
    if (!list || !active || !list.getClientRects().length) return;
    const listBounds = list.getBoundingClientRect();
    const tabBounds = active.getBoundingClientRect();
    if (horizontal) {
      if (tabBounds.left < listBounds.left) list.scrollLeft += tabBounds.left - listBounds.left;
      if (tabBounds.right > listBounds.right) list.scrollLeft += tabBounds.right - listBounds.right;
    } else {
      if (tabBounds.top < listBounds.top) list.scrollTop += tabBounds.top - listBounds.top;
      if (tabBounds.bottom > listBounds.bottom) list.scrollTop += tabBounds.bottom - listBounds.bottom;
    }
  });

  return (
    <Tabs
      className="ps-flex ps-flex-1 ps-min-h-0 ps-min-w-0 ps-flex-col max-[680px]:ps-block max-[680px]:ps-w-full"
      orientation={horizontal ? 'horizontal' : 'vertical'}
      value={state.activeCardId}
      onValueChange={pos.switchSettingTab}
    >
      <div className="panel-header">
        <div className="panel-title">{title}</div>
      </div>
      <TabsList
        ref={listRef}
        className="settings-toc-list"
        id="settings-toc-list"
        aria-label={title}
        onPointerDownCapture={event => event.currentTarget.setAttribute('data-pointer-focus', '')}
        onKeyDownCapture={event => event.currentTarget.removeAttribute('data-pointer-focus')}
        onBlurCapture={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            event.currentTarget.removeAttribute('data-pointer-focus');
          }
        }}
      >
        {settingsSections
          .filter(({ id }) => pos.isPOSSettingAvailable(`setting-card-${id}`))
          .map(section => {
            const cardId = `setting-card-${section.id}`;
            const locked =
              section.feature === 'dine_in'
                ? !(
                    pos.currentTenantFeatures?.includes('dine_in') ||
                    pos.currentTenantFeatures?.includes('table_qr_ordering')
                  )
                : Boolean(section.feature && !pos.currentTenantFeatures?.includes(section.feature));
            return (
              <TabsTrigger
                key={section.id}
                id={`toc-item-${section.id}`}
                aria-controls={cardId}
                className="settings-toc-item"
                value={cardId}
              >
                <span className="toc-icon-box">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    {locked ? (
                      <>
                        <rect x="3" y="11" width="18" height="11" rx="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </>
                    ) : (
                      section.icon
                    )}
                  </svg>
                </span>
                <span className="toc-item-label">{pos.t(section.label)}</span>
                <ChevronRightIcon className="toc-chevron" size={14} />
              </TabsTrigger>
            );
          })}
      </TabsList>
    </Tabs>
  );
}

export function PosHoursRowsSlot() {
  initPosSettingsRuntime();
  const state = useSyncExternalStore(subscribeSettingsView, getSettingsViewSnapshot, getSettingsViewSnapshot);
  if (!state.hours) return null;
  return <HoursRows key={state.hours.revision} days={state.hours.days} hours={state.hours.data} />;
}

export function PosDisplaySettingsSlot() {
  initPosSettingsRuntime();
  useSyncExternalStore(subscribeSettingsView, getSettingsViewSnapshot, getSettingsViewSnapshot);
  const pos = getPosWindow();
  if (typeof pos.getPOSTextSize !== 'function' || typeof pos.getPOSScreenOrientationSetting !== 'function') {
    return null;
  }
  return (
    <PosDisplaySettings
      translate={pos.t}
      textSize={pos.getPOSTextSize()}
      orientation={pos.getPOSScreenOrientationSetting()}
      onTextSizeChange={pos.selectPOSTextSize}
      onOrientationChange={pos.selectPOSScreenOrientation}
    />
  );
}
