import type {
  CanonicalCatalog,
  CartLineState,
  CartState,
  PortionSelection,
  SelectionSnapshotGroup,
  SelectionSnapshotItem,
} from './types';

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
}

function asArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : [];
}

function convertWireGroupsToSnapshot(rawGroups: unknown, catalog: CanonicalCatalog): SelectionSnapshotGroup[] {
  const out: SelectionSnapshotGroup[] = [];
  for (const rawGroup of asArray(rawGroups)) {
    const grp = asRecord(rawGroup);
    if (!grp) continue;
    const groupId = typeof grp.groupId === 'string' ? grp.groupId : typeof grp.id === 'string' ? grp.id : '';
    if (!groupId) continue;
    const catGroup = catalog.groups.find((g) => g.id === groupId);

    const items: SelectionSnapshotItem[] = [];
    for (const rawItem of asArray(grp.items)) {
      const it = asRecord(rawItem);
      if (!it) continue;
      const optionId =
        typeof it.optionId === 'string'
          ? it.optionId
          : typeof it.id === 'string'
          ? it.id
          : typeof it.itemId === 'string'
          ? it.itemId
          : '';
      if (!optionId) continue;
      const catOpt = catGroup?.options.find((o) => o.id === optionId);
      const subOptions = asArray(it.subOptions)
        .map((s) => {
          if (typeof s === 'string') return s;
          const sr = asRecord(s);
          return typeof sr?.id === 'string'
            ? sr.id
            : typeof sr?.productId === 'string'
            ? sr.productId
            : typeof sr?.name === 'string'
            ? sr.name
            : '';
        })
        .filter(Boolean);

      items.push({
        optionId,
        labelSnapshot: catOpt?.name ?? catalog.optionDisplayNames[optionId] ?? optionId,
        priceDelta: catOpt?.price ?? 0,
        quantity: Math.max(1, Number(it.quantity ?? 1) || 1),
        subOptions,
        childGroups: convertWireGroupsToSnapshot(it.groups, catalog),
      });
    }

    if (items.length > 0) {
      out.push({
        groupId,
        groupLabelSnapshot: catGroup?.name ?? groupId,
        items,
      });
    }
  }
  return out;
}

function extractCustomizePortionGroups(
  customizeList: unknown[],
  quantity: number,
  itemId: string,
  catalog: CanonicalCatalog
): PortionSelection[] {
  const item = catalog.items.find((i) => i.id === itemId);
  const itemGroups = (item?.groupIds ?? [])
    .map((gid) => catalog.groups.find((g) => g.id === gid))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));

  const portions: PortionSelection[] = [];
  for (let idx = 0; idx < quantity; idx += 1) {
    const rawCust = asRecord(customizeList[idx]);
    const note = typeof rawCust?.note === 'string' ? rawCust.note.trim() : typeof rawCust?.customText === 'string' ? rawCust.customText.trim() : '';
    const groups: SelectionSnapshotGroup[] = [];

    if (rawCust) {
      const selDetails = asRecord(rawCust.selectedDetails);
      const single = asRecord(rawCust.single);
      const multiple = asRecord(rawCust.multiple);
      const subOpts = asRecord(rawCust.subOptions);

      for (const g of itemGroups) {
        const picked: SelectionSnapshotItem[] = [];
        if (selDetails) {
          for (const rawDetail of Object.values(selDetails)) {
            const detail = asRecord(rawDetail);
            if (!detail) continue;
            if (detail.groupId === g.id || detail.groupName === g.name) {
              const optId = typeof detail.id === 'string' ? detail.id : typeof detail.name === 'string' ? detail.name : '';
              if (optId) {
                const subRec = asRecord(detail.subOption);
                const subId = subRec ? String(subRec.id || subRec.name || '') : '';
                picked.push({
                  optionId: optId,
                  labelSnapshot: String(detail.name || optId),
                  priceDelta: Number(detail.price ?? 0) || 0,
                  quantity: 1,
                  subOptions: subId ? [subId] : [],
                  childGroups: [],
                });
              }
            }
          }
        }
        if (picked.length === 0 && single) {
          const rawVal = single[g.id] ?? single[g.name] ?? (g.slug ? single[g.slug] : undefined);
          if (typeof rawVal === 'string' && rawVal && rawVal !== '不辣' && rawVal !== '不需要') {
            const opt = g.options.find((o) => o.name === rawVal || o.id === rawVal);
            if (opt) {
              const subRec = asRecord(subOpts?.[opt.id] ?? subOpts?.[opt.name] ?? subOpts?.[rawVal]);
              const subId = subRec ? String(subRec.id || subRec.name || '') : '';
              picked.push({
                optionId: opt.id,
                labelSnapshot: opt.name,
                priceDelta: opt.price,
                quantity: 1,
                subOptions: subId ? [subId] : [],
                childGroups: [],
              });
            }
          }
        }
        if (picked.length === 0 && multiple) {
          for (const opt of g.options) {
            if (multiple[opt.name] || multiple[opt.id]) {
              const subRec = asRecord(subOpts?.[opt.id] ?? subOpts?.[opt.name]);
              const subId = subRec ? String(subRec.id || subRec.name || '') : '';
              picked.push({
                optionId: opt.id,
                labelSnapshot: opt.name,
                priceDelta: opt.price,
                quantity: 1,
                subOptions: subId ? [subId] : [],
                childGroups: [],
              });
            }
          }
        }
        if (picked.length > 0) {
          groups.push({ groupId: g.id, groupLabelSnapshot: g.name, items: picked });
        }
      }
    }

    portions.push({ portionIndex: idx, groups, note });
  }
  return portions;
}

