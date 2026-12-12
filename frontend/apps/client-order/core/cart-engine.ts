import type {
  CartLineState,
  CartState,
  CheckoutFormInput,
  PortionSelection,
  SelectionSnapshotGroup,
} from './types';

export function generateUuidV4(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function normalizePortions(quantity: number, existing: PortionSelection[]): PortionSelection[] {
  const safeQty = Math.max(0, Math.floor(quantity));
  const out: PortionSelection[] = [];
  for (let i = 0; i < safeQty; i += 1) {
    const prev = existing[i];
    out.push({
      portionIndex: i,
      groups: prev ? structuredCloneSafe(prev.groups) : [],
      note: prev ? prev.note : '',
    });
  }
  return out;
}

function structuredCloneSafe<T>(value: T): T {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Computes a deterministic fingerprint over all business-significant fields of
 * the cart + checkout form. Used to decide whether retries can reuse an
 * operationId or must rotate to a fresh one.
 */
export function computeBusinessFingerprint(cart: Pick<CartState, 'lines' | 'orderSelections' | 'orderNote'>, form?: Partial<CheckoutFormInput>): string {
  const normalized = {
    lines: cart.lines.map((l) => ({
      lineId: l.lineId,
      itemId: l.itemId,
      quantity: l.quantity,
      note: l.note,
      portions: l.portions.map((p) => ({
        portionIndex: p.portionIndex,
        note: p.note,
        groups: p.groups.map((g) => ({
          groupId: g.groupId,
          items: g.items.map((it) => ({
            optionId: it.optionId,
            quantity: it.quantity,
            subOptions: [...it.subOptions].sort(),
            childGroups: it.childGroups,
          })),
        })),
      })),
    })),
    orderSelections: cart.orderSelections.map((g) => ({
      groupId: g.groupId,
      items: g.items.map((it) => ({
        optionId: it.optionId,
        quantity: it.quantity,
        subOptions: [...it.subOptions].sort(),
      })),
    })),
    orderNote: cart.orderNote,
    diningOption: form?.diningOption ?? 'takeaway',
    tableNumber: form?.tableNumber ?? null,
    pickupTime: form?.deliveryDetails ? form?.pickupTime ?? '' : undefined,
    deliveryDetails: form?.deliveryDetails ?? null,
    parentOrderKey: form?.parentOrderKey ?? null,
    orderKey: form?.orderKey ?? null,
  };
  return JSON.stringify(normalized);
}

function withSyncedOperationId(next: Omit<CartState, 'businessFingerprint' | 'operationId'>, prev?: CartState): CartState {
  const fingerprint = computeBusinessFingerprint(next);
  const unchanged = prev && prev.businessFingerprint === fingerprint && prev.operationId;
  return {
    ...next,
    businessFingerprint: fingerprint,
    operationId: unchanged ? prev.operationId : generateUuidV4(),
  };
}

export function createEmptyCartState(): CartState {
  return withSyncedOperationId({
    lines: [],
    orderSelections: [],
    orderNote: '',
  });
}

export function addCartItem(
  state: CartState,
  itemId: string,
  options?: {
    lineId?: string;
    quantity?: number;
    portions?: PortionSelection[];
    note?: string;
  }
): CartState {
  const qty = Math.max(1, Math.floor(options?.quantity ?? 1));
  const incomingPortions = options?.portions ?? [];
  const lineId = options?.lineId ?? generateUuidV4();
  const nextLine: CartLineState = {
    lineId,
    itemId,
    quantity: qty,
    note: (options?.note ?? '').trim(),
    portions: normalizePortions(qty, incomingPortions),
  };

  return withSyncedOperationId(
    {
      lines: [...state.lines, nextLine],
      orderSelections: state.orderSelections,
      orderNote: state.orderNote,
    },
    state
  );
}

export function setItemQuantity(state: CartState, lineId: string, quantity: number): CartState {
  const safeQty = Math.max(0, Math.floor(quantity));
  const nextLines: CartLineState[] = [];
  for (const line of state.lines) {
    if (line.lineId !== lineId) {
      nextLines.push(line);
      continue;
    }
    if (safeQty === 0) continue;
    nextLines.push({
      ...line,
      quantity: safeQty,
      portions: normalizePortions(safeQty, line.portions),
    });
  }

  return withSyncedOperationId(
    {
      lines: nextLines,
      orderSelections: state.orderSelections,
      orderNote: state.orderNote,
    },
    state
  );
}

export function setPortionSelection(
  state: CartState,
  lineId: string,
  portionIndex: number,
  groups: SelectionSnapshotGroup[]
): CartState {
  const nextLines = state.lines.map((line) => {
    if (line.lineId !== lineId) return line;
    const nextPortions = line.portions.map((p, idx) =>
      idx === portionIndex ? { ...p, groups: structuredCloneSafe(groups) } : p
    );
    return { ...line, portions: nextPortions };
  });

  return withSyncedOperationId(
    {
      lines: nextLines,
      orderSelections: state.orderSelections,
      orderNote: state.orderNote,
    },
    state
  );
}

export function setPortionNote(state: CartState, lineId: string, portionIndex: number, noteText: string): CartState {
  const trimmed = noteText.trim();
  const nextLines = state.lines.map((line) => {
    if (line.lineId !== lineId) return line;
    const nextPortions = line.portions.map((p, idx) =>
      idx === portionIndex ? { ...p, note: trimmed } : p
    );
    return { ...line, portions: nextPortions };
  });

  return withSyncedOperationId(
    {
      lines: nextLines,
      orderSelections: state.orderSelections,
      orderNote: state.orderNote,
    },
    state
  );
}

/**
 * Sets an order-level option group selection using a single canonical groupId key.
 */
export function setOrderSelection(state: CartState, groupSelection: SelectionSnapshotGroup): CartState {
  const filtered = state.orderSelections.filter((g) => g.groupId !== groupSelection.groupId);
  const nextOrderSelections =
    groupSelection.items.length > 0 ? [...filtered, structuredCloneSafe(groupSelection)] : filtered;

  return withSyncedOperationId(
    {
      lines: state.lines,
      orderSelections: nextOrderSelections,
      orderNote: state.orderNote,
    },
    state
  );
}

export function setOrderNote(state: CartState, orderNote: string): CartState {
  return withSyncedOperationId(
    {
      lines: state.lines,
      orderSelections: state.orderSelections,
      orderNote: orderNote.trim(),
    },
    state
  );
}

export function clearCart(): CartState {
  return createEmptyCartState();
}
