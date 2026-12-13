import type {
  CanonicalBundleRule,
  CanonicalCatalog,
  CanonicalCategory,
  CanonicalItem,
  CanonicalItemGroupLink,
  CanonicalOption,
  CanonicalOptionGroup,
  CanonicalSubOption,
  RustWasmOptionCatalog,
} from './types';

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
}

function asArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : [];
}

function str(val: unknown, fallback = ''): string {
  return typeof val === 'string' && val.trim() !== '' ? val.trim() : fallback;
}

function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function parseBundleRule(raw: unknown): CanonicalBundleRule | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const bundleQty = num(rec.bundle_qty ?? rec.groupSize, 0);
  const bundlePrice = num(rec.bundle_price ?? rec.bundlePrice, 0);
  if (bundleQty <= 0 || bundlePrice < 0) return null;
  return {
    bundleQty,
    bundlePrice,
    label: str(rec.label, ''),
  };
}

function normalizeSubOptions(raw: unknown): CanonicalSubOption[] {
  return asArray(raw)
    .map((entry): CanonicalSubOption | null => {
      if (typeof entry === 'string') {
        const label = entry.trim();
        if (!label) return null;
        return {
          id: label,
          productId: null,
          name: label,
          price: 0,
        };
      }
      const rec = asRecord(entry);
      if (!rec) return null;
      const id = str(rec.id || rec.productId || rec.name);
      if (!id) return null;
      return {
        id,
        productId: str(rec.productId) || null,
        name: str(rec.name, id),
        price: num(rec.price, 0),
      };
    })
    .filter((entry): entry is CanonicalSubOption => entry !== null);
}

function normalizeOption(raw: unknown): CanonicalOption | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = str(rec.id || rec.name);
  if (!id) return null;

  const eligibilityRules: CanonicalOption['eligibilityRules'] = [];
  for (const rule of asArray(rec.eligibilityRules)) {
    const r = asRecord(rule);
    if (!r) continue;
    const minSub = num(r.min_order_subtotal ?? r.minOrderSubtotal, 0);
    if (minSub > 0) {
      eligibilityRules.push({
        ruleType: str(r.rule_type, 'min_order_subtotal'),
        minOrderSubtotal: minSub,
      });
    }
  }
  const directMin = num(rec.minOrderSubtotal, 0);
  if (directMin > 0 && eligibilityRules.length === 0) {
    eligibilityRules.push({ ruleType: 'min_order_subtotal', minOrderSubtotal: directMin });
  }

  return {
    id,
    name: str(rec.name, id),
    price: num(rec.surcharge ?? rec.priceDelta ?? rec.price, 0),
    productId: str(rec.productId) || null,
    quantity: Math.max(1, num(rec.quantity, 1)),
    isDefault: Boolean(rec.isDefault),
    isOutOfStock: Boolean(rec.isOutOfStock ?? rec.is_out_of_stock ?? rec.disabled),
    childGroups: asArray(rec.childGroups).map((g) => str(g)).filter(Boolean),
    subOptions: normalizeSubOptions(rec.sub_options ?? rec.subOptions),
    eligibilityRules,
  };
}

function normalizeGroup(raw: unknown, defaultScope: 'item' | 'order'): CanonicalOptionGroup | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = str(rec.id || rec.key || rec.slug);
  if (!id) return null;

  const rawType = str(rec.selectionType ?? rec.type);
  const isMultiple = rawType === 'multiple' || rawType === 'checkbox' || rawType === 'multi';
  const selectionType: 'single' | 'multiple' = isMultiple ? 'multiple' : 'single';
  const isRequired = Boolean(rec.isRequired ?? rec.required ?? rec.included);

  const minSelection = num(
    rec.minQuantity ?? rec.minSelection,
    selectionType === 'single' && isRequired ? 1 : 0
  );
  const rawMax = rec.maxQuantity ?? rec.maxSelection;
  const maxSelection =
    rawMax !== null && rawMax !== undefined && Number.isFinite(Number(rawMax))
      ? Math.max(minSelection, Number(rawMax))
      : selectionType === 'single'
      ? 1
      : 999;

  const optionsSource = asArray(rec.eligibleItems).length > 0 ? rec.eligibleItems : rec.options;
  const seenOptionIds = new Set<string>();
  const options: CanonicalOption[] = [];
  for (const rawOpt of asArray(optionsSource)) {
    const opt = normalizeOption(rawOpt);
    if (!opt || seenOptionIds.has(opt.id)) continue;
    seenOptionIds.add(opt.id);
    options.push(opt);
  }

  return {
    id,
    name: str(rec.name ?? rec.groupName ?? rec.title ?? rec.label, id),
    slug: str(rec.slug) || null,
    scope: rec.scope === 'order' || defaultScope === 'order' ? 'order' : 'item',
    selectionType,
    minSelection,
    maxSelection,
    allowRepeats: Boolean(rec.allowRepeats ?? rec.allowRepeat),
    included: Boolean(rec.included),
    pricingMode: str(rec.pricingMode, 'SUM'),
    freeQuota: Math.max(0, num(rec.freeQuota, 0)),
    options,
  };
}

