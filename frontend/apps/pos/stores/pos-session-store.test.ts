import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readLegacyPosWindowSnapshot, usePosSessionStore } from './pos-session-store';

type MutableLegacyWindow = Window & {
  WORKER_BASE?: string;
  currentLang?: string;
  currentTenantId?: string;
  __INITIAL_TENANT_ID?: string;
  currentTenantFeatures?: unknown;
  IS_NATIVE_APP?: boolean;
  IS_PROD_ENV?: boolean;
  activeTab?: string;
  getTenantIdFromUrl?: () => string;
};

describe('usePosSessionStore', () => {
  const win = window as unknown as MutableLegacyWindow;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    delete win.WORKER_BASE;
    delete win.currentLang;
    delete win.currentTenantId;
    delete win.__INITIAL_TENANT_ID;
    delete win.currentTenantFeatures;
    delete win.IS_NATIVE_APP;
    delete win.IS_PROD_ENV;
    delete win.activeTab;
    delete win.getTenantIdFromUrl;
    window.history.replaceState(null, '', '/orders.html');
    usePosSessionStore.getState().syncFromLegacyWindow();
  });

  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('syncs tenant, locale, workerBase, features, authToken, and activeTab from legacy window', () => {
    win.currentTenantId = 'bsc';
    win.currentLang = 'vi';
    win.WORKER_BASE = 'https://platform-worker-dev.thuanmnc.workers.dev';
    win.currentTenantFeatures = ['dine_in', 'ai_assistant', '', 42];
    win.IS_NATIVE_APP = true;
    win.IS_PROD_ENV = false;
    win.activeTab = 'settings';
    window.localStorage.setItem('pos_session_token_bsc', 'tok_local_123');

    usePosSessionStore.getState().syncFromLegacyWindow();
    const state = usePosSessionStore.getState();

    expect(state.tenantId).toBe('bsc');
    expect(state.locale).toBe('vi');
    expect(state.workerBase).toBe('https://platform-worker-dev.thuanmnc.workers.dev');
    expect(state.features).toEqual(['dine_in', 'ai_assistant']);
    expect(state.isNativeApp).toBe(true);
    expect(state.isProdEnv).toBe(false);
    expect(state.authToken).toBe('tok_local_123');
    expect(state.activeTab).toBe('settings');
    expect(state.hasFeature('dine_in')).toBe(true);
    expect(state.hasFeature('missing')).toBe(false);
  });

  it('falls back to sessionStorage token and query tenant/tab when globals are absent', () => {
    window.history.replaceState(null, '', '/orders.html?tenant=benmi&tab=payments');
    window.sessionStorage.setItem('pos_session_token_benmi', 'tok_session_456');

    const snapshot = readLegacyPosWindowSnapshot();
    expect(snapshot.tenantId).toBe('benmi');
    expect(snapshot.authToken).toBe('tok_session_456');
    expect(snapshot.activeTab).toBe('payments');
    expect(snapshot.locale).toBe('zh-TW');
    expect(snapshot.isProdEnv).toBe(true);
  });

  it('supports typed state setters cleanly', () => {
    const store = usePosSessionStore.getState();
    store.setTenantId('  jiangjiejie  ');
    store.setLocale('vi');
    store.setFeatures(['reports']);
    store.setAuthToken('tok_new');
    store.setActiveTab('menu');
    store.setWorkerBase('https://example.workers.dev ');

    const updated = usePosSessionStore.getState();
    expect(updated.tenantId).toBe('jiangjiejie');
    expect(updated.locale).toBe('vi');
    expect(updated.features).toEqual(['reports']);
    expect(updated.authToken).toBe('tok_new');
    expect(updated.activeTab).toBe('menu');
    expect(updated.workerBase).toBe('https://example.workers.dev');
  });
});
