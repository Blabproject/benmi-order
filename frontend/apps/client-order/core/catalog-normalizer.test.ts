import { describe, expect, it } from 'vitest';
import { normalizeBootstrapCatalog, toWasmOptionCatalog } from './catalog-normalizer';

describe('catalog-normalizer', () => {
  it('normalizes Unified Option Groups, category bundle rules, and order customizations into a deduplicated graph', () => {
    const raw = {
      menuCatalogRevision: 7,
      catalog: [
        {
          id: 'cat_drinks',
          slug: 'drinks',
          name: 'Drinks',
          pricingRules: { bundle_qty: 2, bundle_price: 90, label: '2 for 90' },
          items: [
            { id: 'tea_1', name: 'Milk Tea', price: 55, modifierGroups: ['grp_ice'] },
            { id: 'tea_2', name: 'Green Tea', price: 50 },
          ],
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
            { id: 'ice_normal', name: 'Normal', priceDelta: 0, isDefault: true },
            { id: 'ice_less', name: 'Less Ice', priceDelta: 5, isDefault: false },
          ],
        },
      ],
      itemModifierLinks: [
        { itemId: 'tea_1', groupId: 'grp_ice', sortOrder: 0 },
        { itemId: 'tea_2', groupId: 'grp_ice', sortOrder: 1 },
      ],
      customizations: [
        {
          id: 'ord_bag',
          key: 'ord_bag',
          title: 'Bag',
          type: 'radio',
          isRequired: false,
          options: [{ id: 'bag_yes', name: 'Plastic Bag', price: 2 }],
        },
      ],
    };

    const catalog = normalizeBootstrapCatalog(raw);
    expect(catalog.revision).toBe(7);
    expect(catalog.categories[0]?.bundleRule).toEqual({
      bundleQty: 2,
      bundlePrice: 90,
      label: '2 for 90',
    });
    expect(catalog.items.find((i) => i.id === 'tea_1')?.groupIds).toEqual(['grp_ice']);
    expect(catalog.items.find((i) => i.id === 'tea_2')?.groupIds).toEqual(['grp_ice']);
    expect(catalog.links).toHaveLength(2);
    expect(catalog.orderGroupIds).toEqual(['ord_bag']);
    expect(catalog.optionDisplayNames['ice_less']).toBe('Less Ice');

    const wasmCatalog = toWasmOptionCatalog(catalog);
    expect(wasmCatalog.products).toHaveLength(2);
    expect(wasmCatalog.categories[0]?.pricingRules).toEqual({
      bundle_qty: 2,
      bundle_price: 90,
      label: '2 for 90',
    });
    expect(wasmCatalog.groups.find((g) => g.id === 'ord_bag')?.scope).toBe('order');
  });

  it('normalizes legacy modifiers and skips categories with allowCustomization=false', () => {
    const raw = {
      catalog: [
        {
          id: 'cat_food',
          slug: 'food',
          name: 'Food',
          allowCustomization: true,
          appliedModifiers: ['spice'],
          items: [{ id: 'item_a', name: 'Banh Mi', price: 85 }],
        },
        {
          id: 'cat_locked',
          slug: 'locked',
          name: 'Locked',
          allowCustomization: false,
          appliedModifiers: ['*'],
          items: [{ id: 'item_b', name: 'Bottle Water', price: 20 }],
        },
      ],
      modifiers: [
        {
          id: 'mod_spice',
          slug: 'spice',
          name: 'Spice',
          selectionType: 'single',
          isRequired: true,
          options: [{ id: 'opt_no', name: 'No Spice', price: 0, isDefault: true }],
        },
      ],
    };

    const catalog = normalizeBootstrapCatalog(raw);
    expect(catalog.items.find((i) => i.id === 'item_a')?.groupIds).toEqual(['mod_spice']);
    expect(catalog.items.find((i) => i.id === 'item_b')?.groupIds).toEqual([]);
  });

  it('normalizes canonical sub_options objects on order customizations', () => {
    const raw = {
      catalog: [{ id: 'c1', slug: 'c1', name: 'C1', items: [{ id: 'i1', name: 'Chicken', price: 60 }] }],
      customizations: [
        {
          id: 'bsc_flavor',
          key: 'bsc_flavor',
          title: '口味選擇',
          type: 'radio',
          options: [
            {
              id: 'opt_orig',
              name: '原味客製',
              price: 0,
              sub_options: [
                { id: '不加香油', name: '不加香油', price: 0, productId: null },
                { id: '不加胡椒', name: '不加胡椒', price: 0, productId: null },
              ],
            },
          ],
        },
      ],
    };

    const catalog = normalizeBootstrapCatalog(raw);
    const grp = catalog.groups.find((g) => g.id === 'bsc_flavor');
    expect(grp?.options[0]?.subOptions).toEqual([
      { id: '不加香油', productId: null, name: '不加香油', price: 0 },
      { id: '不加胡椒', productId: null, name: '不加胡椒', price: 0 },
    ]);
    const wasmCat = toWasmOptionCatalog(catalog);
    expect(wasmCat.groups.find((g) => g.id === 'bsc_flavor')?.options[0]?.subOptions).toHaveLength(2);
  });
});