export interface LegacyShadowSnapshotInput {
  catalog: CanonicalCatalog;
  detailItems?: unknown[];
  detailSelections?: unknown[];
  cart?: Record<string, number>;
  customizeData?: Record<string, unknown[]>;
  legacyTotal: number;
}

/**
 * Converts live legacy JS cart + DOM selection state into a V2 CartState
 * snapshot for silent Shadow Mode comparison. Returns `null` when empty.
 */
export function buildCartStateFromLegacySnapshot(
  input: LegacyShadowSnapshotInput
): { cart: CartState; legacyTotal: number } | null {
  if (!Number.isFinite(input.legacyTotal)) return null;

  const lines: CartLineState[] = [];
  const rawDetailItems = asArray(input.detailItems);

  if (rawDetailItems.length > 0) {
    rawDetailItems.forEach((rawItem, idx) => {
      const it = asRecord(rawItem);
      if (!it) return;
      const itemId = typeof it.itemId === 'string' ? it.itemId : '';
      const quantity = Math.max(0, Math.floor(Number(it.quantity ?? 0)));
      if (!itemId || quantity <= 0) return;

      const bundleObj = asRecord(it.bundleSelections);
      const bundlePortions = asArray(bundleObj?.portions);
      const portionNotes = asArray(it.portionNotes).map((n) => (typeof n === 'string' ? n.trim() : ''));
      const matchedItem = input.catalog.items.find((ci) => ci.id === itemId);
      const legacyCartKey = matchedItem ? `${matchedItem.categorySlug}_${matchedItem.name}` : itemId;
      const customizeList = asArray(input.customizeData?.[legacyCartKey] ?? input.customizeData?.[itemId]);

      let portions: PortionSelection[];
      if (bundlePortions.length > 0) {
        portions = Array.from({ length: quantity }, (_, pIdx) => {
          const bp = asRecord(bundlePortions[pIdx]);
          return {
            portionIndex: pIdx,
            groups: convertWireGroupsToSnapshot(bp?.groups, input.catalog),
            note: portionNotes[pIdx] ?? '',
          };
        });
      } else {
        portions = extractCustomizePortionGroups(customizeList, quantity, itemId, input.catalog).map((p, pIdx) => ({
          ...p,
          note: portionNotes[pIdx] || p.note,
        }));
      }

      lines.push({
        lineId: typeof it.lineId === 'string' && it.lineId ? it.lineId : `shadow_line_${idx}_${itemId}`,
        itemId,
        quantity,
        note: typeof it.note === 'string' ? it.note.trim() : '',
        portions,
      });
    });
  } else if (input.cart) {
    for (const [key, rawQty] of Object.entries(input.cart)) {
      const quantity = Math.max(0, Math.floor(Number(rawQty ?? 0)));
      if (quantity <= 0) continue;
      const matched = input.catalog.items.find(
        (ci) => ci.id === key || `${ci.categorySlug}_${ci.name}` === key || ci.name === key
      );
      if (!matched) continue;
      const customizeList = asArray(input.customizeData?.[key] ?? input.customizeData?.[matched.id]);
      lines.push({
        lineId: `shadow_line_${key}`,
        itemId: matched.id,
        quantity,
        note: '',
        portions: extractCustomizePortionGroups(customizeList, quantity, matched.id, input.catalog),
      });
    }
  }

  const orderSelections = convertWireGroupsToSnapshot(input.detailSelections, input.catalog);
  if (lines.length === 0 && orderSelections.length === 0) {
    return null;
  }

  return {
    legacyTotal: input.legacyTotal,
    cart: {
      lines,
      orderSelections,
      orderNote: '',
      businessFingerprint: 'shadow',
      operationId: 'shadow',
    },
  };
}
