import { escapeNoticeHtml } from '@shared/contracts/store-notice-format';
import qrcode from 'qrcode-generator';
import {
  buildQrDataUrl as buildQrImageDataUrl,
  generateCollectionQrUrl as buildCollectionQrUrl,
  generateTableQrUrl as buildTableQrUrl,
  getNextRestaurantTableSortOrder as computeNextTableSortOrder,
  getOrderPortalBaseUrl as computeOrderPortalBaseUrl,
  sortRestaurantTables,
  type CollectionQrParams,
  type RestaurantTableItem
} from '../table-qr-logic';
import {
  type ActiveQrModalDescriptor,
  buttonById,
  byId,
  getHost,
  getTenantId,
  getWorkerBase,
  inputById,
  type OperatingShiftItem,
  type QrChannelItem,
  selectById,
  settingsApiFetch,
  settingsState,
  showSettingsToast,
  type StaffOrderingCapabilities,
  syncStoreSnapshot,
  tr
} from './shared';

let posLiffConfigPromise: Promise<string> | null = null;

function resolvePortalConfig() {
  const host = getHost();
  const tenantId = getTenantId();
  const liffId =
    settingsState.currentTenantLiffId ||
    host.currentTenantLiffId ||
    host.posShellBranding?.liffId ||
    host.posShellBranding?.liff_id ||
    host.storeConfig?.liff_id ||
    host.storeConfig?.liffId ||
    '';
  return { tenantId, liffId };
}

export function getOrderPortalBaseUrl(): string {
  return computeOrderPortalBaseUrl(resolvePortalConfig());
}

export function generateTableQrUrl(tableLabel: string): string {
  return buildTableQrUrl(resolvePortalConfig(), tableLabel);
}

export function generateCollectionQrUrl(params: CollectionQrParams = {}): string {
  return buildCollectionQrUrl(resolvePortalConfig(), params);
}

export function sortRestaurantTablesList(tables: readonly RestaurantTableItem[] | null | undefined): RestaurantTableItem[] {
  return sortRestaurantTables(tables);
}

export function getNextRestaurantTableSortOrder(fallbackZero = true): number {
  return computeNextTableSortOrder(settingsState.currentRestaurantTables, fallbackZero);
}

export function renderRestaurantTablesList(): void {
  const host = getHost();
  host.renderPOSRestaurantTables?.({
    state: 'ready',
    tables: settingsState.currentRestaurantTables,
    canWrite: Boolean(host.staffOrderingCapabilities?.tables_write)
  });
}

export async function checkStaffOrderingCapability(): Promise<boolean> {
  const tenantId = getTenantId();
  if (!tenantId) return false;
  const host = getHost();
  try {
    const res = await settingsApiFetch(
      `${getWorkerBase()}/api/staff/capabilities?tenant_id=${encodeURIComponent(tenantId)}&_t=${Date.now()}`
    );
    if (res.ok) {
      const data = (await res.json()) as {
        features?: unknown;
        dine_in_enabled?: boolean;
        table_qr_ordering_enabled?: boolean;
        staff_ordering_enabled?: boolean;
        capabilities?: StaffOrderingCapabilities;
      };
      const respFeatures = Array.isArray(data.features) ? (data.features as string[]) : [];
      const feats = settingsState.currentTenantFeatures;
      const hasDineInFeature =
        (Array.isArray(feats) && (feats.includes('dine_in') || feats.includes('table_qr_ordering'))) ||
        respFeatures.includes('dine_in') ||
        respFeatures.includes('table_qr_ordering') ||
        data.dine_in_enabled === true ||
        data.table_qr_ordering_enabled === true;

      const canReadTables = Boolean(
        data.capabilities?.tables_read === true || (hasDineInFeature && data.capabilities?.tables_read !== false)
      );
      const canWriteTables = Boolean(
        canReadTables &&
          (data.capabilities?.tables_write === true || (hasDineInFeature && data.capabilities?.tables_write !== false))
      );
      const tablePermissionsChanged =
        host.staffOrderingCapabilities?.tables_read !== canReadTables ||
        host.staffOrderingCapabilities?.tables_write !== canWriteTables;

      host.staffOrderingCapabilities = {
        ...data.capabilities,
        tables_read: canReadTables,
        tables_write: canWriteTables
      };
      host.isStaffOrderingEnabled = Boolean(
        data.staff_ordering_enabled || data.capabilities?.pos_entry || data.capabilities?.create
      );
      host.hasTableQrOrdering = hasDineInFeature || canReadTables;

      const btnPill = byId('btn-staff-order-pill');
      if (btnPill) {
        btnPill.style.display = data.capabilities?.pos_entry ? 'inline-flex' : 'none';
      }
      const sideStaffTab = byId('tab-staff-order');
      if (sideStaffTab) {
        sideStaffTab.hidden = !data.capabilities?.pos_entry;
        sideStaffTab.style.display = data.capabilities?.pos_entry ? 'inline-flex' : 'none';
      }

      const lockedBody = byId('setting-tables-locked-body');
      const unlockedBody = byId('setting-tables-unlocked-body');
      const addBtn = byId('i18n-table-add-btn');
      const batchBtn = byId('i18n-table-batch-btn');
      const printAllBtn = byId('i18n-table-print-all-btn');
      if (lockedBody && unlockedBody) {
        if (canReadTables) {
          lockedBody.style.display = 'none';
          unlockedBody.style.display = 'flex';
          if (addBtn) addBtn.style.display = canWriteTables ? 'inline-flex' : 'none';
          if (batchBtn) batchBtn.style.display = canWriteTables ? 'inline-flex' : 'none';
          if (printAllBtn) printAllBtn.style.display = canReadTables ? 'inline-flex' : 'none';
        } else {
          lockedBody.style.display = 'flex';
          unlockedBody.style.display = 'none';
          if (addBtn) addBtn.style.display = 'none';
          if (batchBtn) batchBtn.style.display = 'none';
          if (printAllBtn) printAllBtn.style.display = 'none';
        }
      }

      host.renderMenuScheduleWorkspace?.();
      if (tablePermissionsChanged) renderRestaurantTablesList();
      return canReadTables;
    }
  } catch (e) {
    console.warn('[Staff] Failed to check staff capabilities:', e);
  }
  return false;
}

