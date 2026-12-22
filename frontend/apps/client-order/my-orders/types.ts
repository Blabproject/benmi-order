export type OrdersTab = 'current' | 'history';

export interface CancellationSummary {
  status: 'PENDING' | 'DECLINED';
  customerWithdrew?: boolean;
  resolutionReason?: string;
}

export interface OrderCancellationState {
  enabled: boolean;
  canCancel: boolean;
  canWithdraw: boolean;
  status: 'NONE' | 'PENDING' | 'DECLINED' | 'APPROVED' | 'DISMISSED' | 'SUPERSEDED';
  customerWithdrew: boolean;
  resolutionReason: string;
  requestedAt: number | null;
  resolvedAt: number | null;
}

export interface AddOnSummary {
  state: 'PENDING' | 'DECLINED' | 'ACCEPTED';
  roundTotal: number;
  count?: number;
}

export interface AddOnRequest {
  state: 'PENDING' | 'DECLINED' | 'ACCEPTED';
  roundNumber?: number;
  roundTotal?: number;
  round?: OrderRound;
  mergedIntoOrder?: boolean;
  submittedAt?: string | number;
  reason?: string;
}

export interface OrderAddOnInfo {
  revision: number;
  canAppend?: boolean;
  pendingCount?: number;
  pendingTotal?: number;
  request?: AddOnRequest;
  requests?: AddOnRequest[];
}

export interface OrderRound {
  roundNumber?: number;
  total?: number;
  legacyContent?: string;
  groups?: unknown[];
  note?: string;
  createdAt?: string | number;
}

export interface OrderSnapshot {
  schemaVersion?: number;
  rounds?: OrderRound[];
}

export interface LegacyOrderItem {
  name: string;
  quantity: number;
  unitPrice?: number;
  subtotal: number;
  options?: string | null;
  note?: string | null;
}

export interface CustomerOrder {
  id: string;
  displayKey?: string | null;
  status: string;
  diningOption?: 'takeaway' | 'dine_in' | 'delivery' | string;
  tableNumber?: string | null;
  pickupTime?: string | null;
  createdAt: string | number;
  total: number;
  revision?: number;
  count?: number;
  names?: string[];
  addOnSummary?: AddOnSummary;
  cancellationSummary?: CancellationSummary;
}

export interface OrderDetailResponse {
  order: CustomerOrder;
  snapshot?: OrderSnapshot;
  items?: LegacyOrderItem[];
  legacyContent?: string;
  addOn?: OrderAddOnInfo;
  cancellation?: OrderCancellationState;
}

export interface OrdersListCursor {
  before: string;
  beforeKey: string;
}

export interface OrdersListResponse {
  orders: CustomerOrder[];
  activeCount: number;
  nextCursor: OrdersListCursor | null;
}

export interface ReorderQuoteLine {
  lineId?: string;
  itemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  portions: Array<{ groups: unknown[]; note?: string }>;
}

export interface ReorderQuoteResponse {
  total: number;
  catalogRevision: number;
  existingLines: number;
  previousSubtotals: number[];
  items: ReorderQuoteLine[];
}

export interface SavedCheckState {
  name: string;
  value: string;
  checked: boolean;
}

export interface CheckoutDraftSnapshot {
  cart: Record<string, number> | undefined;
  customizeData: Record<string, unknown[]> | undefined;
  comboDrinkData: Record<string, unknown> | undefined;
  bundleCartData: Record<string, unknown[]> | undefined;
  note: string;
  checks: SavedCheckState[];
}

export interface AddOnDraft {
  detail: OrderDetailResponse;
  regular: CheckoutDraftSnapshot;
  token: string | null;
  tenant: string;
  submitting?: boolean;
  quote?: { fingerprint: string; total: number };
  pending?: { identity: string; operationId: string };
}

export interface StatusInfo {
  key: string;
  hint?: string;
  tone: string;
  stage: number;
}

export interface LoadDetailOptions {
  fromList?: boolean;
  highlightCancel?: boolean;
}

export interface CustomerMyOrdersBridge {
  setBrowserMode: (enabled?: boolean) => void;
  addOnActive: () => boolean;
  addOnDirect: () => boolean;
  addOnPickup: () => string | null | undefined;
  submitAddOn: () => Promise<void>;
  track: (result: { orderId?: string; key?: string; displayKey?: string | null } | null | undefined) => boolean;
}

export interface MyOrdersApiError extends Error {
  result?: Record<string, unknown>;
}

export interface ClientMyOrdersWindow extends Window {
  isStaffOrderMode?: boolean;
  isAppendMode?: boolean;
  isEditOrderMode?: boolean;
  isSubmitting?: boolean;
  WORKER_BASE?: string;
  liff?: {
    isLoggedIn?: () => boolean;
    getAccessToken?: () => string | null;
  };
  LinePayCheckout?: {
    blocked?: () => boolean;
  };
  cart?: Record<string, number>;
  customizeData?: Record<string, unknown[]>;
  comboDrinkData?: Record<string, unknown>;
  bundleCartData?: Record<string, unknown[]>;
  bootstrapData?: {
    unifiedMenu?: boolean;
    menuCatalogRevision?: number | string;
    catalog?: Array<{
      slug: string;
      items: Array<{
        id: string;
        name: string;
        price: number | string;
        isOutOfStock?: boolean;
        bundleRule?: { groups?: unknown[] };
      }>;
    }>;
  };
  __ORDER_DOMAIN_HANDOFF?: boolean;
  __ClientOrderV2?: {
    quoteAddOnRound?: (input: {
      items: unknown[];
      orderSelections: unknown[];
      legacyTotal: number;
      stage: string;
    }) => { total: number } | null;
  };
  menuPromise?: Promise<unknown>;
  CustomerMyOrders?: CustomerMyOrdersBridge;
  ct?: (key: string, variables?: Record<string, unknown>) => string;
  getTenantIdFromUrl?: () => string;
  getClientUrlParams?: () => URLSearchParams;
  createCheckoutTimeoutSignal?: (ms: number) => { signal: AbortSignal; clear: () => void };
  OrderCode?: { format: (code: string) => string };
  OrderDetailView?: {
    lines: (snapshot: { schemaVersion: number; rounds: OrderRound[] }) => Array<{
      name: string;
      quantity: number;
      subtotal: number;
      options: Array<{ choice: string }>;
      note?: string;
    }>;
    choices: (groups: unknown[] | undefined) => Array<{ label: string; value: string }>;
  };
  DetailCheckout?: {
    enabled: () => boolean;
    items: () => unknown[];
    selections: () => unknown[];
  };
  renderDynamicCatalog?: () => void;
  updateTotal?: () => number;
  updateFooterButtonState?: () => void;
  getAllSubmitButtons?: () => HTMLButtonElement[];
  customAlert?: (message: string) => void;
  fetchMenu?: () => Promise<unknown>;
  scrollToSec?: (id: string) => void;
  ensureLiffReady?: () => Promise<unknown>;
  triggerDesktopLineLogin?: () => unknown;
}

export function getMyOrdersWindow(): ClientMyOrdersWindow {
  return window as ClientMyOrdersWindow;
}
