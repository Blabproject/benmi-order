export type CheckoutV2Mode = 'off' | 'shadow' | 'active';

export type DiningOption = 'takeaway' | 'dine_in' | 'delivery';

export interface CanonicalSubOption {
  id: string;
  productId: string | null;
  name: string;
  price: number;
}

export interface CanonicalEligibilityRule {
  ruleType?: string;
  minOrderSubtotal?: number;
}

export interface CanonicalOption {
  id: string;
  name: string;
  price: number;
  productId: string | null;
  quantity: number;
  isDefault: boolean;
  isOutOfStock: boolean;
  childGroups: string[];
  subOptions: CanonicalSubOption[];
  eligibilityRules: CanonicalEligibilityRule[];
}

export interface CanonicalOptionGroup {
  id: string;
  name: string;
  slug: string | null;
  scope: 'item' | 'order';
  selectionType: 'single' | 'multiple';
  minSelection: number;
  maxSelection: number;
  allowRepeats: boolean;
  included: boolean;
  pricingMode: string;
  freeQuota: number;
  options: CanonicalOption[];
}

export interface CanonicalItem {
  id: string;
  name: string;
  price: number;
  categoryId: string;
  categorySlug: string;
  isOutOfStock: boolean;
  outOfStockUntil: string | null;
  staffOnly: boolean;
  maxPerOrder: number | null;
  groupIds: string[];
}

export interface CanonicalBundleRule {
  bundleQty: number;
  bundlePrice: number;
  label: string;
}

export interface CanonicalCategory {
  id: string;
  slug: string;
  name: string;
  bundleRule: CanonicalBundleRule | null;
  itemIds: string[];
}

export interface CanonicalItemGroupLink {
  itemId: string;
  groupId: string;
  sortOrder: number;
  disabled: boolean;
}

export interface CanonicalCatalog {
  revision: number;
  categories: CanonicalCategory[];
  items: CanonicalItem[];
  groups: CanonicalOptionGroup[];
  links: CanonicalItemGroupLink[];
  orderGroupIds: string[];
  optionDisplayNames: Record<string, string>;
}

/**
 * Rust WASM OptionCatalog DTO matching js/client-pricing-wasm.js & pricing-core.
 */
export interface RustWasmOptionCatalog {
  revision: number;
  products: Array<{
    id: string;
    name: string;
    price: number;
    categoryId: string;
    isOutOfStock: boolean;
    outOfStockUntil: string | null;
    maxPerOrder: number | null;
  }>;
  categories: Array<{
    id: string;
    name: string;
    pricingRules: { bundle_qty: number; bundle_price: number; label?: string } | null;
  }>;
  groups: Array<{
    id: string;
    name: string;
    metadata?: { slug?: string | null };
    scope: 'item' | 'order';
    minSelection: number;
    maxSelection: number;
    allowRepeats: boolean;
    included: boolean;
    options: Array<{
      id: string;
      name: string;
      price: number;
      productId: string | null;
      quantity: number;
      isDefault: boolean;
      isOutOfStock: boolean;
      subOptions: Array<{ id: string; productId?: string | null; name: string; price: number }>;
      eligibilityRules: Array<{ min_order_subtotal?: number }>;
    }>;
  }>;
  links: Array<{
    itemId: string;
    groupId: string;
    optionIds: string[] | null;
    disabled: boolean;
  }>;
  categoryLinks: unknown[];
}

export interface SelectionSnapshotItem {
  optionId: string;
  labelSnapshot: string;
  priceDelta: number;
  quantity: number;
  subOptions: string[];
  childGroups: SelectionSnapshotGroup[];
}

export interface SelectionSnapshotGroup {
  groupId: string;
  groupLabelSnapshot: string;
  items: SelectionSnapshotItem[];
}

export interface PortionSelection {
  portionIndex: number;
  groups: SelectionSnapshotGroup[];
  note: string;
}

export interface CartLineState {
  lineId: string;
  itemId: string;
  quantity: number;
  note: string;
  portions: PortionSelection[];
}

export interface CartState {
  lines: CartLineState[];
  orderSelections: SelectionSnapshotGroup[];
  orderNote: string;
  businessFingerprint: string;
  operationId: string;
}

export interface DeliveryDetailsInput {
  recipient: string;
  phone: string;
  address: string;
  taxId?: string;
}

export interface CheckoutFormInput {
  diningOption: DiningOption;
  tableNumber?: string | null;
  pickupTime: string;
  customerName?: string;
  note?: string;
  deliveryDetails?: DeliveryDetailsInput | null;
  paymentMethod?: string;
  parentOrderKey?: string | null;
  orderKey?: string | null;
  channelId?: string | null;
  shiftId?: string | null;
}

export interface WireSelectionItem {
  optionId: string;
  quantity: number;
  groups: WireSelectionGroup[];
  subOptions: string[];
}

export interface WireSelectionGroup {
  groupId: string;
  items: WireSelectionItem[];
}

export interface WireOrderItem {
  lineId: string;
  itemId: string;
  quantity: number;
  note: string;
  portionNotes: string[];
  bundleSelections: {
    version: 3;
    portions: Array<{
      portionIndex: number;
      groups: WireSelectionGroup[];
    }>;
  } | null;
  options: [];
}

export interface DetailedOrderWirePayload {
  tenant_id: string;
  detailVersion: 1;
  operationId: string;
  uuid?: string;
  expectedRoundTotal: number;
  total: number;
  items: WireOrderItem[];
  orderSelections: WireSelectionGroup[];
  dining_option: DiningOption;
  table_number: string | null;
  delivery_details?: DeliveryDetailsInput;
  time: string;
  customer: string;
  note: string;
  channel_id?: string;
  shift_id?: string;
  parent_order_key?: string;
  order_key?: string;
  expectedDetailRevision?: number;
  targetRound?: number;
}

export interface ShadowDiffReport {
  hasDiff: boolean;
  clientTotal: number;
  v2Total: number;
  priceDiff: number;
  diffFields: string[];
  stage: string;
  errorCode?: string;
  errorMessage?: string;
}
