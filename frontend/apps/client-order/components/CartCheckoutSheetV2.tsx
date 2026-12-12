import type { CheckoutSnapshot } from '../core/checkout-state-machine';
import type { PricingBridge } from '../core/pricing-bridge';
import type { CanonicalCatalog, CartState, CheckoutFormInput, DiningOption } from '../core/types';
import type { ClientLocale } from './CustomizationModalV2';

export interface CartCheckoutSheetV2Props {
  open: boolean;
  locale: ClientLocale;
  storeStatus: string;
  allowDineIn: boolean;
  allowDelivery: boolean;
  dineInTables: string[];
  catalog: CanonicalCatalog;
  cart: CartState;
  form: CheckoutFormInput;
  pricingBridge: PricingBridge;
  checkoutSnapshot: CheckoutSnapshot;
  onChangeForm: (patch: Partial<CheckoutFormInput>) => void;
  onSubmitOrder: () => void;
  onConfirmPriceUpdate: () => void;
  onClose: () => void;
}

const SHEET_TEXT: Record<ClientLocale, Record<string, string>> = {
  'zh-TW': {
    title: '確認訂單',
    takeaway: '外帶',
    dine_in: '內用',
    delivery: '外送',
    tablePlaceholder: '選擇桌號',
    recipient: '收件人姓名',
    phone: '聯絡電話',
    address: '外送地址',
    pickupTime: '取餐時間',
    note: '訂單備註',
    total: '應付金額',
    discount: '優惠折抵',
    submit: '送出訂單',
    submitting: '送出中...',
    storeClosed: '店家目前暫停接單中',
    priceChangedTitle: '商品價格已更新',
    priceChangedDesc: '最新確認金額為',
    confirmNewPrice: '以新金額重新送出',
    emptyCart: '購物車目前是空的',
  },
  vi: {
    title: 'Xác nhận đơn hàng',
    takeaway: 'Mang đi',
    dine_in: 'Tại bàn',
    delivery: 'Giao hàng',
    tablePlaceholder: 'Chọn số bàn',
    recipient: 'Tên người nhận',
    phone: 'Số điện thoại',
    address: 'Địa chỉ giao hàng',
    pickupTime: 'Giờ nhận món',
    note: 'Ghi chú đơn hàng',
    total: 'Tổng thanh toán',
    discount: 'Giảm giá',
    submit: 'Đặt đơn',
    submitting: 'Đang gửi đơn...',
    storeClosed: 'Quán hiện đang tạm ngưng nhận đơn',
    priceChangedTitle: 'Giá món vừa được cập nhật',
    priceChangedDesc: 'Tổng tiền mới từ hệ thống là',
    confirmNewPrice: 'Xác nhận và gửi lại',
    emptyCart: 'Giỏ hàng đang trống',
  },
  en: {
    title: 'Order Summary',
    takeaway: 'Takeaway',
    dine_in: 'Dine-in',
    delivery: 'Delivery',
    tablePlaceholder: 'Select table',
    recipient: 'Recipient name',
    phone: 'Phone number',
    address: 'Delivery address',
    pickupTime: 'Pickup time',
    note: 'Order note',
    total: 'Total',
    discount: 'Discount',
    submit: 'Place Order',
    submitting: 'Submitting...',
    storeClosed: 'Store is currently not accepting orders',
    priceChangedTitle: 'Order price updated',
    priceChangedDesc: 'Updated server total is',
    confirmNewPrice: 'Confirm & Retry',
    emptyCart: 'Your cart is empty',
  },
};

function label(locale: ClientLocale, key: string): string {
  return SHEET_TEXT[locale]?.[key] ?? SHEET_TEXT['zh-TW']?.[key] ?? key;
}