/**
 * Normalizes raw `/api/bootstrap` JSON (supporting both legacy modifiers and
 * Unified Option Groups) into a single deduplicated CanonicalCatalog.
 */
export function normalizeBootstrapCatalog(bootstrapData: unknown): CanonicalCatalog {
  const root = asRecord(bootstrapData);
  if (!root) {
    return {
      revision: 1,
      categories: [],
      items: [],
      groups: [],
      links: [],
      orderGroupIds: [],
      optionDisplayNames: {},
    };
  }

  const categories: CanonicalCategory[] = [];
  const items: CanonicalItem[] = [];
  const groupsById = new Map<string, CanonicalOptionGroup>();
  const links: CanonicalItemGroupLink[] = [];
  const linkSeen = new Set<string>();
  const itemSeen = new Set<string>();
  const orderGroupIds: string[] = [];

  const registerGroup = (group: CanonicalOptionGroup) => {
    if (!groupsById.has(group.id)) {
      groupsById.set(group.id, group);
      if (group.scope === 'order') {
        orderGroupIds.push(group.id);
      }
    }
  };

  const registerLink = (itemId: string, groupId: string, sortOrder: number, disabled = false) => {
    const key = `${itemId}::${groupId}`;
    if (linkSeen.has(key)) return;
    linkSeen.add(key);
    links.push({ itemId, groupId, sortOrder, disabled });
    const targetItem = items.find((i) => i.id === itemId);
    if (targetItem && !disabled && !targetItem.groupIds.includes(groupId)) {
      targetItem.groupIds.push(groupId);
    }
  };

  // 1. Pre-register explicit modifierGroups (Unified Option Groups)
  for (const rawGrp of asArray(root.modifierGroups)) {
    const grp = normalizeGroup(rawGrp, 'item');
    if (grp) registerGroup(grp);
  }

  // 2. Normalize catalog categories and items
  for (const rawCat of asArray(root.catalog)) {
    const cat = asRecord(rawCat);
    if (!cat) continue;
    const catSlug = str(cat.slug);
    const catId = str(cat.id, catSlug);
    if (!catId) continue;

    const bundleRule = parseBundleRule(cat.pricingRules ?? cat.pricing_rules ?? cat.bundleRule);
    const catItemIds: string[] = [];

    for (const rawItem of asArray(cat.items)) {
      const it = asRecord(rawItem);
      if (!it) continue;
      const itemName = str(it.name);
      const itemId = str(it.id, catSlug ? `${catSlug}_${itemName}` : itemName);
      if (!itemId) continue;
      catItemIds.push(itemId);

      if (!itemSeen.has(itemId)) {
        itemSeen.add(itemId);
        items.push({
          id: itemId,
          name: itemName || itemId,
          price: num(it.price, 0),
          categoryId: catId,
          categorySlug: catSlug || catId,
          isOutOfStock: Boolean(it.isOutOfStock ?? it.disabled),
          outOfStockUntil: str(it.outOfStockUntil) || null,
          staffOnly: Boolean(it.staffOnly ?? it.staff_only),
          maxPerOrder: it.maxPerOrder != null && Number.isFinite(Number(it.maxPerOrder)) ? Number(it.maxPerOrder) : null,
          groupIds: [],
        });
      }

      const bundleObj = asRecord(it.bundleRule);
      const embeddedGroups = bundleObj && asArray(bundleObj.groups).length > 0 ? bundleObj.groups : it.modifierGroups;
      asArray(embeddedGroups).forEach((entry, idx) => {
        if (typeof entry === 'string') {
          registerLink(itemId, entry, idx);
          return;
        }
        const grp = normalizeGroup(entry, 'item');
        if (grp) {
          registerGroup(grp);
          registerLink(itemId, grp.id, idx);
        }
      });
    }

    categories.push({
      id: catId,
      slug: catSlug || catId,
      name: str(cat.name, catSlug || catId),
      bundleRule,
      itemIds: catItemIds,
    });
  }

  // 3. Explicit itemModifierLinks
  for (const rawLink of asArray(root.itemModifierLinks)) {
    const lnk = asRecord(rawLink);
    if (!lnk) continue;
    const itemId = str(lnk.itemId);
    const groupId = str(lnk.groupId);
    if (itemId && groupId) {
      registerLink(itemId, groupId, num(lnk.sortOrder, 0), Boolean(lnk.disabled));
    }
  }

  // 4. Legacy modifiers fallback (only linked when category allows customization)
  const rawCats = asArray(root.catalog).map(asRecord).filter((c): c is Record<string, unknown> => c !== null);
  for (const rawMod of asArray(root.modifiers)) {
    const mod = asRecord(rawMod);
    if (!mod) continue;
    const grp = normalizeGroup(mod, 'item');
    if (!grp) continue;
    registerGroup(grp);

    for (const cat of rawCats) {
      if (cat.allowCustomization === false) continue;
      const applied = asArray(cat.appliedModifiers).map((v) => str(v)).filter(Boolean);
      const effectiveApplied = applied.length > 0 ? applied : ['*'];
      const matches =
        effectiveApplied.includes('*') ||
        (grp.slug !== null && effectiveApplied.includes(grp.slug)) ||
        effectiveApplied.includes(grp.id);
      if (!matches) continue;

      const catSlug = str(cat.slug);
      for (const rawItem of asArray(cat.items)) {
        const it = asRecord(rawItem);
        if (!it) continue;
        const itemId = str(it.id, catSlug ? `${catSlug}_${str(it.name)}` : str(it.name));
        if (itemId) registerLink(itemId, grp.id, 0);
      }
    }
  }

  // 5. Order-level customizations
  for (const rawCust of asArray(root.customizations)) {
    const grp = normalizeGroup(rawCust, 'order');
    if (grp) registerGroup(grp);
  }

  const groups = Array.from(groupsById.values());
  const optionDisplayNames: Record<string, string> = {};
  const rawNames = asRecord(root.optionDisplayNames);
  if (rawNames) {
    for (const [k, v] of Object.entries(rawNames)) {
      if (typeof v === 'string' && v.trim() !== '') {
        optionDisplayNames[k] = v.trim();
      }
    }
  }
  for (const g of groups) {
    for (const opt of g.options) {
      if (!optionDisplayNames[opt.id]) {
        optionDisplayNames[opt.id] = opt.name;
      }
    }
  }

  return {
    revision: num(root.menuCatalogRevision ?? root.revision, 1),
    categories,
    items,
    groups,
    links,
    orderGroupIds,
    optionDisplayNames,
  };
}

