import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import {
  canonicalMenuSnapshot as contractCanonicalMenuSnapshot,
  getMenuDeletions as contractGetMenuDeletions,
  isCustomizationCategory as contractIsCustomizationCategory,
  normalizeBootstrapMenuCategories,
  serializeMenuData as contractSerializeMenuData,
  type MenuBootstrapResponseDto,
  type MenuCategoryDraft,
  type MenuDeletionsDto,
  type MenuItemDraft,
  type MenuOptionDraft,
  type MenuOptionGroupDraft,
  type MenuWirePayload,
  type ModifierLibraryGroupDto,
  type ModifierLibraryResponseDto
} from '@shared/contracts/menu-model';
import { translatePos, type PosLocale, type PosTranslationKey } from '@shared/i18n/pos-dictionary';
import { createClientUuid } from '@shared/infra/http';
import { getActiveMenuTargetLocales, requestMenuAiTranslate, type MenuAiTranslateHost } from './ai-translate';
import { getItemImageUrl, readMenuImageAsWebp } from './image-utils';

export type MenuSidebarTab = 'products' | 'options';
export type MenuMobileView = 'master' | 'detail';
export type MenuStatusFilter = 'all' | 'instock' | 'oos';
export type StockDurationChoice = '' | 'in_stock' | 'today' | 'multiple_days' | 'indefinite';

export interface ScheduleSavePatch {
  categories: Array<{
    id: string;
    availabilityMode?: string;
    shiftIds: string[];
    hideWhenUnavailable?: boolean;
  }>;
  items: Array<{
    id: string;
    categoryId: string;
    availabilityMode?: string;
    shiftIds: string[];
  }>;
}

export interface DisplayOrderCaptureEntry {
  model: Record<string, unknown>;
  field: string;
  position: number;
  value: unknown;
  hadOrder: boolean;
}

export interface MenuDisplayEntry {
  model: MenuCategoryDraft;
  title: string;
  kind: 'scopeOrder' | 'categoryTypeCatalogBadge';
  isOrderSection: boolean;
  field: 'sortOrder';
  position: number;
  itemsCount: number;
}

export interface StockModalState {
  catIndex: number;
  itemIndex: number | null;
  groupIndex: number | null;
  optionIndex: number | null;
  displayName: string;
  isCustomization: boolean;
  triggerId: string;
  choiceKey: string;
  currentlyOos: boolean;
  status: 'in_stock' | 'out_of_stock';
  duration: StockDurationChoice;
  date: string;
  minDate: string;
  error: string;
  saving: boolean;
  returnFocus: Element | null;
}

export interface ImageModalState {
  categoryId: string;
  itemName: string;
  imageKey: string;
  previewUrl: string | null;
  hasImage: boolean;
  statusKey: string;
  checking: boolean;
  uploading: boolean;
}

export interface MenuEditorModelApi {
  canonicalMenuSnapshot: typeof contractCanonicalMenuSnapshot;
  serializeMenuData: typeof contractSerializeMenuData;
  getMenuDeletions: typeof contractGetMenuDeletions;
  normalizeBootstrapMenuCategories?: typeof normalizeBootstrapMenuCategories;
}

export interface UnifiedMenuApi {
  enabled?: boolean;
  load?: (tenantId?: string, force?: boolean) => Promise<unknown>;
  sidebar?: () => boolean;
  workspace?: () => boolean;
  group?: (...args: unknown[]) => Promise<unknown> | unknown;
  product?: (...args: unknown[]) => Promise<unknown> | unknown;
  groupCount?: (id?: string) => number;
  imageKey?: (catId: string, itemName: string) => string | null;
}

export interface PosMenuHostWindow extends MenuAiTranslateHost {
  currentLang?: string;
  WORKER_BASE?: string;
  CURRENT_STORE_STATUS?: string;
  currentStoreStatus?: string;
  currentTenantBrandName?: string;
  storeBrandName?: string;
  currentTenantConfig?: { name?: string; storeName?: string };
  currentTenantId?: string;
  storeOperatingShifts?: unknown[];
  activeTab?: string;
  MenuEditorModel?: MenuEditorModelApi;
  UnifiedMenu?: UnifiedMenuApi;
  getTenantIdFromUrl?: () => string;
  posApiFetch?: (url: RequestInfo | URL, options?: RequestInit) => Promise<Response>;
  t?: (key: string, params?: Record<string, string | number>) => string;
  applyTenantBranding?: (tenant: unknown) => void;
  updateSidebarActive?: (tab: string) => void;
  syncStoreStatusPlacement?: (tab: string) => void;
  updatePosCatalogPriceMap?: (categories: MenuCategoryDraft[] | null) => void;
  isMenuScheduleWorkspaceAvailable?: () => boolean;
  isMenuScheduleFeatureEnabled?: () => boolean;
  showToast?: (message: string, type?: string) => void;
  isCustomizationCategory?: (cat: MenuCategoryDraft | null | undefined) => boolean;
  [key: string]: unknown;
}

export function getHost(): PosMenuHostWindow {
  if (typeof window !== 'undefined') {
    return window as unknown as PosMenuHostWindow;
  }
  return globalThis as unknown as PosMenuHostWindow;
}

export function getHostTargets(): PosMenuHostWindow[] {
  const g = globalThis as unknown as PosMenuHostWindow;
  if (typeof window !== 'undefined' && (window as unknown) !== globalThis) {
    return [g, window as unknown as PosMenuHostWindow];
  }
  return [g];
}

export function readCurrentLang(): PosLocale {
  for (const target of getHostTargets()) {
    if (target.currentLang === 'vi') return 'vi';
    if (target.currentLang === 'zh-TW') return 'zh-TW';
  }
  return 'zh-TW';
}

export function tr(key: string, params?: Record<string, string | number>): string {
  for (const target of getHostTargets()) {
    if (typeof target.t === 'function') {
      return target.t(key, params);
    }
  }
  return translatePos(readCurrentLang(), key as PosTranslationKey, params);
}

export function resolveTenantId(): string {
  for (const target of getHostTargets()) {
    if (typeof target.getTenantIdFromUrl === 'function') {
      return String(target.getTenantIdFromUrl() || '');
    }
  }
  if (typeof location !== 'undefined') {
    const params = new URLSearchParams(location.search);
    return (params.get('tenant') || params.get('tenant_id') || 'benmi').trim() || 'benmi';
  }
  return 'benmi';
}

export function resolveWorkerBase(): string {
  for (const target of getHostTargets()) {
    if (typeof target.WORKER_BASE === 'string' && target.WORKER_BASE) {
      return target.WORKER_BASE;
    }
  }
  return '';
}

export function menuApiFetch(url: RequestInfo | URL, options?: RequestInit): Promise<Response> {
  for (const target of getHostTargets()) {
    if (typeof target.posApiFetch === 'function') {
      return target.posApiFetch(url, options);
    }
  }
  return fetch(url, options);
}

function notifyToast(message: string, type?: string): boolean {
  for (const target of getHostTargets()) {
    if (typeof target.showToast === 'function') {
      target.showToast(message, type);
      return true;
    }
  }
  return false;
}

function alertHost(message: string): void {
  for (const target of getHostTargets()) {
    if (typeof target.alert === 'function') {
      (target.alert as (msg: string) => void)(message);
      return;
    }
  }
  if (typeof alert === 'function') {
    alert(message);
  }
}

function confirmHost(message: string): boolean {
  for (const target of getHostTargets()) {
    if (typeof target.confirm === 'function') {
      return Boolean((target.confirm as (msg: string) => boolean)(message));
    }
  }
  if (typeof confirm === 'function') {
    return confirm(message);
  }
  return true;
}

function promptHost(message: string, defaultValue?: string): string | null {
  for (const target of getHostTargets()) {
    if (typeof target.prompt === 'function') {
      return (target.prompt as (msg: string, val?: string) => string | null)(message, defaultValue);
    }
  }
  if (typeof prompt === 'function') {
    return prompt(message, defaultValue);
  }
  return null;
}

