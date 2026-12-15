import { printerService, type PrinterService } from './index';

export function installPosPrinterWindowAdapter(): PrinterService {
  const root = (typeof globalThis !== 'undefined' ? globalThis : {}) as Record<string, unknown>;
  const win = (
    root.window && typeof root.window === 'object'
      ? root.window
      : typeof window !== 'undefined'
        ? window
        : root
  ) as Record<string, unknown>;

  win.PrinterService = printerService;
  if (root && root !== win) {
    root.PrinterService = printerService;
  }
  return printerService;
}

installPosPrinterWindowAdapter();
