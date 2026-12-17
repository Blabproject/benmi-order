import { useEffect, type KeyboardEvent } from 'react';
import { PlusIcon, ChevronRightIcon } from '@shared/ui/PosIcons';
import { getActiveMenuTargetLocales } from '../ai-translate';
import {
  getHost,
  isCustomizationCategory,
  tr,
  usePosMenuStore
} from '../store';
import { CatalogEditorPanel } from './CatalogEditorPanel';
import { MenuDisplayOrderScreen } from './MenuDisplayOrderScreen';
import { PosOptionGroupsSidebarSlot, PosOptionGroupsWorkspaceSlot } from '../../PosOptionGroupsRuntime';

export function MenuWorkspace() {
  const categories = usePosMenuStore(s => s.categories);
  const activeCategoryIndex = usePosMenuStore(s => s.activeCategoryIndex);
  const isDirty = usePosMenuStore(s => s.isDirty);
  const isLoading = usePosMenuStore(s => s.isLoading);
  const isLoadedCompletely = usePosMenuStore(s => s.isLoadedCompletely);
  const isSaving = usePosMenuStore(s => s.isSaving);
  const isStockSaving = usePosMenuStore(s => Boolean(s.stockModal?.saving));
  const isAiTranslating = usePosMenuStore(s => s.isAiTranslating);
  const isCategoryManagerOpen = usePosMenuStore(s => s.isCategoryManagerOpen);
  const sidebarTab = usePosMenuStore(s => s.sidebarTab);
  const mobileView = usePosMenuStore(s => s.mobileView);
  const scheduleVisible = usePosMenuStore(s => s.scheduleVisible);
  const renderTick = usePosMenuStore(s => s.renderTick);

  const setSidebarTab = usePosMenuStore(s => s.setSidebarTab);
  const setMobileView = usePosMenuStore(s => s.setMobileView);
  const selectCategory = usePosMenuStore(s => s.selectCategory);
  const saveMenuData = usePosMenuStore(s => s.saveMenuData);
  const translateMissingMenuWithAI = usePosMenuStore(s => s.translateMissingMenuWithAI);
  const openCategoriesManager = usePosMenuStore(s => s.openCategoriesManager);
  const closeCategoriesManager = usePosMenuStore(s => s.closeCategoriesManager);
  const openAddCategoryModal = usePosMenuStore(s => s.openAddCategoryModal);
  const promptRenameCategory = usePosMenuStore(s => s.promptRenameCategory);
  const deleteActiveCategory = usePosMenuStore(s => s.deleteActiveCategory);
  const handleMenuCreateClick = usePosMenuStore(s => s.handleMenuCreateClick);

  const host = getHost();
  const canAiTranslate = getActiveMenuTargetLocales(host).length > 0;

  useEffect(() => {
    const viewMenu = document.getElementById('view-menu');
    if (viewMenu) {
      viewMenu.setAttribute('data-mobile-view', mobileView);
    }
  }, [mobileView]);

  useEffect(() => {
    if (sidebarTab === 'options' && !isCategoryManagerOpen) {
      host.UnifiedMenu?.sidebar?.();
      host.UnifiedMenu?.workspace?.();
    }
  }, [sidebarTab, isCategoryManagerOpen, isLoadedCompletely, categories, renderTick, host]);

  const catalogList = (categories || [])
    .map((cat, originalIndex) => ({ cat, originalIndex }))
    .filter(({ cat }) => !isCustomizationCategory(cat))
    .sort((a, b) => (Number(a.cat.sortOrder) || 0) - (Number(b.cat.sortOrder) || 0));

  const totalActiveItems = catalogList.reduce(
    (sum, { cat }) => sum + (cat.items || []).filter(item => !item.isOos).length,
    0
  );

  const activeCat =
    sidebarTab === 'products' && activeCategoryIndex >= 0 ? categories?.[activeCategoryIndex] : undefined;

  const isDetail = mobileView === 'detail';
  const mobileTitle = isDetail && activeCat
    ? activeCat.title
    : tr('menuWorkspaceTitle') || '菜單管理';

  const saveButtonText = tr(isSaving ? 'menuSaving' : isDirty ? 'btnMenuSave' : 'menuSaved');

  const handleTabsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 'products'
        : event.key === 'End'
          ? 'options'
          : sidebarTab === 'products'
            ? 'options'
            : 'products';
    setSidebarTab(next);
    document.getElementById(next === 'products' ? 'btn-seg-products' : 'btn-seg-options')?.focus();
  };

  return (
    <div className="menu-workspace">
      <div className="menu-workspace-heading" id="menu-workspace-heading" hidden={isCategoryManagerOpen}>
        <div className="menu-workspace-heading-main">
          <div className="menu-workspace-title-row">
            <button
              type="button"
              className="mobile-nav-toggle-btn menu-header-nav-btn"
              onClick={() => (host as { toggleSidebar?: (v: boolean) => void }).toggleSidebar?.(true)}
              style={{ display: isDetail ? 'none' : '' }}
              aria-label="Mở menu điều hướng"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="4" x2="20" y1="6" y2="6" />
                <line x1="4" x2="20" y1="12" y2="12" />
                <line x1="4" x2="20" y1="18" y2="18" />
              </svg>
            </button>
            <button
              type="button"
              className="menu-mobile-back-btn"
              id="btn-menu-mobile-back"
              onClick={() => setMobileView('master')}
              style={{ display: isDetail ? 'inline-flex' : 'none' }}
              aria-label="Quay lại danh mục"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <h1 className="menu-workspace-title" id="i18n-menu-workspace-title">
              {mobileTitle}
            </h1>
            <div id="menu-workspace-store-slot" className="menu-header-store-slot" />
          </div>
          <p className="menu-workspace-sub" id="i18n-menu-workspace-sub">
            {tr('menuWorkspaceSub')}
          </p>
        </div>

        <div className="menu-workspace-heading-actions">
          <button
            type="button"
            className={`btn btn-primary menu-action-btn${isDirty ? ' has-changes' : ''}`}
            id="btn-menu-save"
            disabled={isSaving || isStockSaving || !isLoadedCompletely || !isDirty}
            onClick={() => void saveMenuData()}
          >
            <svg className="menu-save-check-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span id="btn-menu-save-text">{saveButtonText}</span>
          </button>

          <button
            type="button"
            className={`btn btn-ghost menu-action-btn${isAiTranslating ? ' is-loading' : ''}`}
            id="btn-menu-ai-translate"
            disabled={!canAiTranslate || isSaving || !isLoadedCompletely || isAiTranslating}
            aria-busy={isAiTranslating}
            onClick={() => void translateMissingMenuWithAI()}
            style={{ display: canAiTranslate ? '' : 'none' }}
          >
            <svg className="ai-btn-idle-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            <span id="i18n-btn-menu-ai-translate-text">
              {tr(isAiTranslating ? 'btnMenuAiTranslating' : 'btnMenuAiTranslate')}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-ghost menu-action-btn"
            id="btn-menu-schedule-builder"
            style={{ display: scheduleVisible ? 'inline-flex' : 'none' }}
            onClick={() => (host as { switchTab?: (t: string) => void }).switchTab?.('menu-schedule')}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="21" x2="14" y1="4" y2="4" />
              <line x1="10" x2="3" y1="4" y2="4" />
              <line x1="21" x2="12" y1="12" y2="12" />
              <line x1="8" x2="3" y1="12" y2="12" />
              <line x1="21" x2="16" y1="20" y2="20" />
              <line x1="12" x2="3" y1="20" y2="20" />
              <line x1="14" x2="14" y1="2" y2="6" />
              <line x1="8" x2="8" y1="10" y2="14" />
              <line x1="16" x2="16" y1="18" y2="22" />
            </svg>
            <span id="i18n-btn-menu-schedule-text">{tr('menuScheduleNavBtn')}</span>
          </button>

          <button
            type="button"
            className={`btn btn-ghost menu-action-btn menu-order-entry-btn${isCategoryManagerOpen ? ' active' : ''}`}
            id="btn-menu-manage-cats"
            disabled={isSaving || !isLoadedCompletely}
            onClick={openCategoriesManager}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3v18M4 7l4-4 4 4M16 21V3m-4 14 4 4 4-4" />
            </svg>
            <span id="i18n-btn-manage-cats-text">{tr('btnManageCategories')}</span>
          </button>
        </div>
      </div>

      <div className="split menu-split" id="menu-standard-workspace" hidden={isCategoryManagerOpen}>
        <div className="menu-loading" id="menu-loading" hidden={!isLoading}>
          <div className="menu-loading-status" role="status" aria-live="polite" aria-atomic="true">
            <span className="menu-loading-spinner" aria-hidden="true" />
            <span id="i18n-menu-loading">{tr('menuLoading')}</span>
          </div>
          <div className="menu-loading-preview" aria-hidden="true">
            <div className="menu-loading-row">
              <span className="menu-loading-thumb" />
              <span className="menu-loading-lines"><span /><span /></span>
              <span className="menu-loading-price" />
            </div>
            <div className="menu-loading-row">
              <span className="menu-loading-thumb" />
              <span className="menu-loading-lines"><span /><span /></span>
              <span className="menu-loading-price" />
            </div>
            <div className="menu-loading-row">
              <span className="menu-loading-thumb" />
              <span className="menu-loading-lines"><span /><span /></span>
              <span className="menu-loading-price" />
            </div>
          </div>
        </div>

        <div
          className="panel menu-sidebar-panel"
          id="menu-sidebar-panel"
          aria-busy={isLoading}
          ref={el => {
            if (el) el.inert = isLoading;
          }}
        >
          <div className="menu-sidebar-tabs">
            <div
              className="menu-sidebar-segmented-toggle"
              role="tablist"
              id="menu-mode-tabs"
              aria-label="菜單管理模式"
              onKeyDown={handleTabsKeyDown}
            >
              <button
                type="button"
                className={`menu-seg-btn${sidebarTab === 'products' ? ' active' : ''}`}
                id="btn-seg-products"
                role="tab"
                tabIndex={sidebarTab === 'products' ? 0 : -1}
                aria-selected={sidebarTab === 'products'}
                onClick={() => setSidebarTab('products')}
              >
                <span id="i18n-seg-products">{tr('segProducts')}</span>
              </button>
              <button
                type="button"
                className={`menu-seg-btn${sidebarTab === 'options' ? ' active' : ''}`}
                id="btn-seg-options"
                role="tab"
                tabIndex={sidebarTab === 'options' ? 0 : -1}
                aria-selected={sidebarTab === 'options'}
                onClick={() => setSidebarTab('options')}
              >
                <span id="i18n-seg-options">{tr('segOptions')}</span>
              </button>
            </div>
          </div>

          {sidebarTab === 'options' ? (
            <div
              key="options"
              className="panel-body menu-categories-body is-option-groups"
              id="menu-categories"
              style={{ padding: 0, background: '#fff' }}
            >
              <PosOptionGroupsSidebarSlot />
            </div>
          ) : (
            <div
              key="products"
              className="panel-body menu-categories-body"
              id="menu-categories"
              style={{ padding: 0, background: '#fff' }}
            >
              {categories && (
                <div className="menu-sidebar-section">
                  <button
                    type="button"
                    className="menu-add-option-group-btn"
                    onClick={openAddCategoryModal}
                  >
                    <PlusIcon size={14} />
                    <span>{tr('btnAddCatalogCategory')}</span>
                  </button>
                  {catalogList.map(({ cat, originalIndex }) => {
                    const isActive = activeCategoryIndex === originalIndex && !isCategoryManagerOpen;
                    const itemCount = Array.isArray(cat.items) ? cat.items.length : 0;
                    return (
                      <button
                        key={cat.id || originalIndex}
                        type="button"
                        className={`menu-option-card${isActive ? ' active' : ''}`}
                        aria-pressed={isActive}
                        onClick={() => selectCategory(originalIndex)}
                      >
                        <span className="menu-option-card-content">
                          <span className="menu-option-card-title">{cat.title}</span>
                          <span className="menu-option-card-subtitle">
                            {itemCount} {tr('menuItemUnit')}
                          </span>
                        </span>
                        <span className="menu-option-card-right">
                          <span className="menu-option-card-chevron">
                            <ChevronRightIcon />
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="menu-sidebar-footer" id="menu-sidebar-footer">
            <span id="menu-sidebar-footer-cats">
              {sidebarTab === 'products'
                ? categories
                  ? tr('menuSidebarTotalCats', { count: catalogList.length })
                  : '分類總數：--'
                : ''}
            </span>
            <span className="menu-sidebar-footer-active" id="menu-sidebar-footer-items">
              {sidebarTab === 'products'
                ? categories
                  ? tr('menuSidebarActiveItems', { count: totalActiveItems })
                  : '-- 項餐點供應中'
                : ''}
            </span>
          </div>
        </div>

        <div
          className={`panel menu-editor-panel${sidebarTab === 'options' ? ' is-option-panel' : ''}`}
          id="menu-editor-panel"
          aria-busy={isLoading}
          ref={el => {
            if (el) el.inert = isLoading;
          }}
        >
          <div className="panel-header menu-editor-header" key={`header-${sidebarTab}`}>
            <div className="menu-editor-title-group">
              <button
                type="button"
                className="menu-editor-back-btn"
                id="btn-editor-back"
                onClick={() => setMobileView('master')}
                aria-label="Quay lại"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <div className="panel-title" id="menu-editor-title">
                {sidebarTab === 'products'
                  ? activeCat
                    ? `${activeCat.title} ${tr('menuItemTotalCount', { count: (activeCat.items || []).length })}`
                    : tr('segProducts')
                  : tr('segOptions')}
              </div>
              <button
                type="button"
                className="cat-title-action-btn"
                id="btn-option-group-edit"
                hidden
                aria-label="編輯選項群組"
                title="編輯選項群組"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                </svg>
              </button>
              <details className="menu-help" id="menu-editor-help" hidden={sidebarTab === 'options'}>
                <summary id="menu-help-toggle" aria-label="編輯說明" aria-describedby="i18n-menu-edit-sub">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v6m0 3v1" />
                  </svg>
                </summary>
                <div className="menu-help-text" id="i18n-menu-edit-sub">
                  {tr('menuEditSub')}
                </div>
              </details>
              <div
                className="cat-title-actions"
                id="cat-title-actions"
                hidden={!activeCat}
                style={{ display: activeCat ? '' : 'none' }}
              >
                <button
                  type="button"
                  className="cat-title-action-btn"
                  id="btn-category-rename"
                  hidden={!activeCat}
                  style={{ display: activeCat ? 'inline-flex' : 'none' }}
                  onClick={promptRenameCategory}
                  title="重新命名"
                  aria-label="重新命名分類"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="cat-title-action-btn cat-title-delete-btn"
                  id="btn-category-delete"
                  hidden={!activeCat}
                  style={{ display: activeCat ? 'inline-flex' : 'none' }}
                  onClick={deleteActiveCategory}
                  title="刪除分類"
                  aria-label="刪除分類"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    <line x1="10" x2="10" y1="11" y2="17" />
                    <line x1="14" x2="14" y1="11" y2="17" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="menu-header-actions">
              <button type="button" className="btn menu-action-btn" id="btn-option-add" hidden>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>新增選項</span>
              </button>
              <button
                type="button"
                className="btn btn-yellow menu-action-btn"
                id="btn-menu-add-cat-top"
                style={{ display: 'none' }}
                onClick={openAddCategoryModal}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" x2="12" y1="5" y2="19" />
                  <line x1="5" x2="19" y1="12" y2="12" />
                </svg>
                <span id="i18n-btn-add-cat-top-text">{tr('btnAddCategory')}</span>
              </button>
              <button
                type="button"
                className="btn btn-yellow menu-action-btn"
                id="btn-menu-create-unified"
                hidden={!activeCat}
                onClick={handleMenuCreateClick}
                style={{ minHeight: '48px', display: activeCat ? 'inline-flex' : 'none' }}
                title={tr('menuAddItem')}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" x2="12" y1="5" y2="19" />
                  <line x1="5" x2="19" y1="12" y2="12" />
                </svg>
                <span id="i18n-btn-create-unified-text">{tr('menuAddItem')}</span>
              </button>
              <span id="btn-menu-add-item" style={{ display: 'none' }} aria-hidden="true">
                <span id="i18n-btn-add-item-text" />
              </span>
              <button
                type="button"
                className="btn btn-ghost menu-action-btn"
                id="btn-menu-manage-close"
                style={{ display: 'none' }}
                onClick={closeCategoriesManager}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
                <span id="i18n-btn-manage-close-text">{tr('btnClose')}</span>
              </button>
            </div>
          </div>

          {sidebarTab === 'options' ? (
            <div key="options" className="panel-body menu-editor-body is-option-workspace" id="menu-editor-body">
              <PosOptionGroupsWorkspaceSlot />
            </div>
          ) : (
            <div
              key="products"
              className={`panel-body menu-editor-body${activeCat ? ' is-catalog' : ''}`}
              id="menu-editor-body"
            >
              <CatalogEditorPanel />
            </div>
          )}

          <div
            className="menu-editor-footer"
            id="menu-editor-footer"
            style={{ display: activeCat && sidebarTab === 'products' ? 'flex' : 'none' }}
          >
            <div className="menu-footer-info">
              <span id="menu-footer-showing-count">
                {activeCat
                  ? tr('menuFooterShowing', {
                      cat: activeCat.title,
                      showing: (activeCat.items || []).length,
                      total: (activeCat.items || []).length
                    })
                  : ''}
              </span>
            </div>
            <div className="menu-footer-sync">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  clipRule="evenodd"
                />
              </svg>
              <span id="menu-footer-sync-status">{tr('menuFooterPosSync')}</span>
            </div>
          </div>
        </div>
      </div>

      <MenuDisplayOrderScreen />
    </div>
  );
}