export async function loadRestaurantTables(): Promise<void> {
  const tenantId = getTenantId();
  if (!tenantId) return;
  const host = getHost();

  if (!Array.isArray(settingsState.currentRestaurantTables) || settingsState.currentRestaurantTables.length === 0) {
    host.renderPOSRestaurantTables?.({ state: 'loading' });
  }

  const res = await settingsApiFetch(
    `${getWorkerBase()}/api/staff/tables?tenant_id=${encodeURIComponent(tenantId)}&include_inactive=1&_t=${Date.now()}`
  );
  if (!res.ok) {
    host.renderPOSRestaurantTables?.({ state: 'error' });
    return;
  }

  const data = (await res.json()) as { tables?: RestaurantTableItem[] };
  settingsState.currentRestaurantTables = sortRestaurantTablesList(data.tables || []);
  syncStoreSnapshot();
  renderRestaurantTablesList();
}

export async function loadRestaurantTablesSetting(): Promise<void> {
  const enabled = await checkStaffOrderingCapability();
  if (enabled) {
    await loadRestaurantTables();
  }
}

export function openAddTableModal(): void {
  const modal = byId('tableEditorModal');
  if (!modal) return;
  const title = byId('table-editor-modal-title');
  if (title) title.innerText = tr('tableEditorAddTitle', '新增桌號');
  const idInput = inputById('table-editor-id');
  const labelInput = inputById('table-editor-label');
  const sortInput = inputById('table-editor-sort');
  if (idInput) idInput.value = '';
  if (labelInput) labelInput.value = '';
  if (sortInput) sortInput.value = String(getNextRestaurantTableSortOrder(true));
  const activeGrp = byId('table-editor-active-group');
  if (activeGrp) activeGrp.style.display = 'none';
  modal.style.display = 'flex';
  setTimeout(() => {
    inputById('table-editor-label')?.focus();
  }, 100);
}

export function openEditTableModal(tableId: string): void {
  const table = settingsState.currentRestaurantTables.find(item => item.id === tableId);
  if (!table) return;
  const modal = byId('tableEditorModal');
  if (!modal) return;
  const title = byId('table-editor-modal-title');
  if (title) title.innerText = tr('tableEditorEditTitle', '編輯桌號');
  const idInput = inputById('table-editor-id');
  const labelInput = inputById('table-editor-label');
  const sortInput = inputById('table-editor-sort');
  if (idInput) idInput.value = table.id;
  if (labelInput) labelInput.value = table.label;
  if (sortInput) sortInput.value = String(table.sort_order || 0);
  const activeGrp = byId('table-editor-active-group');
  if (activeGrp) {
    activeGrp.style.display = 'block';
    const chk = inputById('table-editor-active');
    if (chk) chk.checked = table.is_active === 1 || table.is_active === true;
  }
  modal.style.display = 'flex';
}

export function closeTableEditorModal(): void {
  const modal = byId('tableEditorModal');
  if (modal) modal.style.display = 'none';
}