export function isCustomizationCategory(cat: MenuCategoryDraft | null | undefined): boolean {
  if (!cat) return false;
  return (
    cat.type === 'order_customization' ||
    cat.id === 'sec-flavor' ||
    cat.slug === 'sec-flavor' ||
    cat.type === 'modifier'
  );
}

export function isMenuScheduleButtonVisible(host: PosMenuHostWindow = getHost()): boolean {
  if (typeof host.isMenuScheduleWorkspaceAvailable === 'function') {
    return Boolean(host.isMenuScheduleWorkspaceAvailable());
  }
  if (typeof host.isMenuScheduleFeatureEnabled === 'function') {
    return Boolean(host.isMenuScheduleFeatureEnabled());
  }
  return false;
}

export function getMenuModel(): MenuEditorModelApi {
  for (const target of getHostTargets()) {
    if (target.MenuEditorModel) return target.MenuEditorModel;
  }
  return {
    canonicalMenuSnapshot: contractCanonicalMenuSnapshot,
    serializeMenuData: contractSerializeMenuData,
    getMenuDeletions: contractGetMenuDeletions,
    normalizeBootstrapMenuCategories
  };
}

export function canonicalMenuSnapshot(data: unknown): string {
  return getMenuModel().canonicalMenuSnapshot(data);
}

export function serializeMenuDataWithModel(
  categories: MenuCategoryDraft[],
  sharedCategories?: MenuCategoryDraft[]
): MenuWirePayload {
  const hostIsCustom = getHost().isCustomizationCategory;
  const isCustomFn = typeof hostIsCustom === 'function' ? hostIsCustom : isCustomizationCategory;
  return getMenuModel().serializeMenuData(categories, {
    getTenantId: resolveTenantId,
    createUuid: createClientUuid,
    sharedCategories: sharedCategories ?? categories,
    isCustomizationCategory: isCustomFn,
    getDuplicateItemMessage: () => tr('menuDuplicateItem')
  });
}

export function getMenuDeletionsWithModel(
  before: MenuCategoryDraft[],
  after: MenuCategoryDraft[]
): MenuDeletionsDto {
  const hostIsCustom = getHost().isCustomizationCategory;
  const isCustomFn = typeof hostIsCustom === 'function' ? hostIsCustom : contractIsCustomizationCategory;
  return getMenuModel().getMenuDeletions(before, after, {
    isCustomizationCategory: isCustomFn
  });
}

function readInitialSidebarTab(): MenuSidebarTab {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const saved = sessionStorage.getItem('pos_menu_subtab');
      if (saved === 'options' || saved === 'products') {
        return saved;
      }
    }
  } catch {
    // Ignore storage errors in restricted environments.
  }
  return 'products';
}

export function stockTomorrowDate(): string {
  return new Date(Date.now() + (7 + 24) * 60 * 60 * 1000).toISOString().slice(0, 10);
}

type StockTarget = MenuItemDraft | MenuOptionDraft;

export function stockChoiceKey(
  category: MenuCategoryDraft,
  group: MenuOptionGroupDraft | null | undefined,
  target: StockTarget
): string {
  return (
    'benmi:stock-choice:' +
    JSON.stringify([
      resolveTenantId(),
      group?.canonicalId || group?.id || category.id,
      target.id || target.originalName || target.name
    ])
  );
}

export function readStockChoice(target: StockTarget, key: string): { duration: StockDurationChoice; date: string } {
  const until = target.outOfStockUntil || (target as { out_of_stock_until?: string | null }).out_of_stock_until || '';
  const timestamp = Date.parse(until);
  if (!target.isOos || (Number.isFinite(timestamp) && timestamp <= Date.now())) {
    return { duration: '', date: '' };
  }
  if (!Number.isFinite(timestamp) || new Date(timestamp).getUTCFullYear() === 9999) {
    return { duration: 'indefinite', date: '' };
  }
  const expiry = new Date(timestamp).toISOString();
  const date = new Date(timestamp + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    const cached = raw ? (JSON.parse(raw) as { until?: string; duration?: string }) : null;
    if (cached?.until === expiry && cached.duration && ['today', 'multiple_days'].includes(cached.duration)) {
      return {
        duration: cached.duration as StockDurationChoice,
        date: cached.duration === 'multiple_days' ? date : ''
      };
    }
  } catch {
    // Storage is optional; the persisted timestamp remains authoritative.
  }
  const todayUntil = Date.parse(stockTomorrowDate() + 'T04:00:00+07:00');
  return timestamp === todayUntil ? { duration: 'today', date: '' } : { duration: 'multiple_days', date };
}

export function getMenuOrderGroups(categories: MenuCategoryDraft[] | null): MenuOptionGroupDraft[] {
  const groups: MenuOptionGroupDraft[] = [];
  const seenGroups = new Set<string>();
  (categories || []).forEach(cat => {
    if (isCustomizationCategory(cat)) {
      (cat.groups || []).forEach(group => {
        const scope = group.scope || (cat.type === 'modifier' ? 'item' : 'order');
        const id = String(group.canonicalId || group.id || '');
        if (scope !== 'order' || !id || seenGroups.has(id)) return;
        seenGroups.add(id);
        groups.push(group);
      });
    }
  });
  return groups.sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
}

export function getMenuDisplayEntries(categories: MenuCategoryDraft[] | null): MenuDisplayEntry[] {
  const data = categories || [];
  const orderGroups = getMenuOrderGroups(data);
  const section = orderGroups.length
    ? data.find(cat => cat.type === 'order_customization') ||
      data.find(cat => isCustomizationCategory(cat) && cat.groups?.some(group => group.scope === 'order')) ||
      null
    : null;
  const entries: MenuDisplayEntry[] = data
    .filter(cat => cat === section || !isCustomizationCategory(cat))
    .map(model => ({
      model,
      title: model === section ? tr('menuOrderFlavorSection') : model.title,
      kind: model === section ? 'scopeOrder' : 'categoryTypeCatalogBadge',
      isOrderSection: model === section,
      field: 'sortOrder',
      position: Number(model.sortOrder) || 0,
      itemsCount: model === section ? orderGroups.length : (model.items || []).length
    }));
  return entries.sort((a, b) => a.position - b.position);
}

export function commitMenuDisplayRanks(
  ordered: Array<{ model: Record<string, unknown>; field: string }>,
  initial: DisplayOrderCaptureEntry[]
): void {
  const original =
    ordered.length === initial.length &&
    ordered.every((entry, i) => entry.model === initial[i]?.model);
  const slots = initial.map(entry => entry.position);
  const useSlots =
    slots.length === ordered.length &&
    slots.every((value, i) => Number.isFinite(value) && (!i || value > (slots[i - 1] ?? -Infinity)));
  ordered.forEach((entry, i) => {
    const initEntry = initial[i];
    if (original && initEntry) {
      if (initEntry.hadOrder) entry.model[entry.field] = initEntry.value;
      else delete entry.model[entry.field];
    } else {
      entry.model[entry.field] = useSlots ? slots[i] : i + 1;
    }
  });
}

function resolveInitialCategoryIndex(
  categories: MenuCategoryDraft[],
  sidebarTab: MenuSidebarTab
): number {
  if (!categories.length) return -1;
  if (sidebarTab === 'products') {
    const firstCatalog = categories.findIndex(c => !isCustomizationCategory(c));
    return firstCatalog >= 0 ? firstCatalog : 0;
  }
  let flavorIdx = categories.findIndex(
    c => c.type === 'order_customization' || c.id === 'sec-flavor' || c.slug === 'sec-flavor'
  );
  const flavorCat = flavorIdx >= 0 ? categories[flavorIdx] : undefined;
  if (flavorIdx >= 0 && (!flavorCat?.groups || flavorCat.groups.length === 0)) {
    const modIdx = categories.findIndex(c => c.type === 'modifier');
    if (modIdx >= 0) flavorIdx = modIdx;
  }
  if (flavorIdx < 0) {
    flavorIdx = categories.findIndex(c => isCustomizationCategory(c));
  }
  return flavorIdx >= 0 ? flavorIdx : 0;
}

