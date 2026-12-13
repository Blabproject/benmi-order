export interface MenuUiActions {
  toggleSidebar(open?: boolean): void;
  setMenuMobileView(view: 'master' | 'detail'): void;
  saveMenuData(): Promise<void> | void;
  translateMissingMenuWithAI(): Promise<void> | void;
  switchTab(tab: string): void;
  openCategoriesManager(): void;
  closeCategoriesManager(): void;
  setMenuSidebarTab(tab: 'products' | 'options'): void;
  promptRenameCategory(): void;
  deleteActiveCategory(): void;
  openAddCategoryModal(): void;
  closeAddCategoryModal(): void;
  confirmAddCategory(): void;
  handleMenuCreateClick(): void;
  closeModal(): void;
  handleImageSelect(event: Event): void;
  deleteItemImage(): void;
  closeCreationTypeModal(): void;
  handleSelectCreateType(type: 'standard_item' | 'bundle' | 'global_customization'): void;
  closeStockModal(): void;
  chooseStockStatus(value: string): void;
  updateStockSaveState(): void;
  saveStockStatus(): Promise<void> | void;
  closeBundleEditorModal(): void;
  openBundleGuideModal(): void;
  addBundleGroup(): void;
  clearBundleConfig(): void;
  saveBundleConfig(): void;
  closeBundleGuideModal(): void;
  closeBundleWizard(): void;
  bundleWizardBack(): void;
  bundleWizardNext(): void;
}

export const menuUiActions = window as unknown as MenuUiActions;

const initializedDisabledButtons = new WeakSet<HTMLButtonElement>();

/** Sets initial DOM disabled state once so imperative toggles remain clickable in React 19. */
export function setInitiallyDisabled(el: HTMLButtonElement | null): void {
  if (!el || initializedDisabledButtons.has(el)) return;
  initializedDisabledButtons.add(el);
  el.disabled = true;
}
