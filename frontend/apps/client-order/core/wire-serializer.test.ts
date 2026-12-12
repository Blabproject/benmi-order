import { describe, expect, it } from 'vitest';
import { addCartItem, createEmptyCartState, setOrderSelection, setPortionNote, setPortionSelection } from './cart-engine';
import { normalizeBootstrapCatalog } from './catalog-normalizer';
import { serializeDetailedOrderPayload } from './wire-serializer';

describe('wire-serializer', () => {
  it('serializes complete linked and order groups including empty optional groups and expectedRoundTotal', () => {
    const catalog = normalizeBootstrapCatalog({
      catalog: [
        {
          id: 'cat_1',
          slug: 'mains',
          name: 'Mains',
          items: [
            { id: 'item_banh_mi', name: 'Banh Mi', price: 85, modifierGroups: ['grp_req', 'grp_opt'] },
            { id: 'item_plain', name: 'Plain Water', price: 20 },
          ],
        },
      ],
      modifierGroups: [
        {
          id: 'grp_req',
          name: 'Size',
          selectionType: 'single',
          minSelection: 1,
          maxSelection: 1,
          options: [{ id: 'opt_l', name: 'Large', priceDelta: 15, isDefault: true }],
        },
        {
          id: 'grp_opt',
          name: 'Toppings',
          selectionType: 'multiple',
          minSelection: 0,
          maxSelection: 3,
          options: [{ id: 'opt_egg', name: 'Egg', priceDelta: 15 }],
        },
      ],
      customizations: [
        {
          id: 'ord_cutlery',
          title: 'Cutlery',
          type: 'checkbox',
          options: [{ id: 'cut_yes', name: 'Yes', price: 0 }],
        },
      ],
    });

    let cart = createEmptyCartState();
    cart = addCartItem(cart, 'item_banh_mi', { lineId: 'line_1', quantity: 1 });
    cart = setPortionNote(cart, 'line_1', 0, 'Extra crispy');
    cart = setPortionSelection(cart, 'line_1', 0, [
      {
        groupId: 'grp_req',
        groupLabelSnapshot: 'Size',
        items: [{ optionId: 'opt_l', labelSnapshot: 'Large', priceDelta: 15, quantity: 1, subOptions: [], childGroups: [] }],
      },
    ]);
    cart = addCartItem(cart, 'item_plain', { lineId: 'line_2', quantity: 1 });
    cart = setOrderSelection(cart, {
      groupId: 'ord_cutlery',
      groupLabelSnapshot: 'Cutlery',
      items: [],
    });

    const payload = serializeDetailedOrderPayload(
      cart,
      {
        diningOption: 'dine_in',
        tableNumber: 'A3',
        pickupTime: '12:30',
        customerName: 'Alice',
        note: 'Ring bell',
      },
      { total: 120 },
      { tenantId: 't1', operationId: 'op-1234567890abcdef', catalog }
    );

    expect(payload.detailVersion).toBe(1);
    expect(payload.operationId).toBe('op-1234567890abcdef');
    expect(payload.uuid).toBe('op-1234567890abcdef');
    expect(payload.expectedRoundTotal).toBe(120);
    expect(payload.total).toBe(120);
    expect(payload.dining_option).toBe('dine_in');
    expect(payload.table_number).toBe('A3');
    expect(payload.items[0]?.portionNotes).toEqual(['Extra crispy']);
    expect(payload.items[0]?.bundleSelections?.portions[0]?.groups).toEqual([
      { groupId: 'grp_req', items: [{ optionId: 'opt_l', quantity: 1, groups: [], subOptions: [] }] },
      { groupId: 'grp_opt', items: [] },
    ]);
    expect(payload.items[1]?.bundleSelections).toBeNull();
    expect(payload.orderSelections).toEqual([{ groupId: 'ord_cutlery', items: [] }]);
  });
});