export function CartCheckoutSheetV2({
  open,
  locale,
  storeStatus,
  allowDineIn,
  allowDelivery,
  dineInTables,
  catalog,
  cart,
  form,
  pricingBridge,
  checkoutSnapshot,
  onChangeForm,
  onSubmitOrder,
  onConfirmPriceUpdate,
  onClose,
}: CartCheckoutSheetV2Props) {
  if (!open) return null;

  const quote = pricingBridge.calculateCart(cart);
  const total = quote.ok ? quote.total : 0;
  const discount = quote.ok ? quote.discount : 0;
  const isClosed = storeStatus === 'paused' || storeStatus === 'closed';
  const isLocked =
    checkoutSnapshot.phase === 'VALIDATING' ||
    checkoutSnapshot.phase === 'SUBMITTING' ||
    checkoutSnapshot.phase === 'PAYMENT_REDIRECTING' ||
    checkoutSnapshot.phase === 'RECONCILING';

  const diningOptions: DiningOption[] = ['takeaway'];
  if (allowDineIn) diningOptions.push('dine_in');
  if (allowDelivery) diningOptions.push('delivery');

  return (
    <div id="bundle-builder-modal" role="dialog" aria-modal="true" style={{ display: 'flex' }}>
      <div className="bundle-modal-sheet">
        <div className="bundle-drag-handle-bar" />
        <div className="bundle-sheet-header">
          <div className="bundle-header-title">{label(locale, 'title')}</div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6 }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
          <div className="modifier-pills-row" style={{ marginBottom: 14 }}>
            {diningOptions.map((opt) => (
              <button
                key={opt}
                type="button"
                className={`modifier-pill${form.diningOption === opt ? ' active' : ''}`}
                onClick={() => onChangeForm({ diningOption: opt })}
              >
                {label(locale, opt)}
              </button>
            ))}
          </div>

          {form.diningOption === 'dine_in' && dineInTables.length > 0 && (
            <div className="modifier-section">
              <select
                value={form.tableNumber ?? ''}
                onChange={(e) => onChangeForm({ tableNumber: e.target.value || null })}
                style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1.5px solid #e5e7eb' }}
              >
                <option value="">{label(locale, 'tablePlaceholder')}</option>
                {dineInTables.map((tbl) => (
                  <option key={tbl} value={tbl}>
                    {tbl}
                  </option>
                ))}
              </select>
            </div>
          )}

          {form.diningOption === 'delivery' && (
            <div className="modifier-section" style={{ display: 'grid', gap: 8 }}>
              <input
                type="text"
                placeholder={label(locale, 'recipient')}
                value={form.deliveryDetails?.recipient ?? ''}
                onChange={(e) =>
                  onChangeForm({
                    deliveryDetails: {
                      recipient: e.target.value,
                      phone: form.deliveryDetails?.phone ?? '',
                      address: form.deliveryDetails?.address ?? '',
                      taxId: form.deliveryDetails?.taxId,
                    },
                  })
                }
                style={{ padding: '10px 12px', borderRadius: 10, border: '1.5px solid #e5e7eb' }}
              />
              <input
                type="tel"
                placeholder={label(locale, 'phone')}
                value={form.deliveryDetails?.phone ?? ''}
                onChange={(e) =>
                  onChangeForm({
                    deliveryDetails: {
                      recipient: form.deliveryDetails?.recipient ?? '',
                      phone: e.target.value,
                      address: form.deliveryDetails?.address ?? '',
                      taxId: form.deliveryDetails?.taxId,
                    },
                  })
                }
                style={{ padding: '10px 12px', borderRadius: 10, border: '1.5px solid #e5e7eb' }}
              />
              <input
                type="text"
                placeholder={label(locale, 'address')}
                value={form.deliveryDetails?.address ?? ''}
                onChange={(e) =>
                  onChangeForm({
                    deliveryDetails: {
                      recipient: form.deliveryDetails?.recipient ?? '',
                      phone: form.deliveryDetails?.phone ?? '',
                      address: e.target.value,
                      taxId: form.deliveryDetails?.taxId,
                    },
                  })
                }
                style={{ padding: '10px 12px', borderRadius: 10, border: '1.5px solid #e5e7eb' }}
              />
            </div>
          )}

          <div className="modifier-section">
            {cart.lines.length === 0 ? (
              <div style={{ color: '#64748b', fontSize: 14 }}>{label(locale, 'emptyCart')}</div>
            ) : (
              cart.lines.map((line) => {
                const item = catalog.items.find((i) => i.id === line.itemId);
                const lineTotal = quote.ok ? quote.lineTotals[line.lineId] : undefined;
                return (
                  <div
                    key={line.lineId}
                    style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>
                        {item?.name ?? line.itemId} ×{line.quantity}
                      </div>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      {typeof lineTotal === 'number' ? `$${lineTotal}` : ''}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="modifier-section" style={{ borderBottom: 'none' }}>
            <input
              type="text"
              value={form.note ?? ''}
              onChange={(e) => onChangeForm({ note: e.target.value })}
              placeholder={label(locale, 'note')}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1.5px solid #e5e7eb', boxSizing: 'border-box' }}
            />
          </div>

          {checkoutSnapshot.phase === 'RECOVERABLE_ERROR' && checkoutSnapshot.errorCode === 'PRICE_MISMATCH' && (
            <div
              role="alert"
              style={{
                background: '#fef3c7',
                border: '1px solid #f59e0b',
                borderRadius: 12,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <div style={{ fontWeight: 800, color: '#92400e', fontSize: 14 }}>{label(locale, 'priceChangedTitle')}</div>
              <div style={{ fontSize: 13, color: '#78350f', marginTop: 4 }}>
                {label(locale, 'priceChangedDesc')} <strong>${checkoutSnapshot.serverTotal ?? total}</strong>
              </div>
              <button
                type="button"
                onClick={onConfirmPriceUpdate}
                style={{
                  marginTop: 8,
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#d97706',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {label(locale, 'confirmNewPrice')}
              </button>
            </div>
          )}

          {checkoutSnapshot.errorMessage && checkoutSnapshot.errorCode !== 'PRICE_MISMATCH' && (
            <div role="alert" style={{ color: '#dc2626', fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
              {checkoutSnapshot.errorMessage}
            </div>
          )}

          {isClosed && (
            <div role="alert" style={{ color: '#dc2626', fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
              {label(locale, 'storeClosed')}
            </div>
          )}
        </div>

        <div style={{ padding: '14px 20px', borderTop: '1px solid #f1f5f9' }}>
          {discount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#15803d', marginBottom: 4 }}>
              <span>{label(locale, 'discount')}</span>
              <span>-${discount}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 17, fontWeight: 900, marginBottom: 12 }}>
            <span>{label(locale, 'total')}</span>
            <span>${total}</span>
          </div>
          <button
            type="button"
            disabled={isClosed || isLocked || cart.lines.length === 0 || !quote.ok}
            onClick={onSubmitOrder}
            style={{
              width: '100%',
              padding: '13px 16px',
              borderRadius: 12,
              border: 'none',
              background: isClosed || isLocked ? '#94a3b8' : 'var(--primary, #00b900)',
              color: '#fff',
              fontSize: 15,
              fontWeight: 800,
              cursor: isClosed || isLocked ? 'not-allowed' : 'pointer',
            }}
          >
            {isLocked ? label(locale, 'submitting') : label(locale, 'submit')}
          </button>
        </div>
      </div>
    </div>
  );
}
