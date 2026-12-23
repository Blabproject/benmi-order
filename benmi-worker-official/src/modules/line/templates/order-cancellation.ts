import OrderCode from '../../../../../js/order-code.js';
import type { TenantContext } from '../../../types/tenant';

export interface CancellationPromptOrderInfo {
  key: string;
  orderId?: string | null;
  displayKey?: string | null;
  pickupTime?: string | null;
  total?: number | null;
  status?: string | null;
}

export interface CancellationPromptFlexOptions {
  tenantCtx?: TenantContext | null;
  mode: 'single' | 'multiple' | 'pending';
  order?: CancellationPromptOrderInfo;
  activeCount?: number;
}

export interface CancellationPromptFlexPayload {
  altText: string;
  contents: Record<string, unknown>;
}

/** Build a LIFF deep-link URL to My Orders (either a specific order cancel flow or the active orders list). */
export function buildCustomerCancelUrl(
  tenantCtx?: TenantContext | null,
  orderId?: string | null
): string {
  const rawBase =
    (tenantCtx?.liffId ? `https://liff.line.me/${encodeURIComponent(tenantCtx.liffId)}` : '') ||
    tenantCtx?.liffUrl ||
    'https://liff.line.me/';
  const tenantId = tenantCtx?.tenantId || 'benmi';
  const targetId = typeof orderId === 'string' ? orderId.trim() : '';

  try {
    const url = new URL(rawBase);
    url.searchParams.set('tenant_id', tenantId);
    if (targetId) {
      url.searchParams.set('mode', 'cancel');
      url.searchParams.set('order_id', targetId);
    } else {
      url.searchParams.set('mode', 'my_orders');
    }
    return url.toString();
  } catch {
    const sep = rawBase.includes('?') ? '&' : '?';
    if (targetId) {
      return `${rawBase}${sep}tenant_id=${encodeURIComponent(tenantId)}&mode=cancel&order_id=${encodeURIComponent(targetId)}`;
    }
    return `${rawBase}${sep}tenant_id=${encodeURIComponent(tenantId)}&mode=my_orders`;
  }
}

function getPromptCopy(locale: string | undefined, code: string, activeCount: number) {
  if (locale === 'vi') {
    return {
      header: 'Xác nhận hủy đơn',
      singleTitle: 'Bạn muốn hủy đơn hàng này?',
      singleDesc: 'Đơn chưa bị hủy. Vui lòng xem chi tiết và bấm xác nhận hủy trên trang Đơn của tôi.',
      pickupLabel: 'Giờ nhận',
      totalLabel: 'Tổng tiền',
      singleCta: 'Xem đơn & xác nhận hủy',
      singleAlt: `Xác nhận hủy đơn #${code}`,
      multiTitle: `Bạn đang có ${activeCount} đơn đang hoạt động`,
      multiDesc: 'Vui lòng chọn đúng đơn bạn muốn hủy. Đơn chưa bị hủy cho đến khi bạn xác nhận.',
      multiCta: 'Chọn đơn muốn hủy',
      multiAlt: `Bạn có ${activeCount} đơn đang mở. Vui lòng chọn đơn muốn hủy.`,
      pendingTitle: `Đang chờ quán xác nhận hủy`,
      pendingDesc: code
        ? `Yêu cầu hủy đơn #${code} đã được chuyển tới quán. Vui lòng chờ quán xác nhận.`
        : 'Yêu cầu hủy đơn của bạn đã được chuyển tới quán. Vui lòng chờ quán xác nhận.',
      pendingCta: 'Xem trạng thái đơn',
      pendingAlt: code ? `Yêu cầu hủy đơn #${code} đang chờ quán xác nhận.` : 'Yêu cầu hủy đơn đang chờ quán xác nhận.',
    };
  }
  if (locale === 'en') {
    return {
      header: 'Order Cancellation',
      singleTitle: 'Would you like to cancel this order?',
      singleDesc: 'Your order is not canceled yet. Please review the details and submit your request.',
      pickupLabel: 'Pickup',
      totalLabel: 'Total',
      singleCta: 'Review & request cancellation',
      singleAlt: `Confirm cancellation for order #${code}`,
      multiTitle: `You have ${activeCount} active orders`,
      multiDesc: 'Please choose which order to cancel. Nothing is canceled until you confirm.',
      multiCta: 'Choose order to cancel',
      multiAlt: `You have ${activeCount} active orders. Please select the order to cancel.`,
      pendingTitle: 'Cancellation pending confirmation',
      pendingDesc: code
        ? `Your cancellation request for order #${code} has been sent to the store.`
        : 'Your cancellation request has been sent to the store.',
      pendingCta: 'View order status',
      pendingAlt: code ? `Cancellation request for order #${code} is pending.` : 'Cancellation request is pending.',
    };
  }
  return {
    header: '取消訂單確認',
    singleTitle: '您是否要取消這筆訂單？',
    singleDesc: '訂單尚未取消，請點擊下方按鈕確認明細後送出申請。',
    pickupLabel: '取餐時間',
    totalLabel: '總金額',
    singleCta: '前往確認取消',
    singleAlt: `確認是否取消訂單 #${code}`,
    multiTitle: `您目前有 ${activeCount} 筆進行中訂單`,
    multiDesc: '請問您要取消哪一筆？訂單尚未取消，請前往我的訂單選擇並確認。',
    multiCta: '選擇要取消的訂單',
    multiAlt: `您目前有 ${activeCount} 筆進行中訂單，請選擇要取消的訂單。`,
    pendingTitle: '取消申請已轉交店家',
    pendingDesc: code
      ? `訂單 #${code} 的取消申請已轉交店家，請等候店家確認。`
      : '您的取消申請已轉交店家，請等候店家確認。',
    pendingCta: '查看訂單狀態',
    pendingAlt: code ? `訂單 #${code} 的取消申請已轉交店家，請等候確認。` : '取消申請已轉交店家，請等候確認。',
  };
}

