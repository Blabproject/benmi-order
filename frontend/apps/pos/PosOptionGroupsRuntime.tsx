import { useEffect, useRef, useSyncExternalStore } from 'react';
import '@pos/pos-option-groups.css';
import type { MenuCategoryDraft } from '@shared/contracts/menu-model';
import {
  findGroupById,
  findProductById,
  normalizeSearchText,
  resolveProductGroups,
  type OptionCatalogDto,
} from '@shared/contracts/option-groups-model';
import { translatePos, type PosLocale } from '@shared/i18n/pos-dictionary';
import { PosOptionGroupsDrawer } from '@pos/PosOptionGroupsDrawer';
import { PosOptionGroupsSidebar } from '@pos/PosOptionGroupsSidebar';
import { PosOptionGroupsWorkspace } from '@pos/PosOptionGroupsWorkspace';
import { createOptionGroupsStore, type OptionGroupsStore } from '@pos/option-groups-store';
import { flushSyncSafe } from './core/flush-sync';

export interface UnifiedMenuGlobalApi {
  readonly enabled: boolean;
  imageKey: (url?: string | null) => string | null;
  groupCount: (id?: string) => number;
  load: (tenantId?: string, force?: boolean) => Promise<OptionCatalogDto | null>;
  product: (
    productIdOrCatIdx: string | number,
    modeOrItemIdx?: 'product' | 'product-options' | number,
    entry?: 'options' | string
  ) => Promise<void>;
  group: (
    groupId?: string | null,
    action?: 'add-option' | 'linked' | 'option' | 'group' | 'new-item' | 'new-order',
    optionId?: string,
    defaultScope?: 'item' | 'order'
  ) => Promise<void>;
  option: (groupId: string, optionId: string) => Promise<void>;
  sidebar: () => boolean;
  filterGroups: (query: string) => void;
  workspace: () => boolean;
  _store?: OptionGroupsStore;
}

interface PosOptionGroupsWindow extends Window {
  currentLang?: string;
  TENANT_ID?: string;
  tenantId?: string;
  getTenantIdFromUrl?: () => string;
  WORKER_BASE?: string;
  WORKER_URL?: string;
  currentMenuData?: MenuCategoryDraft[];
  savedMenuSnapshot?: string;
  canonicalMenuSnapshot?: (data: MenuCategoryDraft[]) => string;
  _tenantImageList?: Set<string> | null;
  menuSidebarTab?: string;
  posApiFetch?: typeof fetch;
  buildPosAuthHeaders?: (isJson?: boolean) => Record<string, string>;
  isTenantMultilingualEnabled?: () => boolean;
  currentTenantI18nEnabled?: boolean;
  getTenantAiTargetLocales?: () => string[];
  syncMenuDataFromDOM?: () => void;
  renderMenuCategories?: () => void;
  renderMenuCategoryEditor?: () => void;
  checkMenuDirty?: () => void;
  setMenuMobileView?: (mode: 'master' | 'detail') => void;
  applyLanguageToDOM?: (() => void) & { __benmiOptionGroupsWrapped?: boolean };
  UnifiedMenu?: UnifiedMenuGlobalApi;
}

function getWin(): PosOptionGroupsWindow {
  return window as unknown as PosOptionGroupsWindow;
}

export function readOptionGroupsLocale(): PosLocale {
  return getWin().currentLang === 'vi' ? 'vi' : 'zh-TW';
}

function readTenantId(): string {
  const win = getWin();
  if (typeof win.getTenantIdFromUrl === 'function') {
    const fromUrl = String(win.getTenantIdFromUrl() || '').trim();
    if (fromUrl) return fromUrl;
  }
  return String(win.TENANT_ID || win.tenantId || '').trim();
}

function readWorkerBase(): string {
  const win = getWin();
  return String(win.WORKER_BASE || win.WORKER_URL || '').replace(/\/+$/, '');
}

function readAuthHeaders(isJson = true): Record<string, string> {
  const win = getWin();
  if (typeof win.buildPosAuthHeaders === 'function') {
    return win.buildPosAuthHeaders(isJson);
  }
  return isJson ? { 'Content-Type': 'application/json' } : {};
}

