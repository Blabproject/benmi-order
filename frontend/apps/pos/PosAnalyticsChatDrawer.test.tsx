import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PosAnalyticsChatDrawer } from './PosAnalyticsChatDrawer';

describe('PosAnalyticsChatDrawer quota pill, warning & error UX', () => {
  it('loads remaining percentage pill on open, warns at <=20%, and maps 429 daily token limit error', async () => {
    let chatCall = 0;
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target.includes('/api/analytics/chat/quota')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            daily_token_limit: 20000,
            tokens_used_today: 4000,
            tokens_remaining_today: 16000,
            monthly_token_limit: 2000000,
            tokens_used_month: 4000,
            tokens_remaining_month: 1996000,
          }),
        };
      }
      chatCall += 1;
      if (chatCall === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            reply: 'Doanh thu hôm nay là 2.400.',
            highlights: [],
            daily_token_limit: 20000,
            monthly_token_limit: 2000000,
            tokens_remaining_today: 3500,
            tokens_remaining_month: 1983500,
          }),
        };
      }
      return {
        ok: false,
        status: 429,
        json: async () => ({
          ok: false,
          error: 'ANALYTICS_DAILY_TOKEN_QUOTA_EXCEEDED',
          tokens_used_today: 20100,
          daily_token_limit: 20000,
        }),
      };
    });

    render(
      <PosAnalyticsChatDrawer
        open
        locale="vi"
        tenantId="blab_demo"
        workerBase="https://example.com"
        fetcher={fetcher as unknown as typeof fetch}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('analytics-chat-quota-pill')).toHaveTextContent('Hôm nay còn 80%');
    });

    expect(screen.getByText('Doanh thu, số đơn và tỷ lệ hủy hôm nay thế nào?')).toBeInTheDocument();
    expect(screen.getByText('Kiểm tra các món đang hết hàng hoặc giúp tôi báo hết / mở bán lại món.')).toBeInTheDocument();
    expect(screen.getByText('Bạn hỗ trợ được những việc gì? (báo cáo, tồn kho, giọng nói)')).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/Nhập hoặc nói để hỏi/);
    fireEvent.change(input, { target: { value: 'Doanh thu hôm nay?' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(screen.getByTestId('analytics-chat-quota-pill')).toHaveTextContent('Hôm nay còn 18%');
      expect(screen.getByTestId('analytics-chat-quota-banner')).toHaveTextContent(
        /Sắp hết hạn mức AI hôm nay.*3[.,]500 token/
      );
    });

    fireEvent.change(input, { target: { value: 'Hỏi thêm câu nữa?' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(screen.getByTestId('analytics-chat-quota-pill')).toHaveTextContent('Hôm nay còn 0%');
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Hạn mức sử dụng AI hôm nay đã đạt giới hạn, vui lòng thử lại vào ngày mai hoặc liên hệ quản trị viên.'
      );
    });
  });

  it('renders zh-TW monthly percentage pill and monthly token quota error cleanly', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('/api/analytics/chat/quota')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            daily_token_limit: 150000,
            tokens_remaining_today: 140000,
            monthly_token_limit: 1000000,
            tokens_remaining_month: 750000,
          }),
        };
      }
      return {
        ok: false,
        status: 429,
        json: async () => ({
          ok: false,
          error: 'ANALYTICS_MONTHLY_TOKEN_QUOTA_EXCEEDED',
        }),
      };
    });

    render(
      <PosAnalyticsChatDrawer
        open
        locale="zh-TW"
        tenantId="blab_demo"
        workerBase="https://example.com"
        fetcher={fetcher as unknown as typeof fetch}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('analytics-chat-quota-pill')).toHaveTextContent('本月額度 75%');
    });

    expect(screen.getByText('今天目前的營收、單數與取消率如何？')).toBeInTheDocument();
    expect(screen.getByText('查詢目前已售完品項，或幫我切換品項售完／恢復供應。')).toBeInTheDocument();
    expect(screen.getByText('你可以幫我做哪些事？（報表分析、庫存切換、語音提問）')).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/輸入或用語音詢問/);
    fireEvent.change(input, { target: { value: '今天營收？' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(screen.getByTestId('analytics-chat-quota-pill')).toHaveTextContent('本月額度 0%');
      expect(screen.getByRole('alert')).toHaveTextContent(
        '本月 AI 對話額度已達上限，請聯繫管理員升級方案或調整額度。'
      );
    });
  });

  it('uses pill composer (mic only when empty, send circle on input), guards IME Enter, and renders compact voice bar', async () => {
    const mockTrackStop = vi.fn();

    class MockMediaRecorder {
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported = () => true;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['voice-bytes'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    }

    const originalMediaDevices = navigator.mediaDevices;
    const originalMediaRecorder = globalThis.MediaRecorder;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: mockTrackStop }],
        })),
      },
    });
    (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = MockMediaRecorder;

    const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/api/analytics/chat/quota')) {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (target.includes('/api/analytics/chat/transcribe')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, text: 'Hôm nay bán thế nào?' }) };
      }
      const parsed = JSON.parse(String(init?.body || '{}'));
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, reply: `Đã nhận: ${parsed.message}`, highlights: [] }),
      };
    });

    try {
      render(
        <PosAnalyticsChatDrawer
          open
          locale="vi"
          tenantId="bsc"
          workerBase="https://example.com"
          fetcher={fetcher as unknown as typeof fetch}
          onClose={vi.fn()}
        />
      );

      const input = screen.getByPlaceholderText('Nhập hoặc nói để hỏi...') as HTMLTextAreaElement;
      expect(input.tagName).toBe('TEXTAREA');
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

      const micBtn = screen.getByTestId('analytics-chat-mic-btn');
      const sendBtn = screen.getByTestId('analytics-chat-send-btn');
      expect(micBtn).toBeVisible();
      expect(sendBtn).toHaveAttribute('hidden');

      fireEvent.change(input, { target: { value: 'Thử IME' } });
      expect(sendBtn).not.toHaveAttribute('hidden');
      expect(sendBtn).not.toBeDisabled();

      // Safari WebKit IME confirmation (keyCode 229) & Shift+Enter must not submit prematurely
      fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
      fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
      expect(fetcher).not.toHaveBeenCalledWith(
        expect.stringContaining('/api/analytics/chat?'),
        expect.anything()
      );

      // Voice flow: open recording bar -> stop -> transcribe -> focus & show send arrow
      fireEvent.change(input, { target: { value: '' } });
      fireEvent.click(micBtn);

      await waitFor(() => {
        expect(screen.getByTestId('analytics-voice-recording-bar')).toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: 'Hủy' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Xong' }));
      await waitFor(() => {
        expect(screen.getByPlaceholderText('Nhập hoặc nói để hỏi...')).toHaveValue('Hôm nay bán thế nào?');
      });
      expect(mockTrackStop).toHaveBeenCalled();
      expect(screen.getByTestId('analytics-chat-send-btn')).not.toHaveAttribute('hidden');

      fireEvent.keyDown(screen.getByPlaceholderText('Nhập hoặc nói để hỏi...'), { key: 'Enter', keyCode: 13 });
      await waitFor(() => {
        expect(screen.getByText('Đã nhận: Hôm nay bán thế nào?')).toBeInTheDocument();
      });
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: originalMediaDevices,
      });
      (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = originalMediaRecorder;
    }
  });
});
