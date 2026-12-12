import { describe, expect, it } from 'vitest';
import { normalizeBootstrapCatalog } from './catalog-normalizer';
import { buildCartStateFromLegacySnapshot } from './legacy-shadow-bridge';

describe('legacy-shadow-bridge', () => {
  const catalog = normalizeBootstrapCatalog({
    catalog: [
      {
        id: 'cat_tea',
        slug: 'tea',
        name: 'Tea',
        items: [{ id: 'item_milk_tea', name: 'Milk Tea', price: 60, modifierGroups: ['grp_ice'] }],
      },
    ],
    modifierGroups: [
      {
        id: 'grp_ice',
        name: 'Ice',
        scope: 'item',
        selectionType: 'single',
        minSelection: 1,
        maxSelection: 1,
        options: [
          { id: 'ice_norm', name: 'Normal', priceDelta: 0, isDefault: true },
          { id: 'ice_boba', name: 'Add Boba', priceDelta: 10 },
        ],
      },
    ],
    customizations: [
      {
        id: 'grp_bag',
        title: 'Bag',
        type: 'radio',
        options: [{ id: 'opt_bag', name: 'Eco Bag', price: 2 }],
      },
    ],
  });

  it('converts DetailCheckout items & selections into CartState', () => {
    const res = buildCartStateFromLegacySnapshot({
      catalog,
      legacyTotal: 72,
      detailItems: [
        {
          itemId: 'item_milk_tea',
          quantity: 1,
          portionNotes: ['Less sugar'],
          bundleSelections: {
            version: 3,
            portions: [
              {
                portionIndex: 0,
                groups: [{ groupId: 'grp_ice', items: [{ optionId: 'ice_boba', quantity: 1, subOptions: [] }] }],
              },
            ],
          },
        },
      ],
      detailSelections: [{ groupId: 'grp_bag', items: [{ optionId: 'opt_bag', quantity: 1, subOptions: [] }] }],
    });

    expect(res).not.toBeNull();
    expect(res?.legacyTotal).toBe(72);
    expect(res?.cart.lines[0]?.itemId).toBe('item_milk_tea');
    expect(res?.cart.lines[0]?.portions[0]?.groups[0]?.items[0]?.optionId).toBe('ice_boba');
    expect(res?.cart.lines[0]?.portions[0]?.note).toBe('Less sugar');
    expect(res?.cart.orderSelections[0]?.groupId).toBe('grp_bag');
  });

  it('returns null when cart and selections are empty', () => {
    expect(buildCartStateFromLegacySnapshot({ catalog, legacyTotal: 0, detailItems: [], detailSelections: [] })).toBeNull();
  });
});
