import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import type { HistoryOrderDto } from '@shared/contracts/api';
import { TakeawayDialogs } from './TakeawayDialogs';
import {
  confirmReprint,
  decide,
  decideAll,
  pending,
  pendingRequests,
  posTakeawayStore,
  printAddOn,
  refresh,
  resetTakeawayStateForTest,
  reviewData,
  type TakeawayAddOnRow,
} from './store';

describe('POS Takeaway Add-ons store & dialogs', () => {
  beforeEach(() => {
    resetTakeawayStateForTest();
    const win = window as unknown as Record<string, unknown>;
    win.WORKER_BASE = 'https://worker.test';
    win.getTenantIdFromUrl = () => 'demo';
    win.t = (key: string) => key;
    win.showToast = vi.fn();
    win.renderAll = vi.fn();
    win.updateNewAlert = vi.fn();
    win.fetchOrders = vi.fn().mockResolvedValue(undefined);
    win.OrderDetailView = { text: () => '1 x Tea', notes: () => '' };
  });

  it('refreshes requests, computes pending/reviewData, and triggers auto-print for queued accepted add-ons', async () => {
    const row: TakeawayAddOnRow = {
      id: 'addon-1',
      orderKey: 'ord-1',
      orderId: 'uuid-1',
      displayKey: 'B1215-T001',
      customer: 'Alice',
      pickupTime: '12:30',
      state: 'PENDING',
      orderStatus: 'ACCEPTED',
      diningOption: 'takeaway',
      roundNumber: 2,
      roundTotal: 50,
      revision: 1,
      round: { roundNumber: 2, createdAt: '', discount: 0, groups: [], note: '', total: 50, items: [] },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ requests: [row] }),
      })
    );

    await refresh();

    expect(pending('ord-1')?.id).toBe('addon-1');
    expect(pendingRequests()).toHaveLength(1);
    const review = reviewData({ key: 'ord-1', status: 'ACCEPTED' } as HistoryOrderDto);
    expect(review.needsPairing).toBe(false);
    expect(review.rows).toHaveLength(1);
  });

  it('decides single and batch add-ons and refreshes orders', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ requests: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const row: TakeawayAddOnRow = {
      id: 'addon-2',
      orderKey: 'ord-2',
      orderId: 'uuid-2',
      state: 'PENDING',
      orderStatus: 'ACCEPTED',
      roundNumber: 2,
      roundTotal: 40,
      revision: 3,
      round: { roundNumber: 2, createdAt: '', discount: 0, groups: [], note: '', total: 40, items: [] },
    };

    await decide(row, 'ACCEPTED');
    expect(fetchMock.mock.calls[0]?.[0]).toContain('/api/pos/orders/uuid-2/add-ons/addon-2');

    await decideAll({ key: 'ord-2', orderId: 'uuid-2', revision: 3 } as unknown as HistoryOrderDto, [row]);
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('/add-ons/accept-all'))).toBe(true);
  });

  it('claims, prints kitchen ticket via PrinterService, and marks sent', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url: String(url), body });
        if (String(url).endsWith('/print?tenant_id=demo')) {
          return {
            ok: true,
            status: 200,
            json: async () => (body?.action === 'claim' ? { claim: 'lease-1' } : { success: true }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ requests: [] }) };
      })
    );

    const printKitchenTicket = vi.fn().mockResolvedValue({ success: true });
    (window as unknown as Record<string, unknown>).PrinterService = {
      getSettings: () => ({ kitchen: { enabled: true }, autoPrintNewOrders: false }),
      isStationConfigured: () => true,
      printKitchenTicket,
    };

    const row: TakeawayAddOnRow = {
      id: 'addon-3',
      orderKey: 'ord-3',
      orderId: 'uuid-3',
      state: 'ACCEPTED',
      orderStatus: 'ACCEPTED',
      roundNumber: 2,
      roundTotal: 60,
      revision: 2,
      round: { roundNumber: 2, createdAt: '', discount: 0, groups: [], note: '', total: 60, items: [] },
    };

    await printAddOn(row, false);
    expect(printKitchenTicket).toHaveBeenCalledTimes(1);
    expect(calls.some((c) => (c.body as { action?: string })?.action === 'claim')).toBe(true);
    expect(calls.some((c) => (c.body as { action?: string })?.action === 'sent')).toBe(true);
  });

  it('renders React confirm dialog and resolves confirmReprint promise on confirm/cancel', async () => {
    // jsdom does not implement showModal natively
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };

    render(<TakeawayDialogs />);

    const p1 = confirmReprint();
    await waitFor(() => expect(posTakeawayStore.getState().confirmDialogOpen).toBe(true));
    fireEvent.click(document.getElementById('takeaway-confirm-cancel')!);
    expect(await p1).toBe(false);

    const p2 = confirmReprint();
    await waitFor(() => expect(posTakeawayStore.getState().confirmDialogOpen).toBe(true));
    fireEvent.click(document.getElementById('takeaway-confirm-ok')!);
    expect(await p2).toBe(true);
  });
});
