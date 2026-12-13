import { fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MenuWorkspace } from './MenuWorkspace';
import { PosMenuModals } from './PosMenuModals';

describe('MenuWorkspace & PosMenuModals', () => {
  const win = window as unknown as Record<string, unknown>;

  beforeEach(() => {
    win.toggleSidebar = vi.fn();
    win.setMenuMobileView = vi.fn();
    win.saveMenuData = vi.fn();
    win.translateMissingMenuWithAI = vi.fn();
    win.switchTab = vi.fn();
    win.openCategoriesManager = vi.fn();
    win.closeCategoriesManager = vi.fn();
    win.setMenuSidebarTab = vi.fn();
    win.promptRenameCategory = vi.fn();
    win.deleteActiveCategory = vi.fn();
    win.openAddCategoryModal = vi.fn();
    win.closeAddCategoryModal = vi.fn();
    win.confirmAddCategory = vi.fn();
    win.handleMenuCreateClick = vi.fn();
    win.closeModal = vi.fn();
    win.handleImageSelect = vi.fn();
    win.deleteItemImage = vi.fn();
    win.closeCreationTypeModal = vi.fn();
    win.handleSelectCreateType = vi.fn();
    win.closeStockModal = vi.fn();
    win.chooseStockStatus = vi.fn();
    win.updateStockSaveState = vi.fn();
    win.saveStockStatus = vi.fn();
    win.closeBundleEditorModal = vi.fn();
    win.openBundleGuideModal = vi.fn();
    win.addBundleGroup = vi.fn();
    win.clearBundleConfig = vi.fn();
    win.saveBundleConfig = vi.fn();
    win.closeBundleGuideModal = vi.fn();
    win.closeBundleWizard = vi.fn();
    win.bundleWizardBack = vi.fn();
    win.bundleWizardNext = vi.fn();
  });

  it('preserves MenuWorkspace structural invariants and forwards header/sidebar actions', () => {
    const { container } = render(<MenuWorkspace />);

    const heading = container.querySelector('#menu-workspace-heading')!;
    const sidebar = container.querySelector('#menu-sidebar-panel')!;
    const orderScreen = container.querySelector('#menu-display-order-screen') as HTMLElement;

    expect(heading).not.toBeNull();
    expect(heading.querySelector('#menu-mode-tabs')).toBeNull();

    const saveBtn = heading.querySelector('#btn-menu-save') as HTMLButtonElement;
    const manageCatsBtn = heading.querySelector('#btn-menu-manage-cats') as HTMLButtonElement;
    expect(Boolean(saveBtn.compareDocumentPosition(manageCatsBtn) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

    const modeTabs = sidebar.querySelector('#menu-mode-tabs')!;
    const categoriesEl = sidebar.querySelector('#menu-categories')!;
    expect(Boolean(modeTabs.compareDocumentPosition(categoriesEl) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

    expect(orderScreen.hidden).toBe(true);
    expect(orderScreen.querySelector('#menu-order-panels')).not.toBeNull();

    expect(saveBtn.disabled).toBe(true);
    expect(manageCatsBtn.disabled).toBe(true);
    saveBtn.disabled = false;
    manageCatsBtn.disabled = false;
    fireEvent.click(saveBtn);
    expect(win.saveMenuData).toHaveBeenCalledTimes(1);

    fireEvent.click(manageCatsBtn);
    expect(win.openCategoriesManager).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-seg-options')!);
    expect(win.setMenuSidebarTab).toHaveBeenCalledWith('options');

    fireEvent.click(container.querySelector('#btn-menu-order-back')!);
    expect(win.closeCategoriesManager).toHaveBeenCalledTimes(1);
  });

  it('mounts all Phase 2A menu modals with exact legacy IDs and forwards interactions', () => {
    const { container } = render(<PosMenuModals />);

    for (const id of [
      'addCategoryModal',
      'add-cat-input-name',
      'add-cat-input-short-name',
      'add-cat-modifiers-list',
      'imageModal',
      'image-preview',
      'image-file-input',
      'creationTypeModal'
    ]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }

    fireEvent.click(container.querySelector('#btn-add-cat-confirm')!);
    expect(win.confirmAddCategory).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-add-cat-cancel')!);
    expect(win.closeAddCategoryModal).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-delete-image')!);
    expect(win.deleteItemImage).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-image-close')!);
    expect(win.closeModal).toHaveBeenCalledTimes(1);

    const cards = container.querySelectorAll('#creationTypeModal .create-type-card');
    expect(cards.length).toBe(3);
    fireEvent.click(cards[0]!);
    fireEvent.click(cards[1]!);
    fireEvent.click(cards[2]!);
    expect(win.handleSelectCreateType).toHaveBeenNthCalledWith(1, 'standard_item');
    expect(win.handleSelectCreateType).toHaveBeenNthCalledWith(2, 'bundle');
    expect(win.handleSelectCreateType).toHaveBeenNthCalledWith(3, 'global_customization');

    fireEvent.click(container.querySelector('#creationTypeModal')!);
    expect(win.closeCreationTypeModal).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-creation-type-close')!);
    expect(win.closeCreationTypeModal).toHaveBeenCalledTimes(2);
  });

  it('mounts StockDrawer with uncontrolled fields and forwards stock actions', () => {
    const { container } = render(<PosMenuModals />);

    for (const id of [
      'stockModal',
      'stock-item-name',
      'stock-modal-title',
      'stock-current-status',
      'stock-linked-notice',
      'btn-stock-restore',
      'stock-choice-today',
      'stock-choice-multiple_days',
      'stock-choice-indefinite',
      'stock-status-select',
      'stock-duration-select',
      'oos-date-container',
      'oos-until-date',
      'stock-drawer-error',
      'stock-drawer-status',
      'btn-stock-cancel',
      'btn-stock-save'
    ]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }

    fireEvent.click(container.querySelector('#stock-choice-today')!);
    fireEvent.click(container.querySelector('#stock-choice-multiple_days')!);
    fireEvent.click(container.querySelector('#stock-choice-indefinite')!);
    fireEvent.click(container.querySelector('#btn-stock-restore')!);
    expect(win.chooseStockStatus).toHaveBeenNthCalledWith(1, 'today');
    expect(win.chooseStockStatus).toHaveBeenNthCalledWith(2, 'multiple_days');
    expect(win.chooseStockStatus).toHaveBeenNthCalledWith(3, 'indefinite');
    expect(win.chooseStockStatus).toHaveBeenNthCalledWith(4, 'in_stock');

    fireEvent.change(container.querySelector('#oos-until-date')!, { target: { value: '2026-12-20' } });
    expect(win.updateStockSaveState).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-stock-save')!);
    expect(win.saveStockStatus).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-stock-close')!);
    fireEvent.click(container.querySelector('#btn-stock-cancel')!);
    fireEvent.click(container.querySelector('#stockModal')!);
    expect(win.closeStockModal).toHaveBeenCalledTimes(3);
  });

  it('mounts BundleEditorDrawer, BundleGuideModal, and BundleWizard and forwards interactions', () => {
    const { container } = render(<PosMenuModals />);

    for (const id of [
      'modal-bundle-editor',
      'bundle-groups-list',
      'bundle-group-count-badge',
      'bundle-group-config-panel',
      'bundle-danger-zone-card',
      'bundleGuideModal',
      'bundle-wizard',
      'bundle-wizard-title',
      'bundle-wizard-steps',
      'bundle-wizard-body',
      'bundle-wizard-error'
    ]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }

    fireEvent.click(container.querySelector('#btn-add-bundle-group')!);
    expect(win.addBundleGroup).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-open-bundle-guide')!);
    fireEvent.click(container.querySelector('#btn-open-bundle-sidebar-guide')!);
    expect(win.openBundleGuideModal).toHaveBeenCalledTimes(2);

    fireEvent.click(container.querySelector('#btn-bundle-remove-config')!);
    expect(win.clearBundleConfig).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-bundle-modal-save')!);
    expect(win.saveBundleConfig).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-bundle-modal-cancel')!);
    fireEvent.click(container.querySelector('.bundle-modal-close-btn')!);
    expect(win.closeBundleEditorModal).toHaveBeenCalledTimes(2);

    fireEvent.click(container.querySelector('#bundleGuideModal')!);
    fireEvent.click(container.querySelector('#i18n-btn-bundle-guide-gotit')!);
    expect(win.closeBundleGuideModal).toHaveBeenCalledTimes(2);

    fireEvent.click(container.querySelector('#bundle-wizard-prev')!);
    expect(win.bundleWizardBack).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#bundle-wizard-next')!);
    expect(win.bundleWizardNext).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#bundle-wizard-close')!);
    expect(win.closeBundleWizard).toHaveBeenCalledTimes(1);
  });
});
