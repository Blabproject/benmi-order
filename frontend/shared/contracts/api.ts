/**
 * Frontend API DTO contracts aligned to public Worker responses.
 * Intentionally excludes internal backend secrets from TenantContext.
 */

export type DiningOption = 'takeaway' | 'dine_in' | 'delivery';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'NEW'
  | 'ACCEPTED'
  | 'DONE'
  | 'PICKED_UP'
  | 'PAID'
  | 'WAITING_CUSTOMER_CHANGE'
  | 'WAITING_CUSTOMER_REJECT'
  | 'REJECTED'
  | 'EXPIRED'
  | 'FORCE_REJECT'
  | (string & {});

export interface DetailSubOption {
  id?: string;
  name: string;
  price: number;
}

export interface DetailChoice {
  optionId: string;
  itemId: string;
  name: string;
  quantity: number;
  surcharge: number;
  groups: DetailGroup[];
  subOptions: DetailSubOption[];
}

export interface DetailGroup {
  groupId: string;
  groupName: string;
  items: DetailChoice[];
}

export interface DetailPortion {
  portionIndex: number;
  note: string;
  groups: DetailGroup[];
}

export interface DetailLine {
  lineId: string;
  itemId: string;
  name: string;
  categoryId: string;
  category: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  note: string;
  portions: DetailPortion[];
}

export interface DetailRound {
  roundNumber: number;
  createdAt: string;
  note: string;
  groups: DetailGroup[];
  items: DetailLine[];
  discount: number;
  total: number;
  legacyContent?: string;
}

export interface OrderDetailSnapshot {
  schemaVersion: 1;
  rounds: DetailRound[];
  total: number;
}

export interface OrderPaymentSummary {
  id: string;
  method: string;
  status: string;
  amount: number;
  currency: string;
  paidAt: number | null;
  refundedAmount: number;
}

export interface OrderPrintItemDto {
  item_name?: string;
  name?: string;
  quantity: number;
  unit_price?: number;
  price?: number;
  subtotal?: number;
  selected_options?: string | null;
  options?: string | null;
  bundle_snapshot_json?: string | null;
  notes?: string | null;
  round_number?: number;
}

export interface HistoryOrderDto {
  key: string;
  orderId?: string | null;
  displayKey?: string | null;
  legacyKey?: string | null;
  businessDate?: string | null;
  customer: string;
  customer_name?: string;
  phone?: string;
  phoneNumber?: string;
  time: string;
  content: string;
  status: OrderStatus;
  createdAt: number;
  pickedUpAt?: number | null;
  userId?: string;
  total: number;
  reason?: string;
  note?: string;
  diningOption?: DiningOption | string;
  dining_option?: DiningOption | string;
  tableNumber?: string | null;
  table_number?: string | null;
  tableId?: string | null;
  table_id?: string | null;
  channelId?: string | null;
  channel_id?: string | null;
  channelLabel?: string | null;
  channel_label?: string | null;
  shiftId?: string | null;
  shift_id?: string | null;
  source?: 'legacy' | 'staff' | string;
  revision?: number;
  roundCount?: number;
  round_count?: number;
  lastAppendedAt?: number | string | null;
  last_appended_at?: number | string | null;
  is_modified?: number;
  isModified?: boolean;
  items?: OrderPrintItemDto[];
  detailSnapshot?: OrderDetailSnapshot;
  detailRevision?: number;
  takeawayAddOnManaged?: boolean;
  payment?: OrderPaymentSummary;
}

export interface StoreNoticeDto {
  enabled: boolean;
  title: string;
  body: string;
  version: string;
}

export type AiSettingKey =
  | 'enabled'
  | 'address'
  | 'hours'
  | 'delivery'
  | 'customReplies'
  | 'orderRedirect'
  | 'orderStatus'
  | 'pendingOrderReplies';

export type AiSettingsDto = Record<AiSettingKey, boolean>;

export interface CancellationDetectionConfigDto {
  enabled: boolean;
  review: number;
  clear: number;
}

export interface CancellationMessageDto {
  request_id?: string;
  message_id?: string;
  message_text: string;
  event_at: number;
  unsent?: number;
  decision_json?: string | null;
}

export interface CancellationRequestDto {
  id: string;
  tenant_id: string;
  order_key: string;
  user_id: string;
  source: 'regex' | 'clef-flash' | 'legacy' | 'unavailable' | string;
  probability: number | null;
  clarity: 'clear' | 'review' | 'unavailable' | string;
  selected_latest: number;
  status: 'PENDING' | 'APPROVED' | 'DECLINED' | 'DISMISSED' | 'SUPERSEDED' | string;
  version: number;
  created_at: number;
  updated_at: number;
  latest_event_at: number;
  resolved_at: number | null;
  resolution_reason: string;
  customer_withdrew?: number;
  display_key: string;
  customer_name: string;
  pickup_time: string;
  order_status: string;
  total_amount: number;
  order_content?: string;
  dining_option?: string | null;
  table_number?: string | null;
  notification_status?: 'pending' | 'sending' | 'sent' | 'failed' | null;
  messages: CancellationMessageDto[];
}

export interface CancellationTechnicalAlertDto {
  id: string;
  order_key: string;
  error_code?: string;
  created_at: number;
  display_key: string;
}

