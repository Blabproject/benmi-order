import { useMemo, useState } from 'react';
import type { PricingBridge } from '../core/pricing-bridge';
import type {
  CanonicalCatalog,
  CanonicalItem,
  CanonicalOption,
  CanonicalOptionGroup,
  PortionSelection,
  SelectionSnapshotGroup,
  SelectionSnapshotItem,
} from '../core/types';

export type ClientLocale = 'zh-TW' | 'vi' | 'en';

export interface CustomizationModalV2Props {
  open: boolean;
  locale: ClientLocale;
  item: CanonicalItem;
  catalog: CanonicalCatalog;
  pricingBridge: PricingBridge;
  initialPortions?: PortionSelection[];
  onClose: () => void;
  onConfirm: (portions: PortionSelection[]) => void;
}

const TEXT: Record<ClientLocale, Record<string, string>> = {
  'zh-TW': {
    required: '必選',
    optional: '選填',
    portionPrefix: '第',
    portionSuffix: '份',
    notePlaceholder: '備註（例如：不要香菜）',
    cancel: '取消',
    confirm: '加入購物車',
    soldOut: '已售完',
    minSelectionError: '請先完成所有必選項目',
    maxSelectionError: '已超過可選上限',
    subtotal: '小計',
  },
  vi: {
    required: 'Bắt buộc',
    optional: 'Tùy chọn',
    portionPrefix: 'Phần',
    portionSuffix: '',
    notePlaceholder: 'Ghi chú cho phần này (vd: ít đá)',
    cancel: 'Hủy',
    confirm: 'Thêm vào giỏ',
    soldOut: 'Hết món',
    minSelectionError: 'Vui lòng chọn đủ các mục bắt buộc',
    maxSelectionError: 'Đã đạt số lượng tối đa',
    subtotal: 'Tạm tính',
  },
  en: {
    required: 'Required',
    optional: 'Optional',
    portionPrefix: 'Portion',
    portionSuffix: '',
    notePlaceholder: 'Special instructions for this portion',
    cancel: 'Cancel',
    confirm: 'Add to cart',
    soldOut: 'Sold out',
    minSelectionError: 'Please complete all required options',
    maxSelectionError: 'Maximum selections reached',
    subtotal: 'Subtotal',
  },
};

function t(locale: ClientLocale, key: string): string {
  return TEXT[locale]?.[key] ?? TEXT['zh-TW']?.[key] ?? key;
}

function buildInitialPortion(groups: CanonicalOptionGroup[], index: number, seed?: PortionSelection): PortionSelection {
  if (seed) {
    return {
      portionIndex: index,
      groups: seed.groups,
      note: seed.note,
    };
  }
  const initialGroups: SelectionSnapshotGroup[] = [];
  for (const group of groups) {
    const defaults = group.options.filter((o) => o.isDefault && !o.isOutOfStock);
    const chosen =
      defaults.length > 0
        ? defaults.slice(0, Math.max(1, group.maxSelection))
        : group.minSelection > 0
        ? group.options.filter((o) => !o.isOutOfStock).slice(0, group.minSelection)
        : [];
    if (chosen.length > 0) {
      initialGroups.push({
        groupId: group.id,
        groupLabelSnapshot: group.name,
        items: chosen.map((opt) => ({
          optionId: opt.id,
          labelSnapshot: opt.name,
          priceDelta: opt.price,
          quantity: 1,
          subOptions: [],
          childGroups: [],
        })),
      });
    }
  }
  return { portionIndex: index, groups: initialGroups, note: '' };
}

export function validatePortionSelections(
  groups: CanonicalOptionGroup[],
  portion: PortionSelection
): { ok: true } | { ok: false; missingGroupId: string } {
  for (const group of groups) {
    const selected = portion.groups.find((g) => g.groupId === group.id);
    const count = selected ? selected.items.reduce((sum, it) => sum + it.quantity, 0) : 0;
    if (count < group.minSelection || count > group.maxSelection) {
      return { ok: false, missingGroupId: group.id };
    }
  }
  return { ok: true };
}