export async function submitTableEditor(): Promise<void> {
  const tenantId = getTenantId();
  if (!tenantId) return;

  const id = inputById('table-editor-id')?.value.trim() || '';
  const label = inputById('table-editor-label')?.value.trim() || '';
  const sort = Number.parseInt(inputById('table-editor-sort')?.value || '0', 10) || 0;
  const chkActive = inputById('table-editor-active');
  const isActive = chkActive ? (chkActive.checked ? 1 : 0) : 1;

  if (!label) {
    alert(tr('tableNamePlaceholder'));
    return;
  }

  const btnSave = buttonById('btn-save-table-editor');
  if (btnSave) btnSave.disabled = true;

  try {
    const workerUrl = getWorkerBase();
    let res: Response;
    if (id) {
      res = await settingsApiFetch(
        `${workerUrl}/api/staff/tables/${encodeURIComponent(id)}?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ label, sort_order: sort, is_active: isActive })
        }
      );
    } else {
      res = await settingsApiFetch(`${workerUrl}/api/staff/tables?tenant_id=${encodeURIComponent(tenantId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label, sort_order: sort })
      });
    }

    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (res.ok && data?.ok) {
      closeTableEditorModal();
      await loadRestaurantTables();
      showSettingsToast(tr('tableSaveSuccess'));
    } else {
      alert(tr(data?.error === 'TABLE_HAS_ACTIVE_ORDER' ? 'tableHasActiveOrder' : 'tableSaveFail'));
    }
  } catch {
    alert(tr('staffNetworkError'));
  } finally {
    if (btnSave) btnSave.disabled = false;
  }
}