export interface PosMenuStoreState {
  categories: MenuCategoryDraft[] | null;
  savedSnapshot: string | null;
  isDirty: boolean;
  isLoading: boolean;
  isLoadedCompletely: boolean;
  isSaving: boolean;
  isAiTranslating: boolean;
  loadError: boolean;
  activeCategoryIndex: number;
  activeOptionGroupIndex: number | null;
  sidebarTab: MenuSidebarTab;
  mobileView: MenuMobileView;
  searchQuery: string;
  statusFilter: MenuStatusFilter;
  modifierLibrary: ModifierLibraryGroupDto[];
  tenantImageKeys: Set<string> | null;
  scheduleVisible: boolean;
  renderTick: number;

  // Modals / Screens
  addCategoryOpen: boolean;
  isCategoryManagerOpen: boolean;
  categoryBeforeDisplayOrder: number;
  displayOrderCategoryId: string | null;
  displayOrderInitial: DisplayOrderCaptureEntry[];
  displayOrderGroupInitial: DisplayOrderCaptureEntry[];
  displayOrderInitialSnapshot: string | null;
  stockModal: StockModalState | null;
  imageModal: ImageModalState | null;

  // Actions
  setLocaleTick: () => void;
  triggerExternalRender: () => void;
  setSidebarTab: (tab: string) => void;
  setMobileView: (view: string) => void;
  setSearchQuery: (query: string) => void;
  setStatusFilter: (status: string) => void;
  selectCategory: (index: number) => void;
  loadMenuData: () => Promise<void>;
  saveMenuData: (skipConfirm?: boolean) => Promise<void>;
  checkDirty: () => boolean;
  markDirty: () => void;
  clearDirty: () => void;
  confirmLeaveMenu: () => boolean;
  acknowledgeMenuScheduleSave: (patch: ScheduleSavePatch) => void;
  pruneSavedMenuShiftAssignments: (validIds: Set<string>) => void;

  // Category CRUD
  openAddCategoryModal: () => void;
  closeAddCategoryModal: () => void;
  confirmAddCategory: (name: string, shortName: string) => void;
  promptRenameCategoryAtIndex: (idx: number) => Promise<void>;
  promptRenameCategory: () => void;
  deleteCategoryAtIndex: (idx: number) => Promise<void>;
  deleteActiveCategory: () => void;

  // Item edits
  updateItemField: (
    catIndex: number,
    itemIndex: number,
    patch: Partial<Pick<MenuItemDraft, 'name' | 'price' | 'badgeText'>>
  ) => void;
  removeMenuItemAt: (catIndex: number, itemIndex: number) => void;
  uploadDirectItemImage: (file: File, catIndex: number, itemIndex: number) => Promise<string | null>;
  evictCachedImageKey: (src: string) => void;
  handleMenuCreateClick: () => void;
  openProductEditor: (catIndex: number, itemIndex?: number, entry?: 'options' | string) => void;
  getItemImageSrc: (catId: string, itemName: string) => string | null;

  // Display order
  openCategoriesManager: () => void;
  closeCategoriesManager: () => void;
  selectDisplayOrderCategory: (cat: MenuCategoryDraft) => void;
  moveDisplayOrderItem: (kind: 'section' | 'group' | 'item', fromIndex: number, toIndex: number) => void;
  revertCategoriesDisplayOrder: () => void;

  // Stock drawer
  openStockModal: (catIndex: number, itemIndex: number) => void;
  openStockModalForCustomization: (catIndex: number, groupIndex: number, optionIndex: number) => void;
  closeStockModal: () => void;
  chooseStockStatus: (choice: string) => Promise<void>;
  setStockDate: (date: string) => void;
  saveStockStatus: () => Promise<void>;

  // Image modal
  openImageModal: (categoryId: string, itemName: string) => Promise<void>;
  closeImageModal: () => void;
  closeAllMenuModals: () => void;
  uploadModalImage: (file: File) => Promise<void>;
  deleteModalImage: () => Promise<void>;

  // AI translate
  translateMissingMenuWithAI: () => Promise<void>;
}

let inFlightLoadPromise: Promise<void> | null = null;

