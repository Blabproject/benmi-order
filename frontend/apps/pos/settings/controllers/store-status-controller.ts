import { getPosStoreBusinessDateStr, isStoreClosedExpired, type OperatingShift } from '../store-status-logic';
import type { PosStoreStatus } from '../settings-store';
import {
  byId,
  getHost,
  getTenantId,
  getWorkerBase,
  settingsApiFetch,
  settingsState,
  showSettingsToast,
  syncStoreSnapshot,
  tr
} from './shared';

export interface StoreStatusControllerDeps {
  createDefaultOperatingHours: () => Record<number, OperatingShift[]>;
  loadOperatingHours: () => Promise<void>;
  loadRestaurantTablesSetting: () => Promise<void>;
  renderLanguageSetting: () => void;
  renderDineInSetting: () => void;
  renderReportsSetting: () => void;
  renderPaymentMethodsSetting: (methods?: string[], linePayConfigured?: boolean) => void;
  renderStorePairingSection: () => void;
  loadPOSPrinterSettings: () => void;
  switchSettingTab: (cardId: string) => void;
  resetStorePinChangeForm: (preserveOrigin?: boolean) => void;
}

export function isMenuScheduleFeatureEnabled(): boolean {
  const feats = settingsState.currentTenantFeatures;
  return Array.isArray(feats) && feats.includes('menu_schedule');
}

export function hasDineInFeatureEnabled(): boolean {
  const host = getHost();
  const feats = settingsState.currentTenantFeatures;
  return (
    (Array.isArray(feats) && (feats.includes('dine_in') || feats.includes('table_qr_ordering'))) ||
    Boolean(host.hasTableQrOrdering) ||
    Boolean(host.staffOrderingCapabilities?.tables_read)
  );
}

export function isMenuScheduleWorkspaceAvailable(): boolean {
  return isMenuScheduleFeatureEnabled() || hasDineInFeatureEnabled();
}

export function toggleStoreStatusMenu(e?: Event): void {
  if (e) e.stopPropagation();
  const dd = byId('store-status-dropdown');
  if (dd) dd.classList.toggle('open');
}

export function renderStoreStatusUI(status?: string): void {
  let resolved = status || 'open';
  if (typeof resolved === 'string' && resolved.startsWith('closed:')) {
    settingsState.rawStoreStatus = resolved;
    const closedDate = resolved.slice(7).trim();
    if (
      isStoreClosedExpired(
        closedDate,
        new Date(),
        settingsState.storeOperatingHours,
        settingsState.currentAutoOpenBeforeMinutes
      )
    ) {
      resolved = 'open';
      settingsState.rawStoreStatus = 'open';
    } else {
      resolved = 'closed';
    }
  } else {
    settingsState.rawStoreStatus = resolved;
  }

  const normalized: PosStoreStatus =
    resolved === 'busy' || resolved === 'paused' || resolved === 'closed' ? resolved : 'open';
  settingsState.currentStoreStatus = normalized;
  syncStoreSnapshot();

  const btn = byId('store-status-btn');
  const label = byId('store-status-label');
  if (btn) {
    btn.className = `store-status-pill ${normalized}`;
  }

  const labelKey =
    normalized === 'busy'
      ? 'statusBusy'
      : normalized === 'paused'
        ? 'statusPaused'
        : normalized === 'closed'
          ? 'statusClosed'
          : 'statusOpen';

  if (label) {
    label.innerText = tr(labelKey);
  }
  const mobileSub = byId('sidebar-mobile-sub');
  if (mobileSub) {
    mobileSub.innerText = tr(labelKey);
  }

  document.querySelectorAll<HTMLElement>('.status-option').forEach(opt => {
    opt.classList.toggle('active', opt.dataset.status === normalized);
  });

  document.querySelectorAll<HTMLElement>('.status-select-box').forEach(box => {
    const pressed = box.id === `status-box-${normalized}`;
    box.classList.toggle('active', pressed);
    box.setAttribute('aria-pressed', String(pressed));
  });
}

export function renderStorePrepTimeUI(mins?: number): void {
  if (typeof mins === 'number') settingsState.currentPrepTimeMinutes = mins;
  syncStoreSnapshot();
  const current = settingsState.currentPrepTimeMinutes;
  const label = tr('prepTimeMin', { n: current }) || `${current} 分鐘`;
  const badge1 = byId('store-preptime-current-badge');
  const badge2 = byId('setting-preptime-badge');
  if (badge1) badge1.textContent = label;
  if (badge2) badge2.textContent = label;

  document.querySelectorAll<HTMLElement>('.preptime-chip, .setting-preptime-btn').forEach(btn => {
    const val = btn.dataset.minutes;
    if (val === 'custom') {
      const isPreset = [5, 10, 15, 20, 30, 45, 60].includes(current);
      btn.classList.toggle('active', !isPreset);
    } else {
      btn.classList.toggle('active', Number(val) === current);
    }
  });
}

