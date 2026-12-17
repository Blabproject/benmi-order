import type { HistoryOrderDto } from '@shared/contracts/api';
import { printerService, type PrinterService } from '../printer';

export interface QuickStickerMenuItem {
  name: string;
  category: string;
}

export interface QuickStickerGroup {
  title: string;
  options: string[];
}

interface MenuCategoryLike {
  type?: string;
  name?: string;
  title?: string;
  items?: Array<string | { name?: string }>;
}

interface OrderModalsHost extends Window {
  WORKER_BASE?: string;
  currentLang?: string;
  latestOrders?: HistoryOrderDto[];
  reviewingOrder?: HistoryOrderDto | null;
  currentOrderKey?: string | null;
  currentMenuData?: MenuCategoryLike[];
  unacknowledgedAppends?: Map<string, unknown>;
  posHistoryController?: { findOrder?: (key: string) => HistoryOrderDto | null | undefined };
  TakeawayPOS?: { pending?: (key: string) => unknown };
  PosOrderDetail?: {
    render: (order: HistoryOrderDto, etaOrder?: HistoryOrderDto, refreshItems?: boolean) => void;
    clear?: () => void;
  };
  PosOrderDetailDialogs?: {
    openChange: (order: HistoryOrderDto, base: Date) => void;
    openReject: () => void;
    openSticker: () => void;
    refresh?: () => void;
  };
  PaymentPOS?: { mount: (order: HistoryOrderDto) => void };
  PrinterService?: PrinterService;
  __orderModalEscRegistered?: boolean;
  t?: (key: string, params?: Record<string, string | number>) => string;
  getTenantIdFromUrl?: () => string;
  isOrderDineIn?: (order: HistoryOrderDto) => boolean;
  updateStatus?: (
    key: string,
    status: string,
    extra?: Record<string, unknown>,
    btn?: HTMLElement | null
  ) => Promise<boolean>;
  closeModal?: () => void;
  dismissNewAlert?: () => void;
  updateNewAlert?: () => void;
  captureReturnContext?: () => void;
  dismissReviewModal?: () => void;
  closeBundleGuideModal?: () => void;
  closeBundleEditorModal?: () => void;
  updatePrintActionAvailability?: () => void;
  ensureTenantCustomizations?: () => Promise<unknown[]>;
  getRemainingNewOrderKey?: (handledKey: string) => string | null;
  finishReviewFlow?: () => void;
}

function getHost(): OrderModalsHost {
  return window as unknown as OrderModalsHost;
}

function tr(key: string, params?: Record<string, string | number>): string {
  const fn = getHost().t;
  return typeof fn === 'function' ? fn(key, params) : key;
}

function getPrinter(): PrinterService {
  return getHost().PrinterService || printerService;
}

// Reset after display: hidden elements have no scrollable layout to reset.
export function showModalFromTop(modal: HTMLElement | null): void {
  if (!modal) return;
  modal.style.display = 'flex';
  modal.scrollTop = 0;
  modal.scrollLeft = 0;
  modal.querySelectorAll<HTMLElement>('.modal-body, .modal-content').forEach((region) => {
    region.scrollTop = 0;
    region.scrollLeft = 0;
  });
}

