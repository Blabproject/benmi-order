import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CancellationRequestDto, HistoryOrderDto } from '@shared/contracts/api';
import { LiveQueueBody, installPosLiveOrdersApi } from '../LiveOrderQueues';
import { PosOrderDetailSlot, installPosOrderDetailApi } from '../OrderDetail';
import { updateStatus } from '../live/status-controller';
import { registerOrderModalEscHandler } from '../modals/order-detail-controller';
import { usePosSessionStore } from '../stores/pos-session-store';
import { CancellationBanner } from './CancellationBanner';
import { CancellationModal } from './CancellationModal';
import {
  fetchCancellationRequests,
  getPendingCancellation,
  openCancellationRequests,
  resetCancellationState,
} from './cancellations-store';

function makeRequest(overrides: Partial<CancellationRequestDto> = {}): CancellationRequestDto {
  return {
    id: 'req-1111-2222-3333-444444444444',
    tenant_id: 'shop-a',
    order_key: 'order-1',
    user_id: 'U1234',
    source: 'clef-flash',
    probability: 0.85,
    clarity: 'review',
    selected_latest: 1,
    status: 'PENDING',
    version: 1,
    created_at: 1765000000000,
    updated_at: 1765000000000,
    latest_event_at: 1765000000000,
    resolved_at: null,
    resolution_reason: '',
    customer_withdrew: 0,
    display_key: '1218-T001',
    customer_name: 'Alice',
    pickup_time: '18:30',
    order_status: 'NEW',
    total_amount: 180,
    order_content: '1x 招牌烤肉麵包',
    notification_status: null,
    messages: [
      {
        message_id: 'm1',
        message_text: 'Mình không qua lấy nữa được rồi',
        event_at: 1765000000000,
        unsent: 0,
      },
    ],
    ...overrides,
  };
}

