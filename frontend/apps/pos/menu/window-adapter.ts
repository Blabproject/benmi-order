import type { MenuCategoryDraft } from '@shared/contracts/menu-model';
import {
  canonicalMenuSnapshot,
  getHost,
  getHostTargets,
  getMenuDeletionsWithModel,
  isCustomizationCategory,
  isMenuScheduleButtonVisible,
  posMenuStore,
  serializeMenuDataWithModel,
  type ScheduleSavePatch
} from './store';

let adapterInstalled = false;

export function openMenuSettings(): void {
  const host = getHost();
  const state = posMenuStore.getState();
  host.activeTab = 'menu';
  state.setMobileView('master');

  if (typeof document !== 'undefined') {
    document.querySelectorAll('.tab').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.mini-btn').forEach(tab => tab.classList.remove('active'));
    const tabMenu = document.getElementById('tab-menu');
    if (tabMenu) tabMenu.classList.add('active');
    if (typeof host.updateSidebarActive === 'function') {
      host.updateSidebarActive('menu');
    }
    document.querySelectorAll<HTMLElement>('.content').forEach(c => {
      c.style.display = 'none';
    });
    const viewMenu = document.getElementById('view-menu');
    if (viewMenu) viewMenu.style.display = 'block';
    if (typeof host.syncStoreStatusPlacement === 'function') {
      host.syncStoreStatusPlacement('menu');
    }
  }

  posMenuStore.setState({ scheduleVisible: isMenuScheduleButtonVisible(host) });

  if (!state.categories || !state.isLoadedCompletely) {
    void state.loadMenuData();
  } else {
    state.triggerExternalRender();
  }
}

