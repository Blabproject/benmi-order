import {
  extractBundleOptions,
  extractOptionPrintText,
  formatOrderCode,
  formatPrintOptions,
  formatShortDateTime,
  itemNoteKey,
  parseBundleSnapshotData,
  remainingItemNote,
  resolveLabelDimensions,
  resolveOptionIdToName,
  stripPrintOptionSurcharges,
  type OrderCodeFormatter,
} from './formatting';
import {
  drawItemStickerToCanvas,
  drawOrderLabelToCanvas,
  drawQuickNoteStickerToCanvas,
  drawStickerLayout,
} from './label-builder';
import { PrintTaskQueue } from './print-queue';
import {
  drawDashedLine,
  drawPaidStamp,
  drawReceiptToCanvas,
  drawRoundRectPath,
  wrapPrintText,
} from './receipt-builder';
import {
  checkIsNative,
  fetchPairedBluetoothDevices,
  getNativePlugin,
  openBrowserPreview,
  testStationConnection,
  transmitBitmapPayload,
} from './transport';
import {
  DEFAULT_PRINTER_SETTINGS,
  type AppendedRoundEntry,
  type BluetoothDevicesResult,
  type CanvasLike,
  type LabelDimensions,
  type PrintCapabilities,
  type PrintDispatchOutcome,
  type PrintErrorLike,
  type PrintPartState,
  type PrintReport,
  type PrintReportPatch,
  type PrintStationDispatchResult,
  type PrinterBundleData,
  type PrinterBundlePortion,
  type PrinterGlobalCustomization,
  type PrinterOrderContext,
  type PrinterOrderItem,
  type PrinterSettings,
  type PrinterSettingsInput,
  type PrinterStationConfig,
  type PrinterStationKey,
  type PrinterStationTarget,
  type ThermalPrinterNativePlugin,
} from './types';

export * from './types';
export * from './formatting';
export * from './receipt-builder';
export * from './label-builder';
export * from './print-queue';
export * from './transport';

type RuntimeGlobalRecord = Record<string, unknown>;

interface OrderDetailViewLike {
  isSnapshot: (snapshot: unknown) => boolean;
  globalChoices: (snapshot: unknown) => PrinterGlobalCustomization[];
  printItems: (snapshot: unknown, expand?: boolean) => PrinterOrderItem[];
  text: (snapshot: unknown) => string;
}

interface LegacyOrderAdapterLike {
  globalChoices: (order: PrinterOrderContext) => PrinterGlobalCustomization[];
  items: (this: PrinterService, order: PrinterOrderContext, expand?: boolean) => PrinterOrderItem[];
}

function getGlobalObject(): RuntimeGlobalRecord {
  return (typeof globalThis !== 'undefined' ? globalThis : {}) as RuntimeGlobalRecord;
}

function getWindowObject(): (Window & RuntimeGlobalRecord) | undefined {
  const root = getGlobalObject();
  if (root.window && typeof root.window === 'object') {
    return root.window as Window & RuntimeGlobalRecord;
  }
  if (typeof window !== 'undefined') {
    return window as unknown as Window & RuntimeGlobalRecord;
  }
  return undefined;
}

function resolveRuntimeSymbol<T>(name: string): T | undefined {
  const root = getGlobalObject();
  if (root[name] !== undefined) {
    return root[name] as T;
  }
  const win = getWindowObject();
  if (win && win[name] !== undefined) {
    return win[name] as T;
  }
  return undefined;
}

function getStorage(): Storage | undefined {
  return resolveRuntimeSymbol<Storage>('localStorage');
}

function getDocumentObject(): Document | undefined {
  return resolveRuntimeSymbol<Document>('document');
}

export class PrinterService {
  public isNative: boolean;
  private readonly _queue: PrintTaskQueue;
  private _recoveredReportTenants: Set<string> = new Set();
  private _btDevicesPromise: Promise<BluetoothDevicesResult> | null = null;

  constructor() {
    this.isNative = this.checkIsNative();
    this._queue = new PrintTaskQueue({
      getDocument: () => getDocumentObject(),
      getWindow: () => getWindowObject(),
    });
    console.log(
      `[PrinterService] Initialized. Native Bridge: ${this.isNative ? 'ACTIVE ✅' : 'BROWSER FALLBACK 🌐'}`
    );
  }

  get _inFlightOrderKeys(): Set<string> {
    return this._queue._inFlightOrderKeys;
  }

  set _inFlightOrderKeys(value: Set<string>) {
    this._queue._inFlightOrderKeys = value;
  }

  get _inFlightStaffRounds(): Set<string> {
    return this._queue._inFlightStaffRounds;
  }

  set _inFlightStaffRounds(value: Set<string>) {
    this._queue._inFlightStaffRounds = value;
  }

  get _queuedOrderKeys(): Set<string> {
    return this._queue._queuedOrderKeys;
  }

  set _queuedOrderKeys(value: Set<string>) {
    this._queue._queuedOrderKeys = value;
  }

  get _pendingBatches(): number {
    return this._queue._pendingBatches;
  }

  set _pendingBatches(value: number) {
    this._queue._pendingBatches = value;
  }

  get isPrinting(): boolean {
    return this._queue.isPrinting;
  }

  set isPrinting(value: boolean) {
    this._queue.isPrinting = value;
  }

  get activeJobsCount(): number {
    return this._queue.activeJobsCount;
  }

  set activeJobsCount(value: number) {
    this._queue.activeJobsCount = value;
  }

  enqueuePrintTask<T>(taskFn: () => Promise<T> | T): Promise<T> {
    return this._queue.enqueuePrintTask(taskFn);
  }

  _setPrintingState(busy: boolean): void {
    this._queue.setPrintingState(busy);
  }

  isPrinterBusy(): boolean {
    return this._queue.isPrinterBusy();
  }

  checkIsNative(): boolean {
    return checkIsNative(getWindowObject());
  }

  getPlugin(): ThermalPrinterNativePlugin | null {
    return getNativePlugin(getWindowObject());
  }

