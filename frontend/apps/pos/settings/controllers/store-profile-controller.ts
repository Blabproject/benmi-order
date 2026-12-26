import { escapeNoticeHtml, renderStoreNoticeBody } from '@shared/contracts/store-notice-format';
import { extractAndNormalizeGoogleMapsUrl } from '@shared/contracts/google-maps';
import type { OperatingShift } from '../store-status-logic';
import {
  buttonById,
  byId,
  DAY_NAMES,
  getCurrentLocale,
  getHost,
  getTenantId,
  getWorkerBase,
  inputById,
  type OperatingShiftItem,
  type QrChannelItem,
  settingsApiFetch,
  settingsState,
  showSettingsToast,
  syncStoreSnapshot,
  tr,
  updateLocalTenantBranding
} from './shared';

export interface StoreProfileControllerDeps {
  ensureParsedOperatingHours: (
    raw: unknown,
    createDefaultOperatingHours: () => Record<number, OperatingShift[]>
  ) => Record<number, OperatingShift[]>;
  renderStoreStatusUI: (status?: string) => void;
  renderStorePrepTimeUI: (mins?: number) => void;
  hasDineInFeatureEnabled: () => boolean;
  formatScheduleError: (detail: { error?: string; conflicts?: Array<{ shiftName?: string }> }) => string;
}

export function createDefaultOperatingHours(): Record<number, OperatingShift[]> {
  const hrs: Record<number, OperatingShift[]> = {};
  for (let i = 0; i < 7; i++) {
    hrs[i] = [{ start: '08:00', end: '21:00' }];
  }
  return hrs;
}

export function applyOptionCardStyle(card: Element | null, isSelected: boolean): void {
  if (!card) return;
  card.classList.toggle('is-selected', Boolean(isSelected));
}

export function updateModeCardStyles(isScheduled: boolean): void {
  applyOptionCardStyle(byId('mode-card-scheduled'), isScheduled);
  applyOptionCardStyle(byId('mode-card-asap'), !isScheduled);
}

export function renderScheduledPickupSetting(deps: Pick<StoreProfileControllerDeps, 'renderStorePrepTimeUI'>): void {
  const radioTrue = inputById('setting-allow-scheduled-true');
  const radioFalse = inputById('setting-allow-scheduled-false');
  if (radioTrue && radioFalse) {
    radioTrue.checked = settingsState.allowScheduledPickup === true;
    radioFalse.checked = settingsState.allowScheduledPickup === false;
  }
  updateModeCardStyles(settingsState.allowScheduledPickup);
  deps.renderStorePrepTimeUI(settingsState.currentPrepTimeMinutes);
}

export function onPickupModeChange(isScheduled: boolean): void {
  settingsState.allowScheduledPickup = isScheduled;
  syncStoreSnapshot();
  updateModeCardStyles(isScheduled);
}

