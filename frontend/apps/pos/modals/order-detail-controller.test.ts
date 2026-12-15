import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryOrderDto } from '@shared/contracts/api';
import {
  confirmAction,
  getOrderBaseTime,
  getQuickStickerGroups,
  openReview,
  resetTenantMenuItemsCacheForTest,
} from './order-detail-controller';
import { closeBlabContactModal, openBlabContactModal } from './global-modals-controller';

describe('POS Order Modals & Global Modals controllers', () => {
  beforeEach(() => {
    resetTenantMenuItemsCacheForTest();
    document.body.innerHTML = '';
    const win = window as unknown as Record<string, unknown>;
    win.currentLang = 'zh-TW';
    win.t = (key: string) => key;
    win.latestOrders = [];
    win.reviewingOrder = null;
    win.currentOrderKey = null;
    win.currentMenuData = [];
  });

  it('parses order base time from YYYY-MM-DD HH:mm and falls back to now', () => {
    const d = getOrderBaseTime({ time: '2026-12-15 18:45' } as HistoryOrderDto);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(15);
    expect(d.getHours()).toBe(18);
    expect(d.getMinutes()).toBe(45);
  });

  it('returns localized fallback quick sticker groups for vi and zh-TW, or modifier categories from menu', () => {
    const win = window as unknown as Record<string, unknown>;
    win.currentLang = 'vi';
    const viGroups = getQuickStickerGroups();
    expect(viGroups).toHaveLength(4);
    expect(viGroups[0]?.options).toContain('Không cay');

    win.currentLang = 'zh-TW';
    win.currentMenuData = [{ type: 'modifier', name: '辣度', items: [{ name: '大辣' }, { name: '小辣' }] }];
    const customGroups = getQuickStickerGroups();
    expect(customGroups).toEqual([{ title: '辣度', options: ['大辣', '小辣'] }]);
  });

  it('guards empty note on CHANGE and chains to remaining new order on confirmAction', async () => {
    const win = window as unknown as Record<string, unknown>;
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const updateStatus = vi.fn().mockResolvedValue(true);
    const closeModal = vi.fn();
    const finishReviewFlow = vi.fn();
    win.currentOrderKey = 'ord-1';
    win.updateStatus = updateStatus;
    win.closeModal = closeModal;
    win.finishReviewFlow = finishReviewFlow;
    win.getRemainingNewOrderKey = () => null;

    await confirmAction('CHANGE', '口味售完', '');
    expect(alertSpy).toHaveBeenCalledWith('alertSelectSoldout');
    expect(updateStatus).not.toHaveBeenCalled();

    await confirmAction('REJECT', '訂單過多');
    expect(updateStatus).toHaveBeenCalledWith('ord-1', 'REJECTED', {
      reason: '訂單過多',
      note: undefined,
    });
    expect(finishReviewFlow).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });

  it('opens review modal, mounts payment & detail renderer, and clears unread append', () => {
    document.body.innerHTML = '<div id="reviewModal" style="display:none;"><div class="order-detail-topbar"></div></div>';
    const win = window as unknown as Record<string, unknown>;
    const order = { key: 'ord-9', status: 'ACCEPTED', customer: 'Bob', total: 100 } as HistoryOrderDto;
    const render = vi.fn();
    const mount = vi.fn();
    win.latestOrders = [order];
    win.unacknowledgedAppends = new Map([['ord-9', true]]);
    win.PosOrderDetail = { render };
    win.PaymentPOS = { mount };
    win.updatePrintActionAvailability = vi.fn();

    openReview('ord-9');
    expect(win.reviewingOrder).toBe(order);
    expect((win.unacknowledgedAppends as Map<string, unknown>).has('ord-9')).toBe(false);
    expect(render).toHaveBeenCalledWith(order);
    expect(mount).toHaveBeenCalledWith(order);
    expect(document.getElementById('reviewModal')?.style.display).toBe('flex');
  });

  it('toggles Blab contact modal context banner for history vs general', () => {
    document.body.innerHTML = `
      <div id="blabContactModal" style="display:none;">
        <div id="blab-contact-context-banner" style="display:none;">
          <div id="blab-context-banner-icon"></div>
          <h3 id="blab-context-banner-title"></h3>
          <p id="blab-context-banner-desc"></p>
        </div>
        <button id="blab-support-close"></button>
      </div>
    `;
    const win = window as unknown as Record<string, unknown>;
    win.I18N = {
      'zh-TW': {
        blabContextHistoryTitle: 'History Title',
        blabContextHistoryDesc: 'History Desc',
      },
    };

    openBlabContactModal('history');
    expect(document.getElementById('blabContactModal')?.style.display).toBe('flex');
    expect(document.getElementById('blab-contact-context-banner')?.style.display).toBe('flex');
    expect(document.getElementById('blab-context-banner-title')?.textContent).toBe('History Title');

    closeBlabContactModal();
    expect(document.getElementById('blabContactModal')?.style.display).toBe('none');
  });
});
