import { resolveLabelDimensions } from './formatting';
import type {
  BluetoothDevicesResult,
  PrinterStationConfig,
  ThermalPrinterNativePlugin,
} from './types';

interface CapacitorWindowLike {
  Capacitor?: {
    isPluginAvailable?: (name: string) => boolean;
    Plugins?: {
      ThermalPrinter?: ThermalPrinterNativePlugin;
    };
  };
  open?: (url?: string, target?: string) => Window | null;
}

export function checkIsNative(win: CapacitorWindowLike | undefined): boolean {
  if (!win) return false;
  return Boolean(
    win.Capacitor &&
      ((typeof win.Capacitor.isPluginAvailable === 'function' &&
        win.Capacitor.isPluginAvailable('ThermalPrinter')) ||
        (win.Capacitor.Plugins && win.Capacitor.Plugins.ThermalPrinter))
  );
}

export function getNativePlugin(win: CapacitorWindowLike | undefined): ThermalPrinterNativePlugin | null {
  if (win && win.Capacitor && win.Capacitor.Plugins) {
    return win.Capacitor.Plugins.ThermalPrinter ?? null;
  }
  return null;
}

export function openBrowserPreview(
  base64Png: string,
  title: string,
  targetInfo: string,
  portOrType: string,
  win: CapacitorWindowLike | undefined
): void {
  if (!win || typeof win.open !== 'function') return;
  const previewWindow = win.open('', '_blank');
  if (previewWindow && previewWindow.document) {
    previewWindow.document.write(`
          <html>
            <head><title>Print Preview - ${title}</title></head>
            <body style="background:#1e293b; color:#fff; font-family:sans-serif; display:flex; flex-direction:column; align-items:center; padding:20px;">
              <h3>🖨️ Thermal Print Simulation (${title})</h3>
              <p style="color:#94a3b8;">Target: <b>${targetInfo}</b> | <span style="background:#059669; color:#fff; padding:2px 8px; border-radius:4px;">${portOrType || ''}</span></p>
              <div style="background:#fff; padding:10px; border-radius:8px; box-shadow:0 4px 12px rgba(0,0,0,0.5); max-width:90%;">
                <img src="${base64Png}" style="display:block; max-width:100%; height:auto;" />
              </div>
            </body>
          </html>
        `);
    if (typeof previewWindow.document.close === 'function') {
      previewWindow.document.close();
    }
  }
}

export interface TransportRuntimeDeps {
  getWindow: () => CapacitorWindowLike | undefined;
  checkIsNative: () => boolean;
  getPlugin: () => ThermalPrinterNativePlugin | null;
  setIsNative: (isNative: boolean) => void;
  openBrowserPreview: (
    base64Png: string,
    title: string,
    targetInfo: string,
    portOrType: string
  ) => void;
  getPairedBluetoothDevices: () => Promise<BluetoothDevicesResult>;
}

export async function fetchPairedBluetoothDevices(
  deps: Pick<TransportRuntimeDeps, 'checkIsNative' | 'getPlugin' | 'setIsNative'>
): Promise<BluetoothDevicesResult> {
  const plugin = deps.getPlugin();
  const isNative = deps.checkIsNative();
  deps.setIsNative(isNative);

  if (isNative && plugin && typeof plugin.getPairedBluetoothDevices === 'function') {
    try {
      return await plugin.getPairedBluetoothDevices();
    } catch (e) {
      console.error('[PrinterService] Failed to get paired Bluetooth devices:', e);
      throw e;
    }
  }

  // Browser fallback simulated devices
  return {
    supported: false,
    enabled: false,
    devices: [
      { name: 'Xprinter XP-58IIH (Simulated)', address: '00:11:22:33:44:55', type: 1 },
      { name: 'Epson TM-T88VI-BT (Simulated)', address: 'AA:BB:CC:DD:EE:FF', type: 1 },
    ],
  };
}