export async function setStorePrepTime(minsInput: number | string, e?: Event): Promise<void> {
  if (e) e.stopPropagation();
  let mins = Number.parseInt(String(minsInput), 10);
  if (Number.isNaN(mins) || mins < 0) mins = 5;
  if (mins > 180) mins = 180;

  const prev = settingsState.currentPrepTimeMinutes;
  renderStorePrepTimeUI(mins);

  try {
    const tenantId = getTenantId();
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prepTimeMinutes: mins })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    showSettingsToast(tr('prepTimeSaved', { n: mins }) || `已更新備餐時間為 ${mins} 分鐘`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    alert(`${tr('saveFail', '儲存失敗: ')}${msg}`);
    renderStorePrepTimeUI(prev);
  }
}

export function openCustomPrepTimePrompt(e?: Event): void {
  if (e) e.stopPropagation();
  const input = prompt(
    tr('prepTimePrompt', '請輸入預估出餐時間（分鐘，0-180）:'),
    String(settingsState.currentPrepTimeMinutes)
  );
  if (input !== null) {
    const parsed = Number.parseInt(input.trim(), 10);
    if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 180) {
      void setStorePrepTime(parsed);
    } else {
      alert(tr('prepTimeInvalid', '請輸入 0 至 180 之間的有效分鐘數'));
    }
  }
}

export function renderAutoOpenBeforeMinutesUI(mins?: number): void {
  if (typeof mins === 'number') settingsState.currentAutoOpenBeforeMinutes = mins;
  syncStoreSnapshot();
  const current = settingsState.currentAutoOpenBeforeMinutes;
  const badge = byId('setting-auto-reopen-badge');
  if (badge) {
    if (current === 0) {
      badge.textContent = tr('autoReopenOnTimeBadge', '準時開門');
    } else if (current % 60 === 0) {
      const hours = current / 60;
      badge.textContent = tr('autoReopenHourBadge', { n: hours }) || `${hours} 小時`;
    } else {
      badge.textContent = tr('autoReopenMinBadge', { n: current }) || `${current} 分鐘`;
    }
  }

  document.querySelectorAll<HTMLElement>('.auto-reopen-chip').forEach(btn => {
    const val = btn.dataset.minutes;
    if (val === 'custom') {
      const isPreset = [0, 30, 60, 120].includes(current);
      btn.classList.toggle('active', !isPreset);
    } else {
      btn.classList.toggle('active', Number(val) === current);
    }
  });
}