export function readMultilingualEnabled(): boolean {
  const win = getWin();
  if (typeof win.isTenantMultilingualEnabled === 'function') {
    return Boolean(win.isTenantMultilingualEnabled());
  }
  if (win.currentTenantI18nEnabled === false) return false;
  return Boolean(win.currentTenantI18nEnabled);
}

export function readAiTargetLocales(): string[] {
  const win = getWin();
  if (typeof win.getTenantAiTargetLocales === 'function') {
    const list = win.getTenantAiTargetLocales();
    if (Array.isArray(list) && list.length > 0) return list;
  }
  return ['vi', 'en'];
}

export function extractImageKey(url?: string | null): string | null {
  const s = String(url || '').trim();
  if (!s) return null;
  if (s.startsWith('r2:')) return s.slice(3);
  try {
    const parsed = new URL(s, 'http://localhost');
    const nameOrKey = parsed.searchParams.get('name') || parsed.searchParams.get('key');
    if (nameOrKey) return nameOrKey;
  } catch {
    // ignore invalid URL
  }
  return s;
}

export function resolveMenuImageUrl(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (s.startsWith('r2:')) {
    const key = s.slice(3);
    const base = readWorkerBase();
    const tenantId = readTenantId();
    return `${base}/api/image?tenant_id=${encodeURIComponent(tenantId)}&name=${encodeURIComponent(key)}`;
  }
  return s;
}

export function syncOptionGroupsWorkspaceChrome(store: OptionGroupsStore): void {
  if (typeof document === 'undefined') return;
  const snap = store.getSnapshot();
  const locale = snap.locale;
  const tr = (key: Parameters<typeof translatePos>[1]) => translatePos(locale, key);
  const selectedGroup = findGroupById(snap.catalog, snap.selectedGroupId);

  const footer = document.getElementById('menu-editor-footer');
  if (footer) {
    footer.style.display = 'none';
  }

  for (const id of [
    'btn-category-rename',
    'btn-category-delete',
    'btn-menu-create-unified',
    'cat-title-actions',
  ]) {
    const el = document.getElementById(id);
    if (el) {
      el.style.display = 'none';
      el.hidden = true;
    }
  }

  const titleEl = document.getElementById('menu-editor-title');
  if (titleEl) {
    titleEl.textContent = selectedGroup ? selectedGroup.name : tr('ugNoGroups');
  }

  const editBtn = document.getElementById('btn-option-group-edit') as HTMLButtonElement | null;
  if (editBtn) {
    editBtn.hidden = !selectedGroup;
    editBtn.title = tr('ugGroup');
    editBtn.setAttribute('aria-label', tr('ugGroup'));
    editBtn.onclick = selectedGroup ? () => void getWin().UnifiedMenu?.group(selectedGroup.id) : null;
  }

  const addBtn = document.getElementById('btn-option-add') as HTMLButtonElement | null;
  if (addBtn) {
    addBtn.hidden = !selectedGroup;
    const span = addBtn.querySelector('span');
    if (span) {
      span.textContent = tr('ugAdd');
    } else {
      addBtn.textContent = tr('ugAdd');
    }
    addBtn.onclick = selectedGroup
      ? () => void getWin().UnifiedMenu?.group(selectedGroup.id, 'add-option')
      : null;
  }
}

let sharedOptionGroupsStore: OptionGroupsStore | null = null;
let optionGroupsInitialized = false;
let returnFocusEl: HTMLElement | null = null;

function setInertSiblings(open: boolean): void {
  if (typeof document === 'undefined') return;
  if (open) {
    returnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add('ug-open');
    const drawerMount = document.getElementById('pos-option-groups-drawer-root');
    const drawerEl = document.getElementById('unified-menu-drawer');
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child === drawerMount || child === drawerEl || (drawerEl && child.contains(drawerEl))) {
        continue;
      }
      if (!child.hasAttribute('inert') && !child.inert) {
        child.inert = true;
        child.setAttribute('inert', '');
        child.setAttribute('data-ug-inert', '1');
      }
    }
  } else {
    document.body.classList.remove('ug-open');
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.getAttribute('data-ug-inert') === '1') {
        child.inert = false;
        child.removeAttribute('inert');
        child.removeAttribute('data-ug-inert');
      }
    }
    if (returnFocusEl && returnFocusEl.isConnected) {
      try {
        returnFocusEl.focus();
      } catch {
        // ignore focus errors
      }
    }
    returnFocusEl = null;
  }
}