export function createPosMenuStore() {
  return createStore<PosMenuStoreState>()((set, get) => {
    const syncExternalSideEffects = () => {
      const state = get();
      if (state.isDirty) {
        // Keep price map current when saved
      }
      if (typeof window !== 'undefined') {
        const legacyWrapper = (window as unknown as {
          PosMenuStore?: { syncFromLegacy?: () => void };
        }).PosMenuStore;
        legacyWrapper?.syncFromLegacy?.();
      }
    };

    const cloneCategories = (cats: MenuCategoryDraft[] | null): MenuCategoryDraft[] | null =>
      cats ? ([...cats] as MenuCategoryDraft[]) : null;

    const captureDisplayOrder = (categories: MenuCategoryDraft[] | null) => {
      const capture = (entry: { model: Record<string, unknown>; field: string; position: number }): DisplayOrderCaptureEntry => ({
        ...entry,
        value: entry.model[entry.field],
        hadOrder: Object.prototype.hasOwnProperty.call(entry.model, entry.field)
      });
      const displayOrderInitial = getMenuDisplayEntries(categories).map(entry =>
        capture({ model: entry.model as unknown as Record<string, unknown>, field: entry.field, position: entry.position })
      );
      const displayOrderGroupInitial = getMenuOrderGroups(categories).map(model =>
        capture({ model: model as unknown as Record<string, unknown>, field: 'sortOrder', position: Number(model.sortOrder) || 0 })
      );
      let displayOrderInitialSnapshot: string | null = null;
      try {
        displayOrderInitialSnapshot = JSON.stringify(categories);
      } catch {
        displayOrderInitialSnapshot = null;
      }
      return { displayOrderInitial, displayOrderGroupInitial, displayOrderInitialSnapshot };
    };

    const applySavedStockStatus = (
      category: MenuCategoryDraft,
      group: MenuOptionGroupDraft | null | undefined,
      target: StockTarget,
      isOos: boolean,
      until: string | null = null
    ) => {
      const state = get();
      const sameItem = (item: StockTarget): boolean =>
        item.id && target.id
          ? String(item.id) === String(target.id)
          : (item.originalName || item.name) === (target.originalName || target.name);
      const groupIds = new Set(
        group
          ? [group.id, group.canonicalId, group.sourceId, group.key].filter(Boolean).map(String)
          : []
      );
      const sameGroup = (candidate: Record<string, unknown>): boolean =>
        [
          candidate.id,
          candidate.groupId,
          candidate.group_id,
          candidate.canonicalId,
          candidate.sourceId,
          candidate.key
        ].some(id => Boolean(id && groupIds.has(String(id))));

      const updateItem = (item: StockTarget): void => {
        item.isOos = isOos;
        item.outOfStockUntil = isOos ? until : null;
        for (const key of ['isOutOfStock', 'is_out_of_stock'] as const) {
          if (Object.prototype.hasOwnProperty.call(item, key)) {
            (item as Record<string, unknown>)[key] = isOos;
          }
        }
        if (Object.prototype.hasOwnProperty.call(item, 'out_of_stock_until')) {
          (item as Record<string, unknown>).out_of_stock_until = isOos ? until : null;
        }
      };
      const updateGroup = (candidate: { options?: MenuOptionDraft[] } & Record<string, unknown>): void => {
        for (const option of candidate.options || []) {
          const productId = String(
            (option as { productId?: string; product_id?: string }).productId ||
              (option as { product_id?: string }).product_id ||
              ''
          );
          if (group ? sameGroup(candidate) && sameItem(option) : Boolean(target.id && productId === String(target.id))) {
            updateItem(option);
          }
        }
      };

      const saved = state.savedSnapshot ? (JSON.parse(state.savedSnapshot) as MenuCategoryDraft[]) : null;
      for (const data of [state.categories, saved]) {
        for (const candidate of data || []) {
          if (candidate.id === category.id) {
            (candidate.items || []).filter(sameItem).forEach(updateItem);
          }
          (candidate.groups || []).forEach(g =>
            updateGroup(g as unknown as { options?: MenuOptionDraft[] } & Record<string, unknown>)
          );
          for (const item of candidate.items || []) {
            (item.modifierGroups || []).forEach(mg =>
              updateGroup(mg as unknown as { options?: MenuOptionDraft[] } & Record<string, unknown>)
            );
          }
        }
      }
      state.modifierLibrary.forEach(lib =>
        updateGroup(lib as unknown as { options?: MenuOptionDraft[] } & Record<string, unknown>)
      );

      set(prev => ({
        categories: cloneCategories(prev.categories),
        savedSnapshot: saved ? canonicalMenuSnapshot(saved) : prev.savedSnapshot
      }));
    };

    const runFetchMenuData = async () => {
      const host = getHost();
      set({
        isLoading: true,
        isLoadedCompletely: false,
        loadError: false,
        scheduleVisible: isMenuScheduleButtonVisible(host)
      });

      try {
        const tenantId = resolveTenantId();
        const workerBase = resolveWorkerBase();
        const [res, libraryResponse, imageListRes] = await Promise.all([
          menuApiFetch(`${workerBase}/api/tenant/bootstrap?tenant_id=${tenantId}&_t=${Date.now()}`),
          menuApiFetch(`${workerBase}/api/menu/modifier-library?tenant_id=${encodeURIComponent(tenantId)}&_t=${Date.now()}`),
          menuApiFetch(`${workerBase}/api/image_list?tenant_id=${encodeURIComponent(tenantId)}&_t=${Date.now()}`).catch(
            () => null
          )
        ]);
        if (!res.ok) throw new Error('Failed to load bootstrap');
        const data = (await res.json()) as MenuBootstrapResponseDto & {
          tenant?: { operatingShifts?: unknown[] };
        };
        if (
          data.menuComplete !== true ||
          !Array.isArray(data.catalog) ||
          !Array.isArray(data.modifiers) ||
          (data.customizations !== undefined && !Array.isArray(data.customizations))
        ) {
          throw new Error('Incomplete menu');
        }
        if (data.tenant && typeof host.applyTenantBranding === 'function') {
          host.applyTenantBranding(data.tenant);
        }
        if (data.tenant && Array.isArray(data.tenant.operatingShifts)) {
          host.storeOperatingShifts = data.tenant.operatingShifts;
        }

        if (!libraryResponse.ok) throw new Error('Failed to load modifier library');
        const libraryData = (await libraryResponse.json()) as ModifierLibraryResponseDto;
        if (libraryData.complete !== true || !Array.isArray(libraryData.groups)) {
          throw new Error('Incomplete modifier library');
        }

        let nextImageKeys = get().tenantImageKeys;
        if (imageListRes && imageListRes.ok) {
          try {
            const imgArr = (await imageListRes.json()) as unknown;
            if (Array.isArray(imgArr)) {
              nextImageKeys = new Set(imgArr.map(item => String(item)));
            }
          } catch {
            // Optional image list failure does not block menu loading.
          }
        }

        const categories = normalizeBootstrapMenuCategories({
          bootstrap: data,
          libraryGroups: libraryData.groups,
          tenantId,
          locale: readCurrentLang()
        });

        if (data.unifiedMenu && host.UnifiedMenu?.load) {
          await host.UnifiedMenu.load();
        }

        if (typeof host.updatePosCatalogPriceMap === 'function') {
          host.updatePosCatalogPriceMap(categories);
        }

        const sidebarTab = get().sidebarTab;
        const nextActiveIndex = resolveInitialCategoryIndex(categories, sidebarTab);
        const snap = canonicalMenuSnapshot(categories);

        set({
          categories,
          modifierLibrary: libraryData.groups,
          tenantImageKeys: nextImageKeys,
          savedSnapshot: snap,
          isDirty: false,
          isLoadedCompletely: true,
          loadError: false,
          activeCategoryIndex: nextActiveIndex,
          scheduleVisible: isMenuScheduleButtonVisible(host)
        });
        syncExternalSideEffects();
      } catch (e) {
        console.warn('Complete menu load failed:', e);
        const current = get();
        if (current.isDirty && current.categories) {
          set({ isLoadedCompletely: false });
          notifyToast(
            tr('menuIncompleteReload') || 'Tải menu không thành công, đã giữ nguyên bản nháp đang sửa.',
            'warning'
          );
          return;
        }
        set({
          isLoadedCompletely: false,
          loadError: true,
          categories: null,
          savedSnapshot: null,
          isDirty: false,
          activeCategoryIndex: -1
        });
        syncExternalSideEffects();
      } finally {
        set({ isLoading: false });
      }
    };

    return {
      categories: null,
      savedSnapshot: null,
      isDirty: false,
      isLoading: false,
      isLoadedCompletely: false,
      isSaving: false,
      isAiTranslating: false,
      loadError: false,
      activeCategoryIndex: -1,
      activeOptionGroupIndex: null,
      sidebarTab: readInitialSidebarTab(),
      mobileView: 'master',
      searchQuery: '',
      statusFilter: 'all',
      modifierLibrary: [],
      tenantImageKeys: null,
      scheduleVisible: false,
      renderTick: 0,

      addCategoryOpen: false,
      isCategoryManagerOpen: false,
      categoryBeforeDisplayOrder: -1,
      displayOrderCategoryId: null,
      displayOrderInitial: [],
      displayOrderGroupInitial: [],
      displayOrderInitialSnapshot: null,
      stockModal: null,
      imageModal: null,

      setLocaleTick: () => {
        set(s => ({ renderTick: s.renderTick + 1, scheduleVisible: isMenuScheduleButtonVisible() }));
      },

      triggerExternalRender: () => {
        set(s => ({ renderTick: s.renderTick + 1 }));
      },

      setSidebarTab: (tab: string) => {
        const normalizedTab: MenuSidebarTab = tab === 'options' ? 'options' : 'products';
        if (!get().confirmLeaveMenu()) return;
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem('pos_menu_subtab', normalizedTab);
          }
        } catch {
          // Ignore storage restriction errors.
        }
        const data = get().categories;
        let nextIndex = get().activeCategoryIndex;
        let nextOptGroup = get().activeOptionGroupIndex;
        if (data && data.length > 0) {
          const activeCat = data[nextIndex];
          if (normalizedTab === 'products') {
            if (!activeCat || isCustomizationCategory(activeCat)) {
              nextIndex = data.findIndex(c => !isCustomizationCategory(c));
            }
          } else if (!activeCat || !isCustomizationCategory(activeCat)) {
            const idx = resolveInitialCategoryIndex(data, 'options');
            nextIndex = idx;
            if (idx >= 0) nextOptGroup = 0;
          }
        }
        set({
          sidebarTab: normalizedTab,
          isCategoryManagerOpen: false,
          mobileView: 'master',
          activeCategoryIndex: nextIndex,
          activeOptionGroupIndex: nextOptGroup
        });
      },

      setMobileView: (view: string) => {
        const mobileView: MenuMobileView = view === 'detail' ? 'detail' : 'master';
        set({ mobileView });
      },

      setSearchQuery: (query: string) => {
        set({ searchQuery: query });
      },

      setStatusFilter: (status: string) => {
        const statusFilter: MenuStatusFilter =
          status === 'instock' || status === 'oos' ? status : 'all';
        set({ statusFilter });
      },

      selectCategory: (index: number) => {
        const state = get();
        if (index !== state.activeCategoryIndex && !state.confirmLeaveMenu()) return;
        set({
          isCategoryManagerOpen: false,
          activeCategoryIndex: index,
          mobileView: 'detail'
        });
      },

      loadMenuData: () => {
        if (!inFlightLoadPromise) {
          inFlightLoadPromise = runFetchMenuData().finally(() => {
            inFlightLoadPromise = null;
          });
        }
        return inFlightLoadPromise;
      },

      checkDirty: () => {
        const state = get();
        if (state.isSaving) return state.isDirty;
        if (!state.isLoadedCompletely || !state.savedSnapshot || !state.categories) {
          return state.isDirty;
        }
        const currentSnap = canonicalMenuSnapshot(state.categories);
        const dirty = currentSnap !== state.savedSnapshot;
        if (dirty !== state.isDirty) {
          set({ isDirty: dirty });
        }
        return dirty;
      },

      markDirty: () => {
        const state = get();
        if (state.savedSnapshot && state.isLoadedCompletely && state.categories) {
          state.checkDirty();
        } else if (!state.isDirty) {
          set({ isDirty: true });
        }
      },

      clearDirty: () => {
        const state = get();
        set({
          isDirty: false,
          savedSnapshot: canonicalMenuSnapshot(state.categories)
        });
      },

      confirmLeaveMenu: () => {
        const state = get();
        if (state.isSaving || state.stockModal?.saving) return false;
        const dirty = state.checkDirty();
        if (!dirty) return true;
        if (!confirmHost(tr('menuDiscardConfirm'))) return false;
        const restored = state.savedSnapshot
          ? (JSON.parse(state.savedSnapshot) as MenuCategoryDraft[])
          : null;
        const nextActive = restored?.length
          ? Math.max(0, Math.min(state.activeCategoryIndex, restored.length - 1))
          : -1;
        set({
          categories: restored,
          activeCategoryIndex: nextActive,
          isDirty: false,
          savedSnapshot: canonicalMenuSnapshot(restored)
        });
        syncExternalSideEffects();
        return true;
      },

      saveMenuData: async (skipConfirm = false) => {
        const state = get();
        if (!state.isLoadedCompletely) {
          alertHost(tr('menuIncompleteReload'));
          return;
        }
        if (!state.categories || state.isSaving || state.stockModal?.saving) return;
        if (!skipConfirm && !confirmHost(tr('confirmSaveMenu'))) return;

        let output: MenuWirePayload;
        try {
          output = serializeMenuDataWithModel(state.categories);
          output.__delete = getMenuDeletionsWithModel(
            JSON.parse(state.savedSnapshot || '[]') as MenuCategoryDraft[],
            state.categories
          );
        } catch (error) {
          alertHost(tr('menuSaveFail') + (error instanceof Error ? error.message : String(error)));
          return;
        }

        set({ isSaving: true });
        const host = getHost();
        try {
          const res = await menuApiFetch(
            `${resolveWorkerBase()}/api/menu?tenant_id=${resolveTenantId()}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(output)
            }
          );
          if (!res.ok) {
            const details = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
            const code = details?.code || details?.error || '';
            throw new Error(`API returned ${res.status}${code ? ` (${code})` : ''}`);
          }
          if (host.UnifiedMenu?.enabled && host.UnifiedMenu.load) {
            await host.UnifiedMenu.load();
          }
          const latest = get();
          const savedSnap = canonicalMenuSnapshot(latest.categories);
          const nextUpdates: Partial<PosMenuStoreState> = {
            isDirty: false,
            savedSnapshot: savedSnap
          };
          if (latest.isCategoryManagerOpen) {
            Object.assign(nextUpdates, captureDisplayOrder(latest.categories));
          }
          set(nextUpdates);
          syncExternalSideEffects();

          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.removeItem('tenant_customizations_' + resolveTenantId());
            }
          } catch {
            // Ignore storage errors.
          }
          if (typeof host.updatePosCatalogPriceMap === 'function') {
            host.updatePosCatalogPriceMap(latest.categories);
          }
          if (!skipConfirm) {
            alertHost(tr('menuSaveSuccess'));
          }
        } catch (e) {
          alertHost(tr('menuSaveFail') + (e instanceof Error ? e.message : String(e)));
        } finally {
          set({ isSaving: false });
        }
      },

      acknowledgeMenuScheduleSave: (patch: ScheduleSavePatch) => {
        const state = get();
        if (!state.savedSnapshot) return;
        const saved = JSON.parse(state.savedSnapshot) as MenuCategoryDraft[];
        for (const cat of saved) {
          const id = String(cat.databaseId || cat.catId || cat.id || '');
          const entry = patch.categories.find(item => item.id === id);
          if (entry) {
            Object.assign(cat, {
              availabilityMode: entry.availabilityMode,
              shiftIds: [...entry.shiftIds],
              hideWhenUnavailable: entry.hideWhenUnavailable
            });
          }
          for (const item of cat.items || []) {
            const itemPatch = patch.items.find(row => row.id === String(item.id) && row.categoryId === id);
            if (itemPatch) {
              Object.assign(item, {
                availabilityMode: itemPatch.availabilityMode,
                shiftIds: [...itemPatch.shiftIds]
              });
            }
          }
        }
        const savedSnapshot = canonicalMenuSnapshot(saved);
        const isDirty = canonicalMenuSnapshot(state.categories) !== savedSnapshot;
        set({ savedSnapshot, isDirty });
        syncExternalSideEffects();
      },

      pruneSavedMenuShiftAssignments: (validIds: Set<string>) => {
        const state = get();
        if (!state.savedSnapshot) return;
        const saved = JSON.parse(state.savedSnapshot) as MenuCategoryDraft[];
        for (const cat of saved) {
          if ((cat.type || 'catalog') !== 'catalog') continue;
          for (const entity of [cat, ...(cat.items || [])]) {
            if (Array.isArray(entity.shiftIds)) {
              entity.shiftIds = entity.shiftIds.filter(id => validIds.has(String(id)));
            }
          }
        }
        const savedSnapshot = canonicalMenuSnapshot(saved);
        set({ savedSnapshot });
        get().checkDirty();
      },

      openAddCategoryModal: () => {
        if (!get().confirmLeaveMenu()) return;
        set({ addCategoryOpen: true });
      },

      closeAddCategoryModal: () => {
        set({ addCategoryOpen: false });
      },

      confirmAddCategory: (rawName: string, rawShortName: string) => {
        const name = rawName.trim();
        if (!name) {
          alertHost(tr('promptCategoryNameEmpty'));
          return;
        }
        const shortName = rawShortName.trim() || name;
        let baseSlug = name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/_+/g, '');
        if (!baseSlug) baseSlug = 'cat';
        const slug = `${baseSlug}-${Date.now().toString(36)}`;
        const newCat: MenuCategoryDraft = {
          id: slug,
          title: name,
          shortName,
          type: 'catalog',
          allowCustomization: false,
          appliedModifiers: [],
          items: []
        };
        const current = get().categories ? [...get().categories!] : [];
        current.push(newCat);
        const nextIdx = current.length - 1;
        set(prev => ({
          categories: current,
          addCategoryOpen: false,
          activeCategoryIndex: prev.isCategoryManagerOpen ? prev.activeCategoryIndex : nextIdx
        }));
        get().markDirty();
      },

      promptRenameCategoryAtIndex: async (idx: number) => {
        const currentCat = get().categories?.[idx];
        if (!currentCat) return;
        const newTitle = promptHost(tr('promptCategoryNamePrompt'), currentCat.title);
        if (newTitle === null) return;
        const trimmed = newTitle.trim();
        if (!trimmed) {
          alertHost(tr('promptCategoryNameEmpty'));
          return;
        }
        const categories = cloneCategories(get().categories);
        if (!categories || !categories[idx]) return;
        categories[idx] = { ...categories[idx]!, title: trimmed, shortName: trimmed };
        set({ categories });
        get().markDirty();
        await get().saveMenuData(true);
      },

      promptRenameCategory: () => {
        const idx = get().activeCategoryIndex;
        if (idx >= 0) {
          void get().promptRenameCategoryAtIndex(idx);
        }
      },

      deleteCategoryAtIndex: async (idx: number) => {
        const state = get();
        if (!state.isLoadedCompletely) {
          alertHost(tr('menuIncompleteReload'));
          return;
        }
        const cat = state.categories?.[idx];
        if (state.isSaving || !state.categories || !cat) return;
        if (!confirmHost(tr('confirmDeleteCategory', { name: cat.title }))) return;

        const saved = state.savedSnapshot
          ? (JSON.parse(state.savedSnapshot) as MenuCategoryDraft[])
          : [];
        let nextSavedSnapshot = state.savedSnapshot;
        if (saved.some(entry => entry.id === cat.id)) {
          set({ isSaving: true });
          try {
            const remaining = saved.filter(entry => entry.id !== cat.id);
            const deletions = getMenuDeletionsWithModel(saved, remaining);
            const res = await menuApiFetch(
              `${resolveWorkerBase()}/api/menu?tenant_id=${resolveTenantId()}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ __delete: deletions })
              }
            );
            if (!res.ok) throw new Error('API returned ' + res.status);
            nextSavedSnapshot = JSON.stringify(remaining);
          } catch (error) {
            set({ isSaving: false });
            alertHost(tr('menuSaveFail') + (error instanceof Error ? error.message : String(error)));
            return;
          } finally {
            set({ isSaving: false });
          }
        }
        const nextCategories = [...get().categories!];
        nextCategories.splice(idx, 1);
        set({
          categories: nextCategories,
          savedSnapshot: nextSavedSnapshot,
          activeCategoryIndex: get().isCategoryManagerOpen ? get().activeCategoryIndex : -1,
          mobileView: get().isCategoryManagerOpen ? get().mobileView : 'master'
        });
        get().checkDirty();
        syncExternalSideEffects();
      },

      deleteActiveCategory: () => {
        const idx = get().activeCategoryIndex;
        if (idx >= 0) {
          void get().deleteCategoryAtIndex(idx);
        }
      },

      updateItemField: (catIndex, itemIndex, patch) => {
        const categories = get().categories;
        if (!categories?.[catIndex]?.items?.[itemIndex]) return;
        const nextCategories = [...categories];
        const cat = nextCategories[catIndex]!;
        const nextItems = [...(cat.items || [])];
        nextItems[itemIndex] = { ...nextItems[itemIndex]!, ...patch };
        nextCategories[catIndex] = { ...cat, items: nextItems };
        set({ categories: nextCategories });
        get().markDirty();
      },

      removeMenuItemAt: (catIndex, itemIndex) => {
        const categories = get().categories;
        const cat = categories?.[catIndex];
        if (!cat) return;
        if (!confirmHost(tr('confirmDeleteItem'))) return;
        const nextCategories = [...categories];
        const nextItems = [...(cat.items || [])];
        nextItems.splice(itemIndex, 1);
        nextCategories[catIndex] = { ...cat, items: nextItems };
        set({ categories: nextCategories });
        get().markDirty();
      },

      uploadDirectItemImage: async (file, catIndex, itemIndex) => {
        if (!file?.type.startsWith('image/')) {
          alertHost(tr('imageUploadFail'));
          return null;
        }
        const cat = get().categories?.[catIndex];
        const item = cat?.items?.[itemIndex];
        if (!cat || !item) return null;
        const tenantId = resolveTenantId();
        const itemName = item.name;
        const imageName = `${cat.id}_${itemName}`;
        try {
          const dataUri = await readMenuImageAsWebp(file, 600, 0.85, readCurrentLang());
          const res = await menuApiFetch(
            `${resolveWorkerBase()}/api/image?tenant_id=${encodeURIComponent(tenantId)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: imageName, dataUri })
            }
          );
          if (!res.ok) throw new Error('Upload failed');
          if (resolveTenantId() !== tenantId) return null;
          const nextKeys = new Set(get().tenantImageKeys || []);
          nextKeys.add(imageName);
          nextKeys.add(itemName);
          set({ tenantImageKeys: nextKeys });
          get().markDirty();
          return dataUri;
        } catch (err) {
          console.error('Direct image upload failed:', err);
          alertHost(tr('imageUploadFail') + ': ' + (err instanceof Error ? err.message : String(err)));
          return null;
        }
      },

      evictCachedImageKey: (src: string) => {
        try {
          const base = typeof window !== 'undefined' ? window.location.href : 'http://localhost';
          const name = new URL(src, base).searchParams.get('name');
          const keys = get().tenantImageKeys;
          if (name && keys?.has(name)) {
            const nextKeys = new Set(keys);
            nextKeys.delete(name);
            set({ tenantImageKeys: nextKeys });
          }
        } catch {
          // Ignore malformed URLs.
        }
      },

      handleMenuCreateClick: () => {
        const host = getHost();
        if (get().sidebarTab === 'options') {
          void host.UnifiedMenu?.group?.();
        } else {
          void host.UnifiedMenu?.product?.(get().activeCategoryIndex);
        }
      },

      openProductEditor: (catIndex, itemIndex, entry) => {
        const host = getHost();
        if (entry === 'options') {
          void host.UnifiedMenu?.product?.(catIndex, itemIndex, 'options');
        } else if (itemIndex !== undefined) {
          void host.UnifiedMenu?.product?.(catIndex, itemIndex);
        } else {
          void host.UnifiedMenu?.product?.(catIndex);
        }
      },

      getItemImageSrc: (catId, itemName) => {
        const host = getHost();
        return getItemImageUrl({
          categoryId: catId,
          itemName,
          tenantId: resolveTenantId(),
          workerBase: resolveWorkerBase(),
          tenantImageKeys: get().tenantImageKeys,
          unifiedImageKey: host.UnifiedMenu?.imageKey
        });
      },

      openCategoriesManager: () => {
        const state = get();
        if (!state.isLoadedCompletely || !state.categories || state.isSaving || state.isCategoryManagerOpen) {
          return;
        }
        const entries = getMenuDisplayEntries(state.categories);
        const activeCat = state.categories[state.activeCategoryIndex];
        let initialSelected =
          activeCat && activeCat.type !== 'modifier' ? activeCat : null;
        if (!initialSelected || !entries.some(e => e.model === initialSelected)) {
          initialSelected = entries.find(e => !e.isOrderSection)?.model || entries[0]?.model || null;
        }
        const captured = captureDisplayOrder(state.categories);
        set({
          categoryBeforeDisplayOrder: state.activeCategoryIndex,
          displayOrderCategoryId: initialSelected?.id || null,
          ...captured,
          isCategoryManagerOpen: true,
          activeCategoryIndex: -1
        });
      },

      closeCategoriesManager: () => {
        const state = get();
        if (state.isSaving) return;
        const data = state.categories || [];
        const restoredIdx = data[state.categoryBeforeDisplayOrder]
          ? state.categoryBeforeDisplayOrder
          : data.findIndex(cat =>
              state.sidebarTab === 'products' ? !isCustomizationCategory(cat) : isCustomizationCategory(cat)
            );
        set({
          isCategoryManagerOpen: false,
          activeCategoryIndex: restoredIdx
        });
      },

      selectDisplayOrderCategory: (cat: MenuCategoryDraft) => {
        set({ displayOrderCategoryId: cat.id });
      },

      moveDisplayOrderItem: (kind, fromIndex, toIndex) => {
        const state = get();
        if (state.isSaving || !state.categories || toIndex === fromIndex) return;
        if (kind === 'section') {
          const entries = getMenuDisplayEntries(state.categories);
          if (fromIndex < 0 || toIndex < 0 || fromIndex >= entries.length || toIndex >= entries.length) return;
          const ordered = [...entries];
          const [moved] = ordered.splice(fromIndex, 1);
          if (!moved) return;
          ordered.splice(toIndex, 0, moved);
          commitMenuDisplayRanks(
            ordered.map(entry => ({ model: entry.model as unknown as Record<string, unknown>, field: entry.field })),
            state.displayOrderInitial
          );
          set({ categories: cloneCategories(state.categories) });
          get().markDirty();
          return;
        }
        if (kind === 'group') {
          const groups = getMenuOrderGroups(state.categories);
          if (fromIndex < 0 || toIndex < 0 || fromIndex >= groups.length || toIndex >= groups.length) return;
          const ordered = [...groups];
          const [moved] = ordered.splice(fromIndex, 1);
          if (!moved) return;
          ordered.splice(toIndex, 0, moved);
          commitMenuDisplayRanks(
            ordered.map(model => ({ model: model as unknown as Record<string, unknown>, field: 'sortOrder' })),
            state.displayOrderGroupInitial
          );
          set({ categories: cloneCategories(state.categories) });
          get().markDirty();
          return;
        }
        const entries = getMenuDisplayEntries(state.categories);
        const selected =
          entries.find(e => e.model.id === state.displayOrderCategoryId)?.model ||
          entries.find(e => !e.isOrderSection)?.model ||
          null;
        if (!selected || !Array.isArray(selected.items)) return;
        if (fromIndex < 0 || toIndex < 0 || fromIndex >= selected.items.length || toIndex >= selected.items.length) {
          return;
        }
        const ordered = [...selected.items];
        const [moved] = ordered.splice(fromIndex, 1);
        if (!moved) return;
        ordered.splice(toIndex, 0, moved);
        selected.items.splice(0, selected.items.length, ...ordered);
        set({ categories: cloneCategories(state.categories) });
        get().markDirty();
      },

      revertCategoriesDisplayOrder: () => {
        const state = get();
        if (state.isSaving || !state.displayOrderInitialSnapshot) return;
        let restored: MenuCategoryDraft[];
        try {
          restored = JSON.parse(state.displayOrderInitialSnapshot) as MenuCategoryDraft[];
        } catch {
          return;
        }
        const nextCat = restored.find(c => !isCustomizationCategory(c)) || restored[0] || null;
        set({
          categories: restored,
          displayOrderCategoryId: nextCat?.id || null,
          isDirty: false,
          savedSnapshot: canonicalMenuSnapshot(restored)
        });
      },

      openStockModal: (catIndex, itemIndex) => {
        const state = get();
        if (state.stockModal?.saving || state.isSaving) return;
        const cat = state.categories?.[catIndex];
        const item = cat?.items?.[itemIndex];
        if (!cat || !item) return;
        const choiceKey = stockChoiceKey(cat, null, item);
        const selected = readStockChoice(item, choiceKey);
        const tomorrow = stockTomorrowDate();
        const isOos = Boolean(item.isOos);
        const returnFocus =
          (typeof document !== 'undefined'
            ? document.getElementById(`menu-item-stock-${catIndex}-${itemIndex}`) || document.activeElement
            : null);
        set({
          stockModal: {
            catIndex,
            itemIndex,
            groupIndex: null,
            optionIndex: null,
            displayName: item.name,
            isCustomization: false,
            triggerId: `menu-item-stock-${catIndex}-${itemIndex}`,
            choiceKey,
            currentlyOos: isOos,
            status: isOos ? 'out_of_stock' : 'in_stock',
            duration: selected.duration,
            date: selected.date,
            minDate: selected.date && selected.date < tomorrow ? selected.date : tomorrow,
            error: '',
            saving: false,
            returnFocus
          }
        });
      },

      openStockModalForCustomization: (catIndex, groupIndex, optionIndex) => {
        const state = get();
        if (state.stockModal?.saving || state.isSaving) return;
        const cat = state.categories?.[catIndex];
        const group = cat?.groups?.[groupIndex];
        const option = group?.options?.[optionIndex];
        if (!cat || !group || !option) return;
        const choiceKey = stockChoiceKey(cat, group, option);
        const selected = readStockChoice(option, choiceKey);
        const tomorrow = stockTomorrowDate();
        const isOos = Boolean(option.isOos);
        const triggerId = `menu-option-stock-${catIndex}-${groupIndex}-${optionIndex}`;
        const returnFocus =
          (typeof document !== 'undefined'
            ? document.getElementById(triggerId) || document.activeElement
            : null);
        set({
          stockModal: {
            catIndex,
            itemIndex: null,
            groupIndex,
            optionIndex,
            displayName: `${group.title} — ${option.name}`,
            isCustomization: true,
            triggerId,
            choiceKey,
            currentlyOos: isOos,
            status: isOos ? 'out_of_stock' : 'in_stock',
            duration: selected.duration,
            date: selected.date,
            minDate: selected.date && selected.date < tomorrow ? selected.date : tomorrow,
            error: '',
            saving: false,
            returnFocus
          }
        });
      },

      closeStockModal: () => {
        const modal = get().stockModal;
        if (!modal || modal.saving) return;
        const focusEl = (
          modal.returnFocus && 'isConnected' in modal.returnFocus && (modal.returnFocus as HTMLElement).isConnected
            ? modal.returnFocus
            : typeof document !== 'undefined'
              ? document.getElementById(modal.triggerId)
              : null
        ) as HTMLElement | null;
        set({ stockModal: null });
        if (focusEl && typeof focusEl.focus === 'function') {
          try {
            focusEl.focus({ preventScroll: true });
          } catch {
            // Ignore focus error in test environments.
          }
        }
      },

      chooseStockStatus: async (choice: string) => {
        const state = get();
        const modal = state.stockModal;
        if (
          !modal ||
          modal.saving ||
          state.isSaving ||
          !['in_stock', 'today', 'multiple_days', 'indefinite'].includes(choice)
        ) {
          return;
        }
        const status: 'in_stock' | 'out_of_stock' = choice === 'in_stock' ? 'in_stock' : 'out_of_stock';
        const duration: StockDurationChoice =
          choice === 'in_stock' ? 'today' : (choice as StockDurationChoice);
        set({
          stockModal: {
            ...modal,
            status,
            duration,
            error: ''
          }
        });
        if (choice !== 'multiple_days') {
          await get().saveStockStatus();
        }
      },

      setStockDate: (date: string) => {
        const modal = get().stockModal;
        if (!modal) return;
        set({
          stockModal: {
            ...modal,
            date,
            error: ''
          }
        });
      },

      saveStockStatus: async () => {
        const state = get();
        const modal = state.stockModal;
        if (!modal || modal.saving || state.isSaving) return;

        const { status, duration, date: untilDate, minDate } = modal;
        if (status === 'out_of_stock' && duration === 'multiple_days' && (!untilDate || untilDate < minDate)) {
          set({
            stockModal: {
              ...modal,
              error: tr(untilDate ? 'stockDateInvalid' : 'alertSelectOosDate')
            }
          });
          return;
        }

        const targetCategory = state.categories?.[modal.catIndex];
        if (!targetCategory) return;
        const targetGroup =
          modal.isCustomization && modal.groupIndex !== null
            ? targetCategory.groups?.[modal.groupIndex]
            : null;

        let body: Record<string, unknown>;
        let targetItem: StockTarget | undefined;
        if (modal.isCustomization && modal.optionIndex !== null) {
          targetItem = targetGroup?.options?.[modal.optionIndex];
          if (!targetGroup || !targetItem) return;
          body = {
            category_slug: targetCategory.type === 'modifier' ? targetCategory.id : 'order_customization',
            customization_key: targetGroup.key || targetGroup.id,
            name: targetItem.originalName || targetItem.name,
            status,
            duration,
            until_date: untilDate ? `${untilDate}T04:00:00+07:00` : null
          };
        } else if (modal.itemIndex !== null) {
          targetItem = targetCategory.items?.[modal.itemIndex];
          if (!targetItem) return;
          body = {
            category_slug: targetCategory.id,
            name: targetItem.originalName || targetItem.name,
            status,
            duration,
            until_date: untilDate ? `${untilDate}T04:00:00+07:00` : null
          };
        } else {
          return;
        }

        set({
          stockModal: {
            ...modal,
            saving: true,
            error: ''
          }
        });

        try {
          const res = await menuApiFetch(
            `${resolveWorkerBase()}/api/menu/stock-status?tenant_id=${resolveTenantId()}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            }
          );
          if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(errData.error || 'Update failed');
          }
        } catch {
          const latestModal = get().stockModal;
          if (latestModal) {
            set({
              stockModal: {
                ...latestModal,
                saving: false,
                error: tr('stockSaveError')
              }
            });
          }
          return;
        }

        const outOfStockUntil =
          status !== 'out_of_stock'
            ? null
            : duration === 'indefinite'
              ? '9999-12-31T23:59:59.000Z'
              : new Date(
                  `${duration === 'today' ? stockTomorrowDate() : untilDate}T04:00:00+07:00`
                ).toISOString();

        applySavedStockStatus(
          targetCategory,
          targetGroup,
          targetItem,
          status === 'out_of_stock',
          outOfStockUntil
        );

        try {
          if (typeof localStorage !== 'undefined') {
            if (outOfStockUntil) {
              localStorage.setItem(modal.choiceKey, JSON.stringify({ until: outOfStockUntil, duration }));
            } else {
              localStorage.removeItem(modal.choiceKey);
            }
          }
        } catch {
          // Storage errors must not break successful stock update.
        }

        const latestModal = get().stockModal;
        if (latestModal) {
          set({ stockModal: { ...latestModal, saving: false } });
        }
        get().closeStockModal();
        get().checkDirty();

        const host = getHost();
        if (host.UnifiedMenu?.enabled && host.UnifiedMenu.load) {
          try {
            await host.UnifiedMenu.load();
          } catch {
            // Stock write already succeeded.
          }
        }
      },

      openImageModal: async (categoryId: string, itemName: string) => {
        const imageKey = `${categoryId}_${itemName}`;
        set({
          imageModal: {
            categoryId,
            itemName,
            imageKey,
            previewUrl: null,
            hasImage: false,
            statusKey: 'imageChecking',
            checking: true,
            uploading: false
          }
        });
        try {
          const tenantId = resolveTenantId();
          const workerBase = resolveWorkerBase();
          const res = await menuApiFetch(
            `${workerBase}/api/image_list?tenant_id=${encodeURIComponent(tenantId)}&_t=${Date.now()}`
          );
          if (res.ok) {
            const list = (await res.json()) as string[];
            const hasImg = list.includes(imageKey) || list.includes(itemName);
            const resolvedName = list.includes(imageKey) ? imageKey : itemName;
            const current = get().imageModal;
            if (!current || current.imageKey !== imageKey) return;
            set({
              imageModal: {
                ...current,
                checking: false,
                hasImage: hasImg,
                previewUrl: hasImg
                  ? `${workerBase}/api/image?tenant_id=${encodeURIComponent(tenantId)}&name=${encodeURIComponent(resolvedName)}&_t=${Date.now()}`
                  : null,
                statusKey: hasImg ? 'imageHasImage' : 'imageNoImage'
              }
            });
          } else {
            const current = get().imageModal;
            if (current && current.imageKey === imageKey) {
              set({ imageModal: { ...current, checking: false, statusKey: 'imageLoadFail' } });
            }
          }
        } catch {
          const current = get().imageModal;
          if (current && current.imageKey === imageKey) {
            set({ imageModal: { ...current, checking: false, statusKey: 'imageLoadFail' } });
          }
        }
      },

      closeImageModal: () => {
        set({ imageModal: null });
      },

      closeAllMenuModals: () => {
        const state = get();
        const patch: Partial<PosMenuStoreState> = {};
        if (state.addCategoryOpen) patch.addCategoryOpen = false;
        if (state.imageModal) patch.imageModal = null;
        if (state.stockModal && !state.stockModal.saving) patch.stockModal = null;
        if (Object.keys(patch).length > 0) {
          set(patch);
        }
      },

      uploadModalImage: async (file: File) => {
        const modal = get().imageModal;
        if (!modal) return;
        set({ imageModal: { ...modal, uploading: true, statusKey: 'imageUploading' } });
        try {
          const dataUri = await readMenuImageAsWebp(file, 800, 0.8, readCurrentLang());
          const res = await menuApiFetch(
            `${resolveWorkerBase()}/api/image?tenant_id=${encodeURIComponent(resolveTenantId())}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: modal.imageKey, dataUri })
            }
          );
          if (!res.ok) throw new Error('Upload failed');
          const nextKeys = new Set(get().tenantImageKeys || []);
          nextKeys.add(modal.imageKey);
          nextKeys.add(modal.itemName);
          const current = get().imageModal;
          if (current) {
            set({
              tenantImageKeys: nextKeys,
              imageModal: {
                ...current,
                uploading: false,
                hasImage: true,
                previewUrl: dataUri,
                statusKey: 'imageUploadSuccess'
              }
            });
          } else {
            set({ tenantImageKeys: nextKeys });
          }
        } catch (e) {
          alertHost(tr('imageUploadFail') + (e instanceof Error ? e.message : String(e)));
          const current = get().imageModal;
          if (current) {
            set({
              imageModal: { ...current, uploading: false, statusKey: 'imageLoadFail' }
            });
          }
        }
      },

      deleteModalImage: async () => {
        const modal = get().imageModal;
        if (!modal) return;
        if (!confirmHost(tr('confirmDeleteImage'))) return;
        set({ imageModal: { ...modal, uploading: true, statusKey: 'imageDeleting' } });
        try {
          const tenantId = resolveTenantId();
          const res = await menuApiFetch(
            `${resolveWorkerBase()}/api/image?tenant_id=${encodeURIComponent(tenantId)}`,
            {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: modal.imageKey })
            }
          );
          if (!res.ok) throw new Error('Delete failed');
          const keys = get().tenantImageKeys;
          const nextKeys = keys ? new Set(keys) : null;
          if (nextKeys) {
            nextKeys.delete(modal.imageKey);
            const bare = modal.imageKey.includes('_')
              ? modal.imageKey.split('_').slice(1).join('_')
              : modal.imageKey;
            nextKeys.delete(bare);
          }
          const current = get().imageModal;
          set({
            tenantImageKeys: nextKeys,
            imageModal: current
              ? {
                  ...current,
                  uploading: false,
                  hasImage: false,
                  previewUrl: null,
                  statusKey: 'imageNoImage'
                }
              : null
          });
          get().markDirty();
        } catch (e) {
          alertHost(tr('imageDeleteFail') + (e instanceof Error ? e.message : String(e)));
          const current = get().imageModal;
          if (current) {
            set({
              imageModal: { ...current, uploading: false, statusKey: 'imageLoadFail' }
            });
          }
        }
      },

      translateMissingMenuWithAI: async () => {
        const state = get();
        if (!state.isLoadedCompletely || state.isSaving || state.isAiTranslating) return;
        const tenantId = resolveTenantId();
        if (!tenantId) return;
        const host = getHost();
        const targetLocales = getActiveMenuTargetLocales(host);
        if (!targetLocales.length) {
          notifyToast(tr('custLangNoneEnabled'), 'info');
          return;
        }
        set({ isAiTranslating: true });
        try {
          if (get().isDirty) {
            await get().saveMenuData(true);
          }
          const count = await requestMenuAiTranslate({
            tenantId,
            workerBase: resolveWorkerBase(),
            targetLocales,
            fetcher: menuApiFetch
          });
          if (count > 0) {
            await get().loadMenuData();
            if (host.UnifiedMenu && typeof host.UnifiedMenu.load === 'function') {
              await host.UnifiedMenu.load().catch(() => null);
            }
            notifyToast(tr('menuAiTranslateDone', { count }), 'success');
          } else {
            notifyToast(tr('menuAiTranslateNothing'), 'info');
          }
        } catch {
          if (!notifyToast(tr('menuAiTranslateFailed'), 'error')) {
            alertHost(tr('menuAiTranslateFailed'));
          }
        } finally {
          set({ isAiTranslating: false });
        }
      }
    };
  });
}

export const posMenuStore = createPosMenuStore();

export function usePosMenuStore(): PosMenuStoreState;
export function usePosMenuStore<T>(selector: (state: PosMenuStoreState) => T): T;
export function usePosMenuStore<T>(selector?: (state: PosMenuStoreState) => T) {
  return useStore(posMenuStore, selector ?? ((s => s) as (state: PosMenuStoreState) => T));
}