export function CustomizationModalV2({
  open,
  locale,
  item,
  catalog,
  pricingBridge,
  initialPortions,
  onClose,
  onConfirm,
}: CustomizationModalV2Props) {
  const itemGroups = useMemo(
    () =>
      item.groupIds
        .map((gid) => catalog.groups.find((g) => g.id === gid))
        .filter((g): g is CanonicalOptionGroup => Boolean(g)),
    [item.groupIds, catalog.groups]
  );

  const [portions, setPortions] = useState<PortionSelection[]>(() => {
    const count = Math.max(1, initialPortions?.length ?? 1);
    return Array.from({ length: count }, (_, i) => buildInitialPortion(itemGroups, i, initialPortions?.[i]));
  });
  const [activePortionIdx, setActivePortionIdx] = useState(0);
  const [validationError, setValidationError] = useState<string | null>(null);

  const currentPortion = portions[activePortionIdx] ?? portions[0] ?? { portionIndex: 0, groups: [], note: '' };

  const portionPrice = useMemo(() => {
    const quote = pricingBridge.calculatePortion(item.id, currentPortion);
    return quote.ok ? quote.subtotal : item.price;
  }, [pricingBridge, item.id, item.price, currentPortion]);

  if (!open) return null;

  const isOptionSelected = (groupId: string, optionId: string): boolean => {
    const grp = currentPortion.groups.find((g) => g.groupId === groupId);
    return Boolean(grp?.items.some((it) => it.optionId === optionId));
  };

  const toggleOption = (group: CanonicalOptionGroup, opt: CanonicalOption) => {
    if (opt.isOutOfStock) return;
    setValidationError(null);

    setPortions((prev) =>
      prev.map((p, idx) => {
        if (idx !== activePortionIdx) return p;
        const existingGroup = p.groups.find((g) => g.groupId === group.id);
        const existingItems = existingGroup?.items ?? [];
        const alreadySelected = existingItems.some((it) => it.optionId === opt.id);

        let nextItems: SelectionSnapshotItem[];
        if (group.selectionType === 'single') {
          if (alreadySelected && group.minSelection === 0) {
            nextItems = [];
          } else {
            nextItems = [
              {
                optionId: opt.id,
                labelSnapshot: opt.name,
                priceDelta: opt.price,
                quantity: 1,
                subOptions: [],
                childGroups: [],
              },
            ];
          }
        } else {
          if (alreadySelected) {
            nextItems = existingItems.filter((it) => it.optionId !== opt.id);
          } else {
            if (existingItems.length >= group.maxSelection) {
              setValidationError(t(locale, 'maxSelectionError'));
              return p;
            }
            nextItems = [
              ...existingItems,
              {
                optionId: opt.id,
                labelSnapshot: opt.name,
                priceDelta: opt.price,
                quantity: 1,
                subOptions: [],
                childGroups: [],
              },
            ];
          }
        }

        const otherGroups = p.groups.filter((g) => g.groupId !== group.id);
        const nextGroups =
          nextItems.length > 0
            ? [...otherGroups, { groupId: group.id, groupLabelSnapshot: group.name, items: nextItems }]
            : otherGroups;
        return { ...p, groups: nextGroups };
      })
    );
  };

  const updatePortionNote = (noteText: string) => {
    setPortions((prev) => prev.map((p, idx) => (idx === activePortionIdx ? { ...p, note: noteText } : p)));
  };

  const handleConfirm = () => {
    for (let i = 0; i < portions.length; i += 1) {
      const p = portions[i];
      if (!p) continue;
      const valid = validatePortionSelections(itemGroups, p);
      if (!valid.ok) {
        setActivePortionIdx(i);
        setValidationError(t(locale, 'minSelectionError'));
        return;
      }
    }
    onConfirm(portions);
  };

  return (
    <div id="bundle-builder-modal" role="dialog" aria-modal="true" style={{ display: 'flex' }}>
      <div className="bundle-modal-sheet">
        <div className="bundle-drag-handle-bar" />
        <div className="bundle-sheet-header">
          <div>
            <div className="bundle-header-title">{item.name}</div>
            <div className="bundle-header-subtitle">
              <span>{t(locale, 'subtotal')}</span>
              <span className="bundle-header-dot">·</span>
              <strong>${portionPrice}</strong>
            </div>
          </div>
          <button
            type="button"
            aria-label={t(locale, 'cancel')}
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6 }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
          {portions.length > 1 && (
            <div className="modifier-pills-row" style={{ marginBottom: 16 }}>
              {portions.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={`modifier-pill${idx === activePortionIdx ? ' active' : ''}`}
                  onClick={() => setActivePortionIdx(idx)}
                >
                  {`${t(locale, 'portionPrefix')} ${idx + 1}${t(locale, 'portionSuffix')}`.trim()}
                </button>
              ))}
            </div>
          )}

          {itemGroups.map((group) => {
            const isRequired = group.minSelection > 0;
            return (
              <div key={group.id} className="modifier-section">
                <div className="modifier-group-title">
                  <span>{group.name}</span>
                  <span className={isRequired ? 'modifier-required-badge' : 'modifier-optional-badge'}>
                    {isRequired ? t(locale, 'required') : t(locale, 'optional')}
                  </span>
                </div>
                <div className={group.selectionType === 'single' ? 'modifier-pills-row' : 'modifier-checkbox-grid'}>
                  {group.options.map((opt) => {
                    const active = isOptionSelected(group.id, opt.id);
                    const baseClass = group.selectionType === 'single' ? 'modifier-pill' : 'modifier-checkbox-chip';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={opt.isOutOfStock}
                        className={`${baseClass}${active ? ' active' : ''}${opt.isOutOfStock ? ' disabled' : ''}`}
                        onClick={() => toggleOption(group, opt)}
                      >
                        <span>{opt.name}</span>
                        {opt.isOutOfStock ? (
                          <span>{t(locale, 'soldOut')}</span>
                        ) : opt.price > 0 ? (
                          <span>+${opt.price}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="modifier-section" style={{ borderBottom: 'none' }}>
            <input
              type="text"
              value={currentPortion.note}
              onChange={(e) => updatePortionNote(e.target.value)}
              placeholder={t(locale, 'notePlaceholder')}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 12,
                border: '1.5px solid #e5e7eb',
                fontSize: 14,
                boxSizing: 'border-box',
              }}
            />
          </div>

          {validationError && (
            <div role="alert" style={{ color: '#dc2626', fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
              {validationError}
            </div>
          )}
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid #f1f5f9', display: 'flex', gap: 10 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              flex: 1,
              padding: '12px 16px',
              borderRadius: 12,
              border: '1px solid #cbd5e1',
              background: '#fff',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {t(locale, 'cancel')}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            style={{
              flex: 2,
              padding: '12px 16px',
              borderRadius: 12,
              border: 'none',
              background: 'var(--primary, #00b900)',
              color: '#fff',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {`${t(locale, 'confirm')} · $${portionPrice}`}
          </button>
        </div>
      </div>
    </div>
  );
}
