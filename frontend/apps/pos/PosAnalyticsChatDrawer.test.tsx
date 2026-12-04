import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PosAnalyticsChatDrawer } from './PosAnalyticsChatDrawer';

describe('PosAnalyticsChatDrawer quota warning & error UX', () => {
  it('shows low-token warning banner at <=20% remaining and maps 429 daily token limit error cleanly', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          reply: 'Doanh thu hôm nay là 2.400.',
          highlights: [],
          daily_token_limit: 20000,
          monthly_token_limit: 2000000,
          tokens_remaining_today: 3500,
          tokens_remaining_month: 1900000,
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({
          ok: false,
          error: 'ANALYTICS_DAILY_TOKEN_QUOTA_EXCEEDED',
          tokens_used_today: 20100,
          daily_token_limit: 20000,
        }),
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

    const input = screen.getByPlaceholderText(/Nhập câu hỏi/);
    fireEvent.change(input, { target: { value: 'Doanh thu hôm nay?' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(screen.getByTestId('analytics-chat-quota-banner')).toHaveTextContent(
        /Sắp hết hạn mức AI hôm nay.*3[.,]500 token/
      );
    });

    fireEvent.change(input, { target: { value: 'Hỏi thêm câu nữa?' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Hạn mức sử dụng AI hôm nay đã đạt giới hạn, vui lòng thử lại vào ngày mai hoặc liên hệ quản trị viên.'
      );
    });
  });

  it('renders localized zh-TW monthly token quota error cleanly', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 429,
      json: async () => ({
        ok: false,
        error: 'ANALYTICS_MONTHLY_TOKEN_QUOTA_EXCEEDED',
      }),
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

    const input = screen.getByPlaceholderText(/輸入問題/);
    fireEvent.change(input, { target: { value: '今天營收？' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        '本月 AI 對話額度已達上限，請聯繫管理員升級方案或調整額度。'
      );
    });
  });
});
