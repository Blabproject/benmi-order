import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureReturnContext,
  dismissNewAlert,
  finishReviewFlow,
  getAlertAppendState,
  getRemainingNewOrderKey,
  updateNewAlert,
} from './alerts-and-flow';
import {
  extractBundleFromItem,
  getOrderTableNumber,
  isOrderDineIn,
  isOrderMetadataText,
  reviewPortionNumber,
} from './order-helpers';
import { autoAcceptPendingOrders, updateStatus } from './status-controller';
import { posLiveStore, resetPosLiveStoreForTest } from './store';
import type { LiveOrderLike } from './types';

describe('POS Live Orders modules', () => {
  beforeEach(() => {
    resetPosLiveStoreForTest();
    document.body.innerHTML = '';
    const win = window as unknown as Record<string, unknown>;
    win.t = (key: string) => key;
    win.WORKER_BASE = 'https://worker.test';
    win.getTenantIdFromUrl = () => 'demo';
    win.latestOrders = [];
    win.pendingNewOrders = [];
    win.processingKeys = new Set<string>();
    win.localOverrides = {};
    win.unacknowledgedAppends = new Map();
    win.activeTab = 'live';
    win.newAlertSnoozeUntilMs = 0;
    win.snoozedNewOrderKeys = new Set<string>();
    win.renderAll = vi.fn();
    win.fetchOrders = vi.fn().mockResolvedValue(undefined);
    win.closeModal = vi.fn();
    win.switchTab = vi.fn();
    win.alert = vi.fn();
    win.showToast = vi.fn();
  });

  it('detects dine-in, extracts table numbers, filters metadata, and parses portion numbers', () => {
    expect(isOrderDineIn({ key: 'B1215-D001', status: 'NEW' } as LiveOrderLike)).toBe(true);
    expect(isOrderDineIn({ key: 'B1215-T001', status: 'NEW' } as LiveOrderLike)).toBe(false);
    expect(getOrderTableNumber({ key: 'k', content: '用餐桌號：A12' } as LiveOrderLike)).toBe('A12');
    expect(isOrderMetadataText('【訂單資訊】')).toBe(true);
    expect(isOrderMetadataText('招牌牛肉麵')).toBe(false);
    expect(reviewPortionNumber('第2份')).toBe(2);
    expect(reviewPortionNumber('第三份')).toBe(3);
    expect(reviewPortionNumber('Phần 4')).toBe(4);
  });

  it('extracts structured and text bundle components without misclassifying modifiers', () => {
    const structured = extractBundleFromItem({
      bundle_snapshot_json: JSON.stringify({
        portions: [{ portionIndex: 0, groups: [{ groupName: '配菜', items: [{ name: '薯條', quantity: 1 }] }] }],
      }),
    });
    expect(structured?.isStructured).toBe(true);
    expect(structured?.portions).toHaveLength(1);

    const modifierOnly = extractBundleFromItem({
      options: '第1份: 大辣\n辣度: 微辣',
    });
    expect(modifierOnly).toBeNull();
  });

  it('computes combined alert append state, snoozes, and restores return context', () => {
    const win = window as unknown as Record<string, unknown>;
    const show = vi.fn();
    const hide = vi.fn();
    win.PosOrderAlert = { show, hide };
    win.pendingNewOrders = [{ key: 'ord-1', status: 'NEW' }];
    (win.unacknowledgedAppends as Map<string, unknown>).set('ord-2', {
      tableNumber: '5',
      displayKey: 'B1215-D005',
    });

    const state = getAlertAppendState();
    expect(state.entries).toHaveLength(1);
    expect(getRemainingNewOrderKey('ord-1')).toBe('ord-2');

    updateNewAlert();
    expect(show).toHaveBeenCalledTimes(1);

    dismissNewAlert();
    expect(hide).toHaveBeenCalledTimes(1);

    win.activeTab = 'reports';
    captureReturnContext();
    expect(posLiveStore.getState().posReturnContext?.tab).toBe('reports');

    win.activeTab = 'live';
    finishReviewFlow();
    expect(win.switchTab).toHaveBeenCalledWith('reports');
    expect(posLiveStore.getState().posReturnContext).toBeNull();
  });

  it('auto-accepts eligible pending customer orders and triggers PrinterService.handleAcceptedOrder', async () => {
    const win = window as unknown as Record<string, unknown>;
    const order = {
      key: 'ord-auto-1',
      status: 'NEW',
      source: 'line',
      updatedAt: '2026-12-15 10:00:00',
    } as LiveOrderLike;
    win.latestOrders = [order];
    win.pendingNewOrders = [order];

    const handleAcceptedOrder = vi.fn().mockResolvedValue(undefined);
    win.PrinterService = {
      canAutoAcceptOrders: () => true,
      handleAcceptedOrder,
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, acceptedNow: true }),
    });
    win.fetch = fetchMock;
    vi.stubGlobal('fetch', fetchMock);

    await autoAcceptPendingOrders();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/orders/auto-accept');
    expect(handleAcceptedOrder).toHaveBeenCalledTimes(1);
    expect((win.localOverrides as Record<string, { status: string }>)['ord-auto-1']?.status).toBe(
      'ACCEPTED'
    );
  });

  it('prevents concurrent updateStatus for the same order key', async () => {
    const win = window as unknown as Record<string, unknown>;
    (win.processingKeys as Set<string>).add('busy-key');
    const result = await updateStatus('busy-key', 'DONE');
    expect(result).toBe(false);
  });
});
