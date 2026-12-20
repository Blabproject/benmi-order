import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { usePosSessionStore } from '../stores/pos-session-store';
import { PrinterSettings } from './PrinterSettings';
import { PrinterGuideModal } from './modals/PrinterGuideModal';

const CJK_RE = /[\u4e00-\u9fff]/;

describe('PrinterSettings and PrinterGuideModal i18n', () => {
  afterEach(() => {
    act(() => {
      usePosSessionStore.getState().setLocale('zh-TW');
    });
  });

  it('switches all PrinterSettings labels, options, and tooltips to Vietnamese without losing icons', () => {
    act(() => {
      usePosSessionStore.getState().setLocale('vi');
    });

    const { container } = render(<PrinterSettings />);
    expect(container.querySelector('#i18n-setting-printer-title')?.textContent).toBe('Máy in & xuất vé');
    expect(container.querySelector('#i18n-printer-cashier-title')?.textContent).toBe('Máy in Bill (ESC/POS)');
    expect(container.querySelector('#i18n-printer-kitchen-title')?.textContent).toBe('Máy in Tem (TSPL)');
    expect(container.querySelector('#i18n-btn-printer-guide')?.textContent).toBe('Hướng dẫn in');

    const refreshBtn = container.querySelector('.i18n-printer-bt-refresh');
    expect(refreshBtn?.querySelector('svg')).not.toBeNull();
    expect(refreshBtn?.textContent).toContain('Quét lại');

    const feedInput = container.querySelector('#printer-cashier-feed-before-cut');
    expect(feedInput?.getAttribute('title')).toBe('Tăng giá trị này nếu nội dung phía dưới quá sát đường cắt');

    expect(container.textContent).not.toMatch(CJK_RE);
    for (const titled of container.querySelectorAll('[title]')) {
      expect(titled.getAttribute('title') || '').not.toMatch(CJK_RE);
    }
  });

  it('reactively updates PrinterSettings and PrinterGuideModal when locale changes from zh-TW to vi', () => {
    act(() => {
      usePosSessionStore.getState().setLocale('zh-TW');
    });

    const { container } = render(
      <>
        <PrinterSettings />
        <PrinterGuideModal />
      </>
    );

    expect(container.querySelector('#i18n-setting-printer-title')?.textContent).toBe('出單與印表機');
    expect(container.querySelector('#i18n-btn-close-guide')?.textContent).toBe('我知道了');
    expect(container.querySelector('#printer-guide-align-Receipt')?.textContent?.length).toBeGreaterThan(0);

    act(() => {
      usePosSessionStore.getState().setLocale('vi');
    });

    expect(container.querySelector('#i18n-setting-printer-title')?.textContent).toBe('Máy in & xuất vé');
    expect(container.querySelector('#i18n-printer-guide-title')?.textContent).toBe('Hướng dẫn sử dụng chức năng In ấn POS');
    expect(container.querySelector('#printer-guide-align-Receipt')?.textContent).toContain('Receipt: chọn ESC/POS');
    expect(container.querySelector('#printer-guide-align-ReceiptCaption')?.textContent).toContain('nội dung → khoảng trống → đường cắt');
    expect(container.querySelector('#printer-guide-align-Label')?.textContent).toContain('Label: chọn đúng kích thước');
    expect(container.querySelector('#printer-guide-align-LabelCaption')?.textContent).toContain('X sang phải');
    expect(container.querySelector('#i18n-btn-close-guide')?.textContent).toBe('Đã hiểu');
    expect(container.textContent).not.toMatch(CJK_RE);
  });
});