export function registerOrderModalEscHandler(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const host = getHost();
  if (host.__orderModalEscRegistered) return;
  host.__orderModalEscRegistered = true;

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (document.getElementById('cancellationModal')?.style.display === 'flex') return;
      if (document.querySelector('dialog[open]')) return;
      const alertEl = document.getElementById('new-alert');
      if (alertEl && alertEl.style.display === 'flex') {
        host.dismissNewAlert?.();
        return;
      }
      if (document.getElementById('quickStickerModal')?.style.display === 'flex') {
        closeQuickStickerModal();
        return;
      }
      if (['changeModal', 'rejectModal'].some((id) => document.getElementById(id)?.style.display === 'flex')) {
        host.closeModal?.();
        return;
      }
      const revModal = document.getElementById('reviewModal');
      if (revModal?.style.display === 'flex') {
        if (typeof host.dismissReviewModal === 'function') {
          host.dismissReviewModal();
        } else {
          host.closeModal?.();
        }
        return;
      }
      const bundleGuideModal = document.getElementById('bundleGuideModal');
      if (bundleGuideModal && bundleGuideModal.style.display !== 'none') {
        if (typeof host.closeBundleGuideModal === 'function') {
          host.closeBundleGuideModal();
          return;
        }
      }
      const bundleModal = document.getElementById('modal-bundle-editor');
      if (bundleModal && bundleModal.style.display !== 'none') {
        if (typeof host.closeBundleEditorModal === 'function') {
          host.closeBundleEditorModal();
          return;
        }
      }
    }
  });
}

export function initOrderDetailHeaderScroll(): void {
  if (typeof document === 'undefined') return;
  const reviewModal = document.getElementById('reviewModal');
  if (reviewModal && !reviewModal.dataset.headerScrollInit) {
    const detailTopbar = reviewModal.querySelector('.order-detail-topbar');
    if (detailTopbar) {
      reviewModal.dataset.headerScrollInit = 'true';
      detailTopbar.classList.remove('topbar-hidden');
      reviewModal.addEventListener(
        'scroll',
        () => {
          detailTopbar.classList.toggle('is-scrolled', reviewModal.scrollTop > 20);
        },
        { passive: true }
      );
    }
  }

  const bundleModal = document.getElementById('modal-bundle-editor');
  if (bundleModal && !bundleModal.dataset.headerScrollInit) {
    const bundleTopbar = bundleModal.querySelector('.bundle-modal-topbar');
    if (bundleTopbar) {
      bundleModal.dataset.headerScrollInit = 'true';
      bundleModal.addEventListener(
        'scroll',
        () => {
          bundleTopbar.classList.toggle('is-scrolled', bundleModal.scrollTop > 20);
        },
        { passive: true }
      );
    }
  }
}

export function openReview(orderKey: string): void {
  const host = getHost();
  const order =
    (host.latestOrders || []).find((o) => o && o.key === orderKey) ||
    host.posHistoryController?.findOrder?.(orderKey) ||
    null;
  if (!order) return;
  host.reviewingOrder = order;
  host.unacknowledgedAppends?.delete(orderKey);

  const hasPendingTakeawayAddOn = Boolean(host.TakeawayPOS?.pending?.(orderKey));
  if (order.status === 'NEW') {
    host.captureReturnContext?.();
    host.dismissNewAlert?.();
  } else if (hasPendingTakeawayAddOn && typeof host.dismissNewAlert === 'function') {
    host.dismissNewAlert();
  } else if (typeof host.updateNewAlert === 'function') {
    host.updateNewAlert();
  }

  host.PosOrderDetail?.render(order);
  try {
    host.PaymentPOS?.mount(order);
  } catch (error) {
    console.error('[OrderDetail] Payment mount failed:', error);
  }
  try {
    host.updatePrintActionAvailability?.();
  } catch (error) {
    console.error('[OrderDetail] Print availability update failed:', error);
  }

  const modal = document.getElementById('reviewModal');
  if (modal) {
    modal.querySelector('.order-detail-topbar')?.classList.remove('topbar-hidden', 'is-scrolled');
    initOrderDetailHeaderScroll();
    showModalFromTop(modal);
    modal.focus?.({ preventScroll: true });
  }

  if (typeof host.ensureTenantCustomizations === 'function') {
    void host.ensureTenantCustomizations().then((custs) => {
      if (Array.isArray(custs) && custs.length > 0 && host.reviewingOrder?.key === order.key) {
        refreshOrderDetail();
      }
    });
  }
}