export async function toggleTableActive(tableId: string, newActive: 0 | 1): Promise<void> {
  const tenantId = getTenantId();
  if (!tenantId) return;

  try {
    const res = await settingsApiFetch(
      `${getWorkerBase()}/api/staff/tables/${encodeURIComponent(tableId)}?tenant_id=${encodeURIComponent(tenantId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: newActive })
      }
    );
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (res.ok && data?.ok) {
      await loadRestaurantTables();
    } else {
      alert(tr(data?.error === 'TABLE_HAS_ACTIVE_ORDER' ? 'tableHasActiveOrder' : 'tableSaveFail'));
    }
  } catch {
    alert(tr('staffNetworkError'));
  }
}

export function openStaffOrderWindow(): void {
  const host = getHost();
  if (typeof host.switchTab === 'function') {
    host.switchTab('staff-order');
    return;
  }
  const tenantId = getTenantId();
  if (!tenantId) return;
  const workerBase = getWorkerBase();
  const environment = workerBase.includes('-staging.') ? 'staging' : workerBase.includes('-dev.') ? 'dev' : 'prod';
  window.location.href = `staff-order.html?tenant_id=${encodeURIComponent(tenantId)}&env=${environment}`;
}

export async function ensurePosTenantLiffId(): Promise<string> {
  const tenantId = getTenantId();
  if (!tenantId) return '';
  const host = getHost();
  if (host.__posConfigLiffResolved && host.__posLiffTenantId === tenantId) {
    return settingsState.currentTenantLiffId || '';
  }
  if (posLiffConfigPromise) return posLiffConfigPromise;

  posLiffConfigPromise = (async () => {
    try {
      const res = await settingsApiFetch(
        `${getWorkerBase()}/api/config?tenant_id=${encodeURIComponent(tenantId)}&_t=${Date.now()}`
      );
      if (res.ok) {
        const data = (await res.json()) as { liffId?: string };
        if (getTenantId() === tenantId && data && data.liffId !== undefined) {
          settingsState.currentTenantLiffId = typeof data.liffId === 'string' ? data.liffId.trim() : '';
          host.__posConfigLiffResolved = true;
          host.__posLiffTenantId = tenantId;
          return settingsState.currentTenantLiffId;
        }
      }
    } catch {
      // Ignore transient LIFF config lookup error.
    }
    return settingsState.currentTenantLiffId || '';
  })().finally(() => {
    posLiffConfigPromise = null;
  });

  return posLiffConfigPromise;
}

function renderModalQrPreview(qrUrl: string): void {
  const wrap = byId('table-qr-canvas-wrap');
  if (!wrap) return;
  wrap.innerHTML = '';
  const qr = qrcode(0, 'M');
  qr.addData(qrUrl);
  qr.make();
  wrap.innerHTML = qr.createImgTag(7, 2);
  const img = wrap.querySelector('img');
  if (img) {
    img.style.maxWidth = '220px';
    img.style.height = 'auto';
    img.style.borderRadius = '8px';
    img.style.border = '1px solid #e2e8f0';
  }
}

function populateCollectionQrChannelOptions(selectedCode = ''): void {
  const chSel = selectById('qr-col-channel-select');
  if (!chSel) return;
  const channels = Array.isArray(getHost().storeQrChannels) ? getHost().storeQrChannels! : [];
  chSel.innerHTML = '';
  const directOpt = document.createElement('option');
  directOpt.value = '';
  directOpt.textContent = tr('collectionQrChannelDirect', '一般連結 (不指定客群)');
  chSel.appendChild(directOpt);
  channels
    .filter(c => c && c.isActive !== false && c.is_active !== 0)
    .forEach(ch => {
      const opt = document.createElement('option');
      opt.value = ch.code;
      opt.textContent = ch.label;
      chSel.appendChild(opt);
    });
  chSel.value = selectedCode || '';
}

export function refreshCollectionQrPreview(): void {
  const shiftSel = selectById('qr-col-shift-select');
  const chSel = selectById('qr-col-channel-select');
  const shiftId = shiftSel ? shiftSel.value : '';
  const channelCode = chSel ? chSel.value : '';
  const host = getHost();

  const shifts = settingsState.storeOperatingShifts;
  const selectedShift = shifts.find(s => String(s.id) === String(shiftId));
  const channels = Array.isArray(host.storeQrChannels) ? host.storeQrChannels : [];
  const selectedChannel = channels.find(c => c.code === channelCode);

  const storeName = host.currentTenantBrandName || 'BLAB Store';
  const parts: string[] = [];
  if (selectedShift?.name) parts.push(selectedShift.name);
  if (selectedChannel?.label) parts.push(selectedChannel.label);
  const displayLabel = parts.length > 0 ? parts.join(' · ') : tr('collectionQrAllShiftsOption', storeName);

  const qrUrl = generateCollectionQrUrl({ shiftId, channelCode });
  const badgeTitle = tr('collectionQrBadgeTitle', '專屬點餐碼 / Menu QR');
  const descriptor: ActiveQrModalDescriptor = {
    id: 'collection_qr',
    label: displayLabel,
    customQrUrl: qrUrl,
    badgeSubtitle: badgeTitle,
    badgePrefix: tr('collectionQrBadgePrefix', '專屬菜單'),
    fileSlug: [shiftId || 'menu', channelCode].filter(Boolean).join('_')
  };
  settingsState.activeQrModalTable = descriptor;
  host.activeQrModalTable = descriptor;

  const brandEl = byId('table-qr-brand-display');
  if (brandEl) brandEl.innerText = storeName;
  const badgeEl = byId('i18n-table-qr-dinein-badge');
  if (badgeEl) badgeEl.innerText = badgeTitle;
  const labelEl = byId('table-qr-label-display');
  if (labelEl) labelEl.innerText = displayLabel;
  const inputUrl = inputById('table-qr-url-input');
  if (inputUrl) inputUrl.value = qrUrl;

  renderModalQrPreview(qrUrl);
}

export function openCollectionQrModal(initialShiftId = ''): void {
  const modal = byId('tableQrModal');
  if (!modal) return;
  const host = getHost();

  const controls = byId('collection-qr-controls');
  if (controls) controls.style.display = 'block';

  const titleEl = byId('table-qr-modal-title');
  if (titleEl) titleEl.innerText = tr('collectionQrModalTitle', '菜單與客群 QR Code');

  const shiftSel = selectById('qr-col-shift-select');
  const shifts = settingsState.storeOperatingShifts;
  if (shiftSel) {
    shiftSel.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = tr('collectionQrAllShiftsOption', '全部供應菜單 (自動依時段)');
    shiftSel.appendChild(allOpt);
    shifts.forEach(s => {
      const opt = document.createElement('option');
      opt.value = String(s.id);
      opt.textContent = s.name;
      shiftSel.appendChild(opt);
    });
    shiftSel.value = initialShiftId ? String(initialShiftId) : '';
  }

  populateCollectionQrChannelOptions('');
  refreshCollectionQrPreview();
  modal.style.display = 'flex';
  if (!host.__posConfigLiffResolved && !getOrderPortalBaseUrl().startsWith('https://liff.line.me/')) {
    void ensurePosTenantLiffId().then(resolved => {
      if (resolved && modal.style.display !== 'none' && settingsState.activeQrModalTable?.id === 'collection_qr') {
        refreshCollectionQrPreview();
      }
    });
  }
}

export async function createQuickQrChannel(): Promise<void> {
  const labelInput = inputById('qr-col-new-label');
  if (!labelInput) return;
  const label = labelInput.value.trim();
  if (!label) {
    labelInput.focus();
    return;
  }
  const addBtn = buttonById('qr-col-add-btn');
  if (addBtn) addBtn.disabled = true;

  const host = getHost();
  try {
    const tenantId = getTenantId();
    const shiftSel = selectById('qr-col-shift-select');
    const shiftId = shiftSel && shiftSel.value ? shiftSel.value : null;
    const asciiSlug = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 24);
    const code = asciiSlug || `ch_${Date.now().toString(36)}`;

    const res = await settingsApiFetch(
      `${getWorkerBase()}/api/menu/qr-channels?tenant_id=${encodeURIComponent(tenantId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label,
          code,
          defaultShiftId: shiftId,
          defaultLocale: null
        })
      }
    );
    const resData = (await res.json().catch(() => ({}))) as {
      error?: string;
      channel?: QrChannelItem;
      qrChannels?: QrChannelItem[];
    };
    if (!res.ok) {
      throw new Error(resData.error || `HTTP ${res.status}`);
    }
    const createdChannel: QrChannelItem = resData.channel || {
      code,
      label,
      defaultShiftId: shiftId,
      defaultLocale: null,
      isActive: true
    };
    if (Array.isArray(resData.qrChannels)) {
      host.storeQrChannels = resData.qrChannels;
    } else {
      const existing = Array.isArray(host.storeQrChannels) ? host.storeQrChannels : [];
      const filtered = existing.filter(c => c.code !== createdChannel.code);
      filtered.push(createdChannel);
      host.storeQrChannels = filtered;
    }
    labelInput.value = '';
    populateCollectionQrChannelOptions(createdChannel.code);
    refreshCollectionQrPreview();
    showSettingsToast(tr('collectionQrCreatedToast', '已建立客群 QR 渠道'));
  } catch (err) {
    console.error('[CollectionQR] Create channel failed:', err);
    const msg = err instanceof Error ? err.message : String(err || '');
    alert(`${tr('saveFail', '儲存失敗')}${msg ? `: ${msg}` : ''}`);
  } finally {
    if (addBtn) addBtn.disabled = false;
  }
}