export function installPosMenuWindowAdapter(): void {
  if (adapterInstalled) return;
  adapterInstalled = true;

  const descriptors: PropertyDescriptorMap = {
    currentMenuData: {
      configurable: true,
      get: () => posMenuStore.getState().categories,
      set: (value: MenuCategoryDraft[] | null) => {
        posMenuStore.setState({ categories: value ?? null });
      }
    },
    savedMenuSnapshot: {
      configurable: true,
      get: () => posMenuStore.getState().savedSnapshot,
      set: (value: string | null) => {
        posMenuStore.setState({ savedSnapshot: value ?? null });
      }
    },
    activeCategoryIndex: {
      configurable: true,
      get: () => posMenuStore.getState().activeCategoryIndex,
      set: (value: number) => {
        posMenuStore.setState({ activeCategoryIndex: Number(value) });
      }
    },
    isMenuDirty: {
      configurable: true,
      get: () => posMenuStore.getState().isDirty,
      set: (value: boolean) => {
        posMenuStore.setState({ isDirty: Boolean(value) });
      }
    },
    isMenuLoading: {
      configurable: true,
      get: () => posMenuStore.getState().isLoading,
      set: (value: boolean) => {
        posMenuStore.setState({ isLoading: Boolean(value) });
      }
    },
    isMenuLoadedCompletely: {
      configurable: true,
      get: () => posMenuStore.getState().isLoadedCompletely,
      set: (value: boolean) => {
        posMenuStore.setState({ isLoadedCompletely: Boolean(value) });
      }
    },
    isMenuSaving: {
      configurable: true,
      get: () => posMenuStore.getState().isSaving,
      set: (value: boolean) => {
        posMenuStore.setState({ isSaving: Boolean(value) });
      }
    },
    menuSidebarTab: {
      configurable: true,
      get: () => posMenuStore.getState().sidebarTab,
      set: (value: string) => {
        posMenuStore.setState({ sidebarTab: value === 'options' ? 'options' : 'products' });
      }
    },
    _tenantImageList: {
      configurable: true,
      get: () => posMenuStore.getState().tenantImageKeys,
      set: (value: Set<string> | null) => {
        posMenuStore.setState({ tenantImageKeys: value ?? null });
      }
    }
  };

  const functions: Record<string, (...args: never[]) => unknown> = {
    openMenuSettings,
    loadMenuData: () => posMenuStore.getState().loadMenuData(),
    saveMenuData: ((skipConfirm?: boolean) => posMenuStore.getState().saveMenuData(skipConfirm)) as (
      ...args: never[]
    ) => unknown,
    confirmLeaveMenu: () => posMenuStore.getState().confirmLeaveMenu(),
    checkMenuDirty: () => posMenuStore.getState().checkDirty(),
    markMenuDirty: () => posMenuStore.getState().markDirty(),
    clearMenuDirty: () => posMenuStore.getState().clearDirty(),
    canonicalMenuSnapshot: ((data: unknown) => canonicalMenuSnapshot(data)) as (...args: never[]) => unknown,
    serializeMenuData: ((cats?: MenuCategoryDraft[]) =>
      serializeMenuDataWithModel(cats ?? posMenuStore.getState().categories ?? [], posMenuStore.getState().categories ?? [])) as (
      ...args: never[]
    ) => unknown,
    getMenuDeletions: ((before: MenuCategoryDraft[], after: MenuCategoryDraft[]) =>
      getMenuDeletionsWithModel(before, after)) as (...args: never[]) => unknown,
    isCustomizationCategory: ((cat: MenuCategoryDraft | null | undefined) =>
      isCustomizationCategory(cat)) as (...args: never[]) => unknown,
    renderMenuCategories: () => posMenuStore.getState().setLocaleTick(),
    renderMenuCategoryEditor: () => posMenuStore.getState().setLocaleTick(),
    syncMenuDataFromDOM: () => undefined,
    setMenuMobileView: ((view: string) => posMenuStore.getState().setMobileView(view)) as (
      ...args: never[]
    ) => unknown,
    setMenuSidebarTab: ((tab: string) => posMenuStore.getState().setSidebarTab(tab)) as (
      ...args: never[]
    ) => unknown,
    deleteCategoryAtIndex: ((idx: number) => posMenuStore.getState().deleteCategoryAtIndex(idx)) as (
      ...args: never[]
    ) => unknown,
    acknowledgeMenuScheduleSave: ((patch: ScheduleSavePatch) =>
      posMenuStore.getState().acknowledgeMenuScheduleSave(patch)) as (...args: never[]) => unknown,
    pruneSavedMenuShiftAssignments: ((validIds: Set<string>) =>
      posMenuStore.getState().pruneSavedMenuShiftAssignments(validIds)) as (...args: never[]) => unknown,
    openStockModal: ((cIdx: number, iIdx: number) => posMenuStore.getState().openStockModal(cIdx, iIdx)) as (
      ...args: never[]
    ) => unknown,
    openStockModalForCustomization: ((cIdx: number, gIdx: number, oIdx: number) =>
      posMenuStore.getState().openStockModalForCustomization(cIdx, gIdx, oIdx)) as (...args: never[]) => unknown,
    chooseStockStatus: ((choice: string) => posMenuStore.getState().chooseStockStatus(choice)) as (
      ...args: never[]
    ) => unknown,
    saveStockStatus: () => posMenuStore.getState().saveStockStatus(),
    closeStockModal: () => posMenuStore.getState().closeStockModal(),
    openCategoriesManager: () => posMenuStore.getState().openCategoriesManager(),
    closeCategoriesManager: () => posMenuStore.getState().closeCategoriesManager(),
    openAddCategoryModal: () => posMenuStore.getState().openAddCategoryModal(),
    openImageModal: ((categoryId: string, itemName: string) =>
      posMenuStore.getState().openImageModal(categoryId, itemName)) as (...args: never[]) => unknown,
    closeImageModal: () => posMenuStore.getState().closeImageModal(),
    closePosMenuModals: () => posMenuStore.getState().closeAllMenuModals(),
    translateMissingMenuWithAI: () => posMenuStore.getState().translateMissingMenuWithAI(),
    updateMenuAiTranslateVisibility: () => posMenuStore.getState().setLocaleTick(),
    syncMenuScheduleEntryButtonVisibility: () => {
      posMenuStore.setState({ scheduleVisible: isMenuScheduleButtonVisible() });
    }
  };

  for (const target of getHostTargets()) {
    for (const [key, desc] of Object.entries(descriptors)) {
      Object.defineProperty(target, key, desc);
    }
    for (const [name, fn] of Object.entries(functions)) {
      target[name] = fn;
    }
  }
}

installPosMenuWindowAdapter();
