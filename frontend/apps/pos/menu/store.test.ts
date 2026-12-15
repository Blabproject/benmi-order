import { beforeEach, describe, expect, it, vi } from 'vitest';
import { posMenuStore } from './store';

function makeResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body
  } as Response;
}

describe('posMenuStore', () => {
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
    win.prompt = vi.fn(() => 'Renamed Category');
    win.showToast = vi.fn();
    win.UnifiedMenu = {
      enabled: true,
      load: vi.fn(async () => ({})),
      product: vi.fn(),
      group: vi.fn(),
      groupCount: () => 0,
      imageKey: () => null,
      sidebar: vi.fn(() => true),
      workspace: vi.fn(() => true)
    };
    sessionStorage.clear();
    localStorage.clear();
  });

  it('refuses to mark menu complete on incomplete bootstrap and sets loadError', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('/api/tenant/bootstrap')) {
        return makeResponse({ menuComplete: false, catalog: [], modifiers: [] });
      }
      if (s.includes('/api/menu/modifier-library')) {
        return makeResponse({ complete: true, groups: [] });
      }
      return makeResponse([]);
    });
    (window as unknown as { posApiFetch: typeof fetch }).posApiFetch = fetchMock;

    await posMenuStore.getState().loadMenuData();
    const state = posMenuStore.getState();
    expect(state.isLoadedCompletely).toBe(false);
    expect(state.loadError).toBe(true);
    expect(state.categories).toBeNull();
  });

  it('preserves unsaved dirty draft if reload fails', async () => {
    posMenuStore.setState({
      categories: [{ id: 'cat_1', title: 'Draft', type: 'catalog', items: [] }],
      isDirty: true,
      isLoadedCompletely: true
    });
    (window as unknown as { posApiFetch: typeof fetch }).posApiFetch = vi.fn(async () =>
      makeResponse({}, false, 503)
    );

    await posMenuStore.getState().loadMenuData();
    expect(posMenuStore.getState().categories?.[0]?.title).toBe('Draft');
    expect(posMenuStore.getState().isDirty).toBe(true);
    expect(posMenuStore.getState().isLoadedCompletely).toBe(false);
  });

  it('loads complete bootstrap, normalizes categories, and tracks dirty state + rollback', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('/api/tenant/bootstrap')) {
        return makeResponse({
          menuComplete: true,
          catalog: [
            {
              id: 'cat_main',
              title: '主食',
              type: 'catalog',
              items: [{ id: 'item_1', name: '雞胸飯', price: 120, isOos: false }]
            }
          ],
          modifiers: [],
          unifiedMenu: true
        });
      }
      if (s.includes('/api/menu/modifier-library')) {
        return makeResponse({ complete: true, groups: [] });
      }
      if (s.includes('/api/image_list')) {
        return makeResponse(['cat_main_雞胸飯']);
      }
      return makeResponse({});
    });
    (window as unknown as { posApiFetch: typeof fetch }).posApiFetch = fetchMock;

    await posMenuStore.getState().loadMenuData();
    let s = posMenuStore.getState();
    expect(s.isLoadedCompletely).toBe(true);
    expect(s.isDirty).toBe(false);
    expect(s.activeCategoryIndex).toBe(0);
    expect(s.tenantImageKeys?.has('cat_main_雞胸飯')).toBe(true);

    s.updateItemField(0, 0, { price: 135 });
    expect(posMenuStore.getState().isDirty).toBe(true);
    expect(posMenuStore.getState().categories?.[0]?.items[0]?.price).toBe(135);

    expect(s.confirmLeaveMenu()).toBe(true);
    s = posMenuStore.getState();
    expect(s.isDirty).toBe(false);
    expect(s.categories?.[0]?.items[0]?.price).toBe(120);
  });

  it('deletes category with deletion-only payload while preserving unsaved edits on remaining categories', async () => {
    const calls: Array<{ url: string; method?: string; body?: string }> = [];
    (window as unknown as { posApiFetch: typeof fetch }).posApiFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(url), method: init?.method, body: init?.body as string | undefined });
        return makeResponse({ ok: true });
      }
    );

    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [
        {
          id: 'cat_food',
          databaseId: 'db_food',
          title: 'Food',
          type: 'catalog',
          items: [{ id: 'item_1', name: 'One', price: 10 }]
        },
        { id: 'cat_drinks', databaseId: 'db_drinks', title: 'Drinks', type: 'catalog', items: [] }
      ]
    });
    posMenuStore.getState().clearDirty();
    const cats = posMenuStore.getState().categories!;
    posMenuStore.setState({
      categories: [cats[0]!, { ...cats[1]!, title: 'Unsaved Drinks' }],
      isDirty: true
    });

    await posMenuStore.getState().deleteCategoryAtIndex(0);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      __delete: { categories: ['db_food'], items: [], customizations: [] }
    });
    expect(posMenuStore.getState().categories?.[0]?.title).toBe('Unsaved Drinks');
    expect(posMenuStore.getState().isDirty).toBe(true);
  });

  it('supports adding and renaming categories cleanly', async () => {
    const posts: string[] = [];
    (window as unknown as { posApiFetch: typeof fetch }).posApiFetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.body) posts.push(String(init.body));
        return makeResponse({ ok: true });
      }
    );

    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [],
      savedSnapshot: '[]'
    });
    posMenuStore.getState().clearDirty();

    posMenuStore.getState().confirmAddCategory('麵類', '麵');
    expect(posMenuStore.getState().categories).toHaveLength(1);
    expect(posMenuStore.getState().isDirty).toBe(true);
    expect(posMenuStore.getState().activeCategoryIndex).toBe(0);

    await posMenuStore.getState().promptRenameCategoryAtIndex(0);
    expect(posMenuStore.getState().categories?.[0]?.title).toBe('Renamed Category');
    expect(posts).toHaveLength(1);
    expect(posMenuStore.getState().isDirty).toBe(false);
  });

  it('saves stock status independently of /api/menu and preserves unsaved item price edits', async () => {
    const stockRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
    (window as unknown as { posApiFetch: typeof fetch }).posApiFetch = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        stockRequests.push({
          url: String(url),
          body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
        });
        return makeResponse({ success: true });
      }
    );

    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [
        {
          id: 'cat_food',
          title: 'Food',
          type: 'catalog',
          items: [{ id: 'item_a', name: '雞胸肉', originalName: '雞胸肉', price: 100, isOos: false }]
        }
      ],
      activeCategoryIndex: 0
    });
    posMenuStore.getState().clearDirty();

    // Unsaved price draft
    posMenuStore.getState().updateItemField(0, 0, { price: 107 });
    expect(posMenuStore.getState().isDirty).toBe(true);

    // Open stock drawer and quick-mark indefinite
    posMenuStore.getState().openStockModal(0, 0);
    await posMenuStore.getState().chooseStockStatus('indefinite');

    expect(stockRequests).toHaveLength(1);
    expect(stockRequests[0]!.url).toContain('/api/menu/stock-status');
    expect(stockRequests[0]!.body).toMatchObject({
      category_slug: 'cat_food',
      name: '雞胸肉',
      status: 'out_of_stock',
      duration: 'indefinite'
    });
    expect(posMenuStore.getState().stockModal).toBeNull();
    expect(posMenuStore.getState().categories?.[0]?.items[0]?.isOos).toBe(true);
    expect(posMenuStore.getState().categories?.[0]?.items[0]?.price).toBe(107);
    expect(posMenuStore.getState().isDirty).toBe(true);

    // Confirm discard reverts price while keeping persisted OOS status
    expect(posMenuStore.getState().confirmLeaveMenu()).toBe(true);
    expect(posMenuStore.getState().categories?.[0]?.items[0]?.price).toBe(100);
    expect(posMenuStore.getState().categories?.[0]?.items[0]?.isOos).toBe(true);
  });

  it('reorders display entries/items and can revert or close', () => {
    posMenuStore.setState({
      isLoadedCompletely: true,
      activeCategoryIndex: 0,
      categories: [
        {
          id: 'cat_1',
          title: 'First',
          type: 'catalog',
          sortOrder: 1,
          items: [
            { id: 'i1', name: 'Item A', price: 50 },
            { id: 'i2', name: 'Item B', price: 60 }
          ]
        },
        { id: 'cat_2', title: 'Second', type: 'catalog', sortOrder: 2, items: [] }
      ]
    });
    posMenuStore.getState().clearDirty();

    posMenuStore.getState().openCategoriesManager();
    expect(posMenuStore.getState().isCategoryManagerOpen).toBe(true);

    posMenuStore.getState().moveDisplayOrderItem('item', 0, 1);
    expect(posMenuStore.getState().categories?.[0]?.items.map(i => i.name)).toEqual([
      'Item B',
      'Item A'
    ]);
    expect(posMenuStore.getState().isDirty).toBe(true);

    posMenuStore.getState().moveDisplayOrderItem('section', 0, 1);
    expect(Number(posMenuStore.getState().categories?.[0]?.sortOrder)).toBeGreaterThan(
      Number(posMenuStore.getState().categories?.[1]?.sortOrder)
    );

    posMenuStore.getState().revertCategoriesDisplayOrder();
    expect(posMenuStore.getState().categories?.[0]?.items.map(i => i.name)).toEqual([
      'Item A',
      'Item B'
    ]);
    expect(posMenuStore.getState().isDirty).toBe(false);

    posMenuStore.getState().closeCategoriesManager();
    expect(posMenuStore.getState().isCategoryManagerOpen).toBe(false);
    expect(posMenuStore.getState().activeCategoryIndex).toBe(0);
  });

  it('handles schedule save acknowledgement, shift pruning, and sidebar tab session persistence', () => {
    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [
        {
          id: 'cat_1',
          databaseId: 'cat_1',
          title: 'Drinks',
          type: 'catalog',
          availabilityMode: 'always',
          shiftIds: ['shift_1', 'shift_deleted'],
          items: [
            {
              id: 'item_1',
              name: 'Tea',
              price: 30,
              availabilityMode: 'shifts',
              shiftIds: ['shift_1', 'shift_deleted']
            }
          ]
        }
      ]
    });
    posMenuStore.getState().clearDirty();

    posMenuStore.getState().pruneSavedMenuShiftAssignments(new Set(['shift_1']));
    expect(posMenuStore.getState().isDirty).toBe(true);

    posMenuStore.getState().acknowledgeMenuScheduleSave({
      categories: [{ id: 'cat_1', availabilityMode: 'shifts', shiftIds: ['shift_1'], hideWhenUnavailable: true }],
      items: [{ id: 'item_1', categoryId: 'cat_1', availabilityMode: 'always', shiftIds: [] }]
    });
    const saved = JSON.parse(posMenuStore.getState().savedSnapshot || '[]');
    expect(saved[0].shiftIds).toEqual(['shift_1']);
    expect(saved[0].hideWhenUnavailable).toBe(true);

    // Clear dirty before switching tabs
    posMenuStore.getState().clearDirty();
    posMenuStore.getState().setSidebarTab('options');
    expect(posMenuStore.getState().sidebarTab).toBe('options');
    expect(sessionStorage.getItem('pos_menu_subtab')).toBe('options');
  });

  it('runs AI translation flow after flushing dirty draft', async () => {
    const requests: string[] = [];
    (window as unknown as {
      isTenantMultilingualEnabled?: () => boolean;
      getTenantAiTargetLocales?: () => string[];
      posApiFetch?: typeof fetch;
    }).isTenantMultilingualEnabled = () => true;
    (window as unknown as { getTenantAiTargetLocales?: () => string[] }).getTenantAiTargetLocales = () => ['vi', 'en'];
    (window as unknown as { posApiFetch?: typeof fetch }).posApiFetch = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      requests.push(s);
      if (s.includes('/api/menu/ai-translate')) {
        return makeResponse({ translatedCount: 2 });
      }
      if (s.includes('/api/tenant/bootstrap')) {
        return makeResponse({ menuComplete: true, catalog: [], modifiers: [] });
      }
      if (s.includes('/api/menu/modifier-library')) {
        return makeResponse({ complete: true, groups: [] });
      }
      return makeResponse([]);
    });

    posMenuStore.setState({
      isLoadedCompletely: true,
      categories: [{ id: 'cat_1', title: 'Main', type: 'catalog', items: [] }],
      isDirty: true,
      savedSnapshot: '[]'
    });

    await posMenuStore.getState().translateMissingMenuWithAI();
    expect(requests.some(u => u.includes('/api/menu?'))).toBe(true);
    expect(requests.some(u => u.includes('/api/menu/ai-translate'))).toBe(true);
    expect(requests.some(u => u.includes('/api/tenant/bootstrap'))).toBe(true);
    expect(posMenuStore.getState().isAiTranslating).toBe(false);
  });

  it('installs window adapter without clobbering global POS closeModal', async () => {
    const win = window as unknown as {
      closeModal?: () => void;
      closeImageModal?: () => void;
      closePosMenuModals?: () => void;
      updateMenuAiTranslateVisibility?: () => void;
    };
    const posCloseModal = vi.fn();
    win.closeModal = posCloseModal;

    const { installPosMenuWindowAdapter } = await import('./window-adapter');
    installPosMenuWindowAdapter();

    expect(win.closeModal).toBe(posCloseModal);
    expect(typeof win.closeImageModal).toBe('function');
    expect(typeof win.closePosMenuModals).toBe('function');
    expect(typeof win.updateMenuAiTranslateVisibility).toBe('function');

    posMenuStore.setState({
      addCategoryOpen: true,
      imageModal: {
        categoryId: 'cat_1',
        itemName: 'Item 1',
        imageKey: 'img_1',
        previewUrl: null,
        hasImage: false,
        statusKey: '',
        checking: false,
        uploading: false
      },
      stockModal: {
        catIndex: 0,
        itemIndex: 0,
        groupIndex: null,
        optionIndex: null,
        displayName: 'Item 1',
        isCustomization: false,
        triggerId: 'btn',
        choiceKey: 'in_stock',
        currentlyOos: false,
        status: 'in_stock',
        duration: 'today',
        date: '',
        minDate: '2026-12-16',
        error: '',
        saving: false,
        returnFocus: null
      }
    });
    win.closePosMenuModals?.();
    expect(posMenuStore.getState().addCategoryOpen).toBe(false);
    expect(posMenuStore.getState().imageModal).toBeNull();
    expect(posMenuStore.getState().stockModal).toBeNull();
    expect(posCloseModal).not.toHaveBeenCalled();

    // Preserves stockModal while a save request is in flight
    posMenuStore.setState({
      stockModal: {
        catIndex: 0,
        itemIndex: 0,
        groupIndex: null,
        optionIndex: null,
        displayName: 'Item 1',
        isCustomization: false,
        triggerId: 'btn',
        choiceKey: 'today',
        currentlyOos: false,
        status: 'out_of_stock',
        duration: 'today',
        date: '',
        minDate: '2026-12-16',
        error: '',
        saving: true,
        returnFocus: null
      }
    });
    win.closePosMenuModals?.();
    expect(posMenuStore.getState().stockModal?.saving).toBe(true);

    const beforeTick = posMenuStore.getState().renderTick;
    win.updateMenuAiTranslateVisibility?.();
    expect(posMenuStore.getState().renderTick).toBe(beforeTick + 1);
  });
});