function getChannelDiningPolicyLabel(policy?: string | null): string {
  if (policy === 'dine_in') return tr('qrOrderTypeDineIn', '內用');
  if (policy === 'takeaway') return tr('qrOrderTypeTakeaway', '外帶');
  return tr('qrOrderTypeChoice', '顧客自選');
}

export function buildChannelQrDescriptor(
  channel: QrChannelItem,
  shifts?: readonly OperatingShiftItem[]
): ActiveQrModalDescriptor & { customQrUrl: string } {
  const shiftList = Array.isArray(shifts) ? shifts : settingsState.storeOperatingShifts;
  const matchedShift = channel.defaultShiftId
    ? shiftList.find(s => String(s.id) === String(channel.defaultShiftId))
    : null;
  const orderTypeLabel = getChannelDiningPolicyLabel(channel.diningPolicy);
  const menuModeLabel = matchedShift ? matchedShift.name : tr('qrMenuModeAuto', '依營業時段自動切換');
  const subtitleParts = [orderTypeLabel, menuModeLabel].filter(Boolean);
  const qrUrl = generateCollectionQrUrl({
    shiftId: channel.defaultShiftId || '',
    channelCode: channel.code || ''
  });
  return {
    id: channel.id || 'collection_qr',
    label: channel.label || '',
    isChannelQr: true,
    customQrUrl: qrUrl,
    badgeSubtitle: orderTypeLabel,
    subtitle: subtitleParts.join(' · '),
    badgePrefix: channel.label || '',
    fileSlug: channel.code || channel.id || 'channel'
  };
}

export function openChannelQrModal(channel: QrChannelItem): void {
  if (!channel) return;
  const modal = byId('tableQrModal');
  if (!modal) return;
  const host = getHost();

  const descriptor = buildChannelQrDescriptor(channel);
  settingsState.activeQrModalTable = descriptor;
  host.activeQrModalTable = descriptor;

  const controls = byId('collection-qr-controls');
  if (controls) controls.style.display = 'none';

  const badgeBox = byId('table-qr-badge-box');
  if (badgeBox) badgeBox.style.display = 'none';

  const titlePrefix = tr('qrModalTitlePrefix', 'QR Code');
  const titleEl = byId('table-qr-modal-title');
  if (titleEl) titleEl.innerText = `${titlePrefix} · ${descriptor.label}`;

  const brandEl = byId('table-qr-brand-display');
  if (brandEl) brandEl.innerText = descriptor.label;

  const instrEl = byId('i18n-table-qr-instruction-text');
  if (instrEl) instrEl.innerText = tr('tableQrInstruction', '請掃描 QR Code 線上點餐');

  const subEl = byId('i18n-table-qr-sub-text');
  if (subEl) subEl.innerText = descriptor.subtitle || descriptor.badgeSubtitle || '';

  const inputUrl = inputById('table-qr-url-input');
  if (inputUrl) inputUrl.value = descriptor.customQrUrl;

  renderModalQrPreview(descriptor.customQrUrl);
  modal.style.display = 'flex';
  if (!host.__posConfigLiffResolved && !getOrderPortalBaseUrl().startsWith('https://liff.line.me/')) {
    void ensurePosTenantLiffId().then(resolved => {
      if (
        resolved &&
        modal.style.display !== 'none' &&
        settingsState.activeQrModalTable?.isChannelQr &&
        settingsState.activeQrModalTable.fileSlug === descriptor.fileSlug
      ) {
        const updated = buildChannelQrDescriptor(channel);
        settingsState.activeQrModalTable = updated;
        host.activeQrModalTable = updated;
        if (inputUrl) inputUrl.value = updated.customQrUrl;
        renderModalQrPreview(updated.customQrUrl);
      }
    });
  }
}

