import type {
  CanonicalCatalog,
  CartState,
  CheckoutFormInput,
  DetailedOrderWirePayload,
  SelectionSnapshotGroup,
  WireOrderItem,
  WireSelectionGroup,
} from './types';

export function toWireGroups(groups: SelectionSnapshotGroup[]): WireSelectionGroup[] {
  return groups
    .filter((g) => g.items.length > 0)
    .map((g) => ({
      groupId: g.groupId,
      items: g.items.map((it) => ({
        optionId: it.optionId,
        quantity: it.quantity,
        groups: toWireGroups(it.childGroups),
        subOptions: [...it.subOptions],
      })),
    }));
}

/**
 * Ensures every group linked to `itemId` is represented in the portion's group
 * array (empty `items: []` for unselected optional groups, or default option
 * when `padRequiredDefaults` is enabled for live price previews).
 */
export function buildEffectivePortionGroups(
  catalog: CanonicalCatalog | undefined,
  itemId: string,
  portionGroups: SelectionSnapshotGroup[],
  options?: { padRequiredDefaults?: boolean }
): WireSelectionGroup[] {
  const wireByGroupId = new Map<string, WireSelectionGroup>();
  for (const wg of toWireGroups(portionGroups)) {
    wireByGroupId.set(wg.groupId, wg);
  }

  if (!catalog) {
    return Array.from(wireByGroupId.values());
  }

  const item = catalog.items.find((i) => i.id === itemId);
  const linkedGroupIds = item ? item.groupIds : [];
  const ordered: WireSelectionGroup[] = [];

  for (const gid of linkedGroupIds) {
    const existing = wireByGroupId.get(gid);
    if (existing) {
      ordered.push(existing);
      wireByGroupId.delete(gid);
      continue;
    }

    const groupDef = catalog.groups.find((g) => g.id === gid);
    if (options?.padRequiredDefaults && groupDef && groupDef.minSelection > 0) {
      const defOpt = groupDef.options.find((o) => o.isDefault && !o.isOutOfStock) ?? groupDef.options[0];
      if (defOpt) {
        ordered.push({
          groupId: gid,
          items: [{ optionId: defOpt.id, quantity: 1, groups: [], subOptions: [] }],
        });
        continue;
      }
    }

    ordered.push({ groupId: gid, items: [] });
  }

  for (const leftover of wireByGroupId.values()) {
    ordered.push(leftover);
  }
  return ordered;
}

/**
 * Ensures every order-scope group in the catalog is represented in `orderSelections`.
 */
export function buildEffectiveOrderSelections(
  catalog: CanonicalCatalog | undefined,
  orderSelections: SelectionSnapshotGroup[]
): WireSelectionGroup[] {
  const wireByGroupId = new Map<string, WireSelectionGroup>();
  for (const wg of toWireGroups(orderSelections)) {
    wireByGroupId.set(wg.groupId, wg);
  }

  if (!catalog) {
    return Array.from(wireByGroupId.values());
  }

  const ordered: WireSelectionGroup[] = [];
  for (const gid of catalog.orderGroupIds) {
    const existing = wireByGroupId.get(gid);
    if (existing) {
      ordered.push(existing);
      wireByGroupId.delete(gid);
    } else {
      ordered.push({ groupId: gid, items: [] });
    }
  }

  for (const leftover of wireByGroupId.values()) {
    ordered.push(leftover);
  }
  return ordered;
}

/**
 * Serializes CartState + CheckoutFormInput into the exact `writeDetailedOrder`
 * backend contract (`detailVersion: 1`, `expectedRoundTotal`, `operationId`).
 */
export function serializeDetailedOrderPayload(
  cart: CartState,
  form: CheckoutFormInput,
  pricing: { total: number },
  meta: {
    tenantId: string;
    operationId: string;
    catalog?: CanonicalCatalog;
    expectedDetailRevision?: number;
    targetRound?: number;
  }
): DetailedOrderWirePayload {
  const isAppendOrModify = Boolean(form.parentOrderKey || form.orderKey);
  const items: WireOrderItem[] = cart.lines.map((line) => {
    const itemDef = meta.catalog?.items.find((i) => i.id === line.itemId);
    const hasCatalogGroups = Boolean(itemDef && itemDef.groupIds.length > 0);
    const hasSelectedGroups = line.portions.some((p) => p.groups.length > 0);
    const includeBundleSelections = hasCatalogGroups || hasSelectedGroups;

    return {
      lineId: line.lineId,
      itemId: line.itemId,
      quantity: line.quantity,
      note: line.note,
      portionNotes: line.portions.map((p) => p.note),
      bundleSelections: includeBundleSelections
        ? {
            version: 3,
            portions: line.portions.map((p, idx) => ({
              portionIndex: idx,
              groups: buildEffectivePortionGroups(meta.catalog, line.itemId, p.groups),
            })),
          }
        : null,
      options: [],
    };
  });

  const payload: DetailedOrderWirePayload = {
    tenant_id: meta.tenantId,
    detailVersion: 1,
    operationId: meta.operationId,
    expectedRoundTotal: pricing.total,
    total: pricing.total,
    items,
    orderSelections: buildEffectiveOrderSelections(meta.catalog, cart.orderSelections),
    dining_option: form.diningOption,
    table_number: form.diningOption === 'dine_in' ? (form.tableNumber ?? null) : null,
    time: form.pickupTime,
    customer: (form.customerName ?? '').trim() || '顧客',
    note: (form.note ?? cart.orderNote ?? '').trim(),
  };

  if (!isAppendOrModify) {
    payload.uuid = meta.operationId;
  }
  if (form.diningOption === 'delivery' && form.deliveryDetails) {
    payload.delivery_details = form.deliveryDetails;
  }
  if (form.channelId) {
    payload.channel_id = form.channelId;
  }
  if (form.shiftId) {
    payload.shift_id = form.shiftId;
  }
  if (form.parentOrderKey) {
    payload.parent_order_key = form.parentOrderKey;
  }
  if (form.orderKey) {
    payload.order_key = form.orderKey;
  }
  if (typeof meta.expectedDetailRevision === 'number') {
    payload.expectedDetailRevision = meta.expectedDetailRevision;
  }
  if (typeof meta.targetRound === 'number') {
    payload.targetRound = meta.targetRound;
  }

  return payload;
}
