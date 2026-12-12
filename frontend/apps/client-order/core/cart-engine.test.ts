import { describe, expect, it } from 'vitest';
import {
  addCartItem,
  clearCart,
  createEmptyCartState,
  setItemQuantity,
  setOrderSelection,
  setPortionNote,
  setPortionSelection,
} from './cart-engine';

describe('cart-engine', () => {
  it('maintains portionNotes length and rotates operationId only when business state changes', () => {
    let state = createEmptyCartState();
    const emptyOpId = state.operationId;

    state = addCartItem(state, 'item_1', { lineId: 'line_1', quantity: 2 });
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]?.portions).toHaveLength(2);
    expect(state.operationId).not.toBe(emptyOpId);

    const opAfterAdd = state.operationId;
    state = setPortionNote(state, 'line_1', 1, 'No cilantro');
    expect(state.lines[0]?.portions[1]?.note).toBe('No cilantro');
    expect(state.operationId).not.toBe(opAfterAdd);

    // Updating the same note with identical whitespace keeps fingerprint & operationId unchanged
    const opAfterNote = state.operationId;
    state = setPortionNote(state, 'line_1', 1, '  No cilantro  ');
    expect(state.operationId).toBe(opAfterNote);

    state = setItemQuantity(state, 'line_1', 3);
    expect(state.lines[0]?.portions).toHaveLength(3);
    expect(state.lines[0]?.portions[1]?.note).toBe('No cilantro');
    expect(state.lines[0]?.portions[2]?.note).toBe('');

    state = setPortionSelection(state, 'line_1', 0, [
      {
        groupId: 'grp_ice',
        groupLabelSnapshot: 'Ice',
        items: [
          {
            optionId: 'ice_less',
            labelSnapshot: 'Less Ice',
            priceDelta: 5,
            quantity: 1,
            subOptions: [],
            childGroups: [],
          },
        ],
      },
    ]);
    expect(state.lines[0]?.portions[0]?.groups[0]?.items[0]?.optionId).toBe('ice_less');

    state = setOrderSelection(state, {
      groupId: 'ord_bag',
      groupLabelSnapshot: 'Bag',
      items: [
        {
          optionId: 'bag_yes',
          labelSnapshot: 'Plastic Bag',
          priceDelta: 2,
          quantity: 1,
          subOptions: [],
          childGroups: [],
        },
      ],
    });
    expect(state.orderSelections).toHaveLength(1);

    // Replacing same groupId overwrites cleanly without dual-key duplication
    state = setOrderSelection(state, {
      groupId: 'ord_bag',
      groupLabelSnapshot: 'Bag',
      items: [],
    });
    expect(state.orderSelections).toHaveLength(0);

    const cleared = clearCart();
    expect(cleared.lines).toHaveLength(0);
  });
});
