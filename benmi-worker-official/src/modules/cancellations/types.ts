import OrderCode from '../../../../js/order-code.js';
import type { Env } from '../../types/env';
import type { TenantContext } from '../../types/tenant';
import { json } from '../../utils/http';

export interface CancellationJob { kind: 'classify' | 'notify'; tenantId: string; id: string }
export interface CancellationConfig { enabled: boolean; review: number; clear: number }
export interface EventRow {
  tenant_id: string; event_id: string; message_id: string; user_id: string; order_key: string;
  message_text: string; reply_token: string | null; event_at: number; selected_latest: number;
  attempts: number; claim_id: string; decision_json: string | null;
}
export interface RequestRow {
  id: string; tenant_id: string; order_key: string; user_id: string; clarity: string;
  status: string; version: number; created_at: number; updated_at: number; latest_event_at: number;
  selected_latest: number; resolution_reason: string;
}

export type CustomerCancellationStatus = 'NONE' | 'PENDING' | 'DECLINED' | 'APPROVED' | 'DISMISSED' | 'SUPERSEDED';
export interface CustomerCancellationSummary {
  status: 'PENDING' | 'DECLINED';
  customerWithdrew: boolean;
  resolutionReason: string;
}
export interface CustomerOrderCancellationState {
  enabled: boolean;
  canCancel: boolean;
  canWithdraw: boolean;
  status: CustomerCancellationStatus;
  customerWithdrew: boolean;
  resolutionReason: string;
  requestedAt: number | null;
  resolvedAt: number | null;
}

export const ACTIVE = "('NEW','ACCEPTED','DONE','WAITING_CUSTOMER_CHANGE','WAITING_CUSTOMER_REJECT')";
export const ACTIVE_STATUSES = new Set(['NEW', 'ACCEPTED', 'DONE', 'WAITING_CUSTOMER_CHANGE', 'WAITING_CUSTOMER_REJECT']);
export const RETRY_WINDOW = 23 * 3600000;
export const PROMPT_PUSH_WINDOW_MS = 15 * 60 * 1000;
export const PROMPT_PUSH_COOLDOWN_SEC = 180;
export const CHAT_CONTEXT_WINDOW_MS = 30 * 60 * 1000;
export const ALLOWED_REASON_CODES = new Set(['wrong_item', 'duplicate_order', 'cannot_pickup', 'other', '']);

export const errorCode = (error: unknown) =>
  error instanceof Error ? (error.message.startsWith('CANCELLATION_') ? error.message : 'PROCESSING_ERROR') : 'PROCESSING_ERROR';

export const privateJson = (data: unknown, status = 200) => json(data, status, { 'Cache-Control': 'private, no-store' });

export function formatReasonLabel(reasonCode: string, locale: string | undefined): string {
  if (locale === 'vi') {
    switch (reasonCode) {
      case 'wrong_item': return 'Đặt nhầm món';
      case 'duplicate_order': return 'Đặt trùng đơn';
      case 'cannot_pickup': return 'Không kịp qua lấy';
      case 'other': return 'Lý do khác';
      default: return '';
    }
  }
  if (locale === 'en') {
    switch (reasonCode) {
      case 'wrong_item': return 'Wrong items';
      case 'duplicate_order': return 'Duplicate order';
      case 'cannot_pickup': return 'Cannot pick up';
      case 'other': return 'Other';
      default: return '';
    }
  }
  switch (reasonCode) {
    case 'wrong_item': return '點錯品項';
    case 'duplicate_order': return '重複下單';
    case 'cannot_pickup': return '臨時無法取餐';
    case 'other': return '其他原因';
    default: return '';
  }
}

export function formatCustomerCancelMessage(reasonCode: string, note: string, locale: string | undefined): string {
  const reasonLabel = formatReasonLabel(reasonCode, locale);
  if (locale === 'vi') {
    const parts: string[] = [];
    if (reasonLabel) parts.push(`Lý do: ${reasonLabel}`);
    if (note) parts.push(`Ghi chú: ${note}`);
    return parts.length ? `Khách yêu cầu hủy trên trang Đơn của tôi (${parts.join(' · ')})` : 'Khách gửi yêu cầu hủy từ trang Đơn của tôi.';
  }
  if (locale === 'en') {
    const parts: string[] = [];
    if (reasonLabel) parts.push(`Reason: ${reasonLabel}`);
    if (note) parts.push(`Note: ${note}`);
    return parts.length ? `Customer requested cancellation on My Orders (${parts.join(' · ')})` : 'Customer requested cancellation on My Orders.';
  }
  const parts: string[] = [];
  if (reasonLabel) parts.push(`原因：${reasonLabel}`);
  if (note) parts.push(`備註：${note}`);
  return parts.length ? `顧客於訂單頁面申請取消（${parts.join(' · ')}）` : '顧客透過訂單頁面申請取消。';
}

export function formatCustomerWithdrawMessage(locale: string | undefined): string {
  if (locale === 'vi') return 'Khách đã chọn giữ lại đơn trên trang Đơn của tôi (chờ quán xác nhận).';
  if (locale === 'en') return 'Customer chose to keep this order on My Orders (awaiting store confirmation).';
  return '顧客已於訂單頁面選擇保留訂單，請店家確認後繼續製作。';
}

export async function getCancellationConfig(env: Env, tenantId: string): Promise<CancellationConfig> {
  if (env.CANCELLATION_ENGINE_ENABLED !== 'true') return { enabled: false, review: .6, clear: .9 };
  const row = await env.DB.prepare(`SELECT cancellation_detection_enabled enabled,cancellation_review_threshold review,
    cancellation_clear_threshold clear FROM tenant_config WHERE tenant_id=? AND is_active=1`)
    .bind(tenantId)
    .first<{ enabled: number; review: number; clear: number }>();
  return { enabled: row?.enabled === 1, review: row?.review ?? .6, clear: row?.clear ?? .9 };
}

export function cancellationReference(text: string): string | null {
  return text.match(/#([\p{L}\p{N}][\p{L}\p{N}_-]{2,80})/iu)?.[1]
    || text.match(/\b(?:[0-9a-f]{8}-[0-9a-f-]{27}|[A-Z0-9]{0,6}\d{4}-[DT]\d{3,4})\b/i)?.[0] || null;
}

export function customerText(tenant: TenantContext, kind: string, displayKey: string, reason = ''): string {
  const vi = tenant.locale === 'vi';
  const code = displayKey ? OrderCode.format(displayKey) : '';
  if (kind === 'invalid') return vi ? 'Không tìm thấy đơn đang hoạt động khớp mã bạn gửi. Vui lòng kiểm tra lại mã đơn.' : '找不到與您提供編號相符的進行中訂單，請確認訂單編號。';
  if (kind === 'clear') return vi ? `Đã chuyển yêu cầu hủy đơn #${code} tới quán. Đơn chưa được hủy; vui lòng chờ quán xác nhận.` : `已將訂單 #${code} 的取消申請轉交店家。訂單尚未取消，請等候店家確認。`;
  if (kind === 'review') return vi ? `Đã chuyển tin nhắn của bạn tới quán để kiểm tra đơn #${code}.` : `已將您的訊息轉交店家，確認訂單 #${code} 的需求。`;
  if (kind === 'APPROVED') return vi ? `Quán đã xác nhận hủy đơn #${code}.` : `店家已確認取消訂單 #${code}。`;
  return vi ? `Quán chưa thể hủy đơn #${code} vì ${reason}.` : `店家無法取消訂單 #${code}，原因：${reason}。`;
}