  notifyToast(message: string, type = 'info'): void {
    const showToastFn = resolveRuntimeSymbol<(msg: string, kind?: string) => void>('showToast');
    if (typeof showToastFn === 'function') {
      showToastFn(message, type);
    }
  }

  // --- 1. SETTINGS & STORAGE (Multi-Tenant isolated) ---
  getTenantId(): string {
    const getTenantIdFromUrlFn = resolveRuntimeSymbol<() => string | null | undefined>(
      'getTenantIdFromUrl'
    );
    if (typeof getTenantIdFromUrlFn === 'function') {
      const tid = getTenantIdFromUrlFn();
      if (tid) return tid;
    }
    const win = getWindowObject();
    if (win && typeof win.__INITIAL_TENANT_ID === 'string' && win.__INITIAL_TENANT_ID) {
      return win.__INITIAL_TENANT_ID;
    }
    const storage = getStorage();
    if (storage && typeof storage.getItem === 'function') {
      const saved = storage.getItem('pos_device_tenant_id');
      if (saved && saved.trim()) return saved.trim();
    }
    const params = new URLSearchParams(win?.location?.search || '');
    return params.get('tenant') || params.get('tenant_id') || 'benmi';
  }

  getSettings(): PrinterSettings {
    const tenantId = this.getTenantId();
    const storageKey = `pos_printer_settings_${tenantId}`;
    try {
      const storage = getStorage();
      const raw = storage ? storage.getItem(storageKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw) as PrinterSettingsInput;
        return {
          autoPrintNewOrders:
            parsed.autoPrintNewOrders ?? DEFAULT_PRINTER_SETTINGS.autoPrintNewOrders,
          autoAcceptNewOrders: parsed.autoAcceptNewOrders === true,
          cashier: {
            ...DEFAULT_PRINTER_SETTINGS.cashier,
            ...(parsed.cashier || {}),
            protocol: 'esc_pos',
          },
          kitchen: {
            ...DEFAULT_PRINTER_SETTINGS.kitchen,
            ...(parsed.kitchen || {}),
            protocol: 'tspl',
          },
        };
      }
    } catch (e) {
      console.warn('[PrinterService] Failed to load settings:', e);
    }
    return JSON.parse(JSON.stringify(DEFAULT_PRINTER_SETTINGS)) as PrinterSettings;
  }

  async getPairedBluetoothDevices(): Promise<BluetoothDevicesResult> {
    if (this._btDevicesPromise) {
      return this._btDevicesPromise;
    }
    this._btDevicesPromise = fetchPairedBluetoothDevices({
      checkIsNative: () => this.checkIsNative(),
      getPlugin: () => this.getPlugin(),
      setIsNative: (isNative) => {
        this.isNative = isNative;
      },
    });
    try {
      return await this._btDevicesPromise;
    } finally {
      this._btDevicesPromise = null;
    }
  }

  saveSettings(newSettings: PrinterSettingsInput): boolean {
    const tenantId = this.getTenantId();
    const storageKey = `pos_printer_settings_${tenantId}`;
    try {
      const storage = getStorage();
      if (!storage) return false;
      storage.setItem(
        storageKey,
        JSON.stringify({
          ...newSettings,
          cashier: { ...(newSettings.cashier || {}), protocol: 'esc_pos' },
          kitchen: { ...(newSettings.kitchen || {}), protocol: 'tspl' },
        })
      );
      return true;
    } catch (e) {
      console.error('[PrinterService] Failed to save settings:', e);
      return false;
    }
  }

  isStationConfigured(
    station: PrinterStationKey,
    config: Partial<PrinterStationConfig> | null = null
  ): boolean {
    const target = config || this.getSettings()?.[station] || {};
    if (!target.enabled) return false;
    return target.interface_type === 'bluetooth'
      ? Boolean(String(target.mac_address || '').trim())
      : Boolean(String(target.ip || '').trim());
  }

  getPrintCapabilities(): PrintCapabilities {
    const settings = this.getSettings();
    return {
      bill: this.isStationConfigured('cashier', settings.cashier),
      stickers: this.isStationConfigured('kitchen', settings.kitchen),
    };
  }

  canAutoAcceptOrders(): boolean {
    const settings = this.getSettings();
    return (
      settings.autoPrintNewOrders &&
      settings.autoAcceptNewOrders &&
      (this.isStationConfigured('cashier', settings.cashier) ||
        this.isStationConfigured('kitchen', settings.kitchen))
    );
  }

  canPrintFullOrder(): boolean {
    const capabilities = this.getPrintCapabilities();
    return capabilities.bill && capabilities.stickers;
  }

  printText(key: string, params: Record<string, string | number> = {}): string {
    const translate = resolveRuntimeSymbol<
      (k: string, p?: Record<string, string | number>) => string
    >('t');
    return typeof translate === 'function' ? translate(key, params) : key;
  }

  isPrintPartComplete(state: PrintPartState | string | undefined): boolean {
    return state === 'sent' || state === 'verified';
  }

  getPrintReports(): PrintReport[] {
    const tenant = this.getTenantId();
    const storageKey = `pos_print_reports_${tenant}`;
    try {
      const storage = getStorage();
      const reports = JSON.parse((storage && storage.getItem(storageKey)) || '[]');
      if (!Array.isArray(reports)) return [];
      if (!this._recoveredReportTenants.has(tenant)) {
        this._recoveredReportTenants.add(tenant);
        // Never silently replay work after a WebView restart. The printer may
        // already have received paper even if the old call never returned.
        for (const report of reports as PrintReport[]) {
          for (const entry of Object.values(report.stations || {})) {
            if (!entry) continue;
            if (entry.state === 'sending') entry.state = 'uncertain';
            else if (entry.state === 'queued') entry.state = 'failed';
          }
        }
        storage?.setItem(storageKey, JSON.stringify(reports));
      }
      return reports as PrintReport[];
    } catch (error) {
      console.warn('[PrinterService] Cannot read print reports:', error);
      return [];
    }
  }

  savePrintReport(
    order: Pick<PrinterOrderContext, 'key' | 'displayKey'>,
    patch: PrintReportPatch = {}
  ): PrintReport {
    const reports = this.getPrintReports();
    const index = reports.findIndex((report) => report.key === order.key);
    const previous: Partial<PrintReport> = index < 0 ? {} : (reports.splice(index, 1)[0] ?? {});
    const report: PrintReport = {
      ...previous,
      key: order.key,
      displayKey: order.displayKey || previous.displayKey || order.key,
      updatedAt: Date.now(),
      ...patch,
      stations: { ...previous.stations, ...patch.stations },
    };
    reports.push(report);
    try {
      const storage = getStorage();
      storage?.setItem(`pos_print_reports_${this.getTenantId()}`, JSON.stringify(reports.slice(-100)));
    } catch (error) {
      console.warn('[PrinterService] Cannot save print report:', error);
    }
    this.renderPrintReports();
    return report;
  }

  renderPrintReports(): void {
    const doc = getDocumentObject();
    if (!doc || typeof doc.querySelectorAll !== 'function' || typeof doc.createElement !== 'function') {
      return;
    }
    const reports = this.getPrintReports();
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');
    const confirmFn = resolveRuntimeSymbol<(message?: string) => boolean>('confirm');

    doc.querySelectorAll<HTMLElement>('[data-printer-reports]').forEach((container) => {
      const reviewing = resolveRuntimeSymbol<PrinterOrderContext | null>('reviewingOrder');
      const current = reviewing ? reviewing.key : null;
      const visible = reports
        .filter((report) =>
          container.dataset.printerReports === 'current'
            ? report.key === current
            : Object.values(report.stations || {}).some(
                (entry) => entry && !this.isPrintPartComplete(entry.state)
              )
        )
        .slice(-10)
        .reverse();

      container.textContent = '';
      container.hidden = visible.length === 0;

      for (const report of visible) {
        const group = doc.createElement('div');
        group.className = 'printer-report';
        const title = doc.createElement('strong');
        title.textContent = this.printText('printReportOrder', {
          code: formatOrderCode(report.displayKey, orderCodeApi),
        });
        group.append(title);

        for (const [station, entry] of Object.entries(report.stations || {}) as Array<
          [PrinterStationKey, { state: PrintPartState } | undefined]
        >) {
          if (!entry) continue;
          const row = doc.createElement('div');
          row.className = 'printer-report-row';
          const label = doc.createElement('span');
          const name = this.printText(
            station === 'cashier' ? 'printStationBill' : 'printStationStickers'
          );
          label.textContent = `${name}: ${this.printText(`printState_${entry.state}`)}`;
          row.append(label);

          if (entry.state === 'failed' || entry.state === 'uncertain') {
            const button = doc.createElement('button');
            button.type = 'button';
            button.className = 'btn';
            button.disabled = this._queuedOrderKeys.has(report.key);
            button.textContent = this.printText('printRetryPart');
            button.onclick = () => {
              if (!this.resolveOrder(report.key)) {
                this.notifyToast(this.printText('printOrderUnavailable'), 'warning');
                return;
              }
              if (
                typeof confirmFn === 'function' &&
                !confirmFn(this.printText('printRetryConfirm', { part: name }))
              ) {
                return;
              }
              void this.printManual(report.key, station);
            };
            row.append(button);

            const verified = doc.createElement('button');
            verified.type = 'button';
            verified.className = 'btn';
            verified.disabled = this._queuedOrderKeys.has(report.key);
            verified.textContent = this.printText('printVerifyPart');
            verified.onclick = () => {
              if (
                typeof confirmFn === 'function' &&
                !confirmFn(this.printText('printVerifyConfirm', { part: name }))
              ) {
                return;
              }
              this.savePrintReport(report, { stations: { [station]: { state: 'verified' } } });
              if (this.isOrderAlreadyPrinted(report.key)) this.markOrderAsPrinted(report.key);
            };
            row.append(verified);
          }

          group.append(row);
        }

        container.append(group);
      }
    });
  }

  async dispatchStations(
    order: PrinterOrderContext,
    stations: PrinterStationKey[],
    settings: PrinterSettings
  ): Promise<PrintDispatchOutcome> {
    // Queue whole batches, not just individual bitmaps, so two orders cannot
    // interleave their bill and stickers. Uber runs outside this queue.
    if (this._queuedOrderKeys.has(order.key)) return { success: false, reason: 'BUSY' };

    const allStations: PrinterStationKey[] = ['cashier', 'kitchen'];
    const initialStations = Object.fromEntries(
      stations.map((station) => [station, { state: 'queued' as const }])
    ) as Partial<Record<PrinterStationKey, { state: PrintPartState }>>;

    return this._queue.enqueueOrderBatch(
      order.key,
      async () => {
        const results: PrintStationDispatchResult[] = [];
        for (const station of stations) {
          this.savePrintReport(order, { stations: { [station]: { state: 'sending' } } });
          try {
            const result =
              station === 'cashier'
                ? await this.printCashierReceipt(order, settings[station])
                : await this.printKitchenTicket(order, settings[station]);
            this.savePrintReport(order, { stations: { [station]: { state: 'sent' } } });
            results.push({ station, result });
          } catch (error) {
            const err = error as PrintErrorLike | undefined;
            const unsent =
              String(err?.code || '').startsWith('BLUETOOTH_CONNECT_') && !err?.completedCount;
            this.savePrintReport(order, {
              stations: { [station]: { state: unsent ? 'failed' : 'uncertain' } },
            });
            results.push({ station, error });
            console.error('[PrinterService] Station failed:', {
              orderKey: order.key,
              station,
              error,
            });
          }
        }
        const report = this.getPrintReports().find((entry) => entry.key === order.key);
        const required = allStations.filter((station) =>
          this.isStationConfigured(station, settings[station])
        );
        if (
          required.length &&
          required.every((station) => this.isPrintPartComplete(report?.stations[station]?.state))
        ) {
          this.markOrderAsPrinted(order.key);
          if (order.legacyKey) this.markOrderAsPrinted(order.legacyKey);
        }
        return { success: results.every((entry) => !entry.error), results };
      },
      () => this.renderPrintReports(),
      () => {
        this.savePrintReport(order, {
          attempted: true,
          requiredStations: allStations.filter((station) =>
            this.isStationConfigured(station, settings[station])
          ),
          stations: initialStations,
        });
      }
    );
  }

  notifyPrintResult(outcome: PrintDispatchOutcome | null | undefined): void {
    if (!outcome?.results?.length) return;
    const summary = outcome.results
      .map((entry) => {
        const err = entry.error as PrintErrorLike | undefined;
        return this.printText('printPartResult', {
          part: this.printText(
            entry.station === 'cashier' ? 'printStationBill' : 'printStationStickers'
          ),
          state: this.printText(
            err
              ? String(err.code || '').startsWith('BLUETOOTH_CONNECT_') && !err.completedCount
                ? 'printState_failed'
                : 'printState_uncertain'
              : 'printState_sent'
          ),
        });
      })
      .join('; ');
    this.notifyToast(summary, outcome.success ? 'success' : 'warning');
  }

  // --- 2. DEDUPLICATION SET (Prevent duplicate auto-printing) ---
  getPrintedOrders(): string[] {
    const tenantId = this.getTenantId();
    const storageKey = `pos_printed_orders_${tenantId}`;
    try {
      const storage = getStorage();
      const raw = storage ? storage.getItem(storageKey) : null;
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  }

  isOrderAlreadyPrinted(orderKey: string | null | undefined): boolean {
    if (!orderKey) return false;
    const report = this.getPrintReports().find((entry) => entry.key === orderKey);
    if (report && Object.keys(report.stations || {}).length) {
      const required = (report.requiredStations ||
        Object.keys(report.stations)) as PrinterStationKey[];
      return (
        required.length > 0 &&
        required.every((station) => this.isPrintPartComplete(report.stations[station]?.state))
      );
    }
    const printedList = this.getPrintedOrders();
    return printedList.includes(orderKey);
  }

  markOrderAsPrinted(orderKey: string | null | undefined): void {
    if (!orderKey) return;
    const tenantId = this.getTenantId();
    const storageKey = `pos_printed_orders_${tenantId}`;
    try {
      let list = this.getPrintedOrders();
      if (!list.includes(orderKey)) {
        list.push(orderKey);
        if (list.length > 500) {
          list = list.slice(list.length - 500);
        }
        getStorage()?.setItem(storageKey, JSON.stringify(list));
      }
    } catch (e) {
      console.warn('[PrinterService] Failed to mark order printed:', e);
    }
  }

  // --- 3. AUTO-PRINT TRIGGER ---
  async handleIncomingOrders(ordersList: PrinterOrderContext[]): Promise<void> {
    const settings = this.getSettings();
    if (!settings.autoPrintNewOrders) return;
    if (!Array.isArray(ordersList) || ordersList.length === 0) return;

    if (!this._inFlightOrderKeys) {
      this._inFlightOrderKeys = new Set();
    }

    for (const order of ordersList) {
      // Staff orders are already confirmed when the employee submits them.
      // Customer orders must be explicitly accepted on this POS before printing.
      if (order?.key && order.source === 'staff') {
        await this.handleStaffRounds(order, 1, 1, 'auto_print_new');
        const rounds = order.detailSnapshot?.rounds;
        const lastRound = Array.isArray(rounds) && rounds.length ? rounds[rounds.length - 1] : null;
        const latestRound = Number(order.round_count || order.roundCount || lastRound?.roundNumber) || 1;
        if (latestRound > 1) await this.handleStaffRounds(order, 2, latestRound, 'auto_print_round');
      }
    }
  }

  async handleAcceptedOrder(order: PrinterOrderContext, autoAccepted = false): Promise<void> {
    if (!autoAccepted && !this.getSettings().autoPrintNewOrders) return;
    if (!order?.key || order.source === 'staff' || (order.status || '').toUpperCase() !== 'ACCEPTED') {
      return;
    }

    const key = order.key;
    const legacyKey = order.legacyKey;
    if (this.getPrintReports().some((report) => report.key === key && (report.autoAttempted || report.attempted))) {
      return;
    }
    if (!this._inFlightOrderKeys) this._inFlightOrderKeys = new Set();
    if (this.isOrderAlreadyPrinted(key) || (legacyKey && this.isOrderAlreadyPrinted(legacyKey))) {
      return;
    }
    if (this._inFlightOrderKeys.has(key) || (legacyKey && this._inFlightOrderKeys.has(legacyKey))) {
      return;
    }

    this._inFlightOrderKeys.add(key);
    if (legacyKey) this._inFlightOrderKeys.add(legacyKey);

    this.savePrintReport(order, { autoAttempted: true });
    console.log(`[PrinterService] Auto-printing accepted order #${key}...`);
    try {
      const outcome = await this.printDualStation(order);
      if (outcome?.success) {
        this.markOrderAsPrinted(key);
        if (legacyKey) this.markOrderAsPrinted(legacyKey);
      }
      this.notifyPrintResult(outcome);
    } catch (err) {
      console.error(`[PrinterService] Auto-print failed for #${key}:`, err);
    } finally {
      this._inFlightOrderKeys.delete(key);
      if (legacyKey) this._inFlightOrderKeys.delete(legacyKey);
    }
  }

  async handleAppendedRounds(appendedList: AppendedRoundEntry[]): Promise<void> {
    if (!this.getSettings().autoPrintNewOrders || !Array.isArray(appendedList)) return;
    for (const entry of appendedList) {
      if (entry.order?.source === 'staff') {
        await this.handleStaffRounds(entry.order, entry.fromRound, entry.toRound, 'auto_print_round');
      }
    }
  }

  async handleStaffRounds(
    order: PrinterOrderContext,
    from: number,
    to: number,
    capability: string
  ): Promise<void> {
    const capabilities = resolveRuntimeSymbol<Record<string, boolean>>('staffOrderingCapabilities');
    if (!this.getSettings().autoPrintNewOrders || !capabilities?.[capability]) return;
    const settings = this.getSettings();
    const snapshot = order.detailSnapshot;
    if (!snapshot?.rounds?.length) return;
    if (!this._inFlightOrderKeys) this._inFlightOrderKeys = new Set();
    if (!this._inFlightStaffRounds) this._inFlightStaffRounds = new Set();

    const detailView = resolveRuntimeSymbol<OrderDetailViewLike>('OrderDetailView');
    const stations: PrinterStationKey[] = ['cashier', 'kitchen'];

    for (const round of snapshot.rounds.filter((r) => r.roundNumber >= from && r.roundNumber <= to)) {
      if (round.legacyContent !== undefined) continue;
      const roundKey = `${this.getTenantId()}:${order.orderId || order.key}:${round.roundNumber}`;
      if (this._inFlightStaffRounds.has(roundKey)) continue;
      this._inFlightStaffRounds.add(roundKey);
      try {
        const detailSnapshot = { schemaVersion: 1, rounds: [round], total: round.total };
        const ticket: PrinterOrderContext = {
          ...order,
          detailSnapshot,
          total: round.total,
          content: detailView ? detailView.text(detailSnapshot) : '',
          items: (order.items || []).filter((i) => Number(i.round_number) === round.roundNumber),
        };
        for (const station of stations) {
          if (!this.isStationConfigured(station, settings[station])) continue;
          const key = `staff:${this.getTenantId()}:${order.orderId || order.key}:round:${round.roundNumber}:${station}`;
          if (this.isOrderAlreadyPrinted(key) || this._inFlightOrderKeys.has(key)) continue;
          this._inFlightOrderKeys.add(key);
          try {
            if (station === 'cashier') await this.printCashierReceipt(ticket, settings.cashier);
            else await this.printKitchenTicket(ticket, settings.kitchen);
          } catch (error) {
            console.error('[StaffPrint]', { key, error });
          } finally {
            // A failed bridge may have printed partially. Retry is an explicit manual action.
            this.markOrderAsPrinted(key);
            this._inFlightOrderKeys.delete(key);
          }
        }
      } finally {
        this._inFlightStaffRounds.delete(roundKey);
      }
    }
  }

  // --- 4. PRINT DISPATCHERS ---
  async printDualStation(order: PrinterOrderContext): Promise<PrintDispatchOutcome> {
    const settings = this.getSettings();
    const stations = (['cashier', 'kitchen'] as PrinterStationKey[]).filter((station) =>
      this.isStationConfigured(station, settings[station])
    );
    if (!stations.length) return { success: false, reason: 'NO_PRINTERS_ENABLED' };
    return this.dispatchStations(order, stations, settings);
  }

  async printManual(
    orderKey: string,
    stationTarget: PrinterStationTarget = 'all'
  ): Promise<void> {
    const order = this.resolveOrder(orderKey);
    if (!order) {
      this.notifyToast(this.printText('printOrderUnavailable'), 'warning');
      return;
    }
    const settings = this.getSettings();
    const stations = (['cashier', 'kitchen'] as PrinterStationKey[]).filter(
      (station) =>
        (stationTarget === 'all' || stationTarget === station) &&
        this.isStationConfigured(station, settings[station])
    );
    if (!stations.length) {
      this.notifyToast(this.printText('printDisabledFull'), 'warning');
      return;
    }
    this.notifyToast(this.printText('printerBusyQueued'), 'info');
    this.notifyPrintResult(await this.dispatchStations(order, stations, settings));
  }

  async printFullOrder(orderKey: string): Promise<void> {
    if (!this.canPrintFullOrder()) {
      this.notifyToast('⚠️ 請先啟用收銀 Bill 與貼紙印表機', 'warning');
      return;
    }
    return this.printManual(orderKey, 'all');
  }

  async printCashierOnly(orderKey: string): Promise<void> {
    return this.printManual(orderKey, 'cashier');
  }

  async printSingleItemSticker(orderKey: string, itemIndex: number | string): Promise<void> {
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');
    const order = this.resolveOrder(orderKey);
    if (!order) {
      this.notifyToast(`❌ 找不到訂單 ${formatOrderCode(orderKey, orderCodeApi)}`);
      return;
    }
    const items = this.parseOrderItems(order, true);
    const idx = parseInt(String(itemIndex), 10);
    if (Number.isNaN(idx) || idx < 0 || idx >= items.length) {
      this.notifyToast('❌ 找不到該項餐點');
      return;
    }
    const targetItem = items[idx];
    if (!targetItem) {
      this.notifyToast('❌ 找不到該項餐點');
      return;
    }
    const settings = this.getSettings();
    const config = settings.kitchen;
    if (!this.isStationConfigured('kitchen', config)) {
      this.notifyToast('⚠️ 請先在設定中啟用印表機');
      return;
    }

    const dim = this.resolveLabelDimensions(config);
    const translate = resolveRuntimeSymbol<
      (k: string, p?: Record<string, string | number>) => string
    >('t');
    try {
      const itemLabelName =
        targetItem.name +
        ((targetItem.originalQty ?? 0) > 1 ? ` (${targetItem.unitIndex}/${targetItem.originalQty})` : '');
      this.notifyToast(`🏷️ 正在列印「${itemLabelName}」貼紙...`);
      const png = this.drawItemStickerToCanvas(
        targetItem,
        order,
        idx + 1,
        items.length,
        dim.widthMm,
        dim.heightMm,
        dim.dpi
      );
      await this.transmitReceiptBitmap(
        png,
        config,
        `Single Sticker ${formatOrderCode(order.displayKey || order.key, orderCodeApi)} (${idx + 1}/${items.length})`
      );
      const successMsg =
        (typeof translate === 'function' && translate('printSingleItemSuccess', { name: itemLabelName })) ||
        `✅ 已列印「${itemLabelName}」貼紙！`;
      this.notifyToast(successMsg);
    } catch (err) {
      console.error('[PrinterService] Single item print failed:', err);
      this.notifyToast(`❌ 列印失敗: ${(err as Error)?.message || err}`);
    }
  }

  async printItemRangeStickers(
    orderKey: string,
    startIndex: number | string,
    count: number | string,
    itemName = ''
  ): Promise<void> {
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');
    const order = this.resolveOrder(orderKey);
    if (!order) {
      this.notifyToast(`❌ 找不到訂單 ${formatOrderCode(orderKey, orderCodeApi)}`);
      return;
    }
    const items = this.parseOrderItems(order, true);
    const start = parseInt(String(startIndex), 10);
    const qty = parseInt(String(count), 10) || 1;
    if (Number.isNaN(start) || start < 0 || start >= items.length) {
      this.notifyToast('❌ 找不到該項餐點');
      return;
    }
    const settings = this.getSettings();
    const config = settings.kitchen;
    if (!this.isStationConfigured('kitchen', config)) {
      this.notifyToast('⚠️ 請先在設定中啟用印表機');
      return;
    }

    const dim = this.resolveLabelDimensions(config);
    const translate = resolveRuntimeSymbol<
      (k: string, p?: Record<string, string | number>) => string
    >('t');
    try {
      const end = Math.min(start + qty, items.length);
      const totalToPrint = end - start;
      const displayName = itemName || items[start]?.name || '';
      const printingMsg =
        (typeof translate === 'function' &&
          translate('printPortionsPrinting', { count: totalToPrint, name: displayName })) ||
        `🏷️ 正在列印「${displayName}」${totalToPrint} 張貼紙...`;
      this.notifyToast(printingMsg);

      for (let i = start; i < end; i++) {
        const it = items[i];
        if (!it) continue;
        const png = this.drawItemStickerToCanvas(
          it,
          order,
          i + 1,
          items.length,
          dim.widthMm,
          dim.heightMm,
          dim.dpi
        );
        await this.transmitReceiptBitmap(
          png,
          config,
          `Sticker ${formatOrderCode(order.displayKey || order.key, orderCodeApi)} (${i + 1}/${items.length})`
        );
      }

      const successMsg =
        (typeof translate === 'function' &&
          translate('printPortionsSuccess', { count: totalToPrint, name: displayName })) ||
        `✅ 已列印「${displayName}」${totalToPrint} 張貼紙！`;
      this.notifyToast(successMsg);
    } catch (err) {
      console.error('[PrinterService] Print range stickers failed:', err);
      this.notifyToast(`❌ 列印失敗: ${(err as Error)?.message || err}`);
    }
  }

  async printQuickModifierSticker(
    text: string,
    orderContext: Partial<PrinterOrderContext> | null = null
  ): Promise<void> {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;

    const settings = this.getSettings();
    const config = settings.kitchen;
    if (!this.isStationConfigured('kitchen', config)) {
      this.notifyToast('⚠️ 請先在設定中啟用印表機');
      return;
    }

    const dim = this.resolveLabelDimensions(config);
    const translate = resolveRuntimeSymbol<
      (k: string, p?: Record<string, string | number>) => string
    >('t');
    try {
      const printingMsg =
        (typeof translate === 'function' && translate('quickStickerPrinting')) ||
        `🏷️ 正在列印備註貼紙: 「${cleanText}」...`;
      this.notifyToast(printingMsg);
      const png = this.drawQuickNoteStickerToCanvas(
        cleanText,
        orderContext,
        dim.widthMm,
        dim.heightMm,
        dim.dpi
      );
      await this.transmitReceiptBitmap(png, config, `Quick Note Sticker: ${cleanText}`);
      const successMsg =
        (typeof translate === 'function' && translate('quickStickerSuccess', { text: cleanText })) ||
        `✅ 已出標籤: 「${cleanText}」！`;
      this.notifyToast(successMsg);
    } catch (err) {
      console.error('[PrinterService] Quick note print failed:', err);
      this.notifyToast(`❌ 列印失敗: ${(err as Error)?.message || err}`);
    }
  }

  resolveOrder(orderKey: string): PrinterOrderContext | null {
    const latestOrders = resolveRuntimeSymbol<PrinterOrderContext[]>('latestOrders');
    if (Array.isArray(latestOrders)) {
      const found = latestOrders.find((o) => o && String(o.key) === String(orderKey));
      if (found) return found;
    }
    const historyController = resolveRuntimeSymbol<{
      findOrder?: (key: string) => PrinterOrderContext | null | undefined;
    }>('posHistoryController');
    if (historyController && typeof historyController.findOrder === 'function') {
      const found = historyController.findOrder(String(orderKey));
      if (found) return found;
    }
    const reviewing = resolveRuntimeSymbol<PrinterOrderContext | null>('reviewingOrder');
    if (reviewing && String(reviewing.key) === String(orderKey)) {
      return reviewing;
    }
    return null;
  }

  resolveLabelDimensions(config: Partial<PrinterStationConfig>): LabelDimensions {
    return resolveLabelDimensions(config);
  }

  stripPrintOptionSurcharges(value: unknown): string {
    return stripPrintOptionSurcharges(value);
  }

  itemNoteKey(value: unknown, labeledOnly = false): string | null {
    return itemNoteKey(value, labeledOnly);
  }

  remainingItemNote(rawOptions: unknown, note: unknown): string {
    return remainingItemNote(rawOptions, note);
  }

  resolveOptionIdToName(val: unknown): string {
    const map = resolveRuntimeSymbol<Map<string, string>>('posOptionIdMap') ?? null;
    return resolveOptionIdToName(val, map);
  }

  extractOptionPrintText(option: unknown): string {
    return extractOptionPrintText(option);
  }

  formatPrintOptions(value: unknown): string {
    const map = resolveRuntimeSymbol<Map<string, string>>('posOptionIdMap') ?? null;
    return formatPrintOptions(value, map);
  }

  parseBundleSnapshotData(value: unknown): PrinterBundleData | PrinterBundlePortion[] | null {
    return parseBundleSnapshotData(value);
  }

  extractBundleOptions(
    bundleData: PrinterBundleData | PrinterBundlePortion[] | null | undefined
  ): Array<{ group: string; choice: string; price: number }> {
    return extractBundleOptions(bundleData);
  }

  getGlobalCustomizations(order: PrinterOrderContext | null | undefined): PrinterGlobalCustomization[] {
    if (!order) return [];
    const detailView = resolveRuntimeSymbol<OrderDetailViewLike>('OrderDetailView');
    if (detailView && detailView.isSnapshot(order.detailSnapshot)) {
      return detailView.globalChoices(order.detailSnapshot);
    }
    const legacyAdapter = resolveRuntimeSymbol<LegacyOrderAdapterLike>('LegacyOrderAdapter');
    if (legacyAdapter && typeof legacyAdapter.globalChoices === 'function') {
      return legacyAdapter.globalChoices(order);
    }
    return [];
  }

  parseOrderItems(order: PrinterOrderContext | null | undefined, expand = true): PrinterOrderItem[] {
    const detailView = resolveRuntimeSymbol<OrderDetailViewLike>('OrderDetailView');
    if (detailView && detailView.isSnapshot(order?.detailSnapshot)) {
      return detailView.printItems(order!.detailSnapshot, expand);
    }
    const legacyAdapter = resolveRuntimeSymbol<LegacyOrderAdapterLike>('LegacyOrderAdapter');
    if (legacyAdapter && typeof legacyAdapter.items === 'function' && order) {
      return legacyAdapter.items.call(this, order, expand);
    }
    return [];
  }

  // --- 5. RECEIPT & LABEL BUILDERS ---
  async printCashierReceipt(
    order: PrinterOrderContext,
    config: Partial<PrinterStationConfig>
  ): Promise<unknown> {
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');
    const code = formatOrderCode(order.displayKey || order.key, orderCodeApi);
    if (config.protocol === 'tspl') {
      const dim = this.resolveLabelDimensions(config);
      if (config.tspl_mode === 'item_stickers') {
        const items = this.parseOrderItems(order, true);
        const results: unknown[] = [];
        for (let idx = 0; idx < items.length; idx++) {
          const it = items[idx];
          if (!it) continue;
          const png = this.drawItemStickerToCanvas(
            it,
            order,
            idx + 1,
            items.length,
            dim.widthMm,
            dim.heightMm,
            dim.dpi
          );
          results.push(
            await this.transmitReceiptBitmap(
              png,
              config,
              `Sticker ${code} (${idx + 1}/${items.length})`
            )
          );
        }
        return results;
      }
      const base64Png = this.drawOrderLabelToCanvas(order, false, dim.widthMm, dim.heightMm, dim.dpi);
      return this.transmitReceiptBitmap(base64Png, config, `TSPL Label ${code}`);
    }
    const base64Png = this.drawReceiptToCanvas(order, false, config.paperWidth || 80);
    return this.transmitReceiptBitmap(base64Png, config, `Cashier ${code}`);
  }

  async printKitchenTicket(
    order: PrinterOrderContext,
    config: Partial<PrinterStationConfig>
  ): Promise<unknown> {
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');
    const code = formatOrderCode(order.displayKey || order.key, orderCodeApi);
    if (config.protocol === 'tspl') {
      const dim = this.resolveLabelDimensions(config);
      if (config.tspl_mode === 'item_stickers') {
        const items = this.parseOrderItems(order);
        const results: unknown[] = [];
        for (let idx = 0; idx < items.length; idx++) {
          const it = items[idx];
          if (!it) continue;
          const png = this.drawItemStickerToCanvas(
            it,
            order,
            idx + 1,
            items.length,
            dim.widthMm,
            dim.heightMm,
            dim.dpi
          );
          try {
            results.push(
              await this.transmitReceiptBitmap(
                png,
                config,
                `Kitchen Sticker ${code} (${idx + 1}/${items.length})`
              )
            );
          } catch (error) {
            if (error && typeof error === 'object') {
              (error as PrintErrorLike).completedCount = results.length;
            }
            throw error;
          }
        }
        return results;
      }
      const base64Png = this.drawOrderLabelToCanvas(order, true, dim.widthMm, dim.heightMm, dim.dpi);
      return this.transmitReceiptBitmap(base64Png, config, `Kitchen TSPL Label ${code}`);
    }
    const base64Png = this.drawReceiptToCanvas(order, true, config.paperWidth || 80);
    return this.transmitReceiptBitmap(base64Png, config, `Kitchen ${code}`);
  }

  async testPrint(
    stationType: PrinterStationKey | string,
    targetConfig: Partial<PrinterStationConfig> | null = null
  ): Promise<unknown> {
    const config =
      targetConfig ||
      (stationType === 'kitchen' ? this.getSettings().kitchen : this.getSettings().cashier);
    const isKitchen = stationType === 'kitchen';

    const mockOrder: PrinterOrderContext = {
      key: 'TEST-01',
      customer: '測試列印員',
      diningOption: 'dine_in',
      tableNumber: '88',
      time: new Date().toLocaleTimeString('zh-TW', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      content: '2份 x 測試招牌特餐\n   ↳ 大辣、不加蔥\n1份 x 鮮奶茶',
      total: 180,
      note: '這是一張測試列印單據，用於檢驗 TCP Socket / 藍牙 / TSPL 排版。',
      createdAt: Date.now(),
    };

    if (config.protocol === 'tspl') {
      const dim = this.resolveLabelDimensions(config);
      if (config.tspl_mode === 'item_stickers') {
        const mockItem: PrinterOrderItem = {
          name: '測試招牌特餐',
          quantity: 2,
          options: '大辣、不加蔥',
          note: '少冰',
        };
        const base64Png = this.drawItemStickerToCanvas(
          mockItem,
          mockOrder,
          1,
          2,
          dim.widthMm,
          dim.heightMm,
          dim.dpi
        );
        return this.transmitReceiptBitmap(base64Png, config, `Test-${stationType}-TSPL-Sticker`);
      }
      const base64Png = this.drawOrderLabelToCanvas(
        mockOrder,
        isKitchen,
        dim.widthMm,
        dim.heightMm,
        dim.dpi
      );
      return this.transmitReceiptBitmap(base64Png, config, `Test-${stationType}-TSPL-Label`);
    }

    const base64Png = this.drawReceiptToCanvas(mockOrder, isKitchen, config.paperWidth || 80);
    return this.transmitReceiptBitmap(base64Png, config, `Test-${stationType}`);
  }

  formatShortDateTime(
    timeStr: string | undefined | null,
    createdAt: number | string | undefined | null
  ): string {
    return formatShortDateTime(timeStr, createdAt);
  }

  wrapPrintText(
    ctx: Pick<CanvasRenderingContext2D, 'font' | 'measureText'>,
    text: unknown,
    maxWidth: number
  ): string[] {
    return wrapPrintText(ctx, text, maxWidth);
  }

  private _createCanvas(): CanvasLike {
    const doc = getDocumentObject();
    if (!doc || typeof doc.createElement !== 'function') {
      throw new Error('[PrinterService] document.createElement is unavailable');
    }
    return doc.createElement('canvas') as unknown as CanvasLike;
  }

  drawReceiptToCanvas(order: PrinterOrderContext, isKitchen: boolean, paperWidth = 80): string {
    const brandName = resolveRuntimeSymbol<string>('currentTenantBrandName');
    const translate = resolveRuntimeSymbol<
      (k: string, p?: Record<string, string | number>) => string
    >('t');
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');

    return drawReceiptToCanvas(order, isKitchen, paperWidth, {
      createCanvas: () => this._createCanvas(),
      getBrandName: (ord) =>
        String(brandName || ord.storeName || ord.tenantName || ''),
      getGlobalCustomizations: (ord) => this.getGlobalCustomizations(ord),
      parseOrderItems: (ord, expand) => this.parseOrderItems(ord, expand),
      translate: typeof translate === 'function' ? translate : undefined,
      orderCode: orderCodeApi ?? null,
    });
  }

  drawPaidStamp(
    ctx: Partial<CanvasRenderingContext2D>,
    cx: number,
    cy: number,
    paperWidth = 80,
    style: 'square' | 'circle' = 'square'
  ): void {
    drawPaidStamp(ctx, cx, cy, paperWidth, style);
  }

  drawRoundRectPath(
    ctx: Partial<CanvasRenderingContext2D>,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    drawRoundRectPath(ctx, x, y, w, h, r);
  }

  drawDashedLine(
    ctx: Pick<
      CanvasRenderingContext2D,
      'save' | 'restore' | 'lineWidth' | 'setLineDash' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke'
    >,
    x1: number,
    x2: number,
    y: number
  ): void {
    drawDashedLine(ctx, x1, x2, y);
  }

  drawOrderLabelToCanvas(
    order: PrinterOrderContext,
    isKitchen: boolean,
    widthMm = 100,
    heightMm = 150,
    dpi = 203
  ): string {
    const brandName = resolveRuntimeSymbol<string>('currentTenantBrandName');
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');
    return drawOrderLabelToCanvas(order, isKitchen, widthMm, heightMm, dpi, {
      createCanvas: () => this._createCanvas(),
      getBrandName: () => String(brandName || ''),
      parseOrderItems: (ord, expand) => this.parseOrderItems(ord, expand),
      orderCode: orderCodeApi ?? null,
    });
  }

  drawStickerLayout(
    header: string,
    body: string,
    footer: string,
    widthMm: number,
    heightMm: number,
    dpi: number,
    sizes: [number, number, number]
  ): string {
    return drawStickerLayout(header, body, footer, widthMm, heightMm, dpi, sizes, () =>
      this._createCanvas()
    );
  }

  drawItemStickerToCanvas(
    item: PrinterOrderItem,
    orderContext: PrinterOrderContext,
    itemIdx: number,
    totalItems: number,
    widthMm = 40,
    heightMm = 30,
    dpi = 203
  ): string {
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');
    return drawItemStickerToCanvas(item, orderContext, itemIdx, totalItems, widthMm, heightMm, dpi, {
      createCanvas: () => this._createCanvas(),
      orderCode: orderCodeApi ?? null,
    });
  }

  drawQuickNoteStickerToCanvas(
    text: string,
    orderContext: Partial<PrinterOrderContext> | null = null,
    widthMm = 40,
    heightMm = 30,
    dpi = 203
  ): string {
    const brandName = resolveRuntimeSymbol<string>('currentTenantBrandName');
    const orderCodeApi = resolveRuntimeSymbol<OrderCodeFormatter>('OrderCode');
    return drawQuickNoteStickerToCanvas(text, orderContext, widthMm, heightMm, dpi, {
      createCanvas: () => this._createCanvas(),
      getBrandName: () => String(brandName || ''),
      orderCode: orderCodeApi ?? null,
    });
  }

  async transmitReceiptBitmap(
    base64Png: string,
    config: Partial<PrinterStationConfig>,
    logTitle: string
  ): Promise<unknown> {
    return this.enqueuePrintTask(async () =>
      transmitBitmapPayload(base64Png, config, logTitle, {
        checkIsNative: () => this.checkIsNative(),
        getPlugin: () => this.getPlugin(),
        setIsNative: (isNative) => {
          this.isNative = isNative;
        },
        openBrowserPreview: (png, title, targetInfo, portOrType) =>
          this.openBrowserPreview(png, title, targetInfo, portOrType),
      })
    );
  }

  async testConnection(config: Partial<PrinterStationConfig>): Promise<unknown> {
    return testStationConnection(config, {
      checkIsNative: () => this.checkIsNative(),
      getPlugin: () => this.getPlugin(),
      setIsNative: (isNative) => {
        this.isNative = isNative;
      },
      getPairedBluetoothDevices: () => this.getPairedBluetoothDevices(),
    });
  }

  openBrowserPreview(
    base64Png: string,
    title: string,
    targetInfo: string,
    portOrType: string
  ): void {
    openBrowserPreview(base64Png, title, targetInfo, portOrType, getWindowObject());
  }
}

export function createPrinterService(): PrinterService {
  return new PrinterService();
}

export const printerService = createPrinterService();