describe('POS Cancellations UI & Store', () => {
  beforeEach(() => {
    resetCancellationState();
    usePosSessionStore.getState().setLocale('vi');
    window.history.replaceState(null, '', '/orders.html?tenant_id=shop-a&env=staging');
    const win = window as unknown as Record<string, unknown>;
    win.WORKER_BASE = 'https://worker.test';
    win.getTenantIdFromUrl = () => 'shop-a';
    win.latestOrders = [{ key: 'order-1', content: '1x 招牌烤肉麵包' }];
    win.localOverrides = {};
    win.renderAll = vi.fn();
    win.fetchOrders = vi.fn().mockResolvedValue(undefined);
    win.playTone = vi.fn();
    win.confirm = vi.fn().mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders banner counts, opens modal, displays customer messages and order context, and preserves reason on poll update', async () => {
    let record = makeRequest();
    let revision = 1;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/order-cancellation-requests')) {
        return new Response(
          JSON.stringify({
            revision,
            requests: [record],
            technicalAlerts: [{ id: 'alert-1', order_key: 'order-1', display_key: '1218-T001', created_at: 1765000000000 }],
          }),
          { status: 200, headers: { ETag: `"cancel-${revision}"` } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    (window as unknown as Record<string, unknown>).posApiFetch = fetchMock;

    render(
      <>
        <CancellationBanner />
        <CancellationModal />
      </>
    );

    await fetchCancellationRequests(true);

    expect(getPendingCancellation('order-1')?.id).toBe(record.id);
    const banner = document.getElementById('cancellation-banner');
    expect(banner).not.toHaveAttribute('hidden');
    expect(banner?.textContent).toContain('Có 1 yêu cầu hủy cần xử lý');
    expect(banner?.textContent).toContain('Có 1 tin chưa phân loại được');

    fireEvent.click(document.getElementById('cancellation-banner-open')!);
    expect(document.getElementById('cancellationModal')).toHaveStyle({ display: 'flex' });

    fireEvent.click(screen.getByRole('button', { name: /#1218-T001/ }));
    expect(screen.getByText('Mình không qua lấy nữa được rồi')).toBeInTheDocument();
    expect(screen.getByText('1x 招牌烤肉麵包')).toBeInTheDocument();

    const reasonToggle = screen.getByRole('button', { name: 'Từ chối hủy' });
    fireEvent.click(reasonToggle);
    const reasonInput = screen.getByLabelText('Lý do từ chối hủy (bắt buộc)') as HTMLTextAreaElement;
    fireEvent.change(reasonInput, { target: { value: 'Đã bắt đầu làm món' } });

    record = makeRequest({
      version: 2,
      customer_withdrew: 1,
      messages: [
        ...record.messages,
        { message_id: 'm2', message_text: 'Thôi giữ lại giúp mình nhé', event_at: 1765000010000, unsent: 0 },
      ],
    });
    revision = 2;

    await fetchCancellationRequests(true);

    expect((screen.getByLabelText('Lý do từ chối hủy (bắt buộc)') as HTMLTextAreaElement).value).toBe('Đã bắt đầu làm món');
    expect(screen.getByText('Thôi giữ lại giúp mình nhé')).toBeInTheDocument();
    expect(screen.getByText(/Khách thay đổi ý định/)).toBeInTheDocument();
    expect(screen.getByText('Tin mới nhất')).toBeInTheDocument();
  });

  it('validates decline reason, handles 409 conflict, and switches to zh-TW cleanly', async () => {
    const record = makeRequest({
      clarity: 'clear',
      messages: [{ message_id: 'm1', message_text: '', event_at: 1765000000000, unsent: 1 }],
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/resolve')) {
        return new Response(JSON.stringify({ code: 'CANCELLATION_CONFLICT' }), { status: 409 });
      }
      return new Response(JSON.stringify({ revision: 2, requests: [{ ...record, version: 2 }], technicalAlerts: [] }), {
        status: 200,
        headers: { ETag: '"cancel-2"' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    (window as unknown as Record<string, unknown>).posApiFetch = fetchMock;

    render(<CancellationModal />);
    await fetchCancellationRequests(true);
    openCancellationRequests(record.id);

    expect(screen.getByText('Khách đã thu hồi tin nhắn này')).toBeInTheDocument();
    expect(screen.queryByLabelText('Lý do từ chối hủy (bắt buộc)')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Từ chối hủy' }));
    expect(screen.getByLabelText('Lý do từ chối hủy (bắt buộc)')).toHaveAttribute('aria-required', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận từ chối' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Vui lòng nhập lý do từ chối hủy');

    fireEvent.click(screen.getByRole('button', { name: 'Món đã làm xong' }));
    expect((screen.getByLabelText('Lý do từ chối hủy (bắt buộc)') as HTMLTextAreaElement).value).toBe('Món đã làm xong');

    fireEvent.change(screen.getByLabelText('Lý do từ chối hủy (bắt buộc)'), { target: { value: 'Đang giao' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận từ chối' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('POS khác hoặc tin nhắn mới đã cập nhật yêu cầu');
    });

    act(() => {
      usePosSessionStore.getState().setLocale('zh-TW');
    });
    expect(screen.getByRole('heading', { name: '取消申請' })).toBeInTheDocument();
    expect(screen.getByText('顧客已收回此訊息')).toBeInTheDocument();
  });

  it('does not show stale cancelChanged notice after own resolution and guards Escape over reviewModal', async () => {
    let record = makeRequest();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/resolve')) {
        record = { ...record, status: 'DISMISSED', version: 2 };
        return new Response(JSON.stringify({ success: true, status: 'DISMISSED' }), { status: 200 });
      }
      return new Response(JSON.stringify({ revision: 2, requests: [record], technicalAlerts: [] }), {
        status: 200,
        headers: { ETag: '"cancel-2"' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const win = window as unknown as Record<string, unknown>;
    win.posApiFetch = fetchMock;
    const dismissReview = vi.fn();
    win.dismissReviewModal = dismissReview;

    const reviewModal = document.createElement('div');
    reviewModal.id = 'reviewModal';
    reviewModal.style.display = 'flex';
    document.body.appendChild(reviewModal);
    registerOrderModalEscHandler();

    render(<CancellationModal />);
    await fetchCancellationRequests(true);
    openCancellationRequests(record.id);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.getElementById('cancellationModal')).toHaveStyle({ display: 'none' });
    expect(dismissReview).not.toHaveBeenCalled();

    openCancellationRequests(record.id);
    fireEvent.click(screen.getByRole('button', { name: 'Không phải yêu cầu hủy' }));

    await waitFor(() => {
      expect(screen.getByText('Đã xác nhận không phải yêu cầu hủy')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Tin nhắn hoặc kết quả đã cập nhật/)).not.toBeInTheDocument();
    reviewModal.remove();
  });

  it('highlights live queue tiles with message preview, holds OrderDetail actions, and blocks updateStatus', async () => {
    const record = makeRequest();
    const order: HistoryOrderDto = {
      key: 'order-1',
      displayKey: 'K1218-T001',
      customer: 'Alice',
      time: '2026-12-18 18:30',
      content: '1x 招牌烤肉麵包',
      status: 'ACCEPTED',
      createdAt: 1765000000000,
      total: 180,
      diningOption: 'takeaway',
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/order-cancellation-requests')) {
        return new Response(JSON.stringify({ revision: 1, requests: [record], technicalAlerts: [] }), {
          status: 200,
          headers: { ETag: '"cancel-1"' },
        });
      }
      if (url.includes('/api/update')) {
        return new Response(JSON.stringify({ code: 'CANCELLATION_PENDING' }), { status: 409 });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const win = window as unknown as Record<string, unknown>;
    win.posApiFetch = fetchMock;
    win.t = (key: string) => key;
    win.OrderCode = { format: (k: string) => k.replace(/^K/, '') };
    win.latestOrders = [order];
    win.processingKeys = new Set<string>();
    win.unacknowledgedAppends = new Map();
    win.OrderDetailView = { isSnapshot: () => false };
    win.getLegacyOrderReviewData = () => ({
      raw: '',
      messageOnly: true,
      orderKey: 'order-1',
      items: [],
      customerChanges: [],
      flavorData: null,
      noteText: '',
    });
    win.PrinterService = {
      parseOrderItems: () => [],
      canPrintFullOrder: () => false,
      printFullOrder: vi.fn(),
      printManual: vi.fn(),
      printCashierOnly: vi.fn(),
      remainingItemNote: () => '',
      printSingleItemSticker: vi.fn(),
      printItemRangeStickers: vi.fn(),
    };
    win.isOrderDineIn = () => false;
    win.getOrderTableNumber = () => '';
    win.isOrderElapsedMode = () => false;
    win.formatLiveOrderTimeDisplay = () => '18:30';
    win.formatSubmissionElapsedTime = () => '1m';
    win.formatEta = () => '10m';
    win.formatOrderTotal = () => '$180';
    win.formatPickupTimeDisplay = () => '18:30';
    win.parsePickupTimeMs = () => Date.now() + 600000;
    win.countItemsFromContent = () => 1;
    win.lookupItemPrice = () => 180;
    win.isOrderMetadataText = () => false;
    win.showToast = vi.fn();
    win.markReadyFromReview = vi.fn();
    win.cancelOrderFromReview = vi.fn();
    win.dismissReviewModal = vi.fn();
    win.openQuickStickerModal = vi.fn();
    win.reviewAccept = vi.fn();
    win.reviewOpenChange = vi.fn();
    win.reviewOpenReject = vi.fn();
    win.reviewForceCancel = vi.fn();
    win.completeOrderFromReview = vi.fn();
    win.formatDineInTimeDisplay = () => '1m';
    const openReview = vi.fn();
    win.openReview = openReview;

    installPosLiveOrdersApi();
    installPosOrderDetailApi();

    render(
      <>
        <LiveQueueBody station="pending" />
        <PosOrderDetailSlot />
        <CancellationModal />
      </>
    );

    await fetchCancellationRequests(true);
    act(() => {
      (win.PosLiveOrders as { render: (p: HistoryOrderDto[], r: HistoryOrderDto[], f: string) => void }).render([order], [], 'all');
      (win.PosOrderDetail as { render: (o: HistoryOrderDto) => void }).render(order);
    });

    const tile = document.querySelector('[data-order-key="order-1"]')!;
    expect(tile).toHaveClass('has-cancellation');
    expect(tile.querySelector('.tile-cancel-note')?.textContent).toContain('Mình không qua lấy nữa được rồi');
    expect(tile.querySelector('.btn-action-cancel')).toBeInTheDocument();

    expect(document.getElementById('review-cancellation-summary')).not.toHaveAttribute('hidden');
    expect(document.getElementById('btn-review-ready')).toBeDisabled();

    // Local guard blocks updateStatus and opens modal
    const blockedLocally = await updateStatus('order-1', 'DONE');
    expect(blockedLocally).toBe(false);
    expect(document.getElementById('cancellationModal')).toHaveStyle({ display: 'flex' });

    // Server 409 CANCELLATION_PENDING guard when local feed has not synced yet
    resetCancellationState();
    const blockedByServer = await updateStatus('order-1', 'DONE');
    expect(blockedByServer).toBe(false);
    expect(document.getElementById('cancellationModal')).toHaveStyle({ display: 'flex' });

    // Clicking tile opens CancellationModal instead of openReview
    fireEvent.click(tile);
    expect(openReview).not.toHaveBeenCalled();
  });

  it('opens single pending request directly from banner and uses list view when multiple or alerts exist', async () => {
    let requests = [makeRequest()];
    let technicalAlerts: Array<{ id: string; order_key: string; display_key: string; created_at: number }> = [];
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ revision: 1, requests, technicalAlerts }), {
        status: 200,
        headers: { ETag: '"cancel-single"' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    (window as unknown as Record<string, unknown>).posApiFetch = fetchMock;

    render(
      <>
        <CancellationBanner />
        <CancellationModal />
      </>
    );

    await fetchCancellationRequests(true);
    fireEvent.click(document.getElementById('cancellation-banner-open')!);
    expect(screen.getByText('Mình không qua lấy nữa được rồi')).toBeInTheDocument();
    expect(document.getElementById('cancellation-back')).toBeInTheDocument();

    fireEvent.click(document.getElementById('cancellation-close')!);

    requests = [
      makeRequest({ id: 'req-1', order_key: 'order-1', display_key: '1218-T001' }),
      makeRequest({ id: 'req-2', order_key: 'order-2', display_key: '1218-T002', clarity: 'clear' }),
    ];
    technicalAlerts = [];
    await fetchCancellationRequests(true);
    fireEvent.click(document.getElementById('cancellation-banner-open')!);
    expect(screen.getByRole('button', { name: /#1218-T001/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /#1218-T002/ })).toBeInTheDocument();
  });

  it('uses inline approve confirmation without window.confirm and localizes Vietnamese order content', async () => {
    const confirmSpy = vi.fn().mockReturnValue(true);
    const win = window as unknown as Record<string, unknown>;
    win.confirm = confirmSpy;
    win.latestOrders = [
      { key: 'order-1', content: '[第1輪]\n1份 x 雞胸肉\n[第2輪]\n2份 x 雞腿肉' },
    ];

    let record = makeRequest({
      clarity: 'clear',
      order_content: '[第1輪]\n1份 x 雞胸肉\n[第2輪]\n2份 x 雞腿肉',
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/resolve')) {
        record = { ...record, status: 'APPROVED', version: 2, notification_status: 'sent' };
        return new Response(JSON.stringify({ success: true, status: 'APPROVED' }), { status: 200 });
      }
      return new Response(JSON.stringify({ revision: 2, requests: [record], technicalAlerts: [] }), {
        status: 200,
        headers: { ETag: '"cancel-inline"' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    win.posApiFetch = fetchMock;

    render(<CancellationModal />);
    await fetchCancellationRequests(true);
    openCancellationRequests(record.id);

    expect(screen.getByText(/\[Lượt 1\]/)).toBeInTheDocument();
    expect(screen.getByText(/1 phần × 雞胸肉/)).toBeInTheDocument();
    expect(screen.getByText(/\[Lượt 2\]/)).toBeInTheDocument();
    expect(screen.getByText(/2 phần × 雞腿肉/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Đồng ý hủy đơn' }));
    expect(screen.getByText(/Đồng ý hủy đơn #1218-T001\?/)).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
    expect(screen.getByRole('button', { name: 'Đồng ý hủy đơn' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Đồng ý hủy đơn' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy đơn' }));

    await waitFor(() => {
      expect(screen.getByText('Đã đồng ý hủy')).toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('pins flagged orders to top of live queue and applies semantic tone classes', async () => {
    const requests = [
      makeRequest({ id: 'req-clear', order_key: 'order-2', display_key: '1218-T002', clarity: 'clear' }),
      makeRequest({ id: 'req-review', order_key: 'order-3', display_key: '1218-T003', clarity: 'review' }),
      makeRequest({ id: 'req-withdrew', order_key: 'order-4', display_key: '1218-T004', customer_withdrew: 1 }),
    ];
    const orders: HistoryOrderDto[] = [
      { key: 'order-1', displayKey: 'K1218-T001', customer: 'Normal', time: '2026-12-18 18:00', content: '1x A', status: 'ACCEPTED', createdAt: 1, total: 100, diningOption: 'takeaway' },
      { key: 'order-2', displayKey: 'K1218-T002', customer: 'Clear', time: '2026-12-18 18:10', content: '1x B', status: 'ACCEPTED', createdAt: 2, total: 100, diningOption: 'takeaway' },
      { key: 'order-3', displayKey: 'K1218-T003', customer: 'Review', time: '2026-12-18 18:20', content: '1x C', status: 'ACCEPTED', createdAt: 3, total: 100, diningOption: 'takeaway' },
      { key: 'order-4', displayKey: 'K1218-T004', customer: 'Withdrew', time: '2026-12-18 18:30', content: '1x D', status: 'ACCEPTED', createdAt: 4, total: 100, diningOption: 'takeaway' },
    ];
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ revision: 1, requests, technicalAlerts: [] }), {
        status: 200,
        headers: { ETag: '"cancel-pin"' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const win = window as unknown as Record<string, unknown>;
    win.posApiFetch = fetchMock;
    win.t = (key: string) => key;
    win.OrderCode = { format: (k: string) => k.replace(/^K/, '') };
    win.processingKeys = new Set<string>();
    win.unacknowledgedAppends = new Map();
    win.isOrderDineIn = () => false;
    win.getOrderTableNumber = () => '';
    win.isOrderElapsedMode = () => false;
    win.formatLiveOrderTimeDisplay = () => '18:30';
    win.formatSubmissionElapsedTime = () => '1m';
    win.formatEta = () => '10m';
    win.formatOrderTotal = () => '$100';
    win.countItemsFromContent = () => 1;
    installPosLiveOrdersApi();

    render(<LiveQueueBody station="pending" />);
    await fetchCancellationRequests(true);
    act(() => {
      (win.PosLiveOrders as { render: (p: HistoryOrderDto[], r: HistoryOrderDto[], f: string) => void }).render(orders, [], 'all');
    });

    const renderedKeys = Array.from(document.querySelectorAll('.tile')).map((el) => el.getAttribute('data-order-key'));
    expect(renderedKeys).toEqual(['order-2', 'order-3', 'order-4', 'order-1']);
    expect(document.querySelector('[data-order-key="order-2"]')).toHaveClass('cancel-tone-clear');
    expect(document.querySelector('[data-order-key="order-3"]')).toHaveClass('cancel-tone-review');
    expect(document.querySelector('[data-order-key="order-4"]')).toHaveClass('cancel-tone-withdrew');
    expect(document.querySelector('[data-order-key="order-2"] .btn-action-cancel')?.textContent).toContain('cancelHandleOrder');
  });

  it('keeps retry button concise and renders separate error alert when technical alert ack fails', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/acknowledge')) {
        return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
      }
      return new Response(
        JSON.stringify({
          revision: 1,
          requests: [],
          technicalAlerts: [{ id: 'alert-9', order_key: 'order-1', display_key: '1218-T001', created_at: 1765000000000 }],
        }),
        { status: 200, headers: { ETag: '"cancel-alert"' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    (window as unknown as Record<string, unknown>).posApiFetch = fetchMock;

    render(<CancellationModal />);
    await fetchCancellationRequests(true);
    openCancellationRequests(null);

    const ackButton = screen.getByRole('button', { name: 'Đã xem' });
    fireEvent.click(ackButton);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Thao tác thất bại');
    });
  });
});