export async function setAutoOpenBeforeMinutes(minsInput: number | string, e?: Event): Promise<void> {
  if (e) e.stopPropagation();
  let mins = Number.parseInt(String(minsInput), 10);
  if (Number.isNaN(mins) || mins < 0) mins = 60;
  if (mins > 360) mins = 360;

  const prev = settingsState.currentAutoOpenBeforeMinutes;
  renderAutoOpenBeforeMinutesUI(mins);
  renderStoreStatusUI(settingsState.rawStoreStatus || settingsState.currentStoreStatus);

  try {
    const tenantId = getTenantId();
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoOpenBeforeMinutes: mins })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    const timeLabel =
      mins === 0
        ? tr('autoReopenOnTimeBadge', '準時開門')
        : mins % 60 === 0
          ? tr('autoReopenHourBadge', { n: mins / 60 }) || `${mins / 60} 小時`
          : tr('autoReopenMinBadge', { n: mins }) || `${mins} 分鐘`;
    showSettingsToast(tr('autoReopenSaved', { t: timeLabel }) || `已更新自動恢復時間為營業前 ${timeLabel}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    alert(`${tr('saveFail', '儲存失敗: ')}${msg}`);
    renderAutoOpenBeforeMinutesUI(prev);
    renderStoreStatusUI(settingsState.rawStoreStatus || settingsState.currentStoreStatus);
  }
}

export function openCustomAutoReopenPrompt(e?: Event): void {
  if (e) e.stopPropagation();
  const input = prompt(
    tr('autoReopenPrompt', '請輸入營業前多久自動開放接單（分鐘，0-360）:'),
    String(settingsState.currentAutoOpenBeforeMinutes)
  );
  if (input !== null) {
    const parsed = Number.parseInt(input.trim(), 10);
    if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 360) {
      void setAutoOpenBeforeMinutes(parsed);
    } else {
      alert(tr('autoReopenInvalid', '請輸入 0 至 360 之間的有效分鐘數'));
    }
  }
}

export async function setStoreStatus(newStatus: string): Promise<void> {
  if (!['open', 'busy', 'paused', 'closed'].includes(newStatus)) return;
  const dd = byId('store-status-dropdown');
  if (dd) dd.classList.remove('open');
  if (typeof settingsState.rawStoreStatus === 'string' && settingsState.rawStoreStatus.startsWith('closed:')) {
    renderStoreStatusUI(settingsState.rawStoreStatus);
  }
  if (newStatus === settingsState.currentStoreStatus) return;

  const prevStatus = settingsState.rawStoreStatus || settingsState.currentStoreStatus;
  const optimisticStatus =
    newStatus === 'closed'
      ? `closed:${getPosStoreBusinessDateStr(new Date(), settingsState.storeOperatingHours)}`
      : newStatus;
  renderStoreStatusUI(optimisticStatus);

  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${getTenantId()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ storeStatus: newStatus })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    const saved = (await res.json().catch(() => null)) as { rawStoreStatus?: string; storeStatus?: string } | null;
    if (saved && (saved.rawStoreStatus || saved.storeStatus)) {
      renderStoreStatusUI(saved.rawStoreStatus || saved.storeStatus);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
    renderStoreStatusUI(prevStatus);
  }
}

export function ensureParsedOperatingHours(
  raw: unknown,
  createDefaultOperatingHours: () => Record<number, OperatingShift[]>
): Record<number, OperatingShift[]> {
  let target: unknown = raw;
  if (!target) return createDefaultOperatingHours();
  if (typeof target === 'string') {
    const rawStr = target;
    try {
      target = JSON.parse(rawStr);
    } catch {
      const match = rawStr.match(/(\d{1,2}:\d{2})\s*[-~至到]\s*(\d{1,2}:\d{2})/);
      const start = match?.[1] ? match[1].padStart(5, '0') : '11:00';
      const end = match?.[2] ? match[2].padStart(5, '0') : '21:00';
      const res: Record<number, OperatingShift[]> = {};
      for (let i = 0; i < 7; i++) res[i] = [{ start, end }];
      return res;
    }
  }
  if (typeof target === 'object' && target !== null) {
    const obj = target as Record<string | number, unknown>;
    const res: Record<number, OperatingShift[]> = {};
    for (let i = 0; i < 7; i++) {
      const s = obj[i] || obj[String(i)] || [];
      res[i] = Array.isArray(s) ? (s as OperatingShift[]) : [];
    }
    return res;
  }
  return createDefaultOperatingHours();
}

export async function loadStoreStatus(
  deps: StoreStatusControllerDeps,
  options: { background?: boolean } = {}
): Promise<void> {
  const isBackground = Boolean(options && options.background);
  const tenantId = getTenantId();
  const host = getHost();
  const workerBase = getWorkerBase();

  try {
    const res = await settingsApiFetch(`${workerBase}/api/config?tenant_id=${tenantId}&_t=${Date.now()}`);
    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>;
      if (getTenantId() !== tenantId) return;
      if (data.liffId !== undefined) {
        settingsState.currentTenantLiffId = typeof data.liffId === 'string' ? data.liffId.trim() : '';
        host.__posConfigLiffResolved = true;
        host.__posLiffTenantId = tenantId;
      }
      if (data.rawStoreStatus || data.storeStatus) {
        const rawVal = String(data.rawStoreStatus || data.storeStatus);
        settingsState.rawStoreStatus = rawVal;
        settingsState.currentStoreStatus =
          data.storeStatus === 'busy' || data.storeStatus === 'paused' || data.storeStatus === 'closed'
            ? data.storeStatus
            : rawVal === 'busy' || rawVal === 'paused' || rawVal === 'closed'
              ? rawVal
              : 'open';
      }
      if (data.allowScheduledPickup !== undefined) {
        settingsState.allowScheduledPickup = Boolean(data.allowScheduledPickup);
      }
      if (data.allowDineIn !== undefined) {
        settingsState.allowDineIn = Boolean(data.allowDineIn);
      }
      if (data.features) {
        settingsState.currentTenantFeatures = Array.isArray(data.features)
          ? (data.features as string[])
          : typeof data.features === 'string'
            ? (JSON.parse(data.features) as string[])
            : [];
        host.__posFeaturesResolved = true;
        if (
          typeof host.isPosWebLoginEnabled === 'function' &&
          host.isPosWebLoginEnabled() &&
          typeof host.getPosSessionToken === 'function' &&
          !host.getPosSessionToken()
        ) {
          host.lockPosForLogin?.(getTenantId());
        }
        host.syncPOSSettingsView?.();
        void host.TakeawayPOS?.refresh();
      }
      if (data.prepTimeMinutes !== undefined) {
        settingsState.currentPrepTimeMinutes = Number(data.prepTimeMinutes);
      }
      if (data.autoOpenBeforeMinutes !== undefined) {
        settingsState.currentAutoOpenBeforeMinutes = Number(data.autoOpenBeforeMinutes);
      }
      if (Array.isArray(data.paymentMethods)) {
        settingsState.currentPaymentMethods = data.paymentMethods as string[];
      }
      if (typeof host.setTenantLocaleConfig === 'function') {
        host.setTenantLocaleConfig(
          typeof data.locale === 'string' ? data.locale : 'zh-TW',
          Array.isArray(data.supportedLocales) ? (data.supportedLocales as string[]) : undefined,
          typeof data.i18nEnabled === 'boolean' ? data.i18nEnabled : undefined
        );
      }
      if (!isBackground) {
        settingsState.storeOperatingHours = ensureParsedOperatingHours(
          data.operatingHours,
          deps.createDefaultOperatingHours
        );
        settingsState.storeScheduleRevision = data.scheduleRevision;
      }
      if (data.features && typeof data.allowDineIn === 'boolean') {
        host.syncLiveDiningFilter?.(data.allowDineIn, settingsState.currentTenantFeatures);
      }
      syncStoreSnapshot();
    }
  } catch (e) {
    console.error('loadStoreStatus error:', e);
  }

  renderStoreStatusUI(settingsState.rawStoreStatus || settingsState.currentStoreStatus);
  renderStorePrepTimeUI(settingsState.currentPrepTimeMinutes);
  renderAutoOpenBeforeMinutesUI(settingsState.currentAutoOpenBeforeMinutes);
  deps.renderPaymentMethodsSetting(settingsState.currentPaymentMethods, settingsState.isLinePayConfigured);

  try {
    if (tenantId) {
      fetch(`${workerBase}/api/payments/config?tenant_id=${encodeURIComponent(tenantId)}`)
        .then(r => (r.ok ? r.json() : null))
        .then((payCfg: { linePay?: { configured?: boolean }; paymentMethods?: string[] } | null) => {
          if (payCfg) {
            settingsState.isLinePayConfigured = payCfg.linePay?.configured === true;
            if (Array.isArray(payCfg.paymentMethods)) {
              settingsState.currentPaymentMethods = payCfg.paymentMethods;
            }
            deps.renderPaymentMethodsSetting(settingsState.currentPaymentMethods, settingsState.isLinePayConfigured);
          }
        })
        .catch(() => {});
    }
  } catch {
    // Ignore optional payment config probe errors.
  }

  host.posHistoryController?.syncContext?.();
  host.syncMenuScheduleEntryButtonVisibility?.();
  deps.renderLanguageSetting();
  deps.renderDineInSetting();
  deps.renderReportsSetting();
}

export function openSettings(deps: StoreStatusControllerDeps): void {
  const host = getHost();
  if (host.activeTab === 'menu' && typeof host.confirmLeaveMenu === 'function' && !host.confirmLeaveMenu()) {
    return;
  }
  deps.resetStorePinChangeForm();
  host.activeTab = 'settings';
  document.querySelectorAll('.tab').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.mini-btn').forEach(el => el.classList.remove('active'));
  const tabSettings = byId('tab-settings');
  if (tabSettings) tabSettings.classList.add('active');
  host.updateSidebarActive?.('settings');
  document.querySelectorAll<HTMLElement>('.content').forEach(c => {
    c.style.display = 'none';
  });
  const viewSettings = byId('view-settings');
  if (viewSettings) viewSettings.style.display = 'block';

  void deps.loadOperatingHours();
  deps.renderLanguageSetting();
  deps.renderDineInSetting();
  void deps.loadRestaurantTablesSetting();
  deps.renderReportsSetting();
  deps.renderStorePairingSection();
  if (typeof host.loadPOSScreenOrientationSetting === 'function') {
    void host.loadPOSScreenOrientationSetting();
  }
  deps.loadPOSPrinterSettings();

  let lastTab = 'setting-card-status';
  try {
    const savedTab = sessionStorage.getItem('last_settings_tab');
    if (savedTab && savedTab !== 'setting-card-tables') lastTab = savedTab;
  } catch {
    // Ignore storage access errors.
  }
  deps.switchSettingTab(lastTab);
}