export function refreshOrderDetail(refreshItems = true): void {
  const host = getHost();
  const modal = document.getElementById('reviewModal');
  if (!host.reviewingOrder || modal?.style.display !== 'flex') return;
  const current = host.reviewingOrder;
  const etaOrder = (host.latestOrders || []).find((order) => order?.key === current.key) || current;
  const etaManaged = Boolean((etaOrder as { takeawayAddOnManaged?: boolean }).takeawayAddOnManaged);
  const etaRevision = (etaOrder as { revision?: number }).revision;
  const curRevision = (current as { revision?: number }).revision;
  const etaDetailRev = (etaOrder as { detailRevision?: number }).detailRevision;
  const curDetailRev = (current as { detailRevision?: number }).detailRevision;

  if (etaManaged && (etaRevision !== curRevision || etaOrder.status !== current.status)) {
    refreshItems = refreshItems || etaDetailRev !== curDetailRev;
    host.reviewingOrder = etaOrder;
  }
  host.PosOrderDetail?.render(host.reviewingOrder, etaOrder, refreshItems);
}

export function completeOrderFromReview(btn?: HTMLElement | null): Promise<void> | undefined {
  const host = getHost();
  if (!host.reviewingOrder || typeof host.updateStatus !== 'function') return undefined;
  const targetStatus = host.isOrderDineIn?.(host.reviewingOrder) ? 'PAID' : 'PICKED_UP';
  return host.updateStatus(host.reviewingOrder.key, targetStatus, {}, btn).then((saved) => {
    if (saved) host.closeModal?.();
  });
}

export function cancelOrderFromReview(): Promise<void> | undefined {
  const host = getHost();
  if (!host.reviewingOrder?.key || !window.confirm(tr('confirmCancelOrder'))) return undefined;
  if (typeof host.updateStatus !== 'function') return undefined;
  return host
    .updateStatus(host.reviewingOrder.key, 'REJECTED', { reason: '取消並不回復客戶' })
    .then((saved) => {
      if (saved) host.closeModal?.();
    });
}

export function getOrderBaseTime(orderOverride?: HistoryOrderDto | null): Date {
  const now = new Date();
  const order = orderOverride !== undefined ? orderOverride : getHost().reviewingOrder;
  if (order?.time) {
    const timeStr = String(order.time);
    const dateMatch = timeStr.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    const timeMatch = timeStr.match(/(\d{1,2}):(\d{2})/);
    if (timeMatch && timeMatch[1] && timeMatch[2]) {
      const h = parseInt(timeMatch[1], 10);
      const m = parseInt(timeMatch[2], 10);
      const orderDate = new Date();
      if (dateMatch && dateMatch[1] && dateMatch[2] && dateMatch[3]) {
        orderDate.setFullYear(
          parseInt(dateMatch[1], 10),
          parseInt(dateMatch[2], 10) - 1,
          parseInt(dateMatch[3], 10)
        );
      }
      orderDate.setHours(h, m, 0, 0);
      return orderDate;
    }
  }
  return now;
}

let tenantMenuItemsCache: QuickStickerMenuItem[] | null = null;

export function resetTenantMenuItemsCacheForTest(): void {
  tenantMenuItemsCache = null;
}