export async function saveScheduledPickupSetting(): Promise<void> {
  const btn = buttonById('btn-save-pickup-setting');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }
  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${getTenantId()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allowScheduledPickup: settingsState.allowScheduledPickup,
        prepTimeMinutes: settingsState.currentPrepTimeMinutes
      })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    alert(tr('saveSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export function togglePaymentCardStyle(opt: string): void {
  const isLinePay = opt === 'line_pay';
  const card = byId(isLinePay ? 'payment-card-linepay' : 'payment-card-cash');
  const input = inputById(isLinePay ? 'setting-payment-opt-linepay' : 'setting-payment-opt-cash');
  if (card && input) {
    applyOptionCardStyle(card, input.checked);
  }
}

export function renderPaymentMethodsSetting(methods?: string[], linePayConfigured?: boolean): void {
  if (Array.isArray(methods) && methods.length > 0) {
    settingsState.currentPaymentMethods = methods;
  }
  if (linePayConfigured !== undefined) {
    settingsState.isLinePayConfigured = Boolean(linePayConfigured);
  }

  if (!settingsState.isLinePayConfigured) {
    settingsState.currentPaymentMethods = ['cash'];
  }

  const linepayInput = inputById('setting-payment-opt-linepay');
  const cashInput = inputById('setting-payment-opt-cash');
  if (linepayInput) {
    linepayInput.checked = settingsState.currentPaymentMethods.includes('line_pay');
    linepayInput.disabled = !settingsState.isLinePayConfigured;
  }
  if (cashInput) {
    cashInput.checked = settingsState.currentPaymentMethods.includes('cash');
    cashInput.disabled = !settingsState.isLinePayConfigured;
  }

  togglePaymentCardStyle('line_pay');
  togglePaymentCardStyle('cash');

  const linepayCard = byId('payment-card-linepay');
  if (linepayCard) {
    linepayCard.setAttribute('aria-disabled', String(!settingsState.isLinePayConfigured));
    linepayCard.style.opacity = settingsState.isLinePayConfigured ? '1' : '0.55';
    linepayCard.style.cursor = settingsState.isLinePayConfigured ? 'pointer' : 'not-allowed';
  }
  const cashCard = byId('payment-card-cash');
  if (cashCard) {
    cashCard.style.cursor = settingsState.isLinePayConfigured ? 'pointer' : 'default';
  }
  const hint = byId('i18n-payment-settings-hint');
  if (hint) {
    hint.textContent = tr(settingsState.isLinePayConfigured ? 'paymentSettingsHint' : 'paymentSettingsUnavailableHint');
  }

  const badge = byId('setting-payment-linepay-badge');
  if (badge) {
    badge.textContent = tr(settingsState.isLinePayConfigured ? 'paymentBadgeActive' : 'paymentBadgeInactive');
    badge.dataset.enabled = String(settingsState.isLinePayConfigured);
  }
}

export async function savePaymentMethodsSetting(): Promise<void> {
  const linepay =
    settingsState.isLinePayConfigured && Boolean(inputById('setting-payment-opt-linepay')?.checked);
  const cash =
    !settingsState.isLinePayConfigured || Boolean(inputById('setting-payment-opt-cash')?.checked);

  if (!linepay && !cash) {
    alert(tr('paymentMinOneRequired', '請至少選擇一種付款方式！'));
    return;
  }

  const newMethods: string[] = [];
  if (linepay) newMethods.push('line_pay');
  if (cash) newMethods.push('cash');

  const btn = buttonById('btn-save-payment-setting');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving', '儲存中...');
    btn.disabled = true;
  }

  try {
    const tenantId = getTenantId();
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentMethods: newMethods })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);

    settingsState.currentPaymentMethods = newMethods;
    renderPaymentMethodsSetting(newMethods);
    const savedMsg = tr('paymentSettingsSaved', '已成功儲存付款方式設定！');
    if (typeof getHost().showToast === 'function') {
      showSettingsToast(savedMsg);
    } else {
      alert(savedMsg);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    alert(`${tr('saveFail', '儲存失敗: ')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText || tr('btnSaveSetting', '儲存設定');
      btn.disabled = false;
    }
  }
}

export function openPaymentSettingsFromWorkspace(switchSettingTabFn?: (cardId: string) => void): void {
  const host = getHost();
  host.switchTab?.('settings');
  switchSettingTabFn?.('setting-card-payment');
}

export function updateDineInCardStyles(isAllowed: boolean): void {
  applyOptionCardStyle(byId('mode-card-dinein-true'), isAllowed);
  applyOptionCardStyle(byId('mode-card-dinein-false'), !isAllowed);
}

export function renderDineInSetting(deps: Pick<StoreProfileControllerDeps, 'hasDineInFeatureEnabled'>): void {
  const isFeatureEnabled = deps.hasDineInFeatureEnabled();
  const unlockedBody = byId('setting-dinein-unlocked-body');
  const lockedBody = byId('setting-dinein-locked-body');
  const saveBtn = byId('btn-save-dinein-setting');

  getHost().syncPOSSettingsView?.();

  if (!isFeatureEnabled) {
    if (unlockedBody) unlockedBody.style.display = 'none';
    if (lockedBody) lockedBody.style.display = 'flex';
    if (saveBtn) saveBtn.style.display = 'none';
    return;
  }

  if (unlockedBody) unlockedBody.style.display = 'flex';
  if (lockedBody) lockedBody.style.display = 'none';
  if (saveBtn) saveBtn.style.display = 'block';

  const radioTrue = inputById('setting-allow-dinein-true');
  const radioFalse = inputById('setting-allow-dinein-false');
  if (radioTrue && radioFalse) {
    radioTrue.checked = settingsState.allowDineIn === true;
    radioFalse.checked = settingsState.allowDineIn === false;
  }
  updateDineInCardStyles(settingsState.allowDineIn);
}

export function onDineInModeChange(isAllowed: boolean): void {
  settingsState.allowDineIn = isAllowed;
  syncStoreSnapshot();
  updateDineInCardStyles(isAllowed);
}

export async function saveDineInSetting(): Promise<void> {
  const tenantId = getTenantId();
  const diningAllowed = settingsState.allowDineIn;
  const btn = buttonById('btn-save-dinein-setting');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }
  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowDineIn: diningAllowed })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    if (getTenantId() !== tenantId) return;
    const host = getHost();
    syncStoreSnapshot();
    host.syncLiveDiningFilter?.(diningAllowed);
    host.posHistoryController?.syncContext?.();
    alert(tr('dineInSaveSuccess') || tr('saveSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('dineInSaveFail') || tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export function renderOperatingHours(): void {
  const days = DAY_NAMES[getCurrentLocale()] || DAY_NAMES['zh-TW'];
  getHost().renderPOSOperatingHours?.(days, settingsState.storeOperatingHours || {});
}

export function syncOperatingHoursFromDOM(): void {
  if (!settingsState.storeOperatingHours) return;
  for (let i = 0; i < 7; i++) {
    const shifts = settingsState.storeOperatingHours[i];
    if (shifts && shifts.length > 0) {
      shifts.forEach((shift, sIdx) => {
        const elStart = inputById(`sh-start-${i}-${sIdx}`);
        const elEnd = inputById(`sh-end-${i}-${sIdx}`);
        if (elStart && elEnd) {
          shift.start = elStart.value;
          shift.end = elEnd.value;
        }
      });
    }
  }
}

export function toggleDayStatus(dayIdx: number, isChecked: boolean): void {
  syncOperatingHoursFromDOM();
  if (!settingsState.storeOperatingHours) {
    settingsState.storeOperatingHours = createDefaultOperatingHours();
  }
  settingsState.storeOperatingHours[dayIdx] = isChecked ? [{ start: '08:00', end: '21:00' }] : [];
  syncStoreSnapshot();
  renderOperatingHours();
}

export function addShift(dayIdx: number): void {
  if (!settingsState.storeOperatingHours) {
    settingsState.storeOperatingHours = createDefaultOperatingHours();
  }
  syncOperatingHoursFromDOM();
  if (!settingsState.storeOperatingHours[dayIdx]) {
    settingsState.storeOperatingHours[dayIdx] = [];
  }
  settingsState.storeOperatingHours[dayIdx].push({ start: '12:00', end: '13:00' });
  syncStoreSnapshot();
  renderOperatingHours();
}

export function removeShift(dayIdx: number, sIdx: number): void {
  if (!settingsState.storeOperatingHours) return;
  syncOperatingHoursFromDOM();
  if (settingsState.storeOperatingHours[dayIdx]) {
    settingsState.storeOperatingHours[dayIdx].splice(sIdx, 1);
  }
  syncStoreSnapshot();
  renderOperatingHours();
}

export async function saveOperatingSettings(
  bodyPayload: Record<string, unknown>,
  buttonId: string,
  deps: Pick<StoreProfileControllerDeps, 'ensureParsedOperatingHours' | 'formatScheduleError'>
): Promise<void> {
  const btn = buttonById(buttonId);
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }
  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${getTenantId()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload)
    });
    const saved = (await res.json().catch(() => ({}))) as {
      scheduleRevision?: unknown;
      operatingShifts?: OperatingShiftItem[];
      operatingHours?: unknown;
      error?: string;
      conflicts?: Array<{ shiftName?: string }>;
    };
    if (!res.ok) throw new Error(deps.formatScheduleError(saved));
    settingsState.storeScheduleRevision = saved.scheduleRevision;
    syncOperatingHoursFromDOM();
    if (Array.isArray(saved.operatingShifts)) {
      settingsState.storeOperatingShifts = saved.operatingShifts;
    }
    if (saved.operatingHours) {
      settingsState.storeOperatingHours = deps.ensureParsedOperatingHours(
        saved.operatingHours,
        createDefaultOperatingHours
      );
    }
    syncStoreSnapshot();
    renderOperatingHours();
    const host = getHost();
    if (typeof host.renderMenuCategoryEditor === 'function' && byId('menu-editor-container')) {
      host.renderMenuCategoryEditor();
    }
    if (typeof host.renderMenuScheduleWorkspace === 'function') {
      const viewSched = byId('view-menu-schedule');
      if (viewSched && viewSched.style.display !== 'none') {
        host.renderMenuScheduleWorkspace();
      }
    }
    alert(tr('saveSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export async function saveOperatingHours(
  deps: Pick<StoreProfileControllerDeps, 'ensureParsedOperatingHours' | 'formatScheduleError'>
): Promise<void> {
  syncOperatingHoursFromDOM();
  return saveOperatingSettings(
    {
      operatingHours: settingsState.storeOperatingHours,
      scheduleRevision: settingsState.storeScheduleRevision
    },
    'btn-save-hours',
    deps
  );
}

export function syncStoreMapsUrlTestButton(): void {
  const mapsInput = inputById('setting-store-maps-url-input');
  const testBtn = buttonById('btn-test-maps-url');
  if (!testBtn) return;
  const result = extractAndNormalizeGoogleMapsUrl(mapsInput ? mapsInput.value : '');
  testBtn.disabled = !(result.ok && Boolean(result.value));
}

export function normalizeStoreMapsUrlInput(): void {
  const mapsInput = inputById('setting-store-maps-url-input');
  if (mapsInput && mapsInput.value.trim()) {
    const result = extractAndNormalizeGoogleMapsUrl(mapsInput.value);
    if (result.ok && result.value && result.value !== mapsInput.value) {
      mapsInput.value = result.value;
    }
  }
  syncStoreMapsUrlTestButton();
}

export function testStoreMapsUrlSetting(): void {
  const mapsInput = inputById('setting-store-maps-url-input');
  const result = extractAndNormalizeGoogleMapsUrl(mapsInput ? mapsInput.value : '');
  if (!result.ok || !result.value) {
    alert(tr('mapsUrlInvalidError'));
    syncStoreMapsUrlTestButton();
    return;
  }
  if (mapsInput) mapsInput.value = result.value;
  syncStoreMapsUrlTestButton();
  window.open(result.value, '_blank', 'noopener,noreferrer');
}

export async function saveStoreAddressSetting(): Promise<void> {
  const addrInput = byId<HTMLTextAreaElement>('setting-store-address-input');
  const mapsInput = inputById('setting-store-maps-url-input');
  const newAddress = addrInput ? addrInput.value.replace(/\r\n/g, '\n').trim() : '';
  const mapsResult = extractAndNormalizeGoogleMapsUrl(mapsInput ? mapsInput.value : '');
  if (!mapsResult.ok) {
    alert(tr('mapsUrlInvalidError'));
    syncStoreMapsUrlTestButton();
    return;
  }
  const normalizedMapsUrl = mapsResult.value || '';
  if (mapsInput) mapsInput.value = normalizedMapsUrl;
  syncStoreMapsUrlTestButton();
  const btn = buttonById('btn-save-address-setting');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }
  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${getTenantId()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ storeAddress: newAddress, googleMapsUrl: normalizedMapsUrl })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    updateLocalTenantBranding({ storeAddress: newAddress, googleMapsUrl: normalizedMapsUrl || null });
    alert(tr('saveSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export async function saveStoreAnnouncementSetting(): Promise<void> {
  const annInput = inputById('setting-store-announcement-input');
  const newAnnouncement = annInput ? annInput.value.trim() : '';
  const btn = buttonById('btn-save-announcement-setting');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }
  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${getTenantId()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ announcement: newAnnouncement })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    updateLocalTenantBranding({ announcement: newAnnouncement });
    alert(tr('saveSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export interface StoreNoticePayload {
  enabled: boolean;
  title: string;
  body: string;
}

export function fillStoreNoticeForm(notice: { enabled?: boolean; title?: string; body?: string } | null | undefined): void {
  const enabledEl = inputById('setting-store-notice-enabled');
  const titleEl = inputById('setting-store-notice-title-input');
  const bodyEl = byId<HTMLTextAreaElement>('setting-store-notice-body-input');
  if (enabledEl) enabledEl.checked = notice ? notice.enabled !== false : true;
  if (titleEl) titleEl.value = notice?.title || '';
  if (bodyEl) bodyEl.value = notice?.body || '';
  renderStoreNoticePreview();
}

export function readStoreNoticeForm(): StoreNoticePayload | null | undefined {
  const enabledEl = inputById('setting-store-notice-enabled');
  const titleEl = inputById('setting-store-notice-title-input');
  const bodyEl = byId<HTMLTextAreaElement>('setting-store-notice-body-input');
  if (!titleEl || !bodyEl) return undefined;
  const title = String(titleEl.value || '').trim();
  const body = String(bodyEl.value || '').trim();
  if (!title && !body) return null;
  return { enabled: enabledEl ? enabledEl.checked : true, title, body };
}

export function renderStoreNoticePreview(): void {
  const preview = byId('setting-store-notice-preview');
  if (!preview) return;
  const notice = readStoreNoticeForm();
  const fmt = getHost().StoreNoticeFormat;
  const escapeFn = fmt?.escapeHtml ?? escapeNoticeHtml;
  const renderBodyFn = fmt?.renderBody ?? renderStoreNoticeBody;
  if (!notice) {
    preview.classList?.remove?.('is-disabled');
    preview.innerHTML = `<div class="store-notice-preview-empty">${tr('storeNoticePreviewEmpty')}</div>`;
    return;
  }
  if (notice.enabled === false) {
    preview.classList?.add?.('is-disabled');
  } else {
    preview.classList?.remove?.('is-disabled');
  }
  preview.innerHTML =
    (notice.title ? `<div class="store-notice-preview-title">${escapeFn(notice.title)}</div>` : '') +
    `<div class="store-notice-preview-body">${renderBodyFn(notice.body)}</div>`;
}

export function applyStoreNoticeFormat(kind: string): void {
  const el = byId<HTMLTextAreaElement>('setting-store-notice-body-input');
  if (!el) return;
  const value = String(el.value || '');
  const start = el.selectionStart ?? value.length;
  const end = el.selectionEnd ?? value.length;
  if (kind === 'bold') {
    const selected = value.slice(start, end) || tr('storeNoticeBoldSample');
    el.value = `${value.slice(0, start)}**${selected}**${value.slice(end)}`;
    el.setSelectionRange?.(start + 2, start + 2 + selected.length);
  } else if (kind === 'list') {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const block = value.slice(lineStart, end);
    const listed = block
      .split('\n')
      .map(l => (/^\s*-\s/.test(l) ? l : `- ${l}`))
      .join('\n');
    el.value = value.slice(0, lineStart) + listed + value.slice(end);
    el.setSelectionRange?.(lineStart + listed.length, lineStart + listed.length);
  }
  el.focus?.();
  renderStoreNoticePreview();
}

export async function saveStoreNoticeSetting(): Promise<void> {
  const notice = readStoreNoticeForm();
  const btn = buttonById('btn-save-store-notice');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }
  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${getTenantId()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ storeNotice: notice })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    alert(tr('saveSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export function renderStoreLogoUI(url: string | null): void {
  const preview = byId<HTMLImageElement>('setting-logo-preview');
  const placeholder = byId('setting-logo-placeholder');
  const delBtn = byId('btn-delete-logo-setting');
  if (url) {
    if (preview) {
      preview.src = url;
      preview.style.display = 'block';
    }
    if (placeholder) placeholder.style.display = 'none';
    if (delBtn) delBtn.style.display = 'inline-block';
  } else {
    if (preview) {
      preview.src = '';
      preview.style.display = 'none';
    }
    if (placeholder) placeholder.style.display = 'block';
    if (delBtn) delBtn.style.display = 'none';
  }
}

export function handleSettingLogoSelect(event: Event): void {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = e => {
    const rawDataUri = typeof e.target?.result === 'string' ? e.target.result : '';
    if (!rawDataUri) return;
    const img = new Image();
    img.onload = () => {
      const maxDim = 512;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, w, h);
      settingsState.pendingLogoDataUri = canvas.toDataURL('image/png');
      renderStoreLogoUI(settingsState.pendingLogoDataUri);
    };
    img.src = rawDataUri;
  };
  reader.readAsDataURL(file);
}

export async function saveStoreLogoSetting(): Promise<void> {
  if (!settingsState.pendingLogoDataUri && !settingsState.currentStoreLogoUrl) {
    alert(tr('logoUploadPrompt'));
    return;
  }

  const btn = buttonById('btn-save-logo-setting');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }

  const tenantId = getTenantId();
  const workerBase = getWorkerBase();

  try {
    let finalLogoUrl = settingsState.currentStoreLogoUrl;
    if (settingsState.pendingLogoDataUri) {
      const imgRes = await settingsApiFetch(`${workerBase}/api/image?tenant_id=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'store_logo',
          dataUri: settingsState.pendingLogoDataUri
        })
      });
      if (!imgRes.ok) throw new Error(`Upload logo image failed: ${imgRes.status}`);
      finalLogoUrl = `${workerBase}/api/image?tenant_id=${tenantId}&name=store_logo&_t=${Date.now()}`;
    }

    const res = await settingsApiFetch(`${workerBase}/api/config?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logoUrl: finalLogoUrl })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);

    settingsState.currentStoreLogoUrl = finalLogoUrl;
    settingsState.pendingLogoDataUri = null;
    renderStoreLogoUI(finalLogoUrl);

    const bLogo = byId<HTMLImageElement>('brand-logo');
    if (bLogo && finalLogoUrl) {
      bLogo.src = finalLogoUrl;
      bLogo.style.display = 'block';
    }

    updateLocalTenantBranding({ logoUrl: finalLogoUrl });
    alert(tr('saveSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export async function deleteStoreLogoSetting(): Promise<void> {
  if (!confirm(tr('confirmDeleteLogo'))) return;

  const btn = buttonById('btn-delete-logo-setting');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }

  const tenantId = getTenantId();
  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logoUrl: '' })
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);

    settingsState.currentStoreLogoUrl = null;
    settingsState.pendingLogoDataUri = null;
    renderStoreLogoUI(null);

    const bLogo = byId<HTMLImageElement>('brand-logo');
    if (bLogo) {
      bLogo.src = '';
      bLogo.style.display = 'none';
    }

    updateLocalTenantBranding({ logoUrl: null });
    alert(tr('logoDeleteSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export async function saveAllStoreInfoSettings(): Promise<void> {
  const tenantId = getTenantId();
  const workerBase = getWorkerBase();
  const addrInput = byId<HTMLTextAreaElement>('setting-store-address-input');
  const mapsInput = inputById('setting-store-maps-url-input');
  const annInput = inputById('setting-store-announcement-input');
  const newAddress = addrInput ? addrInput.value.replace(/\r\n/g, '\n').trim() : '';
  const mapsResult = extractAndNormalizeGoogleMapsUrl(mapsInput ? mapsInput.value : '');
  if (!mapsResult.ok) {
    alert(tr('mapsUrlInvalidError'));
    syncStoreMapsUrlTestButton();
    return;
  }
  const normalizedMapsUrl = mapsResult.value || '';
  if (mapsInput) mapsInput.value = normalizedMapsUrl;
  syncStoreMapsUrlTestButton();
  const newAnnouncement = annInput ? annInput.value.trim() : '';

  const btn = buttonById('btn-save-all-store-info');
  const oldText = btn ? btn.innerText : '';
  if (btn) {
    btn.innerText = tr('saving');
    btn.disabled = true;
  }

  try {
    let finalLogoUrl = settingsState.currentStoreLogoUrl;
    if (settingsState.pendingLogoDataUri) {
      const imgRes = await settingsApiFetch(`${workerBase}/api/image?tenant_id=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'store_logo',
          dataUri: settingsState.pendingLogoDataUri
        })
      });
      if (!imgRes.ok) throw new Error(`Upload logo image failed: ${imgRes.status}`);
      finalLogoUrl = `${workerBase}/api/image?tenant_id=${tenantId}&name=store_logo&_t=${Date.now()}`;
    }

    const payload: Record<string, unknown> = {
      storeAddress: newAddress,
      googleMapsUrl: normalizedMapsUrl,
      announcement: newAnnouncement
    };
    const storeNotice = readStoreNoticeForm();
    if (storeNotice !== undefined) payload.storeNotice = storeNotice;
    if (finalLogoUrl !== undefined && finalLogoUrl !== null) {
      payload.logoUrl = finalLogoUrl;
    }

    const res = await settingsApiFetch(`${workerBase}/api/config?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`API returned ${res.status}`);

    if (finalLogoUrl) {
      settingsState.currentStoreLogoUrl = finalLogoUrl;
      settingsState.pendingLogoDataUri = null;
      renderStoreLogoUI(finalLogoUrl);
      const bLogo = byId<HTMLImageElement>('brand-logo');
      if (bLogo) {
        bLogo.src = finalLogoUrl;
        bLogo.style.display = 'block';
      }
    }

    updateLocalTenantBranding({
      storeAddress: newAddress,
      googleMapsUrl: normalizedMapsUrl || null,
      announcement: newAnnouncement,
      ...(finalLogoUrl ? { logoUrl: finalLogoUrl } : {})
    });

    alert(tr('saveSuccess'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) {
      btn.innerText = oldText;
      btn.disabled = false;
    }
  }
}

export async function loadOperatingHours(deps: StoreProfileControllerDeps): Promise<void> {
  const tenantId = getTenantId();
  const workerBase = getWorkerBase();
  const host = getHost();

  try {
    const cachedStr =
      localStorage.getItem(`tenant_branding_${tenantId}`) || localStorage.getItem(`tenant_theme_${tenantId}`);
    if (cachedStr) {
      const cached = JSON.parse(cachedStr) as {
        storeAddress?: string | null;
        googleMapsUrl?: string | null;
        announcement?: string | null;
        logoUrl?: string | null;
      };
      if (cached.storeAddress !== undefined && cached.storeAddress !== null) {
        const addrInput = byId<HTMLTextAreaElement>('setting-store-address-input');
        if (addrInput && !addrInput.value) addrInput.value = cached.storeAddress || '';
      }
      if (cached.googleMapsUrl !== undefined && cached.googleMapsUrl !== null) {
        const mapsInput = inputById('setting-store-maps-url-input');
        if (mapsInput && !mapsInput.value) mapsInput.value = cached.googleMapsUrl || '';
      }
      syncStoreMapsUrlTestButton();
      if (cached.announcement !== undefined && cached.announcement !== null) {
        const annInput = inputById('setting-store-announcement-input');
        if (annInput && !annInput.value) annInput.value = cached.announcement || '';
      }
      if (cached.logoUrl && !settingsState.currentStoreLogoUrl) {
        settingsState.currentStoreLogoUrl = cached.logoUrl;
        renderStoreLogoUI(cached.logoUrl);
      }
    }
  } catch {
    // Ignore local cache parse/storage errors.
  }

  if (!settingsState.currentStoreLogoUrl) {
    const bLogo = byId<HTMLImageElement>('brand-logo');
    if (bLogo && bLogo.src && bLogo.style.display !== 'none' && !bLogo.src.endsWith('#')) {
      settingsState.currentStoreLogoUrl = bLogo.src;
      renderStoreLogoUI(bLogo.src);
    }
  }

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
      settingsState.storeOperatingHours = deps.ensureParsedOperatingHours(
        data.operatingHours,
        createDefaultOperatingHours
      );
      settingsState.storeScheduleRevision = data.scheduleRevision;
      const rawShifts = data.operatingShifts;
      settingsState.storeOperatingShifts =
        Array.isArray(rawShifts) && rawShifts.length > 0
          ? (rawShifts as Array<Record<string, unknown>>).map((s, idx) => ({
              ...s,
              id: typeof s.id === 'string' && s.id ? s.id : `shift_${idx + 1}`,
              name:
                typeof s.name === 'string' && s.name
                  ? s.name
                  : `${tr('shiftDefaultNamePrefix', '時段')} ${idx + 1}`,
              shiftType: s.shiftType === 'menu_window' ? 'menu_window' : 'operating',
              displayMode: typeof s.displayMode === 'string' ? s.displayMode : 'switcher',
              diningPolicy: typeof s.diningPolicy === 'string' ? s.diningPolicy : 'inherit',
              sortOrder: Number.isFinite(Number(s.sortOrder)) ? Number(s.sortOrder) : idx,
              isActive: s.isActive !== false,
              windows: Array.isArray(s.windows)
                ? (s.windows as Array<Record<string, unknown>>).map(w => ({
                    ...w,
                    dayOfWeek: Number(w.dayOfWeek),
                    startTime: String(w.startTime || '11:00'),
                    endTime: String(w.endTime || '21:00'),
                    isActive: w.isActive !== false
                  }))
                : []
            }))
          : [];
      host.storeQrChannels = Array.isArray(data.qrChannels) ? (data.qrChannels as QrChannelItem[]) : [];
      host.dineInTableMode = typeof data.dineInTableMode === 'string' ? data.dineInTableMode : 'required';
      settingsState.allowScheduledPickup =
        data.allowScheduledPickup !== undefined ? Boolean(data.allowScheduledPickup) : true;
      settingsState.allowDineIn = data.allowDineIn !== undefined ? Boolean(data.allowDineIn) : true;

      if (data.features) {
        settingsState.currentTenantFeatures = Array.isArray(data.features)
          ? (data.features as string[])
          : typeof data.features === 'string'
            ? (JSON.parse(data.features) as string[])
            : [];
        if (typeof data.allowDineIn === 'boolean') {
          host.syncLiveDiningFilter?.(data.allowDineIn, settingsState.currentTenantFeatures);
        }
      }
      if (data.autoOpenBeforeMinutes !== undefined) {
        settingsState.currentAutoOpenBeforeMinutes = Number(data.autoOpenBeforeMinutes);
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
      if (data.storeAddress !== undefined && data.storeAddress !== null) {
        const addrInput = byId<HTMLTextAreaElement>('setting-store-address-input');
        if (addrInput) addrInput.value = String(data.storeAddress || '');
      }
      if (data.googleMapsUrl !== undefined) {
        const mapsInput = inputById('setting-store-maps-url-input');
        if (mapsInput) mapsInput.value = data.googleMapsUrl ? String(data.googleMapsUrl) : '';
      }
      syncStoreMapsUrlTestButton();
      if (data.announcement !== undefined && data.announcement !== null) {
        const annInput = inputById('setting-store-announcement-input');
        if (annInput) annInput.value = String(data.announcement || '');
      }
      if (data.storeNotice !== undefined) {
        fillStoreNoticeForm(data.storeNotice as { enabled?: boolean; title?: string; body?: string } | null);
      }
      if (typeof host.setTenantLocaleConfig === 'function') {
        host.setTenantLocaleConfig(
          typeof data.locale === 'string' ? data.locale : 'zh-TW',
          Array.isArray(data.supportedLocales) ? (data.supportedLocales as string[]) : undefined,
          typeof data.i18nEnabled === 'boolean' ? data.i18nEnabled : undefined
        );
      }
      if (typeof data.logoUrl === 'string' && data.logoUrl) {
        settingsState.currentStoreLogoUrl = data.logoUrl;
        renderStoreLogoUI(data.logoUrl);
      } else if (!settingsState.currentStoreLogoUrl) {
        settingsState.currentStoreLogoUrl = null;
        renderStoreLogoUI(null);
      }
    } else {
      settingsState.storeOperatingHours = createDefaultOperatingHours();
      settingsState.storeOperatingShifts = [];
      settingsState.allowScheduledPickup = true;
      settingsState.allowDineIn = true;
      if (!settingsState.currentStoreLogoUrl) renderStoreLogoUI(null);
    }
  } catch {
    settingsState.storeOperatingHours = createDefaultOperatingHours();
    settingsState.storeOperatingShifts = [];
    settingsState.allowScheduledPickup = true;
    settingsState.allowDineIn = true;
    if (!settingsState.currentStoreLogoUrl) renderStoreLogoUI(null);
  }

  syncStoreSnapshot();
  deps.renderStoreStatusUI(settingsState.rawStoreStatus || settingsState.currentStoreStatus);
  renderOperatingHours();
  renderScheduledPickupSetting(deps);
  renderPaymentMethodsSetting();
  renderDineInSetting(deps);
  host.posHistoryController?.syncContext?.();
  host.syncMenuScheduleEntryButtonVisibility?.();
}

export function renderPOSLanguageChoice(): void {
  const lang = getCurrentLocale();
  const radioZh = inputById('setting-lang-zh');
  const radioVi = inputById('setting-lang-vi');
  const cardZh = byId('lang-card-zh');
  const cardVi = byId('lang-card-vi');
  if (radioZh) radioZh.checked = lang === 'zh-TW';
  if (radioVi) radioVi.checked = lang === 'vi';
  applyOptionCardStyle(cardZh, lang === 'zh-TW');
  applyOptionCardStyle(cardVi, lang !== 'zh-TW');
}

export function toggleCustomerLocaleCheckbox(locale: string): void {
  const chk = inputById(`setting-cust-locale-${locale}`);
  const card = byId(`cust-lang-card-${locale}`);
  if (!chk || !card) return;
  applyOptionCardStyle(card, chk.checked);
}

export function renderCustomerSupportedLocalesSetting(): void {
  const host = getHost();
  const unlockedBody = byId('setting-customer-locales-unlocked-body');
  const lockedBody = byId('setting-customer-locales-locked-body');
  const enabled = typeof host.isTenantMultilingualEnabled === 'function' && host.isTenantMultilingualEnabled();
  if (!enabled) {
    if (unlockedBody) unlockedBody.style.display = 'none';
    if (lockedBody) lockedBody.style.display = 'flex';
    return;
  }
  if (unlockedBody) unlockedBody.style.display = 'flex';
  if (lockedBody) lockedBody.style.display = 'none';

  const active = typeof host.getTenantSupportedLocales === 'function' ? host.getTenantSupportedLocales() : ['zh-TW'];
  for (const loc of ['en', 'vi']) {
    const chk = inputById(`setting-cust-locale-${loc}`);
    if (chk) chk.checked = active.includes(loc);
    toggleCustomerLocaleCheckbox(loc);
  }
}

export function renderLanguageSetting(): void {
  renderPOSLanguageChoice();
  renderCustomerSupportedLocalesSetting();
}

export async function saveCustomerSupportedLocalesSetting(): Promise<void> {
  const host = getHost();
  if (typeof host.isTenantMultilingualEnabled === 'function' && !host.isTenantMultilingualEnabled()) return;
  const tenantId = getTenantId();
  if (!tenantId) return;
  const primary = host.currentTenantLocale || 'zh-TW';
  const selected = [primary];
  for (const loc of ['en', 'vi']) {
    const chk = inputById(`setting-cust-locale-${loc}`);
    if (chk && chk.checked && !selected.includes(loc)) {
      selected.push(loc);
    }
  }
  const btn = buttonById('btn-save-customer-locales');
  const label = byId('i18n-btn-save-cust-lang');
  const prevText = label ? label.innerText : '';
  if (btn) btn.disabled = true;
  if (label) label.innerText = tr('saving', '儲存中...');
  try {
    const res = await settingsApiFetch(`${getWorkerBase()}/api/config?tenant_id=${encodeURIComponent(tenantId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ supportedLocales: selected })
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; supportedLocales?: string[] };
    if (!res.ok) throw new Error(data.error || `API returned ${res.status}`);
    if (typeof host.setTenantLocaleConfig === 'function') {
      host.setTenantLocaleConfig(primary, data.supportedLocales || selected);
    }
    if (typeof host.showToast === 'function') {
      showSettingsToast(tr('saveSuccess'), 'success');
    } else {
      alert(tr('saveSuccess'));
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    alert(`${tr('saveFail')}${msg}`);
  } finally {
    if (btn) btn.disabled = false;
    if (label && prevText) label.innerText = prevText;
  }
}

export function renderReportsSetting(): void {
  const isFeatureEnabled = settingsState.currentTenantFeatures.includes('reports');
  getHost().syncPOSSettingsView?.();

  const unlockedBody = byId('setting-reports-unlocked-body');
  const lockedBody = byId('setting-reports-locked-body');
  if (!isFeatureEnabled) {
    if (unlockedBody) unlockedBody.style.display = 'none';
    if (lockedBody) lockedBody.style.display = 'flex';
    return;
  }
  if (unlockedBody) unlockedBody.style.display = 'flex';
  if (lockedBody) lockedBody.style.display = 'none';
}

export function openReportsFromSettings(): void {
  getHost().switchTab?.('reports');
}