export async function transmitBitmapPayload(
  base64Png: string,
  config: Partial<PrinterStationConfig>,
  logTitle: string,
  deps: Pick<
    TransportRuntimeDeps,
    'checkIsNative' | 'getPlugin' | 'setIsNative' | 'openBrowserPreview'
  >
): Promise<unknown> {
  const interfaceType = config.interface_type || 'network';
  const protocol = config.protocol || 'esc_pos';
  const dim = resolveLabelDimensions(config);
  const paperWidth = parseInt(String(config.paperWidth ?? ''), 10) || 80;
  const autoCut = config.autoCut !== false;
  const plugin = deps.getPlugin();
  const isNative = deps.checkIsNative();
  deps.setIsNative(isNative);

  if (interfaceType === 'bluetooth') {
    const macAddress = (config.mac_address || '').trim();
    const deviceName = config.device_name || macAddress || 'Bluetooth Printer';

    if (!macAddress) {
      throw new Error('未選擇藍牙印表機 (Please select a paired Bluetooth printer)');
    }

    if (isNative && plugin && typeof plugin.printBluetooth === 'function') {
      console.log(
        `[PrinterService] 📡 Transmitting ${protocol.toUpperCase()} raster bitmap via Native Bluetooth SPP [${deviceName} (${macAddress})]...`
      );
      const btPayload = {
        macAddress,
        base64Image: base64Png,
        protocol,
        paperWidth,
        autoCut,
        feedBeforeCutMm: Number(config.feedBeforeCutMm) || 80,
        labelWidthMm: dim.widthMm,
        labelHeightMm: dim.heightMm,
        dpi: dim.dpi,
        xOffsetMm: dim.xOffsetMm,
        yOffsetMm: dim.yOffsetMm,
        connectTimeoutMs: 8000,
        writeIdleTimeoutMs: 10000,
      };
      // Native owns cancellation and bounded retries before the first
      // byte. Racing the promise here would leave an old job transmitting.
      const res = await plugin.printBluetooth(btPayload);
      console.log(`[PrinterService] ✅ Native Bluetooth print success for [${logTitle}]:`, res);
      return res;
    }

    console.log(
      `[PrinterService] 🌐 Browser Simulator: Print job generated for [${logTitle}] -> Bluetooth ${deviceName} (${macAddress}) [${protocol.toUpperCase()}]`
    );
    deps.openBrowserPreview(
      base64Png,
      logTitle,
      `Bluetooth: ${deviceName} (${macAddress})`,
      `Protocol: ${protocol.toUpperCase()}`
    );
    return { success: true, simulated: true, interface: 'bluetooth', protocol, macAddress };
  }

  // Network TCP Socket
  const ip = (config.ip || '').trim();
  const port = parseInt(String(config.port ?? ''), 10) || 9100;

  if (!ip) {
    throw new Error('未設定印表機 IP 位址 (No printer IP address configured)');
  }

  if (isNative && plugin && typeof plugin.printBitmap === 'function') {
    console.log(
      `[PrinterService] 🚀 Transmitting ${protocol.toUpperCase()} raster bitmap via Native TCP Socket ${ip}:${port}...`
    );
    const res = await plugin.printBitmap({
      ip,
      port,
      base64Image: base64Png,
      protocol,
      paperWidth,
      autoCut,
      feedBeforeCutMm: Number(config.feedBeforeCutMm) || 80,
      labelWidthMm: dim.widthMm,
      labelHeightMm: dim.heightMm,
      dpi: dim.dpi,
      xOffsetMm: dim.xOffsetMm,
      yOffsetMm: dim.yOffsetMm,
      timeoutMs: 5000,
    });
    console.log(`[PrinterService] ✅ Native print success for [${logTitle}]:`, res);
    return res;
  }

  console.log(
    `[PrinterService] 🌐 Browser Simulator: Print job generated for [${logTitle}] -> ${ip}:${port} [${protocol.toUpperCase()}]`
  );
  deps.openBrowserPreview(
    base64Png,
    logTitle,
    `Network IP: ${ip}:${port}`,
    `Protocol: ${protocol.toUpperCase()}`
  );
  return { success: true, simulated: true, interface: 'network', protocol, ip, port };
}

export async function testStationConnection(
  config: Partial<PrinterStationConfig>,
  deps: Pick<
    TransportRuntimeDeps,
    'checkIsNative' | 'getPlugin' | 'setIsNative' | 'getPairedBluetoothDevices'
  >
): Promise<unknown> {
  const interfaceType = config.interface_type || 'network';
  const plugin = deps.getPlugin();
  const isNative = deps.checkIsNative();
  deps.setIsNative(isNative);

  if (interfaceType === 'bluetooth') {
    const macAddress = (config.mac_address || '').trim();
    if (!macAddress) throw new Error('未選擇藍牙印表機 (No Bluetooth printer selected)');
    if (isNative && plugin && typeof plugin.testBluetoothConnection === 'function') {
      try {
        return await plugin.testBluetoothConnection({ macAddress });
      } catch (btErr) {
        if (
          String((btErr as Error)?.message || btErr).includes('BLUETOOTH_CONNECT') &&
          typeof plugin.getPairedBluetoothDevices === 'function'
        ) {
          await deps.getPairedBluetoothDevices();
          return await plugin.testBluetoothConnection({ macAddress });
        }
        throw btErr;
      }
    }
    return { success: true, simulated: true, macAddress };
  }

  const ip = (config.ip || '').trim();
  const port = parseInt(String(config.port ?? ''), 10) || 9100;
  if (!ip) throw new Error('未輸入印表機 IP (No printer IP entered)');
  if (isNative && plugin && typeof plugin.testConnection === 'function') {
    return await plugin.testConnection({ ip, port, timeoutMs: 2500 });
  }
  return { success: true, simulated: true, ip, port };
}