export async function fetchTenantMenuItems(): Promise<QuickStickerMenuItem[]> {
  if (tenantMenuItemsCache && tenantMenuItemsCache.length > 0) {
    return tenantMenuItemsCache;
  }
  const host = getHost();
  const tenantId = typeof host.getTenantIdFromUrl === 'function' ? host.getTenantIdFromUrl() : '';
  if (!tenantId) return [];
  try {
    const workerBase = host.WORKER_BASE || '';
    const res = await fetch(`${workerBase}/api/tenant/bootstrap?tenant_id=${tenantId}&_t=${Date.now()}`);
    if (res.ok) {
      const data = (await res.json()) as {
        catalog?: MenuCategoryLike[];
        categories?: MenuCategoryLike[];
        items?: Array<{ name?: string }>;
      };
      const itemsMap = new Map<string, QuickStickerMenuItem>();

      const catalogList = Array.isArray(data.catalog)
        ? data.catalog
        : Array.isArray(data.categories)
          ? data.categories
          : [];
      catalogList.forEach((cat) => {
        if (Array.isArray(cat.items)) {
          cat.items.forEach((item) => {
            const name = typeof item === 'string' ? item : item?.name;
            if (name && !itemsMap.has(name)) {
              itemsMap.set(name, {
                name,
                category: cat.name || cat.title || '',
              });
            }
          });
        }
      });

      if (Array.isArray(data.items)) {
        data.items.forEach((item) => {
          if (item && item.name && !itemsMap.has(item.name)) {
            itemsMap.set(item.name, {
              name: item.name,
              category: '',
            });
          }
        });
      }

      if (itemsMap.size > 0) {
        tenantMenuItemsCache = Array.from(itemsMap.values());
        return tenantMenuItemsCache;
      }
    }
  } catch (e) {
    console.warn('[SoldOutGrid] fetchTenantMenuItems error:', e);
  }

  return [];
}

export function reviewOpenChange(): void {
  const host = getHost();
  if (!host.reviewingOrder?.key) return;
  const order = host.reviewingOrder;
  const base = getOrderBaseTime(order);
  host.closeModal?.();
  host.reviewingOrder = order;
  host.currentOrderKey = order.key;
  host.PosOrderDetailDialogs?.openChange(order, base);
  showModalFromTop(document.getElementById('changeModal'));
}

export function reviewOpenReject(): void {
  const host = getHost();
  if (!host.reviewingOrder?.key) return;
  const order = host.reviewingOrder;
  host.closeModal?.();
  host.reviewingOrder = order;
  host.currentOrderKey = order.key;
  host.PosOrderDetailDialogs?.openReject();
  showModalFromTop(document.getElementById('rejectModal'));
}

export async function confirmAction(
  type: 'CHANGE' | 'REJECT',
  reason: string,
  note?: string
): Promise<void> {
  const host = getHost();
  const key = host.currentOrderKey;
  if (!key) return;
  const status = type === 'CHANGE' ? 'CHANGED' : 'REJECTED';
  if (type === 'CHANGE' && !note) {
    window.alert(tr(reason === '口味售完' ? 'alertSelectSoldout' : 'alertInputTime'));
    return;
  }
  if (typeof host.updateStatus !== 'function') return;
  if (!(await host.updateStatus(key, status, { reason, note }))) return;

  const nextKey =
    typeof host.getRemainingNewOrderKey === 'function' ? host.getRemainingNewOrderKey(key) : null;
  if (nextKey) {
    host.closeModal?.();
    openReview(nextKey);
  } else if (typeof host.finishReviewFlow === 'function') {
    host.finishReviewFlow();
  } else {
    host.closeModal?.();
  }
}

// ==========================================
// Quick Sticker / Emergency Note Sticker Modal
// ==========================================
let quickStickerOrderKey: string | null = null;

export function getQuickStickerOrderKey(): string | null {
  return quickStickerOrderKey;
}

export function setQuickStickerOrderKey(key: string | null): void {
  quickStickerOrderKey = key;
}

export function openQuickStickerModal(orderKey?: string | null): void {
  const host = getHost();
  quickStickerOrderKey = orderKey || (host.reviewingOrder ? host.reviewingOrder.key : null);
  host.PosOrderDetailDialogs?.openSticker();
  showModalFromTop(document.getElementById('quickStickerModal'));
  (document.getElementById('quick-sticker-custom-input') as HTMLInputElement | null)?.focus();
}

export function closeQuickStickerModal(): void {
  const modal = document.getElementById('quickStickerModal');
  if (modal) modal.style.display = 'none';
  quickStickerOrderKey = null;
}