export interface CancellationFeedResponseDto {
  revision: number;
  requests: CancellationRequestDto[];
  technicalAlerts: CancellationTechnicalAlertDto[];
}

export interface SaveAiSettingsResponseDto {
  success: boolean;
  aiSettings?: AiSettingsDto;
  aiAssistantWriteEnabled?: boolean;
  cancellationDetection?: CancellationDetectionConfigDto;
}

export interface TenantPublicConfigDto {
  tenantId: string;
  liffId: string | null;
  customerOrderDomain?: 'legacy' | 'blabfood';
  orderUrl?: string;
  operatingHours: Record<string, Array<{ start: string; end: string }>>;
  allowScheduledPickup: boolean;
  allowDineIn: boolean;
  features: string[];
  storeStatus: 'open' | 'busy' | 'paused' | 'closed' | string;
  autoOpenBeforeMinutes?: number;
  prepTimeMinutes?: number;
  paymentMethods: string[];
  logoUrl: string | null;
  storeAddress: string | null;
  googleMapsUrl?: string | null;
  announcement: string | null;
  storeNotice: StoreNoticeDto | null;
  aiSettings?: AiSettingsDto;
  analyticsChatEnabled?: boolean;
  analyticsChatDailyQuota?: number;
  aiAssistantWriteEnabled?: boolean;
  cancellationDetection?: CancellationDetectionConfigDto;
  cancellationDetectionAvailable?: boolean;
}

export interface StaffTableDto {
  id: string;
  tenant_id: string;
  label: string;
  sort_order: number;
  is_active: number | boolean;
  active_order_key?: string | null;
  active_order_id?: string | null;
  active_display_key?: string | null;
  active_order_status?: string | null;
  active_total_amount?: number | null;
  active_round_count?: number | null;
  active_revision?: number | null;
  active_customer_name?: string | null;
}

export interface StaffTablesResponseDto {
  ok?: boolean;
  tables: StaffTableDto[];
}

export type ReportRange = 'today' | '7d' | '30d';

export interface ChannelAnalyticsRowDto {
  channelId: string;
  channelLabel: string;
  totalOrders: number;
  totalSales: number;
  dineInCount: number;
  takeawayCount: number;
}

export interface ItemAnalyticsRowDto {
  itemName: string;
  categoryName: string;
  totalQuantity: number;
  totalSales: number;
  orderAppearances: number;
  optionsBreakdown?: Record<string, number>;
}

export interface ItemAnalyticsSummaryDto {
  tenantId: string;
  range: ReportRange | string;
  startDate: string;
  endDate: string;
  totalItemsSold: number;
  totalRevenue: number;
  totalOrders: number;
  topItem: ItemAnalyticsRowDto | null;
  items: ItemAnalyticsRowDto[];
  channels?: readonly ChannelAnalyticsRowDto[];
  analyticsChatEnabled?: boolean;
}

export interface AnalyticsChatHighlightDto {
  label: string;
  value: string;
  sub?: string;
  delta?: string;
}

export interface PendingStockActionPreviewItemDto {
  item_id: string;
  name: string;
  category_id: string;
  category_name: string;
  category_slug: string;
  price: number;
  previous_out_of_stock_until: string | null;
  currently_out_of_stock: boolean;
  match_confidence: 'exact' | 'high' | 'ambiguous';
  default_selected: boolean;
}

export interface PendingStockActionDto {
  action_id: string;
  action_type: 'bulk_menu_stock_update';
  status: 'pending' | 'confirmed' | 'cancelled' | 'undone' | 'expired';
  target_status: 'out_of_stock' | 'available';
  duration: 'today' | 'indefinite' | 'multiple_days';
  until_date?: string | null;
  expires_at: string;
  undo_expires_at?: string | null;
  high_impact: boolean;
  active_menu_total: number;
  items: PendingStockActionPreviewItemDto[];
}

export interface AnalyticsChatActionResponseDto {
  ok: boolean;
  action_id?: string;
  status?: PendingStockActionDto['status'];
  affected_count?: number;
  restored_count?: number;
  out_of_stock_until?: string | null;
  undo_expires_at?: string | null;
  pending_action?: PendingStockActionDto;
  error?: string;
  message?: string;
}

export interface AnalyticsChatResponseDto {
  ok: boolean;
  session_id?: string;
  reply?: string;
  highlights?: AnalyticsChatHighlightDto[];
  pending_action?: PendingStockActionDto | null;
  tools_used?: string[];
  model_used?: string;
  clef_intent?: string;
  clef_confidence?: number;
  decision_source?: string;
  quota_remaining_today?: number;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  daily_token_limit?: number;
  monthly_token_limit?: number;
  tokens_remaining_today?: number | null;
  tokens_remaining_month?: number | null;
  error?: string;
  message?: string;
}

export interface AnalyticsChatQuotaResponseDto {
  ok: boolean;
  daily_token_limit?: number;
  tokens_used_today?: number;
  tokens_remaining_today?: number | null;
  monthly_token_limit?: number;
  tokens_used_month?: number;
  tokens_remaining_month?: number | null;
  daily_request_limit?: number;
  requests_remaining_today?: number;
  error?: string;
}

export interface AnalyticsChatTranscribeResponseDto {
  ok: boolean;
  text?: string;
  voice_quota_remaining_today?: number | null;
  error?: string;
  message?: string;
}