export function openTableQrModal(tableId: string): void {
  const table = settingsState.currentRestaurantTables.find(item => item.id === tableId);
  if (!table) return;
  const host = getHost();
  const descriptor: ActiveQrModalDescriptor = { ...table };
  settingsState.activeQrModalTable = descriptor;
  host.activeQrModalTable = descriptor;

  const modal = byId('tableQrModal');
  if (!modal) return;

  const controls = byId('collection-qr-controls');
  if (controls) controls.style.display = 'none';

  const badgeBox = byId('table-qr-badge-box');
  if (badgeBox) badgeBox.style.display = 'inline-block';

  const titleEl = byId('table-qr-modal-title');
  if (titleEl) titleEl.innerText = tr('tableQrTitle', '桌號 QR Code');

  const badgeEl = byId('i18n-table-qr-dinein-badge');
  if (badgeEl) badgeEl.innerText = tr('tableQrDineInBadge', '內用桌號 / Table');

  const instrEl = byId('i18n-table-qr-instruction-text');
  if (instrEl) instrEl.innerText = tr('tableQrInstruction', '請掃描 QR Code 線上點餐');

  const subEl = byId('i18n-table-qr-sub-text');
  if (subEl) subEl.innerText = tr('tableQrSubInstruction', '掃描上方 QR Code 開啟菜單並送出訂單');

  const storeName = host.currentTenantBrandName || 'BLAB Store';
  const brandEl = byId('table-qr-brand-display');
  if (brandEl) brandEl.innerText = storeName;

  const labelEl = byId('table-qr-label-display');
  if (labelEl) labelEl.innerText = table.label;

  const qrUrl = generateTableQrUrl(table.label);
  const inputUrl = inputById('table-qr-url-input');
  if (inputUrl) inputUrl.value = qrUrl;

  renderModalQrPreview(qrUrl);
  modal.style.display = 'flex';
  if (!host.__posConfigLiffResolved && !getOrderPortalBaseUrl().startsWith('https://liff.line.me/')) {
    void ensurePosTenantLiffId().then(resolved => {
      if (resolved && modal.style.display !== 'none' && settingsState.activeQrModalTable?.id === table.id) {
        const updatedUrl = generateTableQrUrl(table.label);
        if (inputUrl) inputUrl.value = updatedUrl;
        renderModalQrPreview(updatedUrl);
      }
    });
  }
}

export function closeTableQrModal(): void {
  const modal = byId('tableQrModal');
  if (modal) modal.style.display = 'none';
}

export function copyTableQrUrl(): void {
  const input = inputById('table-qr-url-input');
  if (!input || !input.value) return;
  navigator.clipboard
    .writeText(input.value)
    .then(() => {
      const btn = byId('i18n-table-qr-copy-btn');
      const originalText = btn ? btn.innerText : '';
      if (btn) btn.innerText = tr('tableQrCopied', '已複製！');
      setTimeout(() => {
        if (btn) btn.innerText = originalText || tr('tableQrCopyLink', '複製連結');
      }, 2000);
    })
    .catch(() => {
      input.select();
      document.execCommand('copy');
      alert(tr('tableQrCopied', '已複製！'));
    });
}

function resolveQrTarget(tableId?: string): ActiveQrModalDescriptor | null {
  if (tableId) {
    const match = settingsState.currentRestaurantTables.find(item => item.id === tableId);
    if (match) return { ...match };
  }
  return settingsState.activeQrModalTable;
}