export function initOptionGroupsRuntime(): OptionGroupsStore {
  if (sharedOptionGroupsStore && optionGroupsInitialized) return sharedOptionGroupsStore;

  const win = getWin();

  const store = (sharedOptionGroupsStore ??= createOptionGroupsStore({
    getLocale: readOptionGroupsLocale,
    getTenantId: readTenantId,
    getWorkerBase: readWorkerBase,
    getCurrentMenuData: () => win.currentMenuData || [],
    getSavedMenuSnapshot: () => String(win.savedMenuSnapshot || '[]'),
    setMenuSnapshots: (nextMenuData, nextSavedSnapshot) => {
      win.currentMenuData = nextMenuData;
      win.savedMenuSnapshot = nextSavedSnapshot;
    },
    getAuthHeaders: readAuthHeaders,
    fetchImpl: (input, init) => (win.posApiFetch ?? window.fetch.bind(window))(input, init),
    serializeCanonical: (data) =>
      typeof win.canonicalMenuSnapshot === 'function'
        ? win.canonicalMenuSnapshot(data)
        : JSON.stringify(data),
    invalidateMenuImageCache: (keys) => {
      if (win._tenantImageList && typeof win._tenantImageList.delete === 'function') {
        for (const k of keys) {
          win._tenantImageList.delete(k);
        }
      }
    },
    afterSaveSync: () => {
      win.renderMenuCategories?.();
      win.renderMenuCategoryEditor?.();
      win.checkMenuDirty?.();
      if (win.menuSidebarTab === 'options') {
        syncOptionGroupsWorkspaceChrome(store);
      }
    },
    onDrawerOpenChange: (open) => {
      setInertSiblings(open);
    },
    onGroupSelected: (groupId) => {
      if (groupId && typeof win.setMenuMobileView === 'function') {
        syncOptionGroupsWorkspaceChrome(store);
        win.setMenuMobileView('detail');
      }
    },
    onGroupDeleted: () => {
      if (typeof win.setMenuMobileView === 'function') {
        win.setMenuMobileView('master');
      }
    },
    syncMenuDataFromDOM: () => {
      win.syncMenuDataFromDOM?.();
    },
    alertFn: (msg: string) => {
      if (typeof win.alert === 'function') {
        win.alert(msg);
      }
    },
    onValidationFocus: (field: string) => {
      flushSyncSafe(() => {
        // Ensure drawer DOM is up to date before focusing invalid input.
      });
      const target = document.querySelector<HTMLElement>(
        `#unified-menu-drawer [data-field="${field}"]`
      );
      target?.focus?.();
    },
    isTenantMultilingualEnabled: readMultilingualEnabled,
    getTenantAiTargetLocales: readAiTargetLocales,
  }));
  optionGroupsInitialized = true;

  store.subscribe(() => {
    if (win.menuSidebarTab === 'options') {
      syncOptionGroupsWorkspaceChrome(store);
    }
  });

  const renderSidebar = (): boolean => {
    if (!store.getSnapshot().catalog || (win.menuSidebarTab && win.menuSidebarTab !== 'options')) {
      return false;
    }
    const container = document.getElementById('menu-categories');
    if (!container) return false;
    container.classList.add('is-option-groups');
    const editorBody = document.getElementById('menu-editor-body');
    if (editorBody) {
      editorBody.classList.remove('is-catalog');
      editorBody.classList.add('is-option-workspace');
    }
    syncOptionGroupsWorkspaceChrome(store);
    return true;
  };

  const renderWorkspace = (): boolean => {
    if (!store.getSnapshot().catalog || (win.menuSidebarTab && win.menuSidebarTab !== 'options')) {
      return false;
    }
    const container = document.getElementById('menu-editor-body');
    if (!container) return false;
    container.classList.remove('is-catalog');
    container.classList.add('is-option-workspace');
    syncOptionGroupsWorkspaceChrome(store);
    return true;
  };

  const prevApplyLang = win.applyLanguageToDOM;
  if (typeof prevApplyLang === 'function' && !prevApplyLang.__benmiOptionGroupsWrapped) {
    const wrapped = () => {
      prevApplyLang();
      flushSyncSafe(() => {
        store.setLocale(readOptionGroupsLocale());
      });
      if (win.menuSidebarTab === 'options') {
        syncOptionGroupsWorkspaceChrome(store);
      }
    };
    wrapped.__benmiOptionGroupsWrapped = true;
    win.applyLanguageToDOM = wrapped;
  }

  if (!win.UnifiedMenu) {
    win.UnifiedMenu = {
      get enabled() {
        return true;
      },
      imageKey: extractImageKey,
      groupCount: (id?: string) => {
        const cat = store.getSnapshot().catalog;
        if (!cat) return 0;
        if (!id) return cat.groups.length;
        const p = findProductById(cat, id);
        if (!p) return 0;
        return resolveProductGroups(
          {
            links: cat.links.filter((l) => l.itemId === id),
          },
          cat
        ).length;
      },
      load: (tenantId, force) => store.load(tenantId, force),
      product: (productIdOrCatIdx, modeOrItemIdx, entry) => {
        const promise = store.openProduct(productIdOrCatIdx, modeOrItemIdx, entry);
        flushSyncSafe(() => {});
        return promise;
      },
      group: (groupId, action, optionId, defaultScope) => {
        const promise = store.openGroup(groupId, action, optionId, defaultScope);
        flushSyncSafe(() => {});
        return promise;
      },
      option: (groupId, optionId) => {
        const promise = store.openOption(groupId, optionId);
        flushSyncSafe(() => {});
        return promise;
      },
      sidebar: renderSidebar,
      filterGroups: (query: string) => {
        flushSyncSafe(() => {
          store.setGroupQuery(query);
        });
      },
      workspace: renderWorkspace,
      _store: store,
    };
  }

  return store;
}

