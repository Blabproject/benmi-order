export type PrinterInterfaceType = 'network' | 'bluetooth';
export type PrinterProtocol = 'esc_pos' | 'tspl';
export type TsplLabelSize = '100x150' | '76x130' | '50x30' | '40x30' | 'custom';
export type TsplMode = 'summary' | 'item_stickers';
export type PrinterStationKey = 'cashier' | 'kitchen';
export type PrinterStationTarget = 'all' | PrinterStationKey;

export interface PrinterStationConfig {
  enabled: boolean;
  interface_type: PrinterInterfaceType;
  protocol: PrinterProtocol;
  tspl_label_size: TsplLabelSize | string;
  tspl_custom_width_mm: number;
  tspl_custom_height_mm: number;
  tspl_mode: TsplMode | string;
  tspl_dpi: number;
  tspl_x_offset_mm: number;
  tspl_y_offset_mm: number;
  ip: string;
  port: number;
  mac_address: string;
  device_name: string;
  paperWidth: number;
  feedBeforeCutMm: number;
  autoCut: boolean;
}

export interface PrinterSettings {
  autoPrintNewOrders: boolean;
  autoAcceptNewOrders: boolean;
  cashier: PrinterStationConfig;
  kitchen: PrinterStationConfig;
}

export interface PrinterSettingsInput {
  autoPrintNewOrders?: boolean;
  autoAcceptNewOrders?: boolean;
  cashier?: Partial<PrinterStationConfig>;
  kitchen?: Partial<PrinterStationConfig>;
}

export interface PrintCapabilities {
  bill: boolean;
  stickers: boolean;
}

export interface LabelDimensions {
  widthMm: number;
  heightMm: number;
  dpi: 203 | 300;
  xOffsetMm: number;
  yOffsetMm: number;
}

export type PrintPartState = 'queued' | 'sending' | 'sent' | 'failed' | 'uncertain' | 'verified';

export interface PrintStationReportEntry {
  state: PrintPartState;
}

export interface PrintReport {
  key: string;
  displayKey: string;
  updatedAt: number;
  attempted?: boolean;
  autoAttempted?: boolean;
  requiredStations?: PrinterStationKey[];
  stations: Partial<Record<PrinterStationKey, PrintStationReportEntry>>;
}

export interface PrintReportPatch {
  displayKey?: string;
  attempted?: boolean;
  autoAttempted?: boolean;
  requiredStations?: PrinterStationKey[];
  stations?: Partial<Record<PrinterStationKey, PrintStationReportEntry>>;
}

export interface PrintErrorLike extends Error {
  code?: string;
  completedCount?: number;
}

export interface PrintStationDispatchResult {
  station: PrinterStationKey;
  result?: unknown;
  error?: PrintErrorLike | unknown;
}

export interface PrintDispatchOutcome {
  success: boolean;
  reason?: string;
  results?: PrintStationDispatchResult[];
}

export interface BluetoothDeviceInfo {
  name: string;
  address: string;
  type?: number;
}

export interface BluetoothDevicesResult {
  supported?: boolean;
  enabled?: boolean;
  devices: BluetoothDeviceInfo[];
}

export interface NativeBluetoothPrintPayload {
  macAddress: string;
  base64Image: string;
  protocol: string;
  paperWidth: number;
  autoCut: boolean;
  feedBeforeCutMm: number;
  labelWidthMm: number;
  labelHeightMm: number;
  dpi: number;
  xOffsetMm: number;
  yOffsetMm: number;
  connectTimeoutMs: number;
  writeIdleTimeoutMs: number;
}

export interface NativeNetworkPrintPayload {
  ip: string;
  port: number;
  base64Image: string;
  protocol: string;
  paperWidth: number;
  autoCut: boolean;
  feedBeforeCutMm: number;
  labelWidthMm: number;
  labelHeightMm: number;
  dpi: number;
  xOffsetMm: number;
  yOffsetMm: number;
  timeoutMs: number;
}

