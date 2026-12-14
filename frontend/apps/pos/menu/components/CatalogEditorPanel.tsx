import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Badge } from '@shared/ui/badge';
import { Button } from '@shared/ui/button';
import { Card } from '@shared/ui/card';
import { ModifyIcon } from '@shared/ui/PosIcons';
import { getHost, readCurrentLang, tr, usePosMenuStore } from '../store';

function CameraIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

interface ProductThumbnailProps {
  categoryIndex: number;
  itemIndex: number;
  itemName: string;
  imageUrl: string | null;
}

function ProductThumbnail({ categoryIndex, itemIndex, itemName, imageUrl }: ProductThumbnailProps) {
  const picker = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const openProductEditor = usePosMenuStore(s => s.openProductEditor);
  const uploadDirectItemImage = usePosMenuStore(s => s.uploadDirectItemImage);
  const evictCachedImageKey = usePosMenuStore(s => s.evictCachedImageKey);

  const rawSrc = uploadedPreview || imageUrl;
  const src = rawSrc && rawSrc !== failedSrc ? rawSrc : null;

  async function handleUpload(file?: File) {
    if (!file || uploading.current) return;
    uploading.current = true;
    setBusy(true);
    try {
      const dataUri = await uploadDirectItemImage(file, categoryIndex, itemIndex);
      if (dataUri) {
        setFailedSrc(null);
        setUploadedPreview(dataUri);
      }
    } finally {
      uploading.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void handleUpload(file);
        }}
      />
      <button
        type="button"
        className={`menu-item-thumb-box${src ? ' has-image' : ''}${dragging ? ' drag-over' : ''}`}
        data-item-thumb-idx={itemIndex}
        title={tr('tooltipDropToUpload')}
        aria-label={`${tr('btnItemImage')}: ${itemName}`}
        aria-busy={busy}
        disabled={busy}
        onClick={() => (src ? openProductEditor(categoryIndex, itemIndex) : picker.current?.click())}
        onDragOver={event => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          void handleUpload(event.dataTransfer.files[0]);
        }}
      >
        {busy ? (
          <div className="thumb-loading-spin" />
        ) : src ? (
          <>
            <img
              src={src}
              alt={itemName}
              className="menu-item-thumb-img"
              onError={() => {
                evictCachedImageKey(src);
                setFailedSrc(src);
              }}
            />
            <div className="thumb-hover-overlay">
              <CameraIcon />
            </div>
          </>
        ) : (
          <div className="menu-item-thumb-placeholder">
            <CameraIcon />
            <span className="thumb-upload-text">{tr('menuUploadImage')}</span>
          </div>
        )}
      </button>
    </>
  );
}