export function PosOptionGroupsDrawerSlot() {
  const store = initOptionGroupsRuntime();
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  return (
    <div id="pos-option-groups-drawer-root">
      <PosOptionGroupsDrawer
        store={store}
        snapshot={snap}
        multilingualEnabled={readMultilingualEnabled()}
        aiTargetLocales={readAiTargetLocales()}
        imageUrlResolver={resolveMenuImageUrl}
      />
    </div>
  );
}

export function PosOptionGroupsSidebarSlot() {
  const store = initOptionGroupsRuntime();
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const groups = snap.catalog?.groups ?? [];
    const nq = normalizeSearchText(snap.groupQuery);
    const matching = nq ? groups.filter((g) => normalizeSearchText(g.name).includes(nq)) : groups;
    for (const scope of ['order', 'item'] as const) {
      const details = host.querySelector<HTMLDetailsElement>(`[data-group-scope="${scope}"]`);
      if (!details) continue;
      const count = matching.filter((g) => (scope === 'order' ? g.scope === 'order' : g.scope !== 'order')).length;
      const shouldOpen = nq ? count > 0 : snap.groupSectionsOpen[scope];
      if (details.open !== shouldOpen) {
        details.open = shouldOpen;
      }
    }
  }, [snap.catalog, snap.groupQuery, snap.groupSectionsOpen]);

  if (!snap.catalog) return null;

  return (
    <div id="pos-ug-sidebar-react-root" ref={hostRef}>
      <PosOptionGroupsSidebar
        store={store}
        locale={snap.locale}
        catalog={snap.catalog}
        selectedGroupId={snap.selectedGroupId}
        groupQuery={snap.groupQuery}
        groupSectionsOpen={snap.groupSectionsOpen}
        loading={snap.loadingCatalog}
      />
    </div>
  );
}

export function PosOptionGroupsWorkspaceSlot() {
  const store = initOptionGroupsRuntime();
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useEffect(() => {
    if (snap.catalog) {
      syncOptionGroupsWorkspaceChrome(store);
    }
  }, [store, snap.catalog, snap.selectedGroupId, snap.locale]);

  if (!snap.catalog) return null;
  const selectedGroup = findGroupById(snap.catalog, snap.selectedGroupId);

  return (
    <div id="pos-ug-workspace-react-root">
      <PosOptionGroupsWorkspace
        store={store}
        locale={snap.locale}
        catalog={snap.catalog}
        selectedGroup={selectedGroup ?? null}
        loading={snap.loadingCatalog}
      />
    </div>
  );
}