/**
 * Projects CanonicalCatalog into the exact Rust pricing-core OptionCatalog shape
 * expected by `pricing_wasm.js`.
 */
export function toWasmOptionCatalog(catalog: CanonicalCatalog): RustWasmOptionCatalog {
  return {
    revision: catalog.revision,
    products: catalog.items.map((item) => ({
      id: item.id,
      name: item.name,
      price: item.price,
      categoryId: item.categoryId,
      isOutOfStock: item.isOutOfStock,
      outOfStockUntil: item.outOfStockUntil,
      maxPerOrder: item.maxPerOrder,
    })),
    categories: catalog.categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      pricingRules: cat.bundleRule
        ? {
            bundle_qty: cat.bundleRule.bundleQty,
            bundle_price: cat.bundleRule.bundlePrice,
            ...(cat.bundleRule.label ? { label: cat.bundleRule.label } : {}),
          }
        : null,
    })),
    groups: catalog.groups.map((g) => ({
      id: g.id,
      name: g.name,
      ...(g.slug ? { metadata: { slug: g.slug } } : {}),
      scope: g.scope,
      minSelection: g.minSelection,
      maxSelection: g.maxSelection,
      allowRepeats: g.allowRepeats,
      included: g.included,
      options: g.options.map((opt) => ({
        id: opt.id,
        name: opt.name,
        price: opt.price,
        productId: opt.productId,
        quantity: opt.quantity,
        isDefault: opt.isDefault,
        isOutOfStock: opt.isOutOfStock,
        subOptions: opt.subOptions.map((s) => ({
          id: s.id,
          productId: s.productId,
          name: s.name,
          price: s.price,
        })),
        eligibilityRules: opt.eligibilityRules
          .filter((r) => typeof r.minOrderSubtotal === 'number' && r.minOrderSubtotal > 0)
          .map((r) => ({ min_order_subtotal: r.minOrderSubtotal })),
      })),
    })),
    links: catalog.links.map((l) => ({
      itemId: l.itemId,
      groupId: l.groupId,
      optionIds: null,
      disabled: l.disabled,
    })),
    categoryLinks: [],
  };
}