export async function downloadTableQrPng(tableId?: string): Promise<void> {
  const table = resolveQrTarget(tableId);
  if (!table) return;

  const storeName = getHost().currentTenantBrandName || 'BLAB Store';
  const qrUrl = table.customQrUrl || generateTableQrUrl(table.label);
  const badgeTitle = table.badgeSubtitle || tr('tableQrDineInBadge', '內用桌號 / Table');

  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

  ctx.fillStyle = '#0f172a';
  ctx.font = "900 36px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.textAlign = 'center';
  ctx.fillText(storeName, canvas.width / 2, 80);

  ctx.fillStyle = '#f0fdf4';
  ctx.strokeStyle = '#86efac';
  ctx.lineWidth = 3;
  const badgeW = 300;
  const badgeH = 100;
  const badgeX = (canvas.width - badgeW) / 2;
  const badgeY = 115;
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 14);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
    ctx.strokeRect(badgeX, badgeY, badgeW, badgeH);
  }

  ctx.fillStyle = '#166534';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(badgeTitle, canvas.width / 2, badgeY + 32);

  ctx.font = '900 44px sans-serif';
  ctx.fillStyle = '#15803d';
  ctx.fillText(table.label, canvas.width / 2, badgeY + 80);

  const qr = qrcode(0, 'M');
  qr.addData(qrUrl);
  qr.make();
  const qrImg = new Image();
  await new Promise<void>((resolve, reject) => {
    qrImg.onload = () => resolve();
    qrImg.onerror = err => reject(err);
    qrImg.src = qr.createDataURL(12, 2);
  });
  const qrSize = 360;
  ctx.drawImage(qrImg, (canvas.width - qrSize) / 2, 245, qrSize, qrSize);

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 26px sans-serif';
  ctx.fillText('請掃描 QR Code 線上點餐', canvas.width / 2, 650);

  ctx.font = '600 18px sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.fillText('Quét mã QR để đặt món', canvas.width / 2, 688);

  ctx.font = '500 14px sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('Powered by BLAB Multi-Tenant Order Platform', canvas.width / 2, 750);

  const link = document.createElement('a');
  link.download = table.fileSlug
    ? `QR_Menu_${table.fileSlug}.png`
    : `QR_Table_${table.label.replace(/\s+/g, '_')}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function printTableQrToPrinter(tableId?: string): Promise<void> {
  const table = resolveQrTarget(tableId);
  if (!table) return;
  const host = getHost();
  const printerService = host.PrinterService;

  if (!printerService || !printerService.isStationConfigured('cashier')) {
    alert(tr('tableNoPrinterConfigured', '尚未設定出單機，請至「出單與印表機」設定後再行列印'));
    return;
  }

  const btn = buttonById('btn-print-pos-table-qr');
  if (btn) btn.disabled = true;

  try {
    const cashierConfig = printerService.getSettings()?.cashier;
    const storeName = host.currentTenantBrandName || 'BLAB Store';
    const qrUrl = table.customQrUrl || generateTableQrUrl(table.label);
    const badgeTitle = table.badgeSubtitle || tr('tableQrDineInBadge', '內用桌號 / Table');

    const canvas = document.createElement('canvas');
    canvas.width = 576;
    canvas.height = 760;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#000000';
    ctx.font = 'bold 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(storeName, canvas.width / 2, 60);

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(30, 85);
    ctx.lineTo(canvas.width - 30, 85);
    ctx.stroke();

    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(badgeTitle, canvas.width / 2, 130);

    ctx.font = '900 48px sans-serif';
    ctx.fillText(table.label, canvas.width / 2, 190);

    ctx.beginPath();
    ctx.moveTo(60, 220);
    ctx.lineTo(canvas.width - 60, 220);
    ctx.stroke();

    const qr = qrcode(0, 'M');
    qr.addData(qrUrl);
    qr.make();
    const qrImg = new Image();
    await new Promise<void>((resolve, reject) => {
      qrImg.onload = () => resolve();
      qrImg.onerror = err => reject(err);
      qrImg.src = qr.createDataURL(10, 2);
    });
    const qrSize = 340;
    ctx.drawImage(qrImg, (canvas.width - qrSize) / 2, 250, qrSize, qrSize);

    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('請掃描 QR Code 線上點餐', canvas.width / 2, 640);

    ctx.font = 'normal 22px sans-serif';
    ctx.fillText('Quét mã QR để đặt món', canvas.width / 2, 680);

    ctx.beginPath();
    ctx.moveTo(30, 715);
    ctx.lineTo(canvas.width - 30, 715);
    ctx.stroke();

    const base64Png = canvas.toDataURL('image/png');
    await printerService.transmitReceiptBitmap(base64Png, cashierConfig, `Table QR - ${table.label}`);
    showSettingsToast(tr('tablePrintSuccess', '已送出列印任務'));
  } catch (err) {
    console.error('[TableQR] Print error:', err);
    alert(tr('tablePrintFail', '列印失敗，請檢查印表機連線'));
  } finally {
    if (btn) btn.disabled = false;
  }
}

interface PrintableQrCard extends ActiveQrModalDescriptor {
  qrUrl: string;
}

function renderPrintQrCardHtml(table: PrintableQrCard, storeName: string, qrDataUrl: string): string {
  const badgeHtml = table.isChannelQr
    ? `<div class="print-table-badge">${escapeNoticeHtml(table.label)}${
        table.badgeSubtitle ? ` (${escapeNoticeHtml(table.badgeSubtitle)})` : ''
      }</div>`
    : `<div class="print-table-badge">${escapeNoticeHtml(table.badgePrefix || '內用桌號')}: ${escapeNoticeHtml(
        table.label
      )}</div>`;
  return `
    <div class="print-table-qr-card">
      <div class="print-store-name">${escapeNoticeHtml(storeName)}</div>
      ${badgeHtml}
      <img src="${qrDataUrl}" alt="QR" class="print-qr-img">
      <div class="print-instruction-primary">請掃描 QR Code 線上點餐</div>
      <div class="print-instruction-secondary">Quét mã QR để đặt món</div>
    </div>
  `;
}

function printQrBatchA4(cards: PrintableQrCard[]): void {
  const printSheet = byId('tables-qr-print-sheet');
  if (!printSheet || !Array.isArray(cards) || cards.length === 0) return;
  const storeName = getHost().currentTenantBrandName || 'BLAB Store';
  printSheet.innerHTML = cards
    .map(item => renderPrintQrCardHtml(item, storeName, buildQrImageDataUrl(item.qrUrl)))
    .join('');
  printSheet.style.display = 'grid';
  window.print();
  setTimeout(() => {
    printSheet.style.display = 'none';
  }, 1000);
}

export function printSingleTableQrA4(tableId?: string): void {
  const table = resolveQrTarget(tableId);
  if (!table) return;
  const qrUrl = table.customQrUrl || generateTableQrUrl(table.label);
  printQrBatchA4([{ ...table, qrUrl }]);
}

export function printAllQrChannelsA4(channels?: readonly QrChannelItem[]): void {
  const list = Array.isArray(channels)
    ? channels
    : Array.isArray(getHost().storeQrChannels)
      ? getHost().storeQrChannels!
      : [];
  const active = list.filter(c => c && c.isActive !== false && c.is_active !== 0);
  if (active.length === 0) {
    alert(tr('qrNoActiveChannels', '目前無任何已啟用的 QR 渠道'));
    return;
  }
  printQrBatchA4(
    active.map(ch => {
      const desc = buildChannelQrDescriptor(ch);
      return { ...desc, qrUrl: desc.customQrUrl };
    })
  );
}

export function printAllTablesQrA4(): void {
  const activeTables = settingsState.currentRestaurantTables.filter(
    item => item.is_active === 1 || item.is_active === true
  );
  if (activeTables.length === 0) {
    alert(tr('staffNoTables', '目前無任何已啟用的桌號'));
    return;
  }
  printQrBatchA4(
    activeTables.map(table => ({
      ...table,
      qrUrl: generateTableQrUrl(table.label)
    }))
  );
}

export function openBatchTableModal(): void {
  const modal = byId('batchTableModal');
  if (!modal) return;
  const prefix = inputById('batch-table-prefix');
  const start = inputById('batch-table-start');
  const end = inputById('batch-table-end');
  const sort = inputById('batch-table-sort');
  if (prefix) prefix.value = '';
  if (start) start.value = '1';
  if (end) end.value = '10';
  if (sort) sort.value = String(getNextRestaurantTableSortOrder(false));
  modal.style.display = 'flex';
}

export function closeBatchTableModal(): void {
  const modal = byId('batchTableModal');
  if (modal) modal.style.display = 'none';
}

export async function submitBatchTable(): Promise<void> {
  const tenantId = getTenantId();
  if (!tenantId) return;

  const prefix = inputById('batch-table-prefix')?.value.trim() || '';
  const start = Number.parseInt(inputById('batch-table-start')?.value || '', 10);
  const end = Number.parseInt(inputById('batch-table-end')?.value || '', 10);
  const sortStart = Number.parseInt(inputById('batch-table-sort')?.value || '1', 10) || 1;

  if (Number.isNaN(start) || Number.isNaN(end) || start < 1 || end < start) {
    alert(tr('paymentInvalidRange', '請輸入有效的起始與結束編號'));
    return;
  }
  if (end - start > 100) {
    alert('單次最多批次建立 100 個桌號 / Mỗi lần tối đa 100 bàn');
    return;
  }

  const btn = buttonById('btn-save-batch-tables');
  if (btn) btn.disabled = true;

  try {
    const res = await settingsApiFetch(
      `${getWorkerBase()}/api/staff/tables/batch?tenant_id=${encodeURIComponent(tenantId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix, start, end, sort_start: sortStart })
      }
    );
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; created_count?: number };
    if (res.ok && data?.ok) {
      closeBatchTableModal();
      await loadRestaurantTables();
      showSettingsToast(tr('tableBatchSuccess', { count: data.created_count ?? 0 }) || `成功新增 ${data.created_count} 個桌號`);
    } else {
      alert(tr('tableBatchFail', '批次建立桌號失敗，請重試'));
    }
  } catch (err) {
    console.error('[BatchTable] Error:', err);
    alert(tr('staffNetworkError', '網路連線異常，請稍後再試'));
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function acceptMenuShiftsSnapshot(data: { operatingShifts: OperatingShiftItem[]; scheduleRevision?: unknown }): void {
  settingsState.storeOperatingShifts = data.operatingShifts;
  settingsState.storeScheduleRevision = data.scheduleRevision;
}

export function formatScheduleError(detail: {
  error?: string;
  conflicts?: Array<{ shiftName?: string }>;
}): string {
  if (detail.error === 'MENU_SCHEDULE_CONFLICT') return tr('menuScheduleConflict');
  if (detail.error === 'SHIFTS_OUTSIDE_OPERATING_HOURS') {
    const names = [...new Set((detail.conflicts || []).map(c => c.shiftName).filter(Boolean))].join(', ');
    return `${tr('shiftCoverageError')} ${names}`;
  }
  if (detail.error === 'INVALID_OPERATING_HOURS') return tr('shiftInvalidTime');
  return detail.error || tr('saveFail');
}
