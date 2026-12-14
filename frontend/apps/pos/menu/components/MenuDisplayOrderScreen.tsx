import { useRef, useState } from 'react';
import {
  getHost,
  getMenuDisplayEntries,
  getMenuOrderGroups,
  tr,
  usePosMenuStore
} from '../store';

export function MenuDisplayOrderScreen() {
  const isCategoryManagerOpen = usePosMenuStore(s => s.isCategoryManagerOpen);
  const categories = usePosMenuStore(s => s.categories);
  const displayOrderCategoryId = usePosMenuStore(s => s.displayOrderCategoryId);
  const isDirty = usePosMenuStore(s => s.isDirty);
  const isSaving = usePosMenuStore(s => s.isSaving);
  const isLoadedCompletely = usePosMenuStore(s => s.isLoadedCompletely);
  const isStockSaving = usePosMenuStore(s => Boolean(s.stockModal?.saving));
  usePosMenuStore(s => s.renderTick);

  const closeCategoriesManager = usePosMenuStore(s => s.closeCategoriesManager);
  const saveMenuData = usePosMenuStore(s => s.saveMenuData);
  const selectDisplayOrderCategory = usePosMenuStore(s => s.selectDisplayOrderCategory);
  const moveDisplayOrderItem = usePosMenuStore(s => s.moveDisplayOrderItem);

  const [dragState, setDragState] = useState<{ kind: 'section' | 'group' | 'item'; index: number } | null>(null);
  const rightTitleRef = useRef<HTMLHeadingElement>(null);

  const host = getHost();
  const isOpen = (host.currentStoreStatus ?? 'open') === 'open';
  const brandName =
    host.currentTenantBrandName ||
    host.storeBrandName ||
    host.currentTenantConfig?.name ||
    host.currentTenantConfig?.storeName ||
    'Quán Ăn Đài Loan';

  const entries = getMenuDisplayEntries(categories);
  const selectedEntry =
    entries.find(e => e.model.id === displayOrderCategoryId) ||
    entries.find(e => !e.isOrderSection) ||
    entries[0] ||
    null;
  const selectedCategory = selectedEntry?.model || null;
  const orderGroups = getMenuOrderGroups(categories);
  const products = selectedCategory?.items || [];

  const saveLabel = isSaving
    ? tr('menuSaving')
    : isDirty
      ? tr('btnSaveSortChanges') || tr('btnMenuSave')
      : tr('menuSaved');

  const rightTitle = selectedEntry?.isOrderSection
    ? tr('menuOrderGroups')
    : selectedCategory
      ? tr('menuOrderItems', { name: String(selectedCategory.title || '') })
      : tr('segProducts');
  const rightItemsCount = selectedEntry?.isOrderSection ? orderGroups.length : products.length;

  const moveRow = (kind: 'section' | 'group' | 'item', from: number, to: number) => {
    moveDisplayOrderItem(kind, from, to);
  };

  return (
    <section
      id="menu-display-order-screen"
      className="menu-display-order-screen"
      hidden={!isCategoryManagerOpen}
      aria-labelledby="menu-order-title"
    >
      <div className="menu-order-header">
        <div className="menu-order-header-left">
          <button
            type="button"
            className="btn menu-order-back-btn"
            id="btn-menu-order-back"
            disabled={isSaving}
            onClick={closeCategoriesManager}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 19-7-7 7-7" />
            </svg>
            <span id="btn-menu-order-back-text">{tr('btnBack')}</span>
          </button>
          <div className="menu-order-title-block">
            <div className="menu-order-title-row">
              <h2 id="menu-order-title" tabIndex={-1}>{tr('manageCategoriesTitle')}</h2>
              <div className={`menu-order-store-badge${isOpen ? '' : ' is-closed'}`} id="menu-order-store-badge">
                <span className="store-badge-dot" />
                <span id="menu-order-store-status-text">{tr(isOpen ? 'statusOpen' : 'statusClosed')}</span>
              </div>
            </div>
            <div className="menu-order-breadcrumb" id="menu-order-breadcrumb">
              <span id="menu-order-bc-mgmt">{tr('menuSortBreadcrumbMenu')}</span> •{' '}
              <span className="bc-store-name" id="menu-order-store-name">{brandName}</span> •{' '}
              <span id="menu-order-bc-dining">{tr('menuSortBreadcrumbDineTakeaway')}</span>
            </div>
          </div>
        </div>
        <div className="menu-order-header-actions">
          <div
            className={`menu-order-save-status ${isDirty ? 'is-dirty' : 'is-saved'}`}
            id="menu-order-save-status"
          >
            <svg className="save-status-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 13l4 4L19 7" />
            </svg>
            <span id="menu-order-save-status-text">
              {tr(isDirty ? 'statusUnsaved' : 'statusAutoSaved')}
            </span>
          </div>
          <button
            type="button"
            className={`btn btn-primary menu-order-save-btn${isDirty ? ' has-changes' : ''}`}
            id="btn-menu-order-save"
            disabled={isSaving || isStockSaving || !isLoadedCompletely || !isDirty}
            onClick={() => void saveMenuData()}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 13l4 4L19 7" />
            </svg>
            <span id="btn-menu-order-save-text">{saveLabel}</span>
          </button>
        </div>
      </div>

      <div className="menu-order-tablet-banner" id="menu-order-tablet-banner">
        <div className="tablet-banner-left">
          <div className="tablet-banner-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
            </svg>
          </div>
          <div className="tablet-banner-text">
            <strong id="tablet-tip-label">{tr('tabletSortTipLabel')}</strong>
            <span id="tablet-tip-desc">{tr('tabletSortTipDesc')}</span>
          </div>
        </div>
      </div>

      <p id="menu-order-description" className="menu-order-description" style={{ display: 'none' }}>
        {tr('manageCategoriesSub')}
      </p>

      <div id="menu-order-panels" className="menu-order-columns">
        {isCategoryManagerOpen && (
          <>
            <section className="menu-order-panel" aria-labelledby="menu-order-sections-title">
              <div className="menu-order-panel-header">
                <div className="panel-header-top-row">
                  <div className="panel-header-title-wrap">
                    <h3 className="panel-header-title" id="menu-order-sections-title">
                      {tr('sortColSectionsTitle')}
                    </h3>
                    <span className="panel-count-badge">
                      {entries.length} {tr('itemUnit')}
                    </span>
                  </div>
                  <span className="panel-header-hint">{tr('sortColClickToView')}</span>
                </div>
              </div>
              <div className="menu-order-list" data-order-list="menu-order-sections-title">
                {entries.length === 0 ? (
                  <p className="menu-order-empty">{tr('menuSelectPrompt')}</p>
                ) : (
                  entries.map((entry, index) => {
                    const isSelected = Boolean(selectedEntry && entry.model === selectedEntry.model);
                    const isDragging = dragState?.kind === 'section' && dragState.index === index;
                    return (
                      <div
                        key={entry.model.id || index}
                        className={`menu-order-card menu-display-order-row${isSelected ? ' is-selected' : ''}${isDragging ? ' dragging' : ''}`}
                        draggable={!isSaving}
                        data-order-kind="section"
                        data-order-index={index}
                        onDragStart={e => {
                          if (isSaving) {
                            e.preventDefault();
                            return;
                          }
                          setDragState({ kind: 'section', index });
                          if (e.dataTransfer) {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', String(index));
                          }
                        }}
                        onDragEnd={() => setDragState(null)}
                        onDragOver={e => {
                          if (dragState?.kind === 'section') {
                            e.preventDefault();
                            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                          }
                        }}
                        onDrop={e => {
                          e.preventDefault();
                          if (dragState?.kind === 'section' && !isSaving) {
                            moveRow('section', dragState.index, index);
                          }
                          setDragState(null);
                        }}
                      >
                        <div className={`menu-order-card-idx menu-order-index${isSelected ? ' is-active-idx' : ''}`} aria-hidden="true">
                          {index + 1}
                        </div>
                        <button
                          type="button"
                          className="menu-order-card-content menu-display-order-name"
                          aria-pressed={isSelected}
                          onClick={() => {
                            selectDisplayOrderCategory(entry.model);
                            rightTitleRef.current?.focus();
                          }}
                        >
                          <div className="menu-order-card-title-row">
                            <strong className="menu-order-card-title">{entry.title}</strong>
                            <span className={`menu-order-tag ${entry.isOrderSection ? 'tag-order' : 'tag-catalog'}`}>
                              {tr(entry.isOrderSection ? 'badgeScopeOrder' : 'badgeFoodItem')}
                            </span>
                          </div>
                          <div className="menu-order-card-sub">
                            {isSelected && <span className="badge-currently-selected">{tr('badgeSelectedState')}</span>}
                            <span className="menu-order-card-detail">
                              {entry.isOrderSection
                                ? tr('customizationOptionsCount', { n: orderGroups.length })
                                : tr('categoryItemsCount', { n: (entry.model.items || []).length })}
                            </span>
                          </div>
                        </button>
                        <div className="menu-order-card-actions">
                          {([-1, 1] as const).map(direction => (
                            <button
                              key={direction}
                              type="button"
                              className="menu-order-move"
                              disabled={index + direction < 0 || index + direction >= entries.length}
                              aria-label={`${tr(direction < 0 ? 'moveDisplayUp' : 'moveDisplayDown')}: ${entry.title}`}
                              data-order-delta={direction}
                              onClick={e => {
                                e.stopPropagation();
                                moveRow('section', index, index + direction);
                              }}
                            >
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d={direction < 0 ? 'M5 15l7-7 7 7' : 'M19 9l-7 7-7-7'} />
                              </svg>
                            </button>
                          ))}
                          <div className="menu-order-drag-handle" title={tr('dragToReorder')}>
                            <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                              <path d="M7 2a2 2 0 10.001 4.001A2 2 0 007 2zm0 6a2 2 0 10.001 4.001A2 2 0 007 8zm0 6a2 2 0 10.001 4.001A2 2 0 007 14zm6-8a2 2 0 10-.001-4.001A2 2 0 0013 6zm0 2a2 2 0 10.001 4.001A2 2 0 0013 8zm0 6a2 2 0 10.001 4.001A2 2 0 0013 14z" />
                            </svg>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="menu-order-panel" aria-labelledby="menu-order-items-title">
              <div className="menu-order-panel-header header-right">
                <div className="panel-header-top-row">
                  <div className="panel-header-title-wrap">
                    <h3 ref={rightTitleRef} className="panel-header-title" id="menu-order-items-title" tabIndex={-1}>
                      {rightTitle}
                    </h3>
                  </div>
                  <span className="panel-count-badge count-badge-right">
                    {tr(selectedEntry?.isOrderSection ? 'nCustomizationsVisible' : 'nItemsVisible', {
                      n: rightItemsCount
                    })}
                  </span>
                </div>
                <div className="panel-header-sub">{tr('sortColItemsSubtitle')}</div>
              </div>
              <div className="menu-order-list" data-order-list="menu-order-items-title">
                {selectedEntry?.isOrderSection ? (
                  orderGroups.length === 0 ? (
                    <p className="menu-order-empty">{tr('menuEmptyCategory')}</p>
                  ) : (
                    orderGroups.map((group, index) => {
                      const groupTitle = String(group.title || group.key || '');
                      const reqText = tr((group as { required?: boolean }).required ? 'requiredOptionBadge' : 'optionalOptionBadge');
                      const countText = `${(group.options || []).length} ${tr('optionsCountUnit')}`;
                      const isDragging = dragState?.kind === 'group' && dragState.index === index;
                      return (
                        <div
                          key={group.canonicalId || group.id || index}
                          className={`menu-order-card menu-display-order-row${isDragging ? ' dragging' : ''}`}
                          draggable={!isSaving}
                          data-order-kind="group"
                          data-order-index={index}
                          onDragStart={e => {
                            if (isSaving) {
                              e.preventDefault();
                              return;
                            }
                            setDragState({ kind: 'group', index });
                            if (e.dataTransfer) {
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', String(index));
                            }
                          }}
                          onDragEnd={() => setDragState(null)}
                          onDragOver={e => {
                            if (dragState?.kind === 'group') {
                              e.preventDefault();
                              if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                            }
                          }}
                          onDrop={e => {
                            e.preventDefault();
                            if (dragState?.kind === 'group' && !isSaving) {
                              moveRow('group', dragState.index, index);
                            }
                            setDragState(null);
                          }}
                        >
                          <div className="menu-order-card-idx menu-order-index" aria-hidden="true">
                            {index + 1}
                          </div>
                          <div className="menu-order-card-content menu-display-order-name">
                            <div className="menu-order-card-title-row">
                              <strong className="menu-order-card-title">{groupTitle}</strong>
                            </div>
                            <div className="menu-order-card-sub">
                              <span className="menu-order-card-detail">{`${reqText} • ${countText}`}</span>
                            </div>
                          </div>
                          <div className="menu-order-card-actions">
                            {([-1, 1] as const).map(direction => (
                              <button
                                key={direction}
                                type="button"
                                className="menu-order-move"
                                disabled={index + direction < 0 || index + direction >= orderGroups.length}
                                aria-label={`${tr(direction < 0 ? 'moveDisplayUp' : 'moveDisplayDown')}: ${groupTitle}`}
                                data-order-delta={direction}
                                onClick={e => {
                                  e.stopPropagation();
                                  moveRow('group', index, index + direction);
                                }}
                              >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d={direction < 0 ? 'M5 15l7-7 7 7' : 'M19 9l-7 7-7-7'} />
                                </svg>
                              </button>
                            ))}
                            <div className="menu-order-drag-handle" title={tr('dragToReorder')}>
                              <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                                <path d="M7 2a2 2 0 10.001 4.001A2 2 0 007 2zm0 6a2 2 0 10.001 4.001A2 2 0 007 8zm0 6a2 2 0 10.001 4.001A2 2 0 007 14zm6-8a2 2 0 10-.001-4.001A2 2 0 0013 6zm0 2a2 2 0 10.001 4.001A2 2 0 0013 8zm0 6a2 2 0 10.001 4.001A2 2 0 0013 14z" />
                              </svg>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )
                ) : products.length === 0 ? (
                  <p className="menu-order-empty">{tr('menuEmptyCategory')}</p>
                ) : (
                  products.map((item, index) => {
                    const isDragging = dragState?.kind === 'item' && dragState.index === index;
                    return (
                      <div
                        key={item.id || `${item.name}-${index}`}
                        className={`menu-order-card menu-display-order-row${isDragging ? ' dragging' : ''}`}
                        draggable={!isSaving}
                        data-order-kind="item"
                        data-order-index={index}
                        onDragStart={e => {
                          if (isSaving) {
                            e.preventDefault();
                            return;
                          }
                          setDragState({ kind: 'item', index });
                          if (e.dataTransfer) {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', String(index));
                          }
                        }}
                        onDragEnd={() => setDragState(null)}
                        onDragOver={e => {
                          if (dragState?.kind === 'item') {
                            e.preventDefault();
                            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                          }
                        }}
                        onDrop={e => {
                          e.preventDefault();
                          if (dragState?.kind === 'item' && !isSaving) {
                            moveRow('item', dragState.index, index);
                          }
                          setDragState(null);
                        }}
                      >
                        <div className="menu-order-card-idx menu-order-index" aria-hidden="true">
                          {index + 1}
                        </div>
                        <div className="menu-order-card-content menu-display-order-name">
                          <div className="menu-order-card-title-row">
                            <strong className="menu-order-card-title">{item.name}</strong>
                          </div>
                          <div className="menu-order-card-sub">
                            <span className="menu-order-item-price">{`$${item.price ?? ''}`}</span>
                          </div>
                        </div>
                        <div className="menu-order-card-actions">
                          {([-1, 1] as const).map(direction => (
                            <button
                              key={direction}
                              type="button"
                              className="menu-order-move"
                              disabled={index + direction < 0 || index + direction >= products.length}
                              aria-label={`${tr(direction < 0 ? 'moveDisplayUp' : 'moveDisplayDown')}: ${item.name}`}
                              data-order-delta={direction}
                              onClick={e => {
                                e.stopPropagation();
                                moveRow('item', index, index + direction);
                              }}
                            >
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d={direction < 0 ? 'M5 15l7-7 7 7' : 'M19 9l-7 7-7-7'} />
                              </svg>
                            </button>
                          ))}
                          <div className="menu-order-drag-handle" title={tr('dragToReorder')}>
                            <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                              <path d="M7 2a2 2 0 10.001 4.001A2 2 0 007 2zm0 6a2 2 0 10.001 4.001A2 2 0 007 8zm0 6a2 2 0 10.001 4.001A2 2 0 007 14zm6-8a2 2 0 10-.001-4.001A2 2 0 0013 6zm0 2a2 2 0 10.001 4.001A2 2 0 0013 8zm0 6a2 2 0 10.001 4.001A2 2 0 0013 14z" />
                            </svg>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </section>
  );
}