export function getQuickStickerGroups(): QuickStickerGroup[] {
  const host = getHost();
  const currentLanguage = host.currentLang || 'zh-TW';
  const isVi = currentLanguage === 'vi';
  const groups: QuickStickerGroup[] = [];

  if (Array.isArray(host.currentMenuData) && host.currentMenuData.length > 0) {
    const modCats = host.currentMenuData.filter(
      (c) =>
        c &&
        (c.type === 'modifier' ||
          (c.name &&
            (c.name.includes('辣') ||
              c.name.includes('客製') ||
              c.name.includes('加料') ||
              c.name.includes('甜度') ||
              c.name.includes('冰量') ||
              c.name.toLowerCase().includes('topping') ||
              c.name.toLowerCase().includes('cay') ||
              c.name.toLowerCase().includes('đường'))))
    );
    modCats.forEach((cat) => {
      if (Array.isArray(cat.items) && cat.items.length > 0) {
        groups.push({
          title: cat.name || (isVi ? 'Tùy chọn món' : '客製選項'),
          options: cat.items
            .map((it) => (typeof it === 'string' ? it : it?.name || ''))
            .filter(Boolean),
        });
      }
    });
  }

  if (groups.length === 0) {
    if (isVi) {
      groups.push({
        title: (typeof host.t === 'function' && host.t('quickStickerGroupSpice')) || 'Gia vị cay',
        options: ['Không cay', 'Cay nhẹ', 'Cay vừa', 'Cay nhiều', 'Ớt hiểm tươi'],
      });
      groups.push({
        title: (typeof host.t === 'function' && host.t('quickStickerGroupVeggie')) || 'Rau gia vị',
        options: [
          'Không ngò / rau mùi',
          'Không hành tây',
          'Không đồ chua',
          'Không hành lá',
          'Thêm ngò',
          'Thêm hành',
        ],
      });
      groups.push({
        title: (typeof host.t === 'function' && host.t('quickStickerGroupIceSugar')) || 'Đá & Đường',
        options: ['Không đá', 'Ít đá', 'Đá vừa', 'Uống nóng', 'Không đường', 'Ít đường', '50% đường'],
      });
      groups.push({
        title: (typeof host.t === 'function' && host.t('quickStickerGroupKitchen')) || 'Ghi chú bếp',
        options: [
          'Để riêng từng món',
          'Kèm muỗng nĩa',
          'Nước sốt để riêng',
          'Làm gấp đơn này',
          'In lại tem',
        ],
      });
    } else {
      groups.push({
        title: (typeof host.t === 'function' && host.t('quickStickerGroupSpice')) || '辣度選項',
        options: ['不辣', '微辣', '小辣', '中辣', '大辣', '生辣椒'],
      });
      groups.push({
        title: (typeof host.t === 'function' && host.t('quickStickerGroupVeggie')) || '蔥花與香菜',
        options: ['不要香菜', '不要洋蔥', '不要酸菜', '不要蔥花', '加量香菜', '加量洋蔥'],
      });
      groups.push({
        title: (typeof host.t === 'function' && host.t('quickStickerGroupIceSugar')) || '甜度與冰量',
        options: ['去冰', '微冰', '少冰', '熱飲', '無糖', '微糖', '半糖'],
      });
      groups.push({
        title: (typeof host.t === 'function' && host.t('quickStickerGroupKitchen')) || '出餐與分裝',
        options: ['外帶分裝', '餐具另外放', '醬汁另外裝', '先做此單', '補印單品'],
      });
    }
  }

  return groups;
}

export async function printQuickModifierOption(text: string): Promise<void> {
  if (!text) return;
  const host = getHost();
  const order =
    (Array.isArray(host.latestOrders)
      ? host.latestOrders.find((o) => o && o.key === quickStickerOrderKey)
      : null) ||
    host.reviewingOrder ||
    null;
  const printer = getPrinter();
  if (printer && typeof printer.printQuickModifierSticker === 'function') {
    await printer.printQuickModifierSticker(text, order as Partial<import('../printer').PrinterOrderContext> | null);
  }
}
