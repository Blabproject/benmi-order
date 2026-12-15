import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { posMenuStore } from '../store';
import { MenuWorkspace } from './MenuWorkspace';
import { PosMenuModals } from './PosMenuModals';

describe('MenuWorkspace & PosMenuModals (Store-connected)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    posMenuStore.setState({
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
      sidebarTab: 'products',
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
      imageModal: null
    });
    const win = window as unknown as Record<string, unknown>;
    win.currentLang = 'zh-TW';
    win.WORKER_BASE = 'https://worker.test';
    win.getTenantIdFromUrl = () => 'tenant_a';
    win.alert = vi.fn();
    win.confirm = vi.fn(() => true);
    win.prompt = vi.fn(() => 'Renamed');
    win.UnifiedMenu = {
      enabled: true,
      load: vi.fn(async () => ({})),
      product: vi.fn(),
      group: vi.fn(),
      groupCount: () => 2,
      imageKey: () => null,
      sidebar: vi.fn(() => true),
      workspace: vi.fn(() => true)
    };
  });

  it('keeps Save and Display Order disabled until loaded, and updates DOM when categories load & edit', () => {
    const { container } = render(<MenuWorkspace />);

    const saveBtn = container.querySelector('#btn-menu-save') as HTMLButtonElement;
    const manageCatsBtn = container.querySelector('#btn-menu-manage-cats') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    expect(manageCatsBtn.disabled).toBe(true);

    act(() => {
      posMenuStore.setState({
        isLoadedCompletely: true,
        categories: [
          {
            id: 'cat_1',
            title: '便當類',
            type: 'catalog',
            sortOrder: 1,
            items: [
              { id: 'item_1', name: '炸雞腿飯', price: 130, isOos: false },
              { id: 'item_2', name: '滷排骨飯', price: 120, isOos: true }
            ]
          }
        ],
        activeCategoryIndex: 0
      });
      posMenuStore.getState().clearDirty();
    });

    expect(manageCatsBtn.disabled).toBe(false);
    expect(saveBtn.disabled).toBe(true);

    const priceInput = container.querySelector('#menu-item-card-0-0 .menu-item-price-input') as HTMLInputElement;
    expect(priceInput.value).toBe('130');

    fireEvent.change(priceInput, { target: { value: '145' } });
    expect(posMenuStore.getState().isDirty).toBe(true);
    expect(saveBtn.disabled).toBe(false);

    const oosToggle = container.querySelector('#menu-item-stock-0-1')!;
    expect(oosToggle.classList.contains('is-oos')).toBe(true);

    const optBtn = container.querySelector('#menu-item-options-0-0')!;
    fireEvent.click(optBtn);
    expect((window as unknown as { UnifiedMenu: { product: ReturnType<typeof vi.fn> } }).UnifiedMenu.product).toHaveBeenCalledWith(0, 0, 'options');
  });

  it('renders categories, AddCategoryModal, DisplayOrderScreen, and switches cleanly to Options tab', () => {
    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [
        {
          id: 'cat_1',
          title: '便當',
          type: 'catalog',
          sortOrder: 1,
          items: [
            { id: 'item_1', name: '雞胸飯', price: 110 },
            { id: 'item_2', name: '牛腩飯', price: 150 }
          ]
        }
      ],
      activeCategoryIndex: 0
    });
    posMenuStore.getState().clearDirty();

    const { container } = render(
      <>
        <MenuWorkspace />
        <PosMenuModals />
      </>
    );

    // Open AddCategoryModal and create category
    fireEvent.click(container.querySelector('#menu-categories .menu-add-option-group-btn')!);
    const addModal = container.querySelector('#addCategoryModal') as HTMLElement;
    expect(addModal.style.display).toBe('flex');

    fireEvent.change(container.querySelector('#add-cat-input-name')!, { target: { value: '飲料' } });
    fireEvent.click(container.querySelector('#btn-add-cat-confirm')!);
    expect(addModal.style.display).toBe('none');
    expect(posMenuStore.getState().categories?.some(c => c.title === '飲料')).toBe(true);

    // Discard dirty before switching tab / opening display order
    act(() => {
      posMenuStore.getState().confirmLeaveMenu();
    });

    // Open Display Order screen and move item down
    fireEvent.click(container.querySelector('#btn-menu-manage-cats')!);
    const orderScreen = container.querySelector('#menu-display-order-screen') as HTMLElement;
    expect(orderScreen.hidden).toBe(false);

    const firstMoveDown = container.querySelector(
      '#menu-order-panels [data-order-kind="item"][data-order-index="0"] button[data-order-delta="1"]'
    ) as HTMLButtonElement;
    fireEvent.click(firstMoveDown);
    expect(posMenuStore.getState().categories?.[0]?.items.map(i => i.name)).toEqual([
      '牛腩飯',
      '雞胸飯'
    ]);
    expect((container.querySelector('#btn-menu-order-save') as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(container.querySelector('#btn-menu-order-back')!);
    expect(orderScreen.hidden).toBe(true);

    // Confirm leaving dirty and switch to options tab
    act(() => {
      posMenuStore.getState().confirmLeaveMenu();
    });
    fireEvent.click(container.querySelector('#btn-seg-options')!);
    expect(posMenuStore.getState().sidebarTab).toBe('options');
    const unified = (window as unknown as {
      UnifiedMenu: { sidebar: ReturnType<typeof vi.fn>; workspace: ReturnType<typeof vi.fn> };
    }).UnifiedMenu;
    expect(unified.sidebar).toHaveBeenCalled();
    expect(unified.workspace).toHaveBeenCalled();
  });

  it('opens StockDrawer and ItemImageModal from store actions and handles interactions', async () => {
    (window as unknown as { posApiFetch: typeof fetch }).posApiFetch = vi.fn(async url => {
      const s = String(url);
      if (s.includes('/api/image_list')) {
        return { ok: true, json: async () => ['cat_1_雞胸飯'] } as Response;
      }
      return { ok: true, json: async () => ({ success: true }) } as Response;
    });

    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [
        {
          id: 'cat_1',
          title: '主餐',
          type: 'catalog',
          items: [{ id: 'item_1', name: '雞胸飯', price: 110, isOos: false }]
        }
      ],
      activeCategoryIndex: 0
    });
    posMenuStore.getState().clearDirty();

    const { container } = render(<PosMenuModals />);

    act(() => {
      posMenuStore.getState().openStockModal(0, 0);
    });
    const stockModal = container.querySelector('#stockModal') as HTMLElement;
    expect(stockModal.style.display).toBe('flex');
    expect(container.querySelector('#stock-item-name')?.textContent).toBe('雞胸飯');

    // Selecting multiple_days shows date picker and Save button without saving immediately
    fireEvent.click(container.querySelector('#stock-choice-multiple_days')!);
    expect((container.querySelector('#oos-date-container') as HTMLElement).style.display).toBe('block');
    expect((container.querySelector('#btn-stock-save') as HTMLButtonElement).hidden).toBe(false);
    expect((container.querySelector('#btn-stock-save') as HTMLButtonElement).disabled).toBe(true);

    const minDate = (container.querySelector('#oos-until-date') as HTMLInputElement).min;
    fireEvent.change(container.querySelector('#oos-until-date')!, { target: { value: minDate } });
    expect((container.querySelector('#btn-stock-save') as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(container.querySelector('#btn-stock-save')!);
    await waitFor(() => {
      expect(stockModal.style.display).toBe('none');
    });
    expect(posMenuStore.getState().categories?.[0]?.items[0]?.isOos).toBe(true);

    // Open and close ImageModal
    await act(async () => {
      await posMenuStore.getState().openImageModal('cat_1', '雞胸飯');
    });
    const imageModal = container.querySelector('#imageModal') as HTMLElement;
    expect(imageModal.style.display).toBe('flex');
    expect((container.querySelector('#btn-delete-image') as HTMLButtonElement).style.display).toBe('block');
    fireEvent.click(container.querySelector('#btn-image-close')!);
    expect(imageModal.style.display).toBe('none');
  });

  it('keeps React menu modals reopenable and unlocks body scroll when global POS closeModal runs', () => {
    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [
        {
          id: 'cat_1',
          title: '主餐',
          type: 'catalog',
          items: [{ id: 'item_1', name: '雞胸飯', price: 110, isOos: false }]
        }
      ],
      activeCategoryIndex: 0
    });
    posMenuStore.getState().clearDirty();

    const { container } = render(<PosMenuModals />);
    const stockModal = container.querySelector('#stockModal') as HTMLElement;
    const addCategoryModal = container.querySelector('#addCategoryModal') as HTMLElement;
    const imageModal = container.querySelector('#imageModal') as HTMLElement;

    expect(stockModal.dataset.reactManagedModal).toBe('true');
    expect(addCategoryModal.dataset.reactManagedModal).toBe('true');
    expect(imageModal.dataset.reactManagedModal).toBe('true');

    // Open stock drawer + add category modal (e.g., before an incoming order modal interrupts)
    act(() => {
      posMenuStore.getState().openStockModal(0, 0);
      posMenuStore.setState({ addCategoryOpen: true });
    });
    expect(stockModal.style.display).toBe('flex');
    expect(addCategoryModal.style.display).toBe('flex');
    expect(document.body.style.overflow).toBe('hidden');

    // Simulate legacy orders-core.js closeModal() behavior
    act(() => {
      container.querySelectorAll<HTMLElement>('.modal').forEach(m => {
        if (m.dataset.reactManagedModal === 'true') return;
        m.style.display = 'none';
      });
      posMenuStore.getState().closeAllMenuModals();
    });

    expect(stockModal.style.display).toBe('none');
    expect(addCategoryModal.style.display).toBe('none');
    expect(document.body.style.overflow).toBe('');

    // Reopening works cleanly (no DOM-vs-React style desync)
    act(() => {
      posMenuStore.getState().openStockModal(0, 0);
      posMenuStore.getState().openAddCategoryModal();
    });
    expect(stockModal.style.display).toBe('flex');
    expect(addCategoryModal.style.display).toBe('flex');
  });

  it('re-evaluates AI translate button visibility when updateMenuAiTranslateVisibility is triggered', async () => {
    const win = window as unknown as {
      isTenantMultilingualEnabled?: () => boolean;
      getTenantAiTargetLocales?: () => string[];
      updateMenuAiTranslateVisibility?: () => void;
    };
    let multilingualEnabled = false;
    win.isTenantMultilingualEnabled = () => multilingualEnabled;
    win.getTenantAiTargetLocales = () => (multilingualEnabled ? ['vi', 'en'] : []);

    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [
        {
          id: 'cat_1',
          title: '主餐',
          type: 'catalog',
          items: [{ id: 'item_1', name: '雞胸飯', price: 110, isOos: false }]
        }
      ],
      activeCategoryIndex: 0
    });

    const { installPosMenuWindowAdapter } = await import('../window-adapter');
    installPosMenuWindowAdapter();

    const { container } = render(<MenuWorkspace />);
    const aiBtn = container.querySelector('#btn-menu-ai-translate') as HTMLButtonElement;
    expect(aiBtn.style.display).toBe('none');
    expect(aiBtn.disabled).toBe(true);

    multilingualEnabled = true;
    act(() => {
      win.updateMenuAiTranslateVisibility?.();
    });
    expect(aiBtn.style.display).toBe('');
    expect(aiBtn.disabled).toBe(false);
  });
});
