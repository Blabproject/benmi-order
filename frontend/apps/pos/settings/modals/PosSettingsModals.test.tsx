import { fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PosSettingsModals } from './PosSettingsModals';

describe('PosSettingsModals', () => {
  const win = window as unknown as Record<string, unknown>;

  beforeEach(() => {
    win.closeTableEditorModal = vi.fn();
    win.submitTableEditor = vi.fn();
    win.closeBatchTableModal = vi.fn();
    win.submitBatchTable = vi.fn();
    win.closeTableQrModal = vi.fn();
    win.refreshCollectionQrPreview = vi.fn();
    win.createQuickQrChannel = vi.fn();
    win.copyTableQrUrl = vi.fn();
    win.printTableQrToPrinter = vi.fn();
    win.downloadTableQrPng = vi.fn();
    win.printSingleTableQrA4 = vi.fn();
    win.closePrinterGuideModal = vi.fn();
  });

  it('renders all four settings modals and print sheet with exact legacy DOM IDs', () => {
    const { container } = render(<PosSettingsModals />);
    for (const id of [
      'tableEditorModal',
      'tableQrModal',
      'tables-qr-print-sheet',
      'batchTableModal',
      'printerGuideModal'
    ]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it('forwards modal interactions to settingsActions handlers', () => {
    const { container } = render(<PosSettingsModals />);

    fireEvent.click(container.querySelector('#btn-save-table-editor')!);
    expect(win.submitTableEditor).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-save-batch-tables')!);
    expect(win.submitBatchTable).toHaveBeenCalledTimes(1);

    fireEvent.change(container.querySelector('#qr-col-shift-select')!);
    expect(win.refreshCollectionQrPreview).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#qr-col-add-btn')!);
    expect(win.createQuickQrChannel).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#i18n-table-qr-copy-btn')!);
    expect(win.copyTableQrUrl).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-print-pos-table-qr')!);
    expect(win.printTableQrToPrinter).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-download-table-qr')!);
    expect(win.downloadTableQrPng).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#btn-print-a4-table-qr')!);
    expect(win.printSingleTableQrA4).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('#i18n-btn-close-guide')!);
    expect(win.closePrinterGuideModal).toHaveBeenCalledTimes(1);
  });
});