/** Build a minimalist LINE Flex Message guiding the customer to confirm cancellation in My Orders. */
export function buildCancellationPromptFlexMessage(
  options: CancellationPromptFlexOptions
): CancellationPromptFlexPayload {
  const { tenantCtx, mode, order, activeCount = 0 } = options;
  const rawCode = order?.displayKey || order?.key || '';
  const code = rawCode ? OrderCode.format(rawCode) : '';
  const copy = getPromptCopy(tenantCtx?.locale, code, activeCount);

  if (mode === 'multiple') {
    return {
      altText: copy.multiAlt,
      contents: {
        type: 'bubble',
        size: 'kilo',
        body: {
          type: 'box',
          layout: 'vertical',
          paddingAll: '20px',
          spacing: 'md',
          contents: [
            { type: 'text', text: copy.header, size: 'xs', weight: 'bold', color: '#64748B' },
            { type: 'text', text: copy.multiTitle, size: 'lg', weight: 'bold', color: '#0F172A', wrap: true },
            { type: 'text', text: copy.multiDesc, size: 'sm', color: '#475569', wrap: true, lineSpacing: '5px' },
          ],
        },
        footer: {
          type: 'box',
          layout: 'vertical',
          paddingAll: '16px',
          contents: [
            {
              type: 'button',
              style: 'primary',
              color: '#111827',
              height: 'sm',
              action: {
                type: 'uri',
                label: copy.multiCta,
                uri: buildCustomerCancelUrl(tenantCtx),
              },
            },
          ],
        },
      },
    };
  }

  const targetId = order?.orderId || order?.key || null;

  if (mode === 'pending') {
    return {
      altText: copy.pendingAlt,
      contents: {
        type: 'bubble',
        size: 'kilo',
        body: {
          type: 'box',
          layout: 'vertical',
          paddingAll: '20px',
          spacing: 'md',
          contents: [
            {
              type: 'box',
              layout: 'horizontal',
              contents: [
                { type: 'text', text: copy.header, size: 'xs', weight: 'bold', color: '#64748B', flex: 0 },
                ...(code ? [{ type: 'text', text: `#${code}`, size: 'sm', weight: 'bold', color: '#0F172A', align: 'end', flex: 1 }] : []),
              ],
            },
            { type: 'text', text: copy.pendingTitle, size: 'lg', weight: 'bold', color: '#B45309', wrap: true },
            { type: 'text', text: copy.pendingDesc, size: 'sm', color: '#475569', wrap: true, lineSpacing: '5px' },
          ],
        },
        footer: {
          type: 'box',
          layout: 'vertical',
          paddingAll: '16px',
          contents: [
            {
              type: 'button',
              style: 'secondary',
              height: 'sm',
              action: {
                type: 'uri',
                label: copy.pendingCta,
                uri: buildCustomerCancelUrl(tenantCtx, targetId),
              },
            },
          ],
        },
      },
    };
  }

  const pickupText = String(order?.pickupTime || '').replace(/\s*\([^)]*\)/g, '').trim();
  const hasTotal = typeof order?.total === 'number' && Number.isFinite(order.total);
  const summaryRows: Array<Record<string, unknown>> = [];
  if (pickupText) {
    summaryRows.push({
      type: 'box',
      layout: 'horizontal',
      contents: [
        { type: 'text', text: copy.pickupLabel, size: 'xs', color: '#64748B', flex: 0 },
        { type: 'text', text: pickupText, size: 'sm', weight: 'bold', color: '#0F172A', align: 'end', flex: 1, wrap: true },
      ],
    });
  }
  if (hasTotal) {
    summaryRows.push({
      type: 'box',
      layout: 'horizontal',
      alignItems: 'center',
      contents: [
        { type: 'text', text: copy.totalLabel, size: 'xs', color: '#64748B', flex: 0 },
        { type: 'text', text: `$${order!.total}`, size: 'md', weight: 'bold', color: '#0F172A', align: 'end', flex: 1 },
      ],
    });
  }

  return {
    altText: copy.singleAlt,
    contents: {
      type: 'bubble',
      size: 'kilo',
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '20px',
        spacing: 'md',
        contents: [
          {
            type: 'box',
            layout: 'horizontal',
            contents: [
              { type: 'text', text: copy.header, size: 'xs', weight: 'bold', color: '#64748B', flex: 0 },
              ...(code ? [{ type: 'text', text: `#${code}`, size: 'sm', weight: 'bold', color: '#DC2626', align: 'end', flex: 1 }] : []),
            ],
          },
          { type: 'text', text: copy.singleTitle, size: 'lg', weight: 'bold', color: '#0F172A', wrap: true },
          { type: 'text', text: copy.singleDesc, size: 'sm', color: '#475569', wrap: true, lineSpacing: '5px' },
          ...(summaryRows.length
            ? [
                { type: 'separator', margin: 'sm', color: '#E2E8F0' },
                { type: 'box', layout: 'vertical', spacing: 'xs', contents: summaryRows },
              ]
            : []),
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '16px',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#DC2626',
            height: 'sm',
            action: {
              type: 'uri',
              label: copy.singleCta,
              uri: buildCustomerCancelUrl(tenantCtx, targetId),
            },
          },
        ],
      },
    },
  };
}