export function CatalogEditorPanel() {
  const categories = usePosMenuStore(s => s.categories);
  const activeCategoryIndex = usePosMenuStore(s => s.activeCategoryIndex);
  const loadError = usePosMenuStore(s => s.loadError);
  const loadMenuData = usePosMenuStore(s => s.loadMenuData);
  const updateItemField = usePosMenuStore(s => s.updateItemField);
  const removeMenuItemAt = usePosMenuStore(s => s.removeMenuItemAt);
  const openStockModal = usePosMenuStore(s => s.openStockModal);
  const openProductEditor = usePosMenuStore(s => s.openProductEditor);
  const getItemImageSrc = usePosMenuStore(s => s.getItemImageSrc);
  usePosMenuStore(s => s.renderTick);

  const cat = activeCategoryIndex >= 0 ? categories?.[activeCategoryIndex] : undefined;
  const language = readCurrentLang();
  const host = getHost();

  if (loadError && !categories) {
    return (
      <div className="menu-load-error-box">
        <span>{tr('menuIncompleteReload')}</span>
        <button
          type="button"
          className="btn btn-primary"
          style={{ minHeight: '48px', marginLeft: '12px' }}
          onClick={() => void loadMenuData()}
        >
          {tr('menuRetryLoad')}
        </button>
      </div>
    );
  }

  if (!categories || !cat) {
    return (
      <div style={{ textAlign: 'center', padding: '22px', color: '#999' }} id="i18n-menu-select-prompt">
        {tr('menuSelectPrompt')}
      </div>
    );
  }

  const items = Array.isArray(cat.items) ? cat.items : [];

  const handleRowOpen = (event: MouseEvent | KeyboardEvent, itemIndex: number) => {
    const currentTarget = event.currentTarget as HTMLElement | null;
    if (event.defaultPrevented || currentTarget?.classList.contains('dragging')) return;
    if (event.type === 'keydown') {
      const keyEvent = event as KeyboardEvent;
      if (
        keyEvent.target !== currentTarget ||
        keyEvent.repeat ||
        keyEvent.nativeEvent.isComposing ||
        !['Enter', ' '].includes(keyEvent.key)
      ) {
        return;
      }
      event.preventDefault();
    } else {
      const targetEl = event.target as HTMLElement | null;
      if (targetEl?.closest('button,input,select,textarea,a,label,summary,[contenteditable],.menu-item-drag-handle')) {
        return;
      }
    }
    openProductEditor(activeCategoryIndex, itemIndex);
  };

  return (
    <div className="menu-products-card">
      <div className="menu-catalog-items-container">
        {!items.length ? (
          <div className="menu-category-empty">
            <p>{tr('menuEmptyCategory')}</p>
          </div>
        ) : (
          items.map((item, index) => {
            const name = item.name || '';
            const isOos = Boolean(item.isOos);
            const staffOnly = Boolean(item.staffOnly || (item as { staff_only?: unknown }).staff_only);
            const badge = String(item.badgeText || '').trim();
            const modifierCount = host.UnifiedMenu?.groupCount?.(item.id || undefined) ?? 0;
            const statusText = tr(isOos ? 'stockStatusOutOfStock' : 'stockStatusInStock');
            const optionsActionText = modifierCount
              ? `${modifierCount} ${tr('customItemModifiers')}`
              : tr('btnItemModifiersShort') || tr('btnItemModifiers');
            const optionsStateClass = modifierCount ? 'has-custom-mods' : 'is-empty-mods';
            const hasQuickBadge = Boolean(badge);
            const hasMetaRow = staffOnly || Boolean(optionsActionText);
            const imageUrl = getItemImageSrc(cat.id, name);

            return (
              <Card
                key={`${cat.id}-${item.id || index}`}
                flush
                className="menu-item-row-card menu-catalog-row"
                id={`menu-item-card-${activeCategoryIndex}-${index}`}
                data-item-index={index}
                tabIndex={0}
                role="group"
                aria-label={`${tr('itemDetailTitle')}: ${name}`}
                aria-keyshortcuts="Enter Space"
                onClick={event => handleRowOpen(event, index)}
                onKeyDown={event => handleRowOpen(event, index)}
              >
                <div className="menu-item-row-left">
                  <span className="menu-item-drag-handle" title={tr('menuDragSort')} aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="9" cy="5" r="1.5" />
                      <circle cx="15" cy="5" r="1.5" />
                      <circle cx="9" cy="12" r="1.5" />
                      <circle cx="15" cy="12" r="1.5" />
                      <circle cx="9" cy="19" r="1.5" />
                      <circle cx="15" cy="19" r="1.5" />
                    </svg>
                  </span>
                  <ProductThumbnail
                    categoryIndex={activeCategoryIndex}
                    itemIndex={index}
                    itemName={name}
                    imageUrl={imageUrl}
                  />
                  <div className="menu-item-details-col">
                    <div className={`menu-item-name-col${hasQuickBadge ? ' has-quick-badge' : ''}`}>
                      {hasQuickBadge ? (
                        <span
                          className="menu-item-name-autosize"
                          data-value={name || tr('newItemPlaceholder')}
                        >
                          <input
                            type="text"
                            size={1}
                            className="menu-item-name-input"
                            value={name}
                            data-name-cidx={activeCategoryIndex}
                            data-name-iidx={index}
                            onChange={event =>
                              updateItemField(activeCategoryIndex, index, {
                                name: event.currentTarget.value
                              })
                            }
                            placeholder={tr('newItemPlaceholder')}
                            aria-label={tr('colItemName')}
                          />
                        </span>
                      ) : (
                        <input
                          type="text"
                          className="menu-item-name-input"
                          value={name}
                          data-name-cidx={activeCategoryIndex}
                          data-name-iidx={index}
                          onChange={event =>
                            updateItemField(activeCategoryIndex, index, {
                              name: event.currentTarget.value
                            })
                          }
                          placeholder={tr('newItemPlaceholder')}
                          aria-label={tr('colItemName')}
                        />
                      )}
                      {badge && <span className="menu-item-quick-badge">{badge}</span>}
                    </div>
                    {hasMetaRow && (
                      <div className="menu-item-meta-col">
                        {staffOnly && (
                          <Badge variant="blue" shape="square" className="menu-item-staff-only-badge">
                            {tr('staffOnlyBadge')}
                          </Badge>
                        )}
                        <Button
                          variant="ghost"
                          id={`menu-item-options-${activeCategoryIndex}-${index}`}
                          className={`menu-item-options-btn ${optionsStateClass}`}
                          onClick={() => openProductEditor(activeCategoryIndex, index, 'options')}
                          title={optionsActionText}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m0 4v6m-6-8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v4m6-2a2 2 0 100 4m0-4a2 2 0 110-4m0-4V4m0 12v4" />
                          </svg>
                          <span>{optionsActionText}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="menu-item-row-right">
                  <div className="menu-item-price-block">
                    <span className="menu-item-price-label">{tr('menuPriceLabel')}</span>
                    <div className="menu-item-price-wrapper">
                      <span className="price-currency">$</span>
                      <input
                        type="number"
                        className="menu-item-price-input"
                        value={item.price ?? ''}
                        data-cidx={activeCategoryIndex}
                        data-iidx={index}
                        onChange={event => {
                          const raw = event.currentTarget.value.trim();
                          const parsed = raw === '' ? null : parseInt(raw, 10);
                          updateItemField(activeCategoryIndex, index, {
                            price: parsed !== null && Number.isNaN(parsed) ? null : parsed
                          });
                        }}
                        placeholder={tr('priceHiddenPlaceholder')}
                        aria-label={`${tr('colPrice')}: ${name}`}
                        data-lang={language}
                      />
                    </div>
                  </div>
                  <div className="menu-item-status-block">
                    <Button
                      variant="outline"
                      className={`menu-item-stock-toggle ${isOos ? 'is-oos' : 'is-instock'}`}
                      id={`menu-item-stock-${activeCategoryIndex}-${index}`}
                      aria-haspopup="dialog"
                      aria-controls="stockModal"
                      onClick={() => openStockModal(activeCategoryIndex, index)}
                      title={statusText}
                      aria-label={`${name}: ${statusText}`}
                    >
                      <span className="stock-toggle-dot" />
                      <span>{statusText}</span>
                    </Button>
                    <span className="stock-toggle-sub">
                      {tr(isOos ? 'menuPausedStatus' : 'menuServingStatus')}
                    </span>
                  </div>
                  <div className="menu-item-quick-actions">
                    <Button
                      variant="outline"
                      className="menu-item-action-icon-btn"
                      onClick={() => openProductEditor(activeCategoryIndex, index)}
                      title={tr('itemDetailTitle')}
                      aria-label={tr('itemDetailTitle')}
                    >
                      <ModifyIcon size={15} />
                    </Button>
                    <Button
                      variant="outline"
                      className="menu-item-action-icon-btn delete-btn"
                      onClick={() => removeMenuItemAt(activeCategoryIndex, index)}
                      title={tr('btnItemDelete')}
                      aria-label={tr('btnItemDelete')}
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