export interface ThermalPrinterNativePlugin {
  getPairedBluetoothDevices?: () => Promise<BluetoothDevicesResult>;
  printBluetooth?: (payload: NativeBluetoothPrintPayload) => Promise<unknown>;
  printBitmap?: (payload: NativeNetworkPrintPayload) => Promise<unknown>;
  testBluetoothConnection?: (payload: { macAddress: string }) => Promise<unknown>;
  testConnection?: (payload: { ip: string; port: number; timeoutMs: number }) => Promise<unknown>;
}

export interface PrinterOptionObject {
  groupId?: string;
  label?: string | null;
  value?: string | number | null;
  choice?: string | null;
  name?: string | null;
  group?: string;
  price?: number;
}

export type PrinterOptionEntry = string | PrinterOptionObject;

export interface PrinterGlobalCustomization {
  label?: string;
  value: string;
}

export interface PrinterBundleModifier {
  name?: string;
  price?: number | string;
}

export interface PrinterBundleItem {
  name?: string;
  item_name?: string;
  quantity?: number | string;
  surcharge?: number | string;
  modifiers?: PrinterBundleModifier[];
}

export interface PrinterBundleGroup {
  groupName?: string;
  group_name?: string;
  items?: PrinterBundleItem[];
}

export interface PrinterBundlePortion {
  portionIndex?: number;
  groups?: PrinterBundleGroup[];
}

export interface PrinterBundleData {
  portions?: PrinterBundlePortion[];
}

export interface PrinterOrderItem {
  name: string;
  quantity: number;
  price?: string | number;
  options?: string;
  note?: string;
  round?: string;
  originalQty?: number;
  unitIndex?: number;
}

export interface PrinterOrderRound {
  roundNumber: number;
  total?: number;
  legacyContent?: unknown;
  [key: string]: unknown;
}

export interface PrinterOrderSnapshot {
  schemaVersion?: number;
  rounds?: PrinterOrderRound[];
  total?: number;
  [key: string]: unknown;
}

export interface PrinterOrderContext {
  key: string;
  displayKey?: string;
  legacyKey?: string | null;
  orderId?: string;
  status?: string;
  source?: string;
  customer?: string;
  storeName?: string;
  tenantName?: string;
  diningOption?: string;
  tableNumber?: string | number;
  time?: string;
  createdAt?: number | string;
  content?: string;
  total?: number;
  note?: string;
  takeawayAddOnRound?: number;
  round_count?: number;
  roundCount?: number;
  payment?: { status?: string } | null;
  payment_status?: string;
  paymentStatus?: string;
  detailSnapshot?: PrinterOrderSnapshot | null;
  items?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface AppendedRoundEntry {
  order?: PrinterOrderContext;
  fromRound: number;
  toRound: number;
}

export interface CanvasLike {
  width: number;
  height: number;
  getContext: (type: '2d') => CanvasRenderingContext2D | null;
  toDataURL: (type?: string) => string;
}

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  autoPrintNewOrders: false,
  autoAcceptNewOrders: false,
  cashier: {
    enabled: true,
    interface_type: 'network',
    protocol: 'esc_pos',
    tspl_label_size: '100x150',
    tspl_custom_width_mm: 100,
    tspl_custom_height_mm: 150,
    tspl_mode: 'summary',
    tspl_dpi: 203,
    tspl_x_offset_mm: 0,
    tspl_y_offset_mm: 0,
    ip: '192.168.1.100',
    port: 9100,
    mac_address: '',
    device_name: '',
    paperWidth: 80,
    feedBeforeCutMm: 80,
    autoCut: true,
  },
  kitchen: {
    enabled: true,
    interface_type: 'network',
    protocol: 'tspl',
    tspl_label_size: '40x30',
    tspl_custom_width_mm: 40,
    tspl_custom_height_mm: 30,
    tspl_mode: 'item_stickers',
    tspl_dpi: 203,
    tspl_x_offset_mm: 0,
    tspl_y_offset_mm: 0,
    ip: '192.168.1.101',
    port: 9100,
    mac_address: '',
    device_name: '',
    paperWidth: 80,
    feedBeforeCutMm: 80,
    autoCut: true,
  },
};
