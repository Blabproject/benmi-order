// ==========================================
// Benmi POS - Module: Store Settings & Hours
// ==========================================

let currentStoreStatus = 'open';
var rawStoreStatus = 'open';
let storeOperatingHours = null;
let storeOperatingShifts = [];
let storeScheduleRevision;
window.storeOperatingShifts = storeOperatingShifts;
let allowScheduledPickup = true;
let allowDineIn = true;
// Branding can resolve from localStorage before this script loads. Keep those
// capabilities so opening #menu-schedule does not redirect on a warm reload.
let currentTenantFeatures = Array.isArray(window.currentTenantFeatures) ? window.currentTenantFeatures : [];
window.currentTenantFeatures = currentTenantFeatures;
function isMenuScheduleFeatureEnabled() {
  const feats = Array.isArray(window.currentTenantFeatures) ? window.currentTenantFeatures : currentTenantFeatures;
  return Array.isArray(feats) && feats.includes('menu_schedule');
}
window.isMenuScheduleFeatureEnabled = isMenuScheduleFeatureEnabled;

function hasDineInFeatureEnabled() {
  const feats = Array.isArray(window.currentTenantFeatures) ? window.currentTenantFeatures : currentTenantFeatures;
  return (Array.isArray(feats) && (feats.includes('dine_in') || feats.includes('table_qr_ordering')))
    || Boolean(window.hasTableQrOrdering)
    || Boolean(window.staffOrderingCapabilities?.tables_read);
}
window.hasDineInFeatureEnabled = hasDineInFeatureEnabled;

function isMenuScheduleWorkspaceAvailable() {
  return isMenuScheduleFeatureEnabled() || hasDineInFeatureEnabled();
}
window.isMenuScheduleWorkspaceAvailable = isMenuScheduleWorkspaceAvailable;
let currentStoreLogoUrl = null;
let pendingLogoDataUri = null;

const DAY_NAMES = {
  "zh-TW": ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"],
  "vi": ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"]
};

function toggleStoreStatusMenu(e) {
  if (e) e.stopPropagation();
  const dd = document.getElementById("store-status-dropdown");
  if (dd) dd.classList.toggle("open");
}

// Click outside to close store status menu
document.addEventListener("click", (e) => {
  const dd = document.getElementById("store-status-dropdown");
  if (dd && !dd.contains(e.target)) {
    dd.classList.remove("open");
  }
});

var currentAutoOpenBeforeMinutes = 60;

function _parsePosClockToHours(clock) {
  if (typeof clock !== 'string') return null;
  const match = clock.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 24 || m < 0 || m > 59) return null;
  return h + m / 60;
}

function _parsePosOperatingHoursMap(operatingHours) {
  if (!operatingHours) return {};
  if (typeof operatingHours === 'string') {
    const trimmed = operatingHours.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const res = {};
        for (let i = 0; i < 7; i++) res[i] = parsed;
        return res;
      }
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      const match = trimmed.match(/(\d{1,2}:\d{2})\s*[-~至到]\s*(\d{1,2}:\d{2})/);
      if (!match) return {};
      const start = match[1].padStart(5, '0');
      const end = match[2].padStart(5, '0');
      const res = {};
      for (let i = 0; i < 7; i++) res[i] = [{ start, end }];
      return res;
    }
  }
  if (typeof operatingHours === 'object') return operatingHours;
  return {};
}

function getPosStoreBusinessDateStr(dateObj = new Date(), operatingHours = null) {
  const nowTw = new Date(dateObj.getTime() + 8 * 3600000);
  const parsedHours = _parsePosOperatingHoursMap(operatingHours);
  const todayDow = nowTw.getUTCDay();
  const yesterdayDow = (todayDow + 6) % 7;
  const timeValue = nowTw.getUTCHours() + nowTw.getUTCMinutes() / 60;

  const yesterdayShifts = parsedHours[yesterdayDow] || parsedHours[String(yesterdayDow)];
  let maxOvernightEnd = 0;
  let endedAtMidnight = false;
  if (Array.isArray(yesterdayShifts)) {
    for (const shift of yesterdayShifts) {
      const startVal = _parsePosClockToHours(shift?.start);
      const rawEndVal = _parsePosClockToHours(shift?.end);
      if (startVal === null || rawEndVal === null) continue;
      const endVal = (shift?.end === '00:00' || shift?.end === '24:00' || rawEndVal === 0 || (startVal >= 12 && rawEndVal === 12))
        ? 24
        : rawEndVal;
      if (endVal === 24) {
        endedAtMidnight = true;
      } else if (endVal < startVal && endVal > maxOvernightEnd) {
        maxOvernightEnd = endVal;
      }
    }
  }

  if (maxOvernightEnd > 0 || endedAtMidnight) {
    const todayShifts = parsedHours[todayDow] || parsedHours[String(todayDow)];
    let todayFirstStart = 24;
    if (Array.isArray(todayShifts)) {
      for (const shift of todayShifts) {
        const startVal = _parsePosClockToHours(shift?.start);
        if (startVal !== null && startVal < todayFirstStart) {
          todayFirstStart = startVal;
        }
      }
    }
    const overnightGraceCutoff = maxOvernightEnd > 0
      ? Math.min(Math.max(maxOvernightEnd + 4, 6), todayFirstStart)
      : Math.min(2, todayFirstStart);
    if (timeValue < overnightGraceCutoff) {
      const yTw = new Date(dateObj.getTime() - 86400000 + 8 * 3600000);
      return `${yTw.getUTCFullYear()}-${String(yTw.getUTCMonth() + 1).padStart(2, '0')}-${String(yTw.getUTCDate()).padStart(2, '0')}`;
    }
  }

  return `${nowTw.getUTCFullYear()}-${String(nowTw.getUTCMonth() + 1).padStart(2, '0')}-${String(nowTw.getUTCDate()).padStart(2, '0')}`;
}

function isStoreClosedExpired(closedDate, nowTime = new Date(), operatingHours = null, autoOpenBeforeMinutes = 60) {
  if (!closedDate) return true;
  const match = closedDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return true;
  const cYear = parseInt(match[1], 10);
  const cMonth = parseInt(match[2], 10);
  const cDay = parseInt(match[3], 10);

  const parsedHours = _parsePosOperatingHoursMap(operatingHours);

  const leadMinutes = typeof autoOpenBeforeMinutes === 'number' && !isNaN(autoOpenBeforeMinutes) && autoOpenBeforeMinutes >= 0
    ? autoOpenBeforeMinutes
    : 60;

  let foundShift = null;
  for (let offset = 1; offset <= 7; offset++) {
    const candDateUtc = new Date(Date.UTC(cYear, cMonth - 1, cDay + offset));
    const dayOfWeek = candDateUtc.getUTCDay();
    const shifts = parsedHours[dayOfWeek] || parsedHours[String(dayOfWeek)];
    if (Array.isArray(shifts) && shifts.length > 0) {
      const validStarts = shifts
        .map(s => ({ start: s?.start, hours: _parsePosClockToHours(s?.start) }))
        .filter(s => typeof s.start === 'string' && s.hours !== null)
        .sort((a, b) => a.hours - b.hours);
      if (validStarts.length > 0) {
        foundShift = {
          candYear: candDateUtc.getUTCFullYear(),
          candMonth: candDateUtc.getUTCMonth() + 1,
          candDay: candDateUtc.getUTCDate(),
          start: validStarts[0].start
        };
        break;
      }
    }
  }

  const nowMs = nowTime.getTime();

  if (foundShift) {
    const [sH, sM] = foundShift.start.split(':').map(Number);
    const validH = isNaN(sH) ? 11 : sH;
    const validM = isNaN(sM) ? 0 : sM;
    const shiftStartUtcMs = Date.UTC(foundShift.candYear, foundShift.candMonth - 1, foundShift.candDay, validH - 8, validM, 0);
    const reopenUtcMs = shiftStartUtcMs - (leadMinutes * 60 * 1000);
    return nowMs >= reopenUtcMs;
  }

  const nextDayUtc = new Date(Date.UTC(cYear, cMonth - 1, cDay + 1));
  const nextDayOfWeek = nextDayUtc.getUTCDay();
  const defaultHour = (nextDayOfWeek === 0 || nextDayOfWeek === 6) ? 9 : 11;
  const defaultShiftUtcMs = Date.UTC(nextDayUtc.getUTCFullYear(), nextDayUtc.getUTCMonth(), nextDayUtc.getUTCDate(), defaultHour - 8, 0, 0);
  const defaultReopenUtcMs = defaultShiftUtcMs - (leadMinutes * 60 * 1000);

  if (nowMs >= defaultReopenUtcMs) {
    return true;
  }

  const nowTw = new Date(nowTime.getTime() + 8 * 3600000);
  const daysDiff = (Date.UTC(nowTw.getUTCFullYear(), nowTw.getUTCMonth(), nowTw.getUTCDate()) -
    Date.UTC(cYear, cMonth - 1, cDay)) / 86400000;
  return daysDiff > 7;
}

function renderStoreStatusUI(status) {
  let resolved = status || 'open';
  if (typeof resolved === 'string' && resolved.startsWith('closed:')) {
    rawStoreStatus = resolved;
    const closedDate = resolved.slice(7).trim();
    if (isStoreClosedExpired(closedDate, new Date(), storeOperatingHours, currentAutoOpenBeforeMinutes)) {
      resolved = 'open';
      rawStoreStatus = 'open';
    } else {
      resolved = 'closed';
    }
  } else {
    rawStoreStatus = resolved;
  }
  currentStoreStatus = resolved;
  const btn = document.getElementById("store-status-btn");
  const label = document.getElementById("store-status-label");
  
  if (btn) {
    btn.className = `store-status-pill ${currentStoreStatus}`;
  }
  if (label) {
    if (currentStoreStatus === 'open') label.innerText = t('statusOpen');
    else if (currentStoreStatus === 'busy') label.innerText = t('statusBusy');
    else if (currentStoreStatus === 'paused') label.innerText = t('statusPaused');
    else if (currentStoreStatus === 'closed') label.innerText = t('statusClosed');
  }

  const mobileSub = document.getElementById("sidebar-mobile-sub");
  if (mobileSub) {
    if (currentStoreStatus === 'open') mobileSub.innerText = t('statusOpen');
    else if (currentStoreStatus === 'busy') mobileSub.innerText = t('statusBusy');
    else if (currentStoreStatus === 'paused') mobileSub.innerText = t('statusPaused');
    else if (currentStoreStatus === 'closed') mobileSub.innerText = t('statusClosed');
  }

  // Update options in dropdown menu
  document.querySelectorAll(".status-option").forEach(opt => {
    opt.classList.toggle("active", opt.dataset.status === currentStoreStatus);
  });

  // Update boxes in Settings panel
  document.querySelectorAll(".status-select-box").forEach(box => {
    const pressed = box.id === `status-box-${currentStoreStatus}`;
    box.classList.toggle("active", pressed);
    box.setAttribute?.("aria-pressed", String(pressed));
  });
}

var currentPrepTimeMinutes = 5;

function renderStorePrepTimeUI(mins) {
  if (typeof mins === 'number') currentPrepTimeMinutes = mins;
  const label = t('prepTimeMin', { n: currentPrepTimeMinutes }) || `${currentPrepTimeMinutes} 分鐘`;
  const badge1 = document.getElementById('store-preptime-current-badge');
  const badge2 = document.getElementById('setting-preptime-badge');
  if (badge1) badge1.textContent = label;
  if (badge2) badge2.textContent = label;

  document.querySelectorAll('.preptime-chip, .setting-preptime-btn').forEach(btn => {
    const val = btn.dataset.minutes;
    if (val === 'custom') {
      const isPreset = [5, 10, 15, 20, 30, 45, 60].includes(currentPrepTimeMinutes);
      btn.classList.toggle('active', !isPreset);
    } else {
      btn.classList.toggle('active', Number(val) === currentPrepTimeMinutes);
    }
  });
}

function _settingsApiFetch(url, options) {
  return (typeof posApiFetch === "function" ? posApiFetch : fetch)(url, options);
}

async function setStorePrepTime(mins, e) {
  if (e) e.stopPropagation();
  mins = parseInt(mins, 10);
  if (isNaN(mins) || mins < 0) mins = 5;
  if (mins > 180) mins = 180;

  const prev = currentPrepTimeMinutes;
  renderStorePrepTimeUI(mins);

  try {
    const tenantId = typeof getTenantIdFromUrl === 'function' ? getTenantIdFromUrl() : '';
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prepTimeMinutes: mins })
    });
    if (!res.ok) throw new Error("API returned " + res.status);
    if (typeof showToast === 'function') {
      showToast(t('prepTimeSaved', { n: mins }) || `已更新備餐時間為 ${mins} 分鐘`);
    }
  } catch (err) {
    alert((t("saveFail") || "儲存失敗: ") + err.message);
    renderStorePrepTimeUI(prev);
  }
}

function openCustomPrepTimePrompt(e) {
  if (e) e.stopPropagation();
  const input = prompt(t('prepTimePrompt') || '請輸入預估出餐時間（分鐘，0-180）:', currentPrepTimeMinutes);
  if (input !== null) {
    const parsed = parseInt(input.trim(), 10);
    if (!isNaN(parsed) && parsed >= 0 && parsed <= 180) {
      setStorePrepTime(parsed);
    } else {
      alert(t('prepTimeInvalid') || '請輸入 0 至 180 之間的有效分鐘數');
    }
  }
}

function renderAutoOpenBeforeMinutesUI(mins) {
  if (typeof mins === 'number') currentAutoOpenBeforeMinutes = mins;
  const badge = document.getElementById('setting-auto-reopen-badge');
  if (badge) {
    if (currentAutoOpenBeforeMinutes === 0) {
      badge.textContent = t('autoReopenOnTimeBadge') || '準時開門';
    } else if (currentAutoOpenBeforeMinutes % 60 === 0) {
      const hours = currentAutoOpenBeforeMinutes / 60;
      badge.textContent = t('autoReopenHourBadge', { n: hours }) || `${hours} 小時`;
    } else {
      badge.textContent = t('autoReopenMinBadge', { n: currentAutoOpenBeforeMinutes }) || `${currentAutoOpenBeforeMinutes} 分鐘`;
    }
  }

  document.querySelectorAll('.auto-reopen-chip').forEach(btn => {
    const val = btn.dataset.minutes;
    if (val === 'custom') {
      const isPreset = [0, 30, 60, 120].includes(currentAutoOpenBeforeMinutes);
      btn.classList.toggle('active', !isPreset);
    } else {
      btn.classList.toggle('active', Number(val) === currentAutoOpenBeforeMinutes);
    }
  });
}

async function setAutoOpenBeforeMinutes(mins, e) {
  if (e) e.stopPropagation();
  mins = parseInt(mins, 10);
  if (isNaN(mins) || mins < 0) mins = 60;
  if (mins > 360) mins = 360;

  const prev = currentAutoOpenBeforeMinutes;
  renderAutoOpenBeforeMinutesUI(mins);
  renderStoreStatusUI(rawStoreStatus || currentStoreStatus);

  try {
    const tenantId = typeof getTenantIdFromUrl === 'function' ? getTenantIdFromUrl() : '';
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoOpenBeforeMinutes: mins })
    });
    if (!res.ok) throw new Error("API returned " + res.status);
    if (typeof showToast === 'function') {
      const timeLabel = mins === 0
        ? (t('autoReopenOnTimeBadge') || '準時開門')
        : (mins % 60 === 0 ? (t('autoReopenHourBadge', { n: mins / 60 }) || `${mins / 60} 小時`) : (t('autoReopenMinBadge', { n: mins }) || `${mins} 分鐘`));
      showToast(t('autoReopenSaved', { t: timeLabel }) || `已更新自動恢復時間為營業前 ${timeLabel}`);
    }
  } catch (err) {
    alert((t("saveFail") || "儲存失敗: ") + err.message);
    renderAutoOpenBeforeMinutesUI(prev);
    renderStoreStatusUI(rawStoreStatus || currentStoreStatus);
  }
}

function openCustomAutoReopenPrompt(e) {
  if (e) e.stopPropagation();
  const input = prompt(t('autoReopenPrompt') || '請輸入營業前多久自動開放接單（分鐘，0-360）:', currentAutoOpenBeforeMinutes);
  if (input !== null) {
    const parsed = parseInt(input.trim(), 10);
    if (!isNaN(parsed) && parsed >= 0 && parsed <= 360) {
      setAutoOpenBeforeMinutes(parsed);
    } else {
      alert(t('autoReopenInvalid') || '請輸入 0 至 360 之間的有效分鐘數');
    }
  }
}

async function setStoreStatus(newStatus) {
  if (!['open', 'busy', 'paused', 'closed'].includes(newStatus)) return;
  const dd = document.getElementById("store-status-dropdown");
  if (dd) dd.classList.remove("open");
  if (typeof rawStoreStatus === 'string' && rawStoreStatus.startsWith('closed:')) {
    renderStoreStatusUI(rawStoreStatus);
  }
  if (newStatus === currentStoreStatus) return;

  const prevStatus = rawStoreStatus || currentStoreStatus;
  const optimisticStatus = newStatus === 'closed'
    ? `closed:${getPosStoreBusinessDateStr(new Date(), storeOperatingHours)}`
    : newStatus;
  renderStoreStatusUI(optimisticStatus);

  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${getTenantIdFromUrl()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storeStatus: newStatus })
    });
    if (!res.ok) throw new Error("API returned " + res.status);
    const saved = await res.json().catch(() => null);
    if (saved && (saved.rawStoreStatus || saved.storeStatus)) {
      renderStoreStatusUI(saved.rawStoreStatus || saved.storeStatus);
    }
  } catch (e) {
    alert(t("saveFail") + e.message);
    renderStoreStatusUI(prevStatus);
  }
}

function ensureParsedOperatingHours(raw) {
  if (!raw) return createDefaultOperatingHours();
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      const match = raw.match(/(\d{1,2}:\d{2})\s*[-~至到]\s*(\d{1,2}:\d{2})/);
      const start = match ? match[1].padStart(5, '0') : "11:00";
      const end = match ? match[2].padStart(5, '0') : "21:00";
      const res = {};
      for (let i = 0; i < 7; i++) res[i] = [{ start, end }];
      return res;
    }
  }
  if (typeof raw === 'object' && raw !== null) {
    const res = {};
    for (let i = 0; i < 7; i++) {
      const s = raw[i] || raw[String(i)] || [];
      res[i] = Array.isArray(s) ? s : [];
    }
    return res;
  }
  return createDefaultOperatingHours();
}

async function loadStoreStatus(options = {}) {
  const isBackground = Boolean(options && options.background);
  const tenantId = getTenantIdFromUrl();
  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}&_t=${Date.now()}`);
    if (res.ok) {
      const data = await res.json();
      if (getTenantIdFromUrl() !== tenantId) return;
      if (data.liffId !== undefined) {
        window.currentTenantLiffId = typeof data.liffId === "string" ? data.liffId.trim() : "";
        window.__posConfigLiffResolved = true;
        window.__posLiffTenantId = tenantId;
      }
      if (data.rawStoreStatus || data.storeStatus) {
        rawStoreStatus = data.rawStoreStatus || data.storeStatus;
        currentStoreStatus = data.storeStatus || rawStoreStatus;
      }
      if (data.allowScheduledPickup !== undefined) {
        allowScheduledPickup = data.allowScheduledPickup;
      }
      if (data.allowDineIn !== undefined) {
        allowDineIn = Boolean(data.allowDineIn);
        window.allowDineIn = allowDineIn;
      }
      if (data.features) {
        currentTenantFeatures = Array.isArray(data.features) ? data.features : (typeof data.features === 'string' ? JSON.parse(data.features) : []);
        window.currentTenantFeatures = currentTenantFeatures;
        window.__posFeaturesResolved = true;
        if (typeof isPosWebLoginEnabled === 'function' && isPosWebLoginEnabled() && typeof getPosSessionToken === 'function' && !getPosSessionToken()) {
          if (typeof lockPosForLogin === 'function') lockPosForLogin(getTenantIdFromUrl());
        }
        window.syncPOSSettingsView?.();
        void window.TakeawayPOS?.refresh();
      }
      if (data.prepTimeMinutes !== undefined) {
        currentPrepTimeMinutes = Number(data.prepTimeMinutes);
      }
      if (data.autoOpenBeforeMinutes !== undefined) {
        currentAutoOpenBeforeMinutes = Number(data.autoOpenBeforeMinutes);
      }
      if (data.paymentMethods && Array.isArray(data.paymentMethods)) {
        currentPaymentMethods = data.paymentMethods;
      }
      if (typeof setTenantLocaleConfig === "function") {
        setTenantLocaleConfig(
          data.locale || "zh-TW",
          data.supportedLocales,
          typeof data.i18nEnabled === "boolean" ? data.i18nEnabled : undefined
        );
      }
      if (!isBackground) {
        storeOperatingHours = ensureParsedOperatingHours(data.operatingHours);
        storeScheduleRevision = data.scheduleRevision;
      }
      if (data.features && typeof data.allowDineIn === "boolean") {
        window.syncLiveDiningFilter?.(data.allowDineIn, currentTenantFeatures);
      }
    }
  } catch (e) {
    console.error("loadStoreStatus error:", e);
  }
  renderStoreStatusUI(rawStoreStatus || currentStoreStatus);
  renderStorePrepTimeUI(currentPrepTimeMinutes);
  renderAutoOpenBeforeMinutesUI(currentAutoOpenBeforeMinutes);
  renderPaymentMethodsSetting(currentPaymentMethods, isLinePayConfigured);
  try {
    if (tenantId) {
      fetch(`${WORKER_BASE}/api/payments/config?tenant_id=${encodeURIComponent(tenantId)}`)
        .then(r => r.ok ? r.json() : null)
        .then(payCfg => {
          if (payCfg) {
            isLinePayConfigured = payCfg.linePay?.configured === true;
            if (payCfg.paymentMethods && Array.isArray(payCfg.paymentMethods)) {
              currentPaymentMethods = payCfg.paymentMethods;
            }
            renderPaymentMethodsSetting(currentPaymentMethods, isLinePayConfigured);
          }
        })
        .catch(() => {});
    }
  } catch (_) {}
  if (typeof posHistoryController !== "undefined") posHistoryController?.syncContext();
  if (typeof window.syncMenuScheduleEntryButtonVisibility === "function") {
    window.syncMenuScheduleEntryButtonVisibility();
  }
  renderLanguageSetting();
  renderDineInSetting();
  renderReportsSetting();
}

function openSettings() {
  if (activeTab === "menu" && !confirmLeaveMenu()) return;
  resetStorePinChangeForm();
  activeTab = "settings";
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".mini-btn").forEach(t => t.classList.remove("active"));
  const tabSettings = document.getElementById("tab-settings");
  if (tabSettings) tabSettings.classList.add("active");
  if (typeof updateSidebarActive === "function") {
    updateSidebarActive("settings");
  }
  document.querySelectorAll(".content").forEach(c => c.style.display = "none");
  const viewSettings = document.getElementById("view-settings");
  if (viewSettings) viewSettings.style.display = "block";
  loadOperatingHours();
  renderLanguageSetting();
  renderDineInSetting();
  loadRestaurantTablesSetting();
  renderReportsSetting();
  renderStorePairingSection();
  if (typeof window.loadPOSScreenOrientationSetting === 'function') window.loadPOSScreenOrientationSetting();
  loadPOSPrinterSettings();
  let lastTab = "setting-card-status";
  try {
    const savedTab = sessionStorage.getItem("last_settings_tab");
    if (savedTab && savedTab !== "setting-card-tables") lastTab = savedTab;
  } catch (e) {}
  switchSettingTab(lastTab);
}

async function loadOperatingHours() {
  const tenantId = getTenantIdFromUrl();

  // Instant render from local cache if available
  try {
    const cachedStr = localStorage.getItem("tenant_branding_" + tenantId) || localStorage.getItem("tenant_theme_" + tenantId);
    if (cachedStr) {
      const cached = JSON.parse(cachedStr);
      if (cached.storeAddress !== undefined && cached.storeAddress !== null) {
        const addrInput = document.getElementById("setting-store-address-input");
        if (addrInput && !addrInput.value) addrInput.value = cached.storeAddress || "";
      }
      if (cached.announcement !== undefined && cached.announcement !== null) {
        const annInput = document.getElementById("setting-store-announcement-input");
        if (annInput && !annInput.value) annInput.value = cached.announcement || "";
      }
      if (cached.logoUrl && !currentStoreLogoUrl) {
        currentStoreLogoUrl = cached.logoUrl;
        renderStoreLogoUI(cached.logoUrl);
      }
    }
  } catch(e) {}

  if (!currentStoreLogoUrl) {
    const bLogo = document.getElementById("brand-logo");
    if (bLogo && bLogo.src && bLogo.style.display !== "none" && !bLogo.src.endsWith("#")) {
      currentStoreLogoUrl = bLogo.src;
      renderStoreLogoUI(bLogo.src);
    }
  }

  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}&_t=${Date.now()}`);
    if (res.ok) {
      const data = await res.json();
      if (getTenantIdFromUrl() !== tenantId) return;
      if (data.liffId !== undefined) {
        window.currentTenantLiffId = typeof data.liffId === "string" ? data.liffId.trim() : "";
        window.__posConfigLiffResolved = true;
        window.__posLiffTenantId = tenantId;
      }
      storeOperatingHours = ensureParsedOperatingHours(data.operatingHours);
      storeScheduleRevision = data.scheduleRevision;
      storeOperatingShifts = Array.isArray(data.operatingShifts) && data.operatingShifts.length > 0
        ? data.operatingShifts.map((s, idx) => ({
            ...s,
            id: s.id || `shift_${idx + 1}`,
            name: s.name || `${t("shiftDefaultNamePrefix") || "時段"} ${idx + 1}`,
            shiftType: s.shiftType === "menu_window" ? "menu_window" : "operating",
            displayMode: s.displayMode || "switcher",
            diningPolicy: s.diningPolicy || "inherit",
            sortOrder: Number.isFinite(Number(s.sortOrder)) ? Number(s.sortOrder) : idx,
            isActive: s.isActive !== false,
            windows: Array.isArray(s.windows) ? s.windows.map(w => ({
              ...w,
              dayOfWeek: Number(w.dayOfWeek),
              startTime: String(w.startTime || "11:00"),
              endTime: String(w.endTime || "21:00"),
              isActive: w.isActive !== false
            })) : []
          }))
        : [];
      window.storeOperatingShifts = storeOperatingShifts;
      window.storeQrChannels = Array.isArray(data.qrChannels) ? data.qrChannels : [];
      window.dineInTableMode = data.dineInTableMode || "required";
      allowScheduledPickup = data.allowScheduledPickup !== undefined ? data.allowScheduledPickup : true;
      allowDineIn = data.allowDineIn !== undefined ? Boolean(data.allowDineIn) : true;
      window.allowDineIn = allowDineIn;
      if (data.features) {
        currentTenantFeatures = Array.isArray(data.features) ? data.features : (typeof data.features === 'string' ? JSON.parse(data.features) : []);
        window.currentTenantFeatures = currentTenantFeatures;
        if (typeof data.allowDineIn === "boolean") {
          window.syncLiveDiningFilter?.(data.allowDineIn, currentTenantFeatures);
        }
      }
      if (data.autoOpenBeforeMinutes !== undefined) {
        currentAutoOpenBeforeMinutes = Number(data.autoOpenBeforeMinutes);
      }
      if (data.rawStoreStatus || data.storeStatus) {
        rawStoreStatus = data.rawStoreStatus || data.storeStatus;
        currentStoreStatus = data.storeStatus || rawStoreStatus;
      }
      if (data.storeAddress !== undefined && data.storeAddress !== null) {
        const addrInput = document.getElementById("setting-store-address-input");
        if (addrInput) addrInput.value = data.storeAddress || "";
      }
      if (data.announcement !== undefined && data.announcement !== null) {
        const annInput = document.getElementById("setting-store-announcement-input");
        if (annInput) annInput.value = data.announcement || "";
      }
      if (data.storeNotice !== undefined) fillStoreNoticeForm(data.storeNotice);
      if (typeof setTenantLocaleConfig === "function") {
        setTenantLocaleConfig(
          data.locale || "zh-TW",
          data.supportedLocales,
          typeof data.i18nEnabled === "boolean" ? data.i18nEnabled : undefined
        );
      }
      if (data.logoUrl) {
        currentStoreLogoUrl = data.logoUrl;
        renderStoreLogoUI(data.logoUrl);
      } else if (!currentStoreLogoUrl) {
        currentStoreLogoUrl = null;
        renderStoreLogoUI(null);
      }
    } else {
      storeOperatingHours = createDefaultOperatingHours();
      storeOperatingShifts = [];
      window.storeOperatingShifts = storeOperatingShifts;
      allowScheduledPickup = true;
      allowDineIn = true;
      window.allowDineIn = allowDineIn;
      if (!currentStoreLogoUrl) renderStoreLogoUI(null);
    }
  } catch (e) {
    storeOperatingHours = createDefaultOperatingHours();
    storeOperatingShifts = [];
    window.storeOperatingShifts = storeOperatingShifts;
    allowScheduledPickup = true;
    allowDineIn = true;
    window.allowDineIn = allowDineIn;
    if (!currentStoreLogoUrl) renderStoreLogoUI(null);
  }
  renderStoreStatusUI(rawStoreStatus || currentStoreStatus);
  renderOperatingHours();
  renderScheduledPickupSetting();
  renderPaymentMethodsSetting();
  renderDineInSetting();
  if (typeof posHistoryController !== "undefined") posHistoryController?.syncContext();
  if (typeof window.syncMenuScheduleEntryButtonVisibility === "function") {
    window.syncMenuScheduleEntryButtonVisibility();
  }
}

function renderScheduledPickupSetting() {
  const radioTrue = document.getElementById("setting-allow-scheduled-true");
  const radioFalse = document.getElementById("setting-allow-scheduled-false");
  if (radioTrue && radioFalse) {
    radioTrue.checked = (allowScheduledPickup === true);
    radioFalse.checked = (allowScheduledPickup === false);
  }
  updateModeCardStyles(allowScheduledPickup);
  renderStorePrepTimeUI(currentPrepTimeMinutes);
}

function applyOptionCardStyle(card, isSelected) {
  if (!card) return;
  card.classList.toggle("is-selected", Boolean(isSelected));
}

function updateModeCardStyles(isScheduled) {
  const cardScheduled = document.getElementById("mode-card-scheduled");
  const cardAsap = document.getElementById("mode-card-asap");
  applyOptionCardStyle(cardScheduled, isScheduled);
  applyOptionCardStyle(cardAsap, !isScheduled);
}

function onPickupModeChange(isScheduled) {
  allowScheduledPickup = isScheduled;
  updateModeCardStyles(isScheduled);
}

async function saveScheduledPickupSetting() {
  const btn = document.getElementById("btn-save-pickup-setting");
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }
  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${getTenantIdFromUrl()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        allowScheduledPickup: allowScheduledPickup,
        prepTimeMinutes: currentPrepTimeMinutes
      })
    });
    if (!res.ok) throw new Error("API returned " + res.status);
    alert(t("saveSuccess"));
  } catch (e) {
    alert(t("saveFail") + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}

var currentPaymentMethods = ['line_pay'];
var isLinePayConfigured = false;

function togglePaymentCardStyle(opt) {
  const isLinePay = opt === 'line_pay';
  const card = document.getElementById(isLinePay ? 'payment-card-linepay' : 'payment-card-cash');
  const input = document.getElementById(isLinePay ? 'setting-payment-opt-linepay' : 'setting-payment-opt-cash');
  if (card && input) {
    applyOptionCardStyle(card, input.checked);
  }
}
window.togglePaymentCardStyle = togglePaymentCardStyle;

function renderPaymentMethodsSetting(methods, linePayConfigured) {
  if (Array.isArray(methods) && methods.length > 0) {
    currentPaymentMethods = methods;
  }
  if (linePayConfigured !== undefined) {
    isLinePayConfigured = Boolean(linePayConfigured);
  }

  if (!isLinePayConfigured) currentPaymentMethods = ['cash'];

  const linepayInput = document.getElementById('setting-payment-opt-linepay');
  const cashInput = document.getElementById('setting-payment-opt-cash');
  if (linepayInput) {
    linepayInput.checked = currentPaymentMethods.includes('line_pay');
    linepayInput.disabled = !isLinePayConfigured;
  }
  if (cashInput) {
    cashInput.checked = currentPaymentMethods.includes('cash');
    cashInput.disabled = !isLinePayConfigured;
  }

  togglePaymentCardStyle('line_pay');
  togglePaymentCardStyle('cash');

  const linepayCard = document.getElementById('payment-card-linepay');
  if (linepayCard) {
    linepayCard.setAttribute('aria-disabled', String(!isLinePayConfigured));
    linepayCard.style.opacity = isLinePayConfigured ? '1' : '0.55';
    linepayCard.style.cursor = isLinePayConfigured ? 'pointer' : 'not-allowed';
  }
  const cashCard = document.getElementById('payment-card-cash');
  if (cashCard) cashCard.style.cursor = isLinePayConfigured ? 'pointer' : 'default';
  const hint = document.getElementById('i18n-payment-settings-hint');
  if (hint) hint.textContent = t(isLinePayConfigured ? 'paymentSettingsHint' : 'paymentSettingsUnavailableHint');

  const badge = document.getElementById('setting-payment-linepay-badge');
  if (badge) {
    badge.textContent = t(isLinePayConfigured ? 'paymentBadgeActive' : 'paymentBadgeInactive');
    badge.dataset.enabled = String(isLinePayConfigured);
  }
}
window.renderPaymentMethodsSetting = renderPaymentMethodsSetting;

async function savePaymentMethodsSetting() {
  const linepay = isLinePayConfigured && document.getElementById('setting-payment-opt-linepay')?.checked;
  const cash = !isLinePayConfigured || document.getElementById('setting-payment-opt-cash')?.checked;

  if (!linepay && !cash) {
    alert(t('paymentMinOneRequired') || '請至少選擇一種付款方式！');
    return;
  }

  const newMethods = [];
  if (linepay) newMethods.push('line_pay');
  if (cash) newMethods.push('cash');

  const btn = document.getElementById('btn-save-payment-setting');
  const oldText = btn ? btn.innerText : '';
  if (btn) { btn.innerText = t('saving') || '儲存中...'; btn.disabled = true; }

  try {
    const tenantId = typeof getTenantIdFromUrl === 'function' ? getTenantIdFromUrl() : '';
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentMethods: newMethods })
    });
    if (!res.ok) throw new Error('API returned ' + res.status);

    currentPaymentMethods = newMethods;
    renderPaymentMethodsSetting(newMethods);
    if (typeof showToast === 'function') {
      showToast(t('paymentSettingsSaved') || '已成功儲存付款方式設定！');
    } else {
      alert(t('paymentSettingsSaved') || '已成功儲存付款方式設定！');
    }
  } catch (err) {
    alert((t('saveFail') || '儲存失敗: ') + err.message);
  } finally {
    if (btn) { btn.innerText = oldText || t('btnSaveSetting') || '儲存設定'; btn.disabled = false; }
  }
}
window.savePaymentMethodsSetting = savePaymentMethodsSetting;

function openPaymentSettingsFromWorkspace() {
  if (typeof switchTab === 'function') switchTab('settings');
  if (typeof switchSettingTab === 'function') switchSettingTab('setting-card-payment');
}
window.openPaymentSettingsFromWorkspace = openPaymentSettingsFromWorkspace;

function renderDineInSetting() {
  const isFeatureEnabled = hasDineInFeatureEnabled();

  const unlockedBody = document.getElementById("setting-dinein-unlocked-body");
  const lockedBody = document.getElementById("setting-dinein-locked-body");
  const saveBtn = document.getElementById("btn-save-dinein-setting");

  window.syncPOSSettingsView?.();

  if (!isFeatureEnabled) {
    if (unlockedBody) unlockedBody.style.display = "none";
    if (lockedBody) lockedBody.style.display = "flex";
    if (saveBtn) saveBtn.style.display = "none";
    return;
  }

  if (unlockedBody) unlockedBody.style.display = "flex";
  if (lockedBody) lockedBody.style.display = "none";
  if (saveBtn) saveBtn.style.display = "block";

  const radioTrue = document.getElementById("setting-allow-dinein-true");
  const radioFalse = document.getElementById("setting-allow-dinein-false");
  if (radioTrue && radioFalse) {
    radioTrue.checked = (allowDineIn === true);
    radioFalse.checked = (allowDineIn === false);
  }
  updateDineInCardStyles(allowDineIn);
}

function updateDineInCardStyles(isAllowed) {
  const cardTrue = document.getElementById("mode-card-dinein-true");
  const cardFalse = document.getElementById("mode-card-dinein-false");
  applyOptionCardStyle(cardTrue, isAllowed);
  applyOptionCardStyle(cardFalse, !isAllowed);
}

function onDineInModeChange(isAllowed) {
  allowDineIn = isAllowed;
  updateDineInCardStyles(isAllowed);
}

async function saveDineInSetting() {
  const tenantId = getTenantIdFromUrl();
  const diningAllowed = allowDineIn;
  const btn = document.getElementById("btn-save-dinein-setting");
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }
  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allowDineIn: diningAllowed })
    });
    if (!res.ok) throw new Error("API returned " + res.status);
    if (getTenantIdFromUrl() !== tenantId) return;
    window.allowDineIn = diningAllowed;
    window.syncLiveDiningFilter?.(diningAllowed);
    if (typeof posHistoryController !== "undefined") posHistoryController?.syncContext();
    alert(t("dineInSaveSuccess") || t("saveSuccess"));
  } catch (e) {
    alert((t("dineInSaveFail") || t("saveFail")) + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}

function createDefaultOperatingHours() {
  let hrs = {};
  for (let i = 0; i < 7; i++) hrs[i] = [{ start: "08:00", end: "21:00" }];
  return hrs;
}

function escapeShiftHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
}

function renderOperatingHours() {
  const days = DAY_NAMES[currentLang] || DAY_NAMES["zh-TW"];
  window.renderPOSOperatingHours?.(days, storeOperatingHours || {});
}

function syncOperatingHoursFromDOM() {
  if (!storeOperatingHours) return;
  for (let i = 0; i < 7; i++) {
    const shifts = storeOperatingHours[i];
    if (shifts && shifts.length > 0) {
      shifts.forEach((shift, sIdx) => {
        const elStart = document.getElementById(`sh-start-${i}-${sIdx}`);
        const elEnd = document.getElementById(`sh-end-${i}-${sIdx}`);
        if (elStart && elEnd) { shift.start = elStart.value; shift.end = elEnd.value; }
      });
    }
  }
}

function toggleDayStatus(dayIdx, isChecked) {
  syncOperatingHoursFromDOM();
  if (!storeOperatingHours) storeOperatingHours = createDefaultOperatingHours();
  storeOperatingHours[dayIdx] = isChecked ? [{ start: "08:00", end: "21:00" }] : [];
  renderOperatingHours();
}

function addShift(dayIdx) {
  if (!storeOperatingHours) storeOperatingHours = createDefaultOperatingHours();
  syncOperatingHoursFromDOM();
  if (!storeOperatingHours[dayIdx]) storeOperatingHours[dayIdx] = [];
  storeOperatingHours[dayIdx].push({ start: "12:00", end: "13:00" });
  renderOperatingHours();
}

function removeShift(dayIdx, sIdx) {
  if (!storeOperatingHours) return;
  syncOperatingHoursFromDOM();
  if (storeOperatingHours[dayIdx]) {
    storeOperatingHours[dayIdx].splice(sIdx, 1);
  }
  renderOperatingHours();
}

async function saveOperatingHours() {
  syncOperatingHoursFromDOM();
  return saveOperatingSettings({ operatingHours: storeOperatingHours, scheduleRevision: storeScheduleRevision }, "btn-save-hours");
}

async function saveOperatingSettings(bodyPayload, buttonId) {
  const btn = document.getElementById(buttonId);
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }
  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${getTenantIdFromUrl()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyPayload)
    });
    const saved = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(formatScheduleError(saved));
    storeScheduleRevision = saved.scheduleRevision;
    syncOperatingHoursFromDOM();
    if (Array.isArray(saved.operatingShifts)) {
      storeOperatingShifts = saved.operatingShifts;
      window.storeOperatingShifts = storeOperatingShifts;
    }
    if (saved.operatingHours) {
      storeOperatingHours = ensureParsedOperatingHours(saved.operatingHours);
    }
    renderOperatingHours();
    if (typeof renderMenuCategoryEditor === "function" && document.getElementById("menu-editor-container")) {
      renderMenuCategoryEditor();
    }
    if (typeof window.renderMenuScheduleWorkspace === "function") {
      const viewSched = document.getElementById("view-menu-schedule");
      if (viewSched && viewSched.style.display !== "none") {
        window.renderMenuScheduleWorkspace();
      }
    }
    alert(t("saveSuccess"));
  } catch (e) {
    alert(t("saveFail") + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}

function updateLocalTenantBranding(patch) {
  try {
    const tenantId = getTenantIdFromUrl();
    const key = "tenant_branding_" + tenantId;
    const raw = localStorage.getItem(key) || localStorage.getItem("tenant_theme_" + tenantId);
    const obj = raw ? JSON.parse(raw) : {};
    Object.assign(obj, patch);
    localStorage.setItem(key, JSON.stringify(obj));
    localStorage.setItem("tenant_theme_" + tenantId, JSON.stringify(obj));
  } catch(e) {}
}

async function saveStoreAddressSetting() {
  const addrInput = document.getElementById("setting-store-address-input");
  const newAddress = addrInput ? addrInput.value.trim() : "";
  const btn = document.getElementById("btn-save-address-setting");
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }
  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${getTenantIdFromUrl()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storeAddress: newAddress })
    });
    if (!res.ok) throw new Error("API returned " + res.status);
    updateLocalTenantBranding({ storeAddress: newAddress });
    alert(t("saveSuccess"));
  } catch (e) {
    alert(t("saveFail") + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}

async function saveStoreAnnouncementSetting() {
  const annInput = document.getElementById("setting-store-announcement-input");
  const newAnnouncement = annInput ? annInput.value.trim() : "";
  const btn = document.getElementById("btn-save-announcement-setting");
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }
  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${getTenantIdFromUrl()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ announcement: newAnnouncement })
    });
    if (!res.ok) throw new Error("API returned " + res.status);
    updateLocalTenantBranding({ announcement: newAnnouncement });
    alert(t("saveSuccess"));
  } catch (e) {
    alert(t("saveFail") + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}

// --- Store Popup Notice ---
function fillStoreNoticeForm(notice) {
  const enabledEl = document.getElementById("setting-store-notice-enabled");
  const titleEl = document.getElementById("setting-store-notice-title-input");
  const bodyEl = document.getElementById("setting-store-notice-body-input");
  if (enabledEl) enabledEl.checked = notice ? notice.enabled !== false : true;
  if (titleEl) titleEl.value = notice?.title || "";
  if (bodyEl) bodyEl.value = notice?.body || "";
  renderStoreNoticePreview();
}

function readStoreNoticeForm() {
  const enabledEl = document.getElementById("setting-store-notice-enabled");
  const titleEl = document.getElementById("setting-store-notice-title-input");
  const bodyEl = document.getElementById("setting-store-notice-body-input");
  if (!titleEl || !bodyEl) return undefined;
  const title = String(titleEl.value || "").trim();
  const body = String(bodyEl.value || "").trim();
  if (!title && !body) return null;
  return { enabled: enabledEl ? enabledEl.checked : true, title, body };
}

function renderStoreNoticePreview() {
  const preview = document.getElementById("setting-store-notice-preview");
  if (!preview) return;
  const notice = readStoreNoticeForm();
  const fmt = window.StoreNoticeFormat;
  if (!notice || !fmt) {
    if (preview.classList && typeof preview.classList.remove === "function") {
      preview.classList.remove("is-disabled");
    }
    preview.innerHTML = `<div class="store-notice-preview-empty">${t("storeNoticePreviewEmpty")}</div>`;
    return;
  }
  if (preview.classList) {
    if (notice.enabled === false && typeof preview.classList.add === "function") {
      preview.classList.add("is-disabled");
    } else if (typeof preview.classList.remove === "function") {
      preview.classList.remove("is-disabled");
    }
  }
  preview.innerHTML =
    (notice.title ? `<div class="store-notice-preview-title">${fmt.escapeHtml(notice.title)}</div>` : "") +
    `<div class="store-notice-preview-body">${fmt.renderBody(notice.body)}</div>`;
}

function applyStoreNoticeFormat(kind) {
  const el = document.getElementById("setting-store-notice-body-input");
  if (!el) return;
  const value = String(el.value || "");
  const start = el.selectionStart ?? value.length;
  const end = el.selectionEnd ?? value.length;
  if (kind === "bold") {
    const selected = value.slice(start, end) || t("storeNoticeBoldSample");
    el.value = value.slice(0, start) + "**" + selected + "**" + value.slice(end);
    if (typeof el.setSelectionRange === "function") {
      el.setSelectionRange(start + 2, start + 2 + selected.length);
    }
  } else if (kind === "list") {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const block = value.slice(lineStart, end);
    const listed = block.split("\n").map(l => (/^\s*-\s/.test(l) ? l : "- " + l)).join("\n");
    el.value = value.slice(0, lineStart) + listed + value.slice(end);
    if (typeof el.setSelectionRange === "function") {
      el.setSelectionRange(lineStart + listed.length, lineStart + listed.length);
    }
  }
  if (typeof el.focus === "function") el.focus();
  renderStoreNoticePreview();
}

async function saveStoreNoticeSetting() {
  const notice = readStoreNoticeForm();
  const btn = document.getElementById("btn-save-store-notice");
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }
  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${getTenantIdFromUrl()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storeNotice: notice })
    });
    if (!res.ok) throw new Error("API returned " + res.status);
    alert(t("saveSuccess"));
  } catch (e) {
    alert(t("saveFail") + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}
window.renderStoreNoticePreview = renderStoreNoticePreview;
window.applyStoreNoticeFormat = applyStoreNoticeFormat;
window.saveStoreNoticeSetting = saveStoreNoticeSetting;

// --- Logo Management ---
function renderStoreLogoUI(url) {
  const preview = document.getElementById("setting-logo-preview");
  const placeholder = document.getElementById("setting-logo-placeholder");
  const delBtn = document.getElementById("btn-delete-logo-setting");
  if (url) {
    if (preview) { preview.src = url; preview.style.display = "block"; }
    if (placeholder) placeholder.style.display = "none";
    if (delBtn) delBtn.style.display = "inline-block";
  } else {
    if (preview) { preview.src = ""; preview.style.display = "none"; }
    if (placeholder) placeholder.style.display = "block";
    if (delBtn) delBtn.style.display = "none";
  }
}

function handleSettingLogoSelect(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    const rawDataUri = e.target.result;
    // Compress image client-side if needed using Canvas (max 512px)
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
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      pendingLogoDataUri = canvas.toDataURL("image/png");
      renderStoreLogoUI(pendingLogoDataUri);
    };
    img.src = rawDataUri;
  };
  reader.readAsDataURL(file);
}

async function saveStoreLogoSetting() {
  if (!pendingLogoDataUri && !currentStoreLogoUrl) {
    alert(t("logoUploadPrompt"));
    return;
  }

  const btn = document.getElementById("btn-save-logo-setting");
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }

  const tenantId = getTenantIdFromUrl();

  try {
    let finalLogoUrl = currentStoreLogoUrl;

    // If there is a new image selected, upload it via /api/image
    if (pendingLogoDataUri) {
      const imgRes = await _settingsApiFetch(`${WORKER_BASE}/api/image?tenant_id=${tenantId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "store_logo",
          dataUri: pendingLogoDataUri
        })
      });
      if (!imgRes.ok) throw new Error("Upload logo image failed: " + imgRes.status);
      finalLogoUrl = `${WORKER_BASE}/api/image?tenant_id=${tenantId}&name=store_logo&_t=${Date.now()}`;
    }

    // Update config with logoUrl
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ logoUrl: finalLogoUrl })
    });
    if (!res.ok) throw new Error("API returned " + res.status);

    currentStoreLogoUrl = finalLogoUrl;
    pendingLogoDataUri = null;
    renderStoreLogoUI(finalLogoUrl);

    // Update topbar brand-logo immediately
    const bLogo = document.getElementById("brand-logo");
    if (bLogo && finalLogoUrl) {
      bLogo.src = finalLogoUrl;
      bLogo.style.display = "block";
    }

    updateLocalTenantBranding({ logoUrl: finalLogoUrl });
    alert(t("saveSuccess"));
  } catch (e) {
    alert(t("saveFail") + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}

async function deleteStoreLogoSetting() {
  if (!confirm(t("confirmDeleteLogo"))) return;

  const btn = document.getElementById("btn-delete-logo-setting");
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }

  const tenantId = getTenantIdFromUrl();

  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ logoUrl: "" })
    });
    if (!res.ok) throw new Error("API returned " + res.status);

    currentStoreLogoUrl = null;
    pendingLogoDataUri = null;
    renderStoreLogoUI(null);

    const bLogo = document.getElementById("brand-logo");
    if (bLogo) {
      bLogo.src = "";
      bLogo.style.display = "none";
    }

    updateLocalTenantBranding({ logoUrl: null });
    alert(t("logoDeleteSuccess"));
  } catch (e) {
    alert(t("saveFail") + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}

async function saveAllStoreInfoSettings() {
  const btn = document.getElementById("btn-save-all-store-info");
  const oldText = btn ? btn.innerText : "";
  if (btn) { btn.innerText = t("saving"); btn.disabled = true; }

  const tenantId = getTenantIdFromUrl();
  const addrInput = document.getElementById("setting-store-address-input");
  const annInput = document.getElementById("setting-store-announcement-input");
  const newAddress = addrInput ? addrInput.value.trim() : "";
  const newAnnouncement = annInput ? annInput.value.trim() : "";

  try {
    let finalLogoUrl = currentStoreLogoUrl;

    if (pendingLogoDataUri) {
      const imgRes = await _settingsApiFetch(`${WORKER_BASE}/api/image?tenant_id=${tenantId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "store_logo",
          dataUri: pendingLogoDataUri
        })
      });
      if (!imgRes.ok) throw new Error("Upload logo image failed: " + imgRes.status);
      finalLogoUrl = `${WORKER_BASE}/api/image?tenant_id=${tenantId}&name=store_logo&_t=${Date.now()}`;
    }

    const payload = {
      storeAddress: newAddress,
      announcement: newAnnouncement
    };
    const storeNotice = readStoreNoticeForm();
    if (storeNotice !== undefined) payload.storeNotice = storeNotice;
    if (finalLogoUrl !== undefined && finalLogoUrl !== null) {
      payload.logoUrl = finalLogoUrl;
    }

    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${tenantId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error("API returned " + res.status);

    if (finalLogoUrl) {
      currentStoreLogoUrl = finalLogoUrl;
      pendingLogoDataUri = null;
      renderStoreLogoUI(finalLogoUrl);
      const bLogo = document.getElementById("brand-logo");
      if (bLogo) {
        bLogo.src = finalLogoUrl;
        bLogo.style.display = "block";
      }
    }

    updateLocalTenantBranding({
      storeAddress: newAddress,
      announcement: newAnnouncement,
      ...(finalLogoUrl ? { logoUrl: finalLogoUrl } : {})
    });

    alert(t("saveSuccess"));
  } catch (e) {
    alert(t("saveFail") + e.message);
  } finally {
    if (btn) { btn.innerText = oldText; btn.disabled = false; }
  }
}
window.saveAllStoreInfoSettings = saveAllStoreInfoSettings;

function renderPOSLanguageChoice() {
  const radioZh = document.getElementById("setting-lang-zh");
  const radioVi = document.getElementById("setting-lang-vi");
  const cardZh = document.getElementById("lang-card-zh");
  const cardVi = document.getElementById("lang-card-vi");
  if (radioZh) radioZh.checked = (currentLang === "zh-TW");
  if (radioVi) radioVi.checked = (currentLang === "vi");
  applyOptionCardStyle(cardZh, currentLang === "zh-TW");
  applyOptionCardStyle(cardVi, currentLang !== "zh-TW");
}

function renderLanguageSetting() {
  renderPOSLanguageChoice();
  renderCustomerSupportedLocalesSetting();
}

function toggleCustomerLocaleCheckbox(locale) {
  const chk = document.getElementById(`setting-cust-locale-${locale}`);
  const card = document.getElementById(`cust-lang-card-${locale}`);
  if (!chk || !card) return;
  applyOptionCardStyle(card, chk.checked);
}

function renderCustomerSupportedLocalesSetting() {
  const unlockedBody = document.getElementById("setting-customer-locales-unlocked-body");
  const lockedBody = document.getElementById("setting-customer-locales-locked-body");
  const enabled = typeof isTenantMultilingualEnabled === "function" && isTenantMultilingualEnabled();
  if (!enabled) {
    if (unlockedBody) unlockedBody.style.display = "none";
    if (lockedBody) lockedBody.style.display = "flex";
    return;
  }
  if (unlockedBody) unlockedBody.style.display = "flex";
  if (lockedBody) lockedBody.style.display = "none";

  const active = typeof getTenantSupportedLocales === "function"
    ? getTenantSupportedLocales()
    : ["zh-TW"];
  for (const loc of ["en", "vi"]) {
    const chk = document.getElementById(`setting-cust-locale-${loc}`);
    if (chk) chk.checked = active.includes(loc);
    toggleCustomerLocaleCheckbox(loc);
  }
}

async function saveCustomerSupportedLocalesSetting() {
  if (typeof isTenantMultilingualEnabled === "function" && !isTenantMultilingualEnabled()) return;
  const tenantId = typeof getTenantIdFromUrl === "function" ? getTenantIdFromUrl() : "";
  if (!tenantId) return;
  const primary = window.currentTenantLocale || "zh-TW";
  const selected = [primary];
  for (const loc of ["en", "vi"]) {
    const chk = document.getElementById(`setting-cust-locale-${loc}`);
    if (chk && chk.checked && !selected.includes(loc)) {
      selected.push(loc);
    }
  }
  const btn = document.getElementById("btn-save-customer-locales");
  const label = document.getElementById("i18n-btn-save-cust-lang");
  const prevText = label ? label.innerText : "";
  if (btn) btn.disabled = true;
  if (label) label.innerText = t("saving") || "儲存中...";
  try {
    const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${encodeURIComponent(tenantId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ supportedLocales: selected })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `API returned ${res.status}`);
    if (typeof setTenantLocaleConfig === "function") {
      setTenantLocaleConfig(primary, data.supportedLocales || selected);
    }
    if (typeof showToast === "function") {
      showToast(t("saveSuccess"), "success");
    } else {
      alert(t("saveSuccess"));
    }
  } catch (e) {
    alert(t("saveFail") + (e.message || String(e)));
  } finally {
    if (btn) btn.disabled = false;
    if (label && prevText) label.innerText = prevText;
  }
}

window.toggleCustomerLocaleCheckbox = toggleCustomerLocaleCheckbox;
window.renderCustomerSupportedLocalesSetting = renderCustomerSupportedLocalesSetting;
window.saveCustomerSupportedLocalesSetting = saveCustomerSupportedLocalesSetting;

function renderReportsSetting() {
  const isFeatureEnabled = Array.isArray(window.currentTenantFeatures)
    ? window.currentTenantFeatures.includes('reports')
    : (Array.isArray(currentTenantFeatures) ? currentTenantFeatures.includes('reports') : false);

  window.syncPOSSettingsView?.();

  const unlockedBody = document.getElementById("setting-reports-unlocked-body");
  const lockedBody = document.getElementById("setting-reports-locked-body");

  if (!isFeatureEnabled) {
    if (unlockedBody) unlockedBody.style.display = "none";
    if (lockedBody) lockedBody.style.display = "flex";
    return;
  }

  if (unlockedBody) unlockedBody.style.display = "flex";
  if (lockedBody) lockedBody.style.display = "none";
}

function openReportsFromSettings() {
  switchTab('reports');
}

// --- Thermal Printer Settings Logic ---
function onPrinterProtocolChange(station) {
  const isKitchen = station === 'kitchen';
  const protoSel = document.getElementById(isKitchen ? 'printer-kitchen-protocol' : 'printer-cashier-protocol');
  const escBox = document.getElementById(isKitchen ? 'printer-kitchen-escpos-box' : 'printer-cashier-escpos-box');
  const tsplBox = document.getElementById(isKitchen ? 'printer-kitchen-tspl-box' : 'printer-cashier-tspl-box');

  const protocol = isKitchen ? 'tspl' : 'esc_pos';
  if (protoSel) protoSel.value = protocol;
  if (protocol === 'tspl') {
    if (escBox) escBox.style.display = 'none';
    if (tsplBox) tsplBox.style.display = 'flex';
    onTsplSizeChange(station);
  } else {
    if (escBox) escBox.style.display = 'block';
    if (tsplBox) tsplBox.style.display = 'none';
  }
}

function onTsplSizeChange(station) {
  const isKitchen = station === 'kitchen';
  const sizeSel = document.getElementById(isKitchen ? 'printer-kitchen-tspl-size' : 'printer-cashier-tspl-size');
  const customBox = document.getElementById(isKitchen ? 'printer-kitchen-tspl-custom-size-box' : 'printer-cashier-tspl-custom-size-box');

  const size = sizeSel ? sizeSel.value : '100x150';
  if (size === 'custom') {
    if (customBox) customBox.style.display = 'grid';
  } else {
    if (customBox) customBox.style.display = 'none';
  }
}

function onPrinterInterfaceChange(station, shouldRefreshBt = true) {
  const isKitchen = station === 'kitchen';
  const sel = document.getElementById(isKitchen ? 'printer-kitchen-interface' : 'printer-cashier-interface');
  const netBox = document.getElementById(isKitchen ? 'printer-kitchen-network-box' : 'printer-cashier-network-box');
  const btBox = document.getElementById(isKitchen ? 'printer-kitchen-bt-box' : 'printer-cashier-bt-box');

  const iface = sel ? sel.value : 'network';
  if (iface === 'bluetooth') {
    if (netBox) netBox.style.display = 'none';
    if (btBox) btBox.style.display = 'flex';
    if (shouldRefreshBt !== false) {
      refreshPairedBluetoothDevices(station);
    }
  } else {
    if (netBox) netBox.style.display = 'flex';
    if (btBox) btBox.style.display = 'none';
  }
}

function onPrinterModeChange(mode) {
  updatePrintModeCardStyles(mode);
  if (savePOSPrinterSettings(true) && mode === 'auto-accept') {
    void autoAcceptPendingOrders().catch(console.error);
  }
}

function updatePrintModeCardStyles(selectedMode) {
  document.querySelectorAll('input[name="printer-mode-radio"]').forEach(radio => {
    applyOptionCardStyle(radio.closest('.setting-mode-card'), radio.value === selectedMode);
  });
}

function updatePrintActionAvailability() {
  if (typeof PrinterService === 'undefined') return;
  PrinterService.renderPrintReports();
  const capabilities = PrinterService.getPrintCapabilities();
  const disabledBillTitle = (typeof t === 'function' && t('printDisabledBill')) || '請先啟用並設定 Bill 印表機';
  const disabledStickersTitle = (typeof t === 'function' && t('printDisabledStickers')) || '請先啟用並設定貼紙印表機';
  const disabledFullTitle = (typeof t === 'function' && t('printDisabledFull')) || '整單列印需要同時啟用 Bill 與貼紙印表機';

  document.querySelectorAll('[data-print-action]').forEach((control) => {
    const action = control.dataset.printAction;
    const enabled = action === 'bill'
      ? capabilities.bill
      : action === 'stickers'
        ? capabilities.stickers
        : capabilities.bill && capabilities.stickers;
    const disabledTitle = action === 'bill'
      ? disabledBillTitle
      : action === 'stickers'
        ? disabledStickersTitle
        : disabledFullTitle;

    control.disabled = !enabled || PrinterService.isPrinterBusy();
    control.setAttribute('aria-disabled', String(control.disabled));
    control.classList.toggle('is-printer-disabled', !enabled);
    if (!enabled) control.setAttribute('title', disabledTitle);
    else if (control.dataset.printActionTitle) control.setAttribute('title', control.dataset.printActionTitle);
    else control.removeAttribute('title');
  });
}
window.updatePrintActionAvailability = updatePrintActionAvailability;

let printerAutoSaveDebounceTimer = null;
function attachPrinterAutoSave() {
  const card = document.getElementById("setting-card-printer");
  if (!card || card.dataset.autosaveAttached === "true") return;
  card.dataset.autosaveAttached = "true";

  card.addEventListener("input", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") {
      clearTimeout(printerAutoSaveDebounceTimer);
      printerAutoSaveDebounceTimer = setTimeout(() => {
        savePOSPrinterSettings(true);
      }, 400);
    }
  });

  card.addEventListener("change", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") {
      clearTimeout(printerAutoSaveDebounceTimer);
      queueMicrotask(() => savePOSPrinterSettings(true));
    }
  });
}

function ensureSavedBtOptionSelected(selectEl, mac, deviceName) {
  if (!selectEl) return;
  const cleanMac = String(mac || '').trim();
  if (!cleanMac) return;
  const cleanName = String(deviceName || '').trim();
  const existing = Array.from(selectEl.options || []).find(opt => opt.value === cleanMac);
  if (existing) {
    existing.selected = true;
    if (cleanName && !existing.dataset.name) existing.dataset.name = cleanName;
  } else {
    const opt = document.createElement('option');
    opt.value = cleanMac;
    opt.innerText = cleanName && cleanName !== cleanMac ? `${cleanName} (${cleanMac})` : cleanMac;
    opt.dataset.name = cleanName || cleanMac;
    opt.selected = true;
    selectEl.appendChild(opt);
  }
  selectEl.value = cleanMac;
}

async function refreshPairedBluetoothDevices(station = 'all', targetMacs = null) {
  if (typeof PrinterService === 'undefined') return;
  const stations = station === 'all' ? ['cashier', 'kitchen'] : [station];
  const savedSettings = PrinterService.getSettings() || {};

  for (const st of stations) {
    const statusEl = document.getElementById(st === 'kitchen' ? 'printer-kitchen-bt-status' : 'printer-cashier-bt-status');
    const selectEl = document.getElementById(st === 'kitchen' ? 'printer-kitchen-bt-device' : 'printer-cashier-bt-device');
    const savedSt = savedSettings[st] || {};
    const explicitMac = (targetMacs && targetMacs[st] !== undefined) ? targetMacs[st] : null;
    const preservedMac = (explicitMac !== null ? explicitMac : (selectEl?.value || savedSt.mac_address || '')).trim();
    const preservedName = (selectEl?.selectedOptions?.[0]?.dataset?.name || savedSt.device_name || '').trim();

    if (statusEl) statusEl.innerText = t('printerBtConnecting', '正在搜尋已配對裝置...');

    try {
      const res = await PrinterService.getPairedBluetoothDevices();
      const devices = res?.devices || [];

      if (selectEl) {
        const currentVal = preservedMac || selectEl.value || '';
        selectEl.innerHTML = `<option value="">${t('printerBtSelectPlaceholder', '-- 請選擇已配對的藍牙印表機 --')}</option>`;

        if (devices.length === 0) {
          if (currentVal) {
            ensureSavedBtOptionSelected(selectEl, currentVal, preservedName);
          }
          if (statusEl) statusEl.innerText = t('printerBtNoDevices', '未發現已配對裝置，請先至 Android 設定中完成配對');
        } else {
          let matched = false;
          devices.forEach(dev => {
            const opt = document.createElement('option');
            opt.value = dev.address;
            opt.innerText = `${dev.name} (${dev.address})`;
            opt.dataset.name = dev.name;
            if (dev.address === currentVal) {
              opt.selected = true;
              matched = true;
            }
            selectEl.appendChild(opt);
          });
          if (currentVal && !matched) {
            ensureSavedBtOptionSelected(selectEl, currentVal, preservedName);
          }
          if (statusEl) statusEl.innerText = `✅ ${devices.length} 個已配對藍牙裝置`;
        }
      }
    } catch (err) {
      console.warn('[PrinterSettings] BT scan error:', err);
      if (selectEl && preservedMac) {
        ensureSavedBtOptionSelected(selectEl, preservedMac, preservedName);
      }
      if (statusEl) statusEl.innerText = `⚠️ ${err.message || '無法取得藍牙裝置清單'}`;
    }
  }
}

function loadPOSPrinterSettings() {
  if (typeof PrinterService === 'undefined') return;
  const settings = PrinterService.getSettings();

  const mode = (settings.autoPrintNewOrders && (settings.autoAcceptNewOrders ? 'auto-accept' : 'auto')) || 'manual';
  document.querySelectorAll('input[name="printer-mode-radio"]').forEach(radio => {
    radio.checked = radio.value === mode;
  });
  updatePrintModeCardStyles(mode);

  // Cashier
  const cashEnabled = document.getElementById("printer-cashier-enabled");
  if (cashEnabled) cashEnabled.checked = !!settings.cashier?.enabled;
  const cashProto = document.getElementById("printer-cashier-protocol");
  if (cashProto) cashProto.value = 'esc_pos';
  const cashInterface = document.getElementById("printer-cashier-interface");
  if (cashInterface) cashInterface.value = settings.cashier?.interface_type || 'network';
  const cashIp = document.getElementById("printer-cashier-ip");
  if (cashIp) cashIp.value = settings.cashier?.ip || "";
  const cashPort = document.getElementById("printer-cashier-port");
  if (cashPort) cashPort.value = settings.cashier?.port || 9100;
  const cashPaper = document.getElementById("printer-cashier-paper");
  const cashFeed = document.getElementById("printer-cashier-feed-before-cut");
  if (cashPaper) cashPaper.value = String(settings.cashier?.paperWidth || 80);
  if (cashFeed) cashFeed.value = settings.cashier?.feedBeforeCutMm ?? 80;
  const cashTsplSize = document.getElementById("printer-cashier-tspl-size");
  if (cashTsplSize) cashTsplSize.value = settings.cashier?.tspl_label_size || '100x150';
  const cashTsplW = document.getElementById("printer-cashier-tspl-width");
  if (cashTsplW) cashTsplW.value = settings.cashier?.tspl_custom_width_mm || 100;
  const cashTsplH = document.getElementById("printer-cashier-tspl-height");
  if (cashTsplH) cashTsplH.value = settings.cashier?.tspl_custom_height_mm || 150;
  const cashTsplMode = document.getElementById("printer-cashier-tspl-mode");
  if (cashTsplMode) cashTsplMode.value = settings.cashier?.tspl_mode || 'summary';
  const cashTsplDpi = document.getElementById("printer-cashier-tspl-dpi");
  if (cashTsplDpi) cashTsplDpi.value = String(settings.cashier?.tspl_dpi || 203);
  const cashTsplXOffset = document.getElementById("printer-cashier-tspl-x-offset");
  if (cashTsplXOffset) cashTsplXOffset.value = settings.cashier?.tspl_x_offset_mm ?? 0;
  const cashTsplYOffset = document.getElementById("printer-cashier-tspl-y-offset");
  if (cashTsplYOffset) cashTsplYOffset.value = settings.cashier?.tspl_y_offset_mm ?? 0;

  const cashBtSelect = document.getElementById("printer-cashier-bt-device");
  if (cashBtSelect && settings.cashier?.mac_address) {
    ensureSavedBtOptionSelected(cashBtSelect, settings.cashier.mac_address, settings.cashier.device_name);
  }

  onPrinterProtocolChange('cashier');
  onPrinterInterfaceChange('cashier', false);

  // Kitchen
  const kitEnabled = document.getElementById("printer-kitchen-enabled");
  if (kitEnabled) kitEnabled.checked = !!settings.kitchen?.enabled;
  const kitProto = document.getElementById("printer-kitchen-protocol");
  if (kitProto) kitProto.value = 'tspl';
  const kitInterface = document.getElementById("printer-kitchen-interface");
  if (kitInterface) kitInterface.value = settings.kitchen?.interface_type || 'network';
  const kitIp = document.getElementById("printer-kitchen-ip");
  if (kitIp) kitIp.value = settings.kitchen?.ip || "";
  const kitPort = document.getElementById("printer-kitchen-port");
  if (kitPort) kitPort.value = settings.kitchen?.port || 9100;
  const kitPaper = document.getElementById("printer-kitchen-paper");
  const kitFeed = document.getElementById("printer-kitchen-feed-before-cut");
  if (kitPaper) kitPaper.value = String(settings.kitchen?.paperWidth || 80);
  if (kitFeed) kitFeed.value = settings.kitchen?.feedBeforeCutMm ?? 80;
  const kitTsplSize = document.getElementById("printer-kitchen-tspl-size");
  if (kitTsplSize) kitTsplSize.value = settings.kitchen?.tspl_label_size || '40x30';
  const kitTsplW = document.getElementById("printer-kitchen-tspl-width");
  if (kitTsplW) kitTsplW.value = settings.kitchen?.tspl_custom_width_mm || 40;
  const kitTsplH = document.getElementById("printer-kitchen-tspl-height");
  if (kitTsplH) kitTsplH.value = settings.kitchen?.tspl_custom_height_mm || 30;
  const kitTsplMode = document.getElementById("printer-kitchen-tspl-mode");
  if (kitTsplMode) kitTsplMode.value = settings.kitchen?.tspl_mode || 'item_stickers';
  const kitTsplDpi = document.getElementById("printer-kitchen-tspl-dpi");
  if (kitTsplDpi) kitTsplDpi.value = String(settings.kitchen?.tspl_dpi || 203);
  const kitTsplXOffset = document.getElementById("printer-kitchen-tspl-x-offset");
  if (kitTsplXOffset) kitTsplXOffset.value = settings.kitchen?.tspl_x_offset_mm ?? 0;
  const kitTsplYOffset = document.getElementById("printer-kitchen-tspl-y-offset");
  if (kitTsplYOffset) kitTsplYOffset.value = settings.kitchen?.tspl_y_offset_mm ?? 0;

  const kitBtSelect = document.getElementById("printer-kitchen-bt-device");
  if (kitBtSelect && settings.kitchen?.mac_address) {
    ensureSavedBtOptionSelected(kitBtSelect, settings.kitchen.mac_address, settings.kitchen.device_name);
  }

  onPrinterProtocolChange('kitchen');
  onPrinterInterfaceChange('kitchen', false);

  // Load Bluetooth devices and select saved ones
  const targetMacs = {
    cashier: settings.cashier?.mac_address || "",
    kitchen: settings.kitchen?.mac_address || ""
  };
  refreshPairedBluetoothDevices('all', targetMacs);

  // Attach instant auto-save listener
  attachPrinterAutoSave();

  // Update header printer status pill
  updateSettingsPrinterStatusDisplay();
  updatePrintActionAvailability();
}

function savePOSPrinterSettings(silent = false) {
  if (typeof PrinterService === 'undefined') return;

  const mode = document.querySelector('input[name="printer-mode-radio"]:checked')?.value;

  // Cashier
  const cashEnabled = document.getElementById("printer-cashier-enabled");
  const cashProto = document.getElementById("printer-cashier-protocol");
  const cashInterface = document.getElementById("printer-cashier-interface");
  const cashIp = document.getElementById("printer-cashier-ip");
  const cashPort = document.getElementById("printer-cashier-port");
  const cashBtSelect = document.getElementById("printer-cashier-bt-device");
  const cashPaper = document.getElementById("printer-cashier-paper");
  const cashFeed = document.getElementById("printer-cashier-feed-before-cut");
  const cashTsplSize = document.getElementById("printer-cashier-tspl-size");
  const cashTsplW = document.getElementById("printer-cashier-tspl-width");
  const cashTsplH = document.getElementById("printer-cashier-tspl-height");
  const cashTsplMode = document.getElementById("printer-cashier-tspl-mode");
  const cashTsplDpi = document.getElementById("printer-cashier-tspl-dpi");
  const cashTsplXOffset = document.getElementById("printer-cashier-tspl-x-offset");
  const cashTsplYOffset = document.getElementById("printer-cashier-tspl-y-offset");

  const cashBtOpt = cashBtSelect?.selectedOptions?.[0];
  const cashMac = cashBtSelect ? cashBtSelect.value : "";
  const cashDevName = cashBtOpt?.dataset?.name || "";

  // Kitchen
  const kitEnabled = document.getElementById("printer-kitchen-enabled");
  const kitProto = document.getElementById("printer-kitchen-protocol");
  const kitInterface = document.getElementById("printer-kitchen-interface");
  const kitIp = document.getElementById("printer-kitchen-ip");
  const kitPort = document.getElementById("printer-kitchen-port");
  const kitBtSelect = document.getElementById("printer-kitchen-bt-device");
  const kitPaper = document.getElementById("printer-kitchen-paper");
  const kitFeed = document.getElementById("printer-kitchen-feed-before-cut");
  const kitTsplSize = document.getElementById("printer-kitchen-tspl-size");
  const kitTsplW = document.getElementById("printer-kitchen-tspl-width");
  const kitTsplH = document.getElementById("printer-kitchen-tspl-height");
  const kitTsplMode = document.getElementById("printer-kitchen-tspl-mode");
  const kitTsplDpi = document.getElementById("printer-kitchen-tspl-dpi");
  const kitTsplXOffset = document.getElementById("printer-kitchen-tspl-x-offset");
  const kitTsplYOffset = document.getElementById("printer-kitchen-tspl-y-offset");

  const kitBtOpt = kitBtSelect?.selectedOptions?.[0];
  const kitMac = kitBtSelect ? kitBtSelect.value : "";
  const kitDevName = kitBtOpt?.dataset?.name || "";

  const newSettings = {
    autoPrintNewOrders: mode === 'auto' || mode === 'auto-accept',
    autoAcceptNewOrders: mode === 'auto-accept',
    cashier: {
      enabled: cashEnabled ? cashEnabled.checked : true,
      protocol: 'esc_pos',
      interface_type: cashInterface ? cashInterface.value : 'network',
      tspl_label_size: cashTsplSize ? cashTsplSize.value : '100x150',
      tspl_custom_width_mm: cashTsplW ? Number(cashTsplW.value) || 100 : 100,
      tspl_custom_height_mm: cashTsplH ? Number(cashTsplH.value) || 150 : 150,
      tspl_mode: cashTsplMode ? cashTsplMode.value : 'summary',
      tspl_dpi: cashTsplDpi ? Number(cashTsplDpi.value) || 203 : 203,
      tspl_x_offset_mm: cashTsplXOffset ? Number(cashTsplXOffset.value) || 0 : 0,
      tspl_y_offset_mm: cashTsplYOffset ? Number(cashTsplYOffset.value) || 0 : 0,
      ip: cashIp ? cashIp.value.trim() : "192.168.1.100",
      port: cashPort ? Number(cashPort.value) || 9100 : 9100,
      mac_address: cashMac,
      device_name: cashDevName,
      paperWidth: cashPaper ? Number(cashPaper.value) || 80 : 80,
      feedBeforeCutMm: cashFeed ? Math.max(0, Math.min(150, Number(cashFeed.value) || 80)) : 80,
      autoCut: true
    },
    kitchen: {
      enabled: kitEnabled ? kitEnabled.checked : true,
      protocol: 'tspl',
      interface_type: kitInterface ? kitInterface.value : 'network',
      tspl_label_size: kitTsplSize ? kitTsplSize.value : '40x30',
      tspl_custom_width_mm: kitTsplW ? Number(kitTsplW.value) || 40 : 40,
      tspl_custom_height_mm: kitTsplH ? Number(kitTsplH.value) || 30 : 30,
      tspl_mode: kitTsplMode ? kitTsplMode.value : 'item_stickers',
      tspl_dpi: kitTsplDpi ? Number(kitTsplDpi.value) || 203 : 203,
      tspl_x_offset_mm: kitTsplXOffset ? Number(kitTsplXOffset.value) || 0 : 0,
      tspl_y_offset_mm: kitTsplYOffset ? Number(kitTsplYOffset.value) || 0 : 0,
      ip: kitIp ? kitIp.value.trim() : "192.168.1.101",
      port: kitPort ? Number(kitPort.value) || 9100 : 9100,
      mac_address: kitMac,
      device_name: kitDevName,
      paperWidth: kitPaper ? Number(kitPaper.value) || 80 : 80,
      feedBeforeCutMm: kitFeed ? Math.max(0, Math.min(150, Number(kitFeed.value) || 80)) : 80,
      autoCut: true
    }
  };

  const success = PrinterService.saveSettings(newSettings);
  updateSettingsPrinterStatusDisplay();
  updatePrintActionAvailability();
  const status = document.getElementById('printer-save-status');
  if (status) {
    status.textContent = t(success ? 'printerSavedLocally' : 'printerSaveFailed');
    status.dataset.state = success ? 'saved' : 'error';
  }
  if (!silent && !success) alert(t('printerSaveFailed'));
  return success;
}

async function testPOSPrinterStation(station) {
  if (typeof PrinterService === 'undefined') return;
  const isKitchen = station === 'kitchen';
  const protoSelect = document.getElementById(isKitchen ? "printer-kitchen-protocol" : "printer-cashier-protocol");
  const ifaceSelect = document.getElementById(isKitchen ? "printer-kitchen-interface" : "printer-cashier-interface");
  const ipInput = document.getElementById(isKitchen ? "printer-kitchen-ip" : "printer-cashier-ip");
  const portInput = document.getElementById(isKitchen ? "printer-kitchen-port" : "printer-cashier-port");
  const btSelect = document.getElementById(isKitchen ? "printer-kitchen-bt-device" : "printer-cashier-bt-device");
  const paperInput = document.getElementById(isKitchen ? "printer-kitchen-paper" : "printer-cashier-paper");
  const feedInput = document.getElementById(isKitchen ? "printer-kitchen-feed-before-cut" : "printer-cashier-feed-before-cut");
  const tsplSizeSelect = document.getElementById(isKitchen ? "printer-kitchen-tspl-size" : "printer-cashier-tspl-size");
  const tsplWInput = document.getElementById(isKitchen ? "printer-kitchen-tspl-width" : "printer-cashier-tspl-width");
  const tsplHInput = document.getElementById(isKitchen ? "printer-kitchen-tspl-height" : "printer-cashier-tspl-height");
  const tsplModeSelect = document.getElementById(isKitchen ? "printer-kitchen-tspl-mode" : "printer-cashier-tspl-mode");
  const tsplDpiSelect = document.getElementById(isKitchen ? "printer-kitchen-tspl-dpi" : "printer-cashier-tspl-dpi");
  const tsplXOffsetInput = document.getElementById(isKitchen ? "printer-kitchen-tspl-x-offset" : "printer-cashier-tspl-x-offset");
  const tsplYOffsetInput = document.getElementById(isKitchen ? "printer-kitchen-tspl-y-offset" : "printer-cashier-tspl-y-offset");

  const protocol = isKitchen ? 'tspl' : 'esc_pos';
  const iface = ifaceSelect ? ifaceSelect.value : 'network';
  const paperWidth = paperInput ? Number(paperInput.value) || 80 : 80;

  const targetConfig = {
    protocol: protocol,
    interface_type: iface,
    paperWidth: paperWidth,
    feedBeforeCutMm: feedInput ? Math.max(0, Math.min(150, Number(feedInput.value) || 80)) : 80,
    tspl_label_size: tsplSizeSelect ? tsplSizeSelect.value : (isKitchen ? '40x30' : '100x150'),
    tspl_custom_width_mm: tsplWInput ? Number(tsplWInput.value) || (isKitchen ? 40 : 100) : (isKitchen ? 40 : 100),
    tspl_custom_height_mm: tsplHInput ? Number(tsplHInput.value) || (isKitchen ? 30 : 150) : (isKitchen ? 30 : 150),
    tspl_mode: tsplModeSelect ? tsplModeSelect.value : (isKitchen ? 'item_stickers' : 'summary'),
    tspl_dpi: tsplDpiSelect ? Number(tsplDpiSelect.value) || 203 : 203,
    tspl_x_offset_mm: tsplXOffsetInput ? Number(tsplXOffsetInput.value) || 0 : 0,
    tspl_y_offset_mm: tsplYOffsetInput ? Number(tsplYOffsetInput.value) || 0 : 0,
    autoCut: true
  };

  if (iface === 'bluetooth') {
    const mac = btSelect ? btSelect.value : '';
    const name = btSelect?.selectedOptions?.[0]?.dataset?.name || mac;
    if (!mac) {
      alert("請先選擇已配對的藍牙印表機 (Please select a paired Bluetooth printer)");
      return;
    }
    targetConfig.mac_address = mac;
    targetConfig.device_name = name;
    savePOSPrinterSettings(true);

    if (typeof showToast === 'function') showToast(`📡 正在傳送測試列印 [${protocol.toUpperCase()}] 至藍牙印表機 [${name}]...`);
    try {
      await PrinterService.testPrint(station, targetConfig);
      if (typeof showToast === 'function') showToast(`✅ 藍牙測試列印成功 [${name}]`);
    } catch (err) {
      console.error("BT Test print error:", err);
      if (typeof showToast === 'function') showToast(`❌ 藍牙列印失敗: ${err.message || err}`);
    }
  } else {
    const ip = ipInput ? ipInput.value.trim() : "";
    const port = portInput ? Number(portInput.value) || 9100 : 9100;

    if (!ip) {
      alert("請先輸入印表機 IP 位址 (例如: 192.168.1.100)");
      return;
    }
    targetConfig.ip = ip;
    targetConfig.port = port;
    savePOSPrinterSettings(true);

    if (typeof showToast === 'function') showToast(`🖨️ 正在傳送測試列印 [${protocol.toUpperCase()}] 至 ${ip}:${port}...`);
    try {
      await PrinterService.testPrint(station, targetConfig);
      if (typeof showToast === 'function') showToast(`✅ 測試列印已送出至 ${ip}:${port}`);
    } catch (err) {
      console.error("Test print error:", err);
      if (typeof showToast === 'function') showToast(`❌ 測試列印失敗: ${err.message || err}`);
    }
  }
}

// --- Settings navigation and legacy deep links ---
function isPOSSettingAvailable(cardId) {
  const root = document.documentElement;
  if (cardId === "setting-card-reports") return !root?.matches?.(".is-native-app");
  if (cardId === "setting-card-printer") return !root?.matches?.(".hide-web-printer, .is-web-platform.is-prod-env");
  return true;
}
window.isPOSSettingAvailable = isPOSSettingAvailable;

function switchSettingTab(cardId) {
  const section = (cardId || "status").replace(/^(setting-card-|toc-item-)/, "");
  const resolvedSection = ["address", "announcement", "logo"].includes(section) ? "store-info" : section;
  if (resolvedSection === "tables") {
    if (typeof window.switchMenuScheduleScreen === "function") window.switchMenuScheduleScreen("qr");
    if (typeof switchTab === "function") switchTab("menu-schedule");
    if (typeof window.switchMenuScheduleScreen === "function") window.switchMenuScheduleScreen("qr");
    return;
  }
  if (typeof activeTab !== "undefined" && activeTab !== "settings") {
    activeTab = "settings";
    document.body?.classList?.remove("is-menu-schedule-active");
    document.querySelectorAll(".content").forEach(c => { c.style.display = "none"; });
    const viewSettings = document.getElementById("view-settings");
    if (viewSettings) viewSettings.style.display = "block";
    if (typeof updateSidebarActive === "function") updateSidebarActive("settings");
  }
  let targetId = `setting-card-${resolvedSection}`;
  let targetCard = document.getElementById(targetId);
  if (!targetCard || !isPOSSettingAvailable(targetId)) {
    targetId = "setting-card-status";
    targetCard = document.getElementById(targetId);
  }
  if (!targetCard) return;

  if (targetId !== "setting-card-store-pairing") resetStorePinChangeForm();

  document.querySelectorAll(".settings-card").forEach(card => {
    card.classList.remove("active");
  });
  targetCard.classList.add("active");
  if (targetId === "setting-card-ai" && typeof loadAISettings === "function") loadAISettings();

  window.syncPOSSettingsView?.();

  const printerStatusBar = document.getElementById("settings-printer-status-bar");
  if (printerStatusBar) {
    printerStatusBar.style.display = (targetId === "setting-card-printer") ? "inline-flex" : "none";
  }
  if (targetId === "setting-card-printer" && typeof updateSettingsPrinterStatusDisplay === "function") {
    updateSettingsPrinterStatusDisplay();
  }

  const container = document.getElementById("settings-scroll-container");
  if (container) {
    container.scrollTop = 0;
  }

  try {
    sessionStorage.setItem("last_settings_tab", targetId);
  } catch (e) {}
}
window.switchSettingTab = switchSettingTab;

window.scrollToSettingSection = switchSettingTab;

function updateSettingsPrinterStatusDisplay() {
  const isVi = (typeof currentLang !== "undefined" && currentLang === "vi") || 
               (typeof window !== "undefined" && window.currentLang === "vi") ||
               (typeof currentLanguage !== "undefined" && currentLanguage === "vi");

  const lblCashier = (typeof t === "function" && t("printerStationCashierShort")) || (isVi ? "Thu ngân" : "櫃檯");
  const lblKitchen = (typeof t === "function" && t("printerStationKitchenShort")) || (isVi ? "Bếp" : "廚房");
  const lblBT = (typeof t === "function" && t("printerTypeBluetooth")) || (isVi ? "Bluetooth" : "藍牙");
  const lblLAN = (typeof t === "function" && t("printerTypeLAN")) || (isVi ? "Mạng LAN" : "區網");
  const lblDisabled = (typeof t === "function" && t("printerDisabled")) || (isVi ? "Đã tắt" : "已停用");
  const lblNone = (typeof t === "function" && t("printerStatusNone")) || (isVi ? "Chưa kết nối máy in" : "未連線印表機");
  const lblNotConfigured = (typeof t === "function" && t("printerNotConfigured")) || (isVi ? "Chưa thiết lập" : "未設定連線");

  let cashier = {};
  let kitchen = {};

  if (typeof PrinterService !== 'undefined') {
    const settings = PrinterService.getSettings() || {};
    cashier = settings.cashier || {};
    kitchen = settings.kitchen || {};
  } else {
    const cashEl = document.getElementById("printer-cashier-enabled");
    cashier.enabled = cashEl ? cashEl.checked : false;
    const kitEl = document.getElementById("printer-kitchen-enabled");
    kitchen.enabled = kitEl ? kitEl.checked : false;
  }

  // 1. Update Cashier Station Pill
  const cashPill = document.getElementById("printer-cashier-status-pill");
  const cashDot = document.getElementById("printer-cashier-status-dot");
  const cashText = document.getElementById("printer-cashier-status-text");
  if (cashPill && cashText) {
    if (!cashier.enabled) {
      if (cashDot) cashDot.className = "printer-status-dot offline";
      cashPill.className = "settings-printer-status-pill disconnected";
      cashText.innerText = lblDisabled;
    } else {
      let desc = "";
      if (cashier.interface_type === 'bluetooth') {
        const name = cashier.device_name || cashier.mac_address;
        if (name) desc = `${name} (${lblBT})`;
      } else {
        if (cashier.ip) desc = `${cashier.ip}:${cashier.port || 9100} (${lblLAN})`;
      }

      if (desc) {
        if (cashDot) cashDot.className = "printer-status-dot online";
        cashPill.className = "settings-printer-status-pill connected";
        cashText.innerText = desc;
      } else {
        if (cashDot) cashDot.className = "printer-status-dot offline";
        cashPill.className = "settings-printer-status-pill disconnected";
        cashText.innerText = lblNotConfigured;
      }
    }
  }

  // 2. Update Kitchen Station Pill
  const kitPill = document.getElementById("printer-kitchen-status-pill");
  const kitDot = document.getElementById("printer-kitchen-status-dot");
  const kitText = document.getElementById("printer-kitchen-status-text");
  if (kitPill && kitText) {
    if (!kitchen.enabled) {
      if (kitDot) kitDot.className = "printer-status-dot offline";
      kitPill.className = "settings-printer-status-pill disconnected";
      kitText.innerText = lblDisabled;
    } else {
      let desc = "";
      if (kitchen.interface_type === 'bluetooth') {
        const name = kitchen.device_name || kitchen.mac_address;
        if (name) desc = `${name} (${lblBT})`;
      } else {
        if (kitchen.ip) desc = `${kitchen.ip}:${kitchen.port || 9100} (${lblLAN})`;
      }

      if (desc) {
        if (kitDot) kitDot.className = "printer-status-dot online";
        kitPill.className = "settings-printer-status-pill connected";
        kitText.innerText = desc;
      } else {
        if (kitDot) kitDot.className = "printer-status-dot offline";
        kitPill.className = "settings-printer-status-pill disconnected";
        kitText.innerText = lblNotConfigured;
      }
    }
  }

  // 3. Update legacy/fallback header status bar if present
  const statusBar = document.getElementById("settings-printer-status-bar");
  const statusDot = document.getElementById("printer-status-dot");
  const statusText = document.getElementById("settings-printer-status-text");
  if (statusBar && statusText) {
    const activePrinters = [];

    if (cashier.enabled) {
      let name = "";
      if (cashier.interface_type === 'bluetooth') {
        name = cashier.device_name || cashier.mac_address || lblBT;
      } else {
        name = cashier.ip ? `${cashier.ip}:${cashier.port || 9100}` : lblLAN;
      }
      activePrinters.push(`${lblCashier}: ${name}`);
    }

    if (kitchen.enabled) {
      let name = "";
      if (kitchen.interface_type === 'bluetooth') {
        name = kitchen.device_name || kitchen.mac_address || lblBT;
      } else {
        name = kitchen.ip ? `${kitchen.ip}:${kitchen.port || 9100}` : lblLAN;
      }
      activePrinters.push(`${lblKitchen}: ${name}`);
    }

    if (activePrinters.length > 0) {
      if (statusDot) statusDot.className = "printer-status-dot online";
      statusBar.className = "settings-printer-status-pill connected";
      statusText.innerText = activePrinters.join(" | ");
    } else {
      if (statusDot) statusDot.className = "printer-status-dot offline";
      statusBar.className = "settings-printer-status-pill disconnected";
      statusText.innerText = lblNone;
    }
  }
}
window.updateSettingsPrinterStatusDisplay = updateSettingsPrinterStatusDisplay;

// PINs stay in the form/request only; never persist them in browser storage.
let storePinChangePending = false;
let storePinFormRevision = 0;
let storePinChangeOrigin = null;

function renderStorePinChangeState() {
  const form = document.getElementById("store-pin-form");
  if (!form) return;
  const paymentFlow = storePinChangeOrigin && storePinChangeOrigin.scope === `${WORKER_BASE}|${getTenantIdFromUrl()}`;
  const context = document.getElementById("store-pin-payment-context");
  if (context) context.hidden = !paymentFlow;
  const back = document.getElementById("store-pin-back-to-payments");
  if (back) back.hidden = !paymentFlow;
  form.querySelectorAll("input, button").forEach(el => { el.disabled = storePinChangePending; });
  form.setAttribute("aria-busy", String(storePinChangePending));
  form.querySelectorAll("[data-store-pin-toggle]").forEach(button => {
    const input = document.getElementById(button.dataset.storePinToggle);
    const visible = input && input.type === "text";
    const label = t(visible ? "pinHide" : "pinShow");
    button.textContent = label;
    button.setAttribute("aria-pressed", String(!!visible));
    button.setAttribute("aria-label", `${label} ${t(input.dataset.pinLabel)}`);
  });
  const submit = document.getElementById("store-pin-submit");
  if (submit) submit.textContent = t(storePinChangePending ? "pinSaving" : "pinChange");
  const feedback = document.getElementById("store-pin-feedback");
  if (feedback) {
    feedback.textContent = form.dataset.feedbackKey ? t(form.dataset.feedbackKey) : "";
    feedback.classList.toggle("is-error", form.dataset.feedbackKind === "error");
    feedback.classList.toggle("is-success", form.dataset.feedbackKind === "success");
  }
}

function setStorePinFeedback(key, fieldId = null, kind = "error") {
  const form = document.getElementById("store-pin-form");
  if (!form) return;
  form.querySelectorAll("input").forEach(input => input.removeAttribute("aria-invalid"));
  form.dataset.feedbackKey = key;
  form.dataset.feedbackKind = kind;
  renderStorePinChangeState();
  if (fieldId) {
    const input = document.getElementById(fieldId);
    if (input) {
      input.setAttribute("aria-invalid", "true");
      input.focus();
    }
  }
}

function resetStorePinChangeForm(preserveOrigin = false) {
  const form = document.getElementById("store-pin-form");
  if (!form) return;
  storePinFormRevision++;
  if (preserveOrigin !== true) storePinChangeOrigin = null;
  form.reset();
  form.querySelectorAll("input").forEach(input => {
    input.type = "password";
    input.removeAttribute("aria-invalid");
  });
  delete form.dataset.feedbackKey;
  delete form.dataset.feedbackKind;
  renderStorePinChangeState();
}

function clearStorePinChangeForm() { resetStorePinChangeForm(true); }

function beginStorePinChangeForPayments(scope, currentDefaultPin = "88888888") {
  if (scope !== `${WORKER_BASE}|${getTenantIdFromUrl()}`) return;
  resetStorePinChangeForm();
  storePinChangeOrigin = { scope };
  // Only reached after the payment API has confirmed the shared default PIN.
  document.getElementById("store-pin-current").value = currentDefaultPin === "12345678" ? "12345678" : "88888888";
  renderStorePinChangeState();
  document.getElementById("store-pin-form").scrollIntoView({ block: "start" });
  document.getElementById("store-pin-new").focus({ preventScroll: true });
}

function cancelStorePinChangeReturn() {
  const origin = storePinChangeOrigin;
  resetStorePinChangeForm();
  if (origin && window.PaymentPOS) PaymentPOS.returnFromPinChange(origin);
}

function toggleStorePinVisibility(fieldId) {
  const input = document.getElementById(fieldId);
  if (!input || storePinChangePending) return;
  input.type = input.type === "password" ? "text" : "password";
  renderStorePinChangeState();
}

async function submitStorePinChange(event) {
  if (event) event.preventDefault();
  if (storePinChangePending) return;
  const form = document.getElementById("store-pin-form");
  if (!form) return;
  const currentInput = document.getElementById("store-pin-current");
  const newInput = document.getElementById("store-pin-new");
  const confirmInput = document.getElementById("store-pin-confirm");
  for (const input of [currentInput, newInput, confirmInput]) {
    if (!input.value) {
      setStorePinFeedback("pinRequired", input.id);
      return;
    }
  }
  if (newInput.value !== newInput.value.trim() || !/^[0-9]{4,8}$/.test(newInput.value)) {
    setStorePinFeedback("pinInvalidFormat", newInput.id);
    return;
  }
  if (storePinChangeOrigin && (newInput.value === "88888888" || newInput.value === "12345678")) {
    setStorePinFeedback("pinPaymentDefaultNotAllowed", newInput.id);
    return;
  }
  if (newInput.value !== confirmInput.value) {
    setStorePinFeedback("pinMismatch", confirmInput.id);
    return;
  }
  const tenantId = getTenantIdFromUrl();
  if (!tenantId) {
    setStorePinFeedback("pinTenantRequired");
    return;
  }

  const revision = storePinFormRevision;
  storePinChangePending = true;
  setStorePinFeedback("");
  // Leaving settings clears the form and invalidates feedback from this request.
  const isCurrentForm = () => revision === storePinFormRevision && tenantId === getTenantIdFromUrl();
  let resultKey = "pinSaveError";
  let resultField = null;
  let saved = false;
  try {
    const response = await _settingsApiFetch(`${WORKER_BASE}/api/auth/change?tenant_id=${encodeURIComponent(tenantId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ current: currentInput.value, newPassword: newInput.value, tenant_id: tenantId })
    });
    const data = await response.json().catch(() => ({}));
    saved = response.ok && data.ok === true;
    if (saved) {
      try { sessionStorage.removeItem("staff_session_token_" + tenantId); } catch (e) {}
      if (typeof clearPosSessionToken === "function") {
        clearPosSessionToken(tenantId);
      }
      if (typeof isPosWebLoginEnabled === "function" && isPosWebLoginEnabled(tenantId) && typeof setPosSessionToken === "function") {
        try {
          const refreshRes = await fetch(`${WORKER_BASE}/api/pos/session?tenant_id=${encodeURIComponent(tenantId)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pin: newInput.value, tenant_id: tenantId })
          });
          const refreshData = await refreshRes.json().catch(() => ({}));
          if (refreshRes.ok && refreshData && refreshData.token) {
            setPosSessionToken(refreshData.token, tenantId);
          }
        } catch (err) {}
      }
    } else if (response.status === 401) {
      resultKey = "pinWrongCurrent";
      resultField = currentInput.id;
    } else if (data.error === "INVALID_NEW_PIN") {
      resultKey = "pinInvalidFormat";
      resultField = newInput.id;
    } else if (response.status === 404 || response.status === 410) {
      resultKey = "pinTenantRequired";
    }
  } catch (e) {
    resultKey = "pinNetworkError";
  } finally {
    storePinChangePending = false;
    renderStorePinChangeState();
  }
  if (!isCurrentForm()) return;
  if (saved) {
    const origin = storePinChangeOrigin;
    resetStorePinChangeForm();
    setStorePinFeedback("pinChangeSuccess", null, "success");
    if (origin && window.PaymentPOS) PaymentPOS.returnFromPinChange(origin, true);
  } else {
    setStorePinFeedback(resultKey, resultField);
  }
}

window.renderStorePinChangeState = renderStorePinChangeState;
window.resetStorePinChangeForm = resetStorePinChangeForm;
window.toggleStorePinVisibility = toggleStorePinVisibility;
window.submitStorePinChange = submitStorePinChange;
window.clearStorePinChangeForm = clearStorePinChangeForm;
window.beginStorePinChangeForPayments = beginStorePinChangeForPayments;
window.cancelStorePinChangeReturn = cancelStorePinChangeReturn;

function renderStorePairingSection() {
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  const elTenant = document.getElementById("display-pairing-tenant-id");
  if (elTenant) {
    elTenant.innerText = tenantId || (typeof t === "function" && t("unpaired")) || "未綁定";
  }
}

async function promptUnlinkStoreDevice() {
  const currentTenant = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!currentTenant) {
    if (typeof showStoreActivationModal === "function") {
      showStoreActivationModal();
    }
    return;
  }

  const promptMsg = (typeof t === "function" && t("promptUnlinkPin")) || "請輸入門市管理 PIN 碼以解除綁定：";
  const pin = prompt(promptMsg);
  if (!pin || !pin.trim()) return;

  try {
    const workerUrl = typeof WORKER_BASE !== "undefined" ? WORKER_BASE : "https://benmi-worker-official.thuanmnc.workers.dev";
    const res = await fetch(`${workerUrl}/api/auth?pw=${encodeURIComponent(pin.trim())}&tenant_id=${encodeURIComponent(currentTenant)}`);
    const data = await res.json().catch(() => ({ ok: false }));

    if (data && data.ok) {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("pos_device_tenant_id");
        localStorage.removeItem("tenant_branding_" + currentTenant);
        localStorage.removeItem("tenant_theme_" + currentTenant);
      }
      alert((typeof t === "function" && t("unlinkSuccess")) || "已成功解除設備綁定！即將返回門市啟用畫面。");

      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.delete("tenant");
      currentUrl.searchParams.delete("tenant_id");
      window.location.href = currentUrl.toString();
    } else {
      alert((typeof t === "function" && t("unlinkWrongPin")) || "管理 PIN 碼錯誤，無法解除綁定。");
    }
  } catch (e) {
    alert((typeof t === "function" && t("activationErrorNetwork")) || "連線驗證失敗，請檢查網路連線。");
  }
}

async function logoutPosSession() {
  const currentTenant = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!currentTenant) return;
  const token = typeof getPosSessionToken === "function" ? getPosSessionToken(currentTenant) : null;
  if (token) {
    try {
      const workerUrl = typeof WORKER_BASE !== "undefined" ? WORKER_BASE : "https://benmi-worker-official.thuanmnc.workers.dev";
      await fetch(`${workerUrl}/api/pos/session?tenant_id=${encodeURIComponent(currentTenant)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (e) {}
  }
  if (typeof handlePosUnauthorizedResponse === "function") {
    handlePosUnauthorizedResponse(currentTenant);
  }
}

window.renderStorePairingSection = renderStorePairingSection;
window.promptUnlinkStoreDevice = promptUnlinkStoreDevice;
window.logoutPosSession = logoutPosSession;

window.addEventListener("pagehide", resetStorePinChangeForm);

// =======================================================
// RESTAURANT TABLES & STAFF ORDERING MANAGEMENT
// =======================================================
let currentRestaurantTables = [];

async function checkStaffOrderingCapability() {
  // Polling must keep the last resolved permissions while the refresh is pending.
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!tenantId) return false;
  try {
    const workerUrl = typeof WORKER_BASE !== "undefined" ? WORKER_BASE : "https://benmi-worker-official.thuanmnc.workers.dev";
    const res = await _settingsApiFetch(`${workerUrl}/api/staff/capabilities?tenant_id=${encodeURIComponent(tenantId)}&_t=${Date.now()}`);
    if (res.ok) {
      const data = await res.json();
      const respFeatures = Array.isArray(data.features) ? data.features : [];
      const hasDineInFeature = (Array.isArray(window.currentTenantFeatures) && (window.currentTenantFeatures.includes('dine_in') || window.currentTenantFeatures.includes('table_qr_ordering')))
        || (Array.isArray(currentTenantFeatures) && (currentTenantFeatures.includes('dine_in') || currentTenantFeatures.includes('table_qr_ordering')))
        || respFeatures.includes('dine_in')
        || respFeatures.includes('table_qr_ordering')
        || data.dine_in_enabled === true
        || data.table_qr_ordering_enabled === true;
      const canReadTables = Boolean(data.capabilities?.tables_read === true || (hasDineInFeature && data.capabilities?.tables_read !== false));
      const canWriteTables = Boolean(canReadTables && (data.capabilities?.tables_write === true || (hasDineInFeature && data.capabilities?.tables_write !== false)));
      const tablePermissionsChanged = window.staffOrderingCapabilities?.tables_read !== canReadTables
        || window.staffOrderingCapabilities?.tables_write !== canWriteTables;
      window.staffOrderingCapabilities = { ...data.capabilities, tables_read: canReadTables, tables_write: canWriteTables };
      window.isStaffOrderingEnabled = Boolean(data.staff_ordering_enabled || data.capabilities?.pos_entry || data.capabilities?.create);
      window.hasTableQrOrdering = hasDineInFeature || canReadTables;
      const btnPill = document.getElementById("btn-staff-order-pill");
      if (btnPill) {
        btnPill.style.display = data.capabilities?.pos_entry ? "inline-flex" : "none";
      }
      const sideStaffTab = document.getElementById("tab-staff-order");
      if (sideStaffTab) {
        sideStaffTab.hidden = !data.capabilities?.pos_entry;
        sideStaffTab.style.display = data.capabilities?.pos_entry ? "inline-flex" : "none";
      }
      const lockedBody = document.getElementById("setting-tables-locked-body");
      const unlockedBody = document.getElementById("setting-tables-unlocked-body");
      const addBtn = document.getElementById("i18n-table-add-btn");
      const batchBtn = document.getElementById("i18n-table-batch-btn");
      const printAllBtn = document.getElementById("i18n-table-print-all-btn");
      if (lockedBody && unlockedBody) {
        if (canReadTables) {
          lockedBody.style.display = "none";
          unlockedBody.style.display = "flex";
          if (addBtn) addBtn.style.display = canWriteTables ? "inline-flex" : "none";
          if (batchBtn) batchBtn.style.display = canWriteTables ? "inline-flex" : "none";
          if (printAllBtn) printAllBtn.style.display = canReadTables ? "inline-flex" : "none";
        } else {
          lockedBody.style.display = "flex";
          unlockedBody.style.display = "none";
          if (addBtn) addBtn.style.display = "none";
          if (batchBtn) batchBtn.style.display = "none";
          if (printAllBtn) printAllBtn.style.display = "none";
        }
      }
      window.renderMenuScheduleWorkspace?.();
      if (tablePermissionsChanged) renderRestaurantTablesList();
      return canReadTables;
    }
  } catch (e) {
    console.warn("[Staff] Failed to check staff capabilities:", e);
  }
  return false;
}

async function loadRestaurantTablesSetting() {
  const enabled = await checkStaffOrderingCapability();
  if (enabled) {
    await loadRestaurantTables();
  }
}

function sortRestaurantTablesList(tables) {
  const collator = typeof Intl !== "undefined" && typeof Intl.Collator === "function"
    ? new Intl.Collator("en", { numeric: true, sensitivity: "base" })
    : null;
  return [...(Array.isArray(tables) ? tables : [])].sort((a, b) => {
    const sortA = Number(a?.sort_order) || 0;
    const sortB = Number(b?.sort_order) || 0;
    if (sortA !== sortB) return sortA - sortB;
    const labelA = String(a?.label ?? "");
    const labelB = String(b?.label ?? "");
    if (collator) {
      const cmp = collator.compare(labelA, labelB);
      if (cmp !== 0) return cmp;
    }
    return labelA < labelB ? -1 : labelA > labelB ? 1 : 0;
  });
}

function getNextRestaurantTableSortOrder(fallbackZero = true) {
  const tables = Array.isArray(currentRestaurantTables) ? currentRestaurantTables : [];
  const maxSort = tables.reduce((max, row) => Math.max(max, Number(row?.sort_order) || 0), 0);
  if (maxSort > 0) return maxSort + 1;
  return fallbackZero ? 0 : 1;
}

async function loadRestaurantTables() {
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!tenantId) return;

  if (!Array.isArray(currentRestaurantTables) || currentRestaurantTables.length === 0) {
    window.renderPOSRestaurantTables?.({ state: 'loading' });
  }

  const workerUrl = typeof WORKER_BASE !== "undefined" ? WORKER_BASE : "https://benmi-worker-official.thuanmnc.workers.dev";
  const res = await _settingsApiFetch(`${workerUrl}/api/staff/tables?tenant_id=${encodeURIComponent(tenantId)}&include_inactive=1&_t=${Date.now()}`);

  if (!res.ok) {
    window.renderPOSRestaurantTables?.({ state: 'error' });
    return;
  }

  const data = await res.json();
  currentRestaurantTables = sortRestaurantTablesList(data.tables || []);
  renderRestaurantTablesList();
}

function renderRestaurantTablesList() {
  window.renderPOSRestaurantTables?.({
    state: 'ready',
    tables: currentRestaurantTables,
    canWrite: Boolean(window.staffOrderingCapabilities?.tables_write)
  });
}

function openAddTableModal() {
  const modal = document.getElementById("tableEditorModal");
  if (!modal) return;
  const title = document.getElementById("table-editor-modal-title");
  if (title) title.innerText = (typeof t === "function" && t("tableEditorAddTitle")) || "新增桌號";
  document.getElementById("table-editor-id").value = "";
  document.getElementById("table-editor-label").value = "";
  document.getElementById("table-editor-sort").value = String(getNextRestaurantTableSortOrder(true));
  const activeGrp = document.getElementById("table-editor-active-group");
  if (activeGrp) activeGrp.style.display = "none";
  modal.style.display = "flex";
  setTimeout(() => {
    const inp = document.getElementById("table-editor-label");
    if (inp) inp.focus();
  }, 100);
}

function openEditTableModal(tableId) {
  const table = currentRestaurantTables.find(t => t.id === tableId);
  if (!table) return;
  const modal = document.getElementById("tableEditorModal");
  if (!modal) return;
  const title = document.getElementById("table-editor-modal-title");
  if (title) title.innerText = (typeof t === "function" && t("tableEditorEditTitle")) || "編輯桌號";
  document.getElementById("table-editor-id").value = table.id;
  document.getElementById("table-editor-label").value = table.label;
  document.getElementById("table-editor-sort").value = table.sort_order || 0;
  const activeGrp = document.getElementById("table-editor-active-group");
  if (activeGrp) {
    activeGrp.style.display = "block";
    const chk = document.getElementById("table-editor-active");
    if (chk) chk.checked = (table.is_active === 1 || table.is_active === true);
  }
  modal.style.display = "flex";
}

function closeTableEditorModal() {
  const modal = document.getElementById("tableEditorModal");
  if (modal) modal.style.display = "none";
}

async function submitTableEditor() {
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!tenantId) return;

  const id = document.getElementById("table-editor-id").value.trim();
  const label = document.getElementById("table-editor-label").value.trim();
  const sort = parseInt(document.getElementById("table-editor-sort").value, 10) || 0;
  const chkActive = document.getElementById("table-editor-active");
  const isActive = chkActive ? (chkActive.checked ? 1 : 0) : 1;

  if (!label) {
    alert(t("tableNamePlaceholder"));
    return;
  }

  const btnSave = document.getElementById("btn-save-table-editor");
  if (btnSave) btnSave.disabled = true;

  try {
    const workerUrl = typeof WORKER_BASE !== "undefined" ? WORKER_BASE : "https://benmi-worker-official.thuanmnc.workers.dev";
    let res;
    if (id) {
      res = await _settingsApiFetch(`${workerUrl}/api/staff/tables/${encodeURIComponent(id)}?tenant_id=${encodeURIComponent(tenantId)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ label, sort_order: sort, is_active: isActive })
      });
    } else {
      res = await _settingsApiFetch(`${workerUrl}/api/staff/tables?tenant_id=${encodeURIComponent(tenantId)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ label, sort_order: sort })
      });
    }

    const data = await res.json().catch(() => ({}));
    if (res.ok && data && data.ok) {
      closeTableEditorModal();
      await loadRestaurantTables();
      if (typeof showToast === "function") {
        showToast(t("tableSaveSuccess"));
      }
    } else {
      alert(t(data?.error === "TABLE_HAS_ACTIVE_ORDER" ? "tableHasActiveOrder" : "tableSaveFail"));
    }
  } catch (e) {
    alert(t("staffNetworkError"));
  } finally {
    if (btnSave) btnSave.disabled = false;
  }
}

async function toggleTableActive(tableId, newActive) {
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!tenantId) return;

  try {
    const workerUrl = typeof WORKER_BASE !== "undefined" ? WORKER_BASE : "https://benmi-worker-official.thuanmnc.workers.dev";
    const res = await _settingsApiFetch(`${workerUrl}/api/staff/tables/${encodeURIComponent(tableId)}?tenant_id=${encodeURIComponent(tenantId)}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ is_active: newActive })
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data && data.ok) {
      await loadRestaurantTables();
    } else {
      alert(t(data?.error === "TABLE_HAS_ACTIVE_ORDER" ? "tableHasActiveOrder" : "tableSaveFail"));
    }
  } catch (e) {
    alert(t("staffNetworkError"));
  }
}

function openStaffOrderWindow() {
  if (typeof switchTab === "function") {
    switchTab("staff-order");
    return;
  }
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!tenantId) return;
  const environment = WORKER_BASE.includes("-staging.") ? "staging" : WORKER_BASE.includes("-dev.") ? "dev" : "prod";
  const url = `staff-order.html?tenant_id=${encodeURIComponent(tenantId)}&env=${environment}`;
  window.location.href = url;
}

// =======================================================
// TABLE QR CODE & BATCH MANAGEMENT
// =======================================================
var activeQrModalTable = null;

var _posLiffConfigPromise = null;
async function ensurePosTenantLiffId() {
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!tenantId) return "";
  if (window.__posConfigLiffResolved && window.__posLiffTenantId === tenantId) {
    return window.currentTenantLiffId || "";
  }
  if (_posLiffConfigPromise) return _posLiffConfigPromise;
  _posLiffConfigPromise = (async () => {
    try {
      const res = await _settingsApiFetch(`${WORKER_BASE}/api/config?tenant_id=${encodeURIComponent(tenantId)}&_t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (getTenantIdFromUrl() === tenantId && data && data.liffId !== undefined) {
          window.currentTenantLiffId = typeof data.liffId === "string" ? data.liffId.trim() : "";
          window.__posConfigLiffResolved = true;
          window.__posLiffTenantId = tenantId;
          return window.currentTenantLiffId;
        }
      }
    } catch (e) {}
    return window.currentTenantLiffId || "";
  })().finally(() => {
    _posLiffConfigPromise = null;
  });
  return _posLiffConfigPromise;
}
window.ensurePosTenantLiffId = ensurePosTenantLiffId;

function getOrderPortalBaseUrl() {
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  const liffId = (typeof currentTenantLiffId !== "undefined" && currentTenantLiffId)
    || (typeof window !== "undefined" && window.currentTenantLiffId)
    || (typeof window !== "undefined" && window.posShellBranding && (window.posShellBranding.liffId || window.posShellBranding.liff_id))
    || (typeof window !== "undefined" && window.storeConfig && (window.storeConfig.liff_id || window.storeConfig.liffId))
    || "";
  if (liffId && String(liffId).trim()) {
    return `https://liff.line.me/${encodeURIComponent(String(liffId).trim())}`;
  }
  return `https://order.blabfood.app/${encodeURIComponent(tenantId)}`;
}

function generateTableQrUrl(tableLabel) {
  return `${getOrderPortalBaseUrl()}?table=${encodeURIComponent(tableLabel)}`;
}

function generateCollectionQrUrl({ shiftId, channelCode, lang } = {}) {
  const baseUrl = getOrderPortalBaseUrl();
  const params = new URLSearchParams();
  if (shiftId) params.set("collection", String(shiftId));
  if (channelCode) params.set("ch", String(channelCode));
  if (lang) params.set("lang", String(lang));
  const query = params.toString();
  return query ? `${baseUrl}?${query}` : baseUrl;
}

function renderModalQrPreview(qrUrl) {
  const wrap = document.getElementById("table-qr-canvas-wrap");
  if (!wrap) return;
  wrap.innerHTML = "";
  if (typeof qrcode === "function") {
    const qr = qrcode(0, "M");
    qr.addData(qrUrl);
    qr.make();
    wrap.innerHTML = qr.createImgTag(7, 2);
    const img = wrap.querySelector("img");
    if (img) {
      img.style.maxWidth = "220px";
      img.style.height = "auto";
      img.style.borderRadius = "8px";
      img.style.border = "1px solid #e2e8f0";
    }
  }
}

function populateCollectionQrChannelOptions(selectedCode = "") {
  const chSel = document.getElementById("qr-col-channel-select");
  if (!chSel) return;
  const channels = Array.isArray(window.storeQrChannels) ? window.storeQrChannels : [];
  chSel.innerHTML = "";
  const directOpt = document.createElement("option");
  directOpt.value = "";
  directOpt.textContent = t("collectionQrChannelDirect") || "一般連結 (不指定客群)";
  chSel.appendChild(directOpt);
  channels.filter(c => c && c.isActive !== false && c.is_active !== 0).forEach(ch => {
    const opt = document.createElement("option");
    opt.value = ch.code;
    opt.textContent = ch.label;
    chSel.appendChild(opt);
  });
  chSel.value = selectedCode || "";
}

function openCollectionQrModal(initialShiftId = "") {
  const modal = document.getElementById("tableQrModal");
  if (!modal) return;

  const controls = document.getElementById("collection-qr-controls");
  if (controls) controls.style.display = "block";

  const titleEl = document.getElementById("table-qr-modal-title");
  if (titleEl) titleEl.innerText = t("collectionQrModalTitle") || "菜單與客群 QR Code";

  const shiftSel = document.getElementById("qr-col-shift-select");
  const shifts = Array.isArray(window.storeOperatingShifts)
    ? window.storeOperatingShifts
    : (Array.isArray(storeOperatingShifts) ? storeOperatingShifts : []);
  if (shiftSel) {
    shiftSel.innerHTML = "";
    const allOpt = document.createElement("option");
    allOpt.value = "";
    allOpt.textContent = t("collectionQrAllShiftsOption") || "全部供應菜單 (自動依時段)";
    shiftSel.appendChild(allOpt);
    shifts.forEach(s => {
      const opt = document.createElement("option");
      opt.value = String(s.id);
      opt.textContent = s.name;
      shiftSel.appendChild(opt);
    });
    shiftSel.value = initialShiftId ? String(initialShiftId) : "";
  }

  populateCollectionQrChannelOptions("");
  refreshCollectionQrPreview();
  modal.style.display = "flex";
  if (!window.__posConfigLiffResolved && !getOrderPortalBaseUrl().startsWith("https://liff.line.me/")) {
    void ensurePosTenantLiffId().then(resolved => {
      if (resolved && modal.style.display !== "none" && activeQrModalTable?.id === "collection_qr") {
        refreshCollectionQrPreview();
      }
    });
  }
}

function refreshCollectionQrPreview() {
  const shiftSel = document.getElementById("qr-col-shift-select");
  const chSel = document.getElementById("qr-col-channel-select");
  const shiftId = shiftSel ? shiftSel.value : "";
  const channelCode = chSel ? chSel.value : "";

  const shifts = Array.isArray(window.storeOperatingShifts)
    ? window.storeOperatingShifts
    : (Array.isArray(storeOperatingShifts) ? storeOperatingShifts : []);
  const selectedShift = shifts.find(s => String(s.id) === String(shiftId));
  const channels = Array.isArray(window.storeQrChannels) ? window.storeQrChannels : [];
  const selectedChannel = channels.find(c => c.code === channelCode);

  const storeName = window.currentTenantBrandName || "BLAB Store";
  const parts = [];
  if (selectedShift && selectedShift.name) parts.push(selectedShift.name);
  if (selectedChannel && selectedChannel.label) parts.push(selectedChannel.label);
  const displayLabel = parts.length > 0 ? parts.join(" · ") : (t("collectionQrAllShiftsOption") || storeName);

  const qrUrl = generateCollectionQrUrl({ shiftId, channelCode });
  const badgeTitle = t("collectionQrBadgeTitle") || "專屬點餐碼 / Menu QR";
  activeQrModalTable = {
    id: "collection_qr",
    label: displayLabel,
    customQrUrl: qrUrl,
    badgeSubtitle: badgeTitle,
    badgePrefix: t("collectionQrBadgePrefix") || "專屬菜單",
    fileSlug: [shiftId || "menu", channelCode].filter(Boolean).join("_")
  };
  window.activeQrModalTable = activeQrModalTable;

  const brandEl = document.getElementById("table-qr-brand-display");
  if (brandEl) brandEl.innerText = storeName;
  const badgeEl = document.getElementById("i18n-table-qr-dinein-badge");
  if (badgeEl) badgeEl.innerText = badgeTitle;
  const labelEl = document.getElementById("table-qr-label-display");
  if (labelEl) labelEl.innerText = displayLabel;
  const inputUrl = document.getElementById("table-qr-url-input");
  if (inputUrl) inputUrl.value = qrUrl;

  renderModalQrPreview(qrUrl);
}

async function createQuickQrChannel() {
  const labelInput = document.getElementById("qr-col-new-label");
  if (!labelInput) return;
  const label = labelInput.value.trim();
  if (!label) {
    labelInput.focus();
    return;
  }
  const addBtn = document.getElementById("qr-col-add-btn");
  if (addBtn) addBtn.disabled = true;

  try {
    const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
    const shiftSel = document.getElementById("qr-col-shift-select");
    const shiftId = shiftSel && shiftSel.value ? shiftSel.value : null;
    const asciiSlug = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24);
    const code = asciiSlug || `ch_${Date.now().toString(36)}`;

    const res = await _settingsApiFetch(`${WORKER_BASE}/api/menu/qr-channels?tenant_id=${encodeURIComponent(tenantId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label,
        code,
        defaultShiftId: shiftId,
        defaultLocale: null
      })
    });
    const resData = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(resData.error || `HTTP ${res.status}`);
    }
    const createdChannel = resData.channel || { code, label, defaultShiftId: shiftId, defaultLocale: null, isActive: true };
    if (Array.isArray(resData.qrChannels)) {
      window.storeQrChannels = resData.qrChannels;
    } else {
      const existing = Array.isArray(window.storeQrChannels) ? window.storeQrChannels : [];
      const filtered = existing.filter(c => c.code !== createdChannel.code);
      filtered.push(createdChannel);
      window.storeQrChannels = filtered;
    }
    labelInput.value = "";
    populateCollectionQrChannelOptions(createdChannel.code);
    refreshCollectionQrPreview();
    if (typeof showToast === "function") {
      showToast(t("collectionQrCreatedToast") || "已建立客群 QR 渠道");
    }
  } catch (err) {
    console.error("[CollectionQR] Create channel failed:", err);
    alert((t("saveFail") || "儲存失敗") + (err?.message ? `: ${err.message}` : ""));
  } finally {
    if (addBtn) addBtn.disabled = false;
  }
}

function getChannelDiningPolicyLabel(policy) {
  if (policy === "dine_in") return t("qrOrderTypeDineIn") || "內用";
  if (policy === "takeaway") return t("qrOrderTypeTakeaway") || "外帶";
  return t("qrOrderTypeChoice") || "顧客自選";
}

function buildChannelQrDescriptor(channel, shifts) {
  const shiftList = Array.isArray(shifts) ? shifts : (Array.isArray(window.storeOperatingShifts) ? window.storeOperatingShifts : []);
  const matchedShift = channel.defaultShiftId
    ? shiftList.find(s => String(s.id) === String(channel.defaultShiftId))
    : null;
  const orderTypeLabel = getChannelDiningPolicyLabel(channel.diningPolicy);
  const menuModeLabel = matchedShift ? matchedShift.name : (t("qrMenuModeAuto") || "依營業時段自動切換");
  const subtitleParts = [orderTypeLabel, menuModeLabel].filter(Boolean);
  const qrUrl = generateCollectionQrUrl({
    shiftId: channel.defaultShiftId || "",
    channelCode: channel.code || ""
  });
  return {
    id: channel.id || "collection_qr",
    label: channel.label || "",
    isChannelQr: true,
    customQrUrl: qrUrl,
    badgeSubtitle: orderTypeLabel,
    subtitle: subtitleParts.join(" · "),
    badgePrefix: channel.label || "",
    fileSlug: channel.code || channel.id || "channel"
  };
}

function openChannelQrModal(channel) {
  if (!channel) return;
  const modal = document.getElementById("tableQrModal");
  if (!modal) return;

  const descriptor = buildChannelQrDescriptor(channel);
  activeQrModalTable = descriptor;
  window.activeQrModalTable = descriptor;

  const controls = document.getElementById("collection-qr-controls");
  if (controls) controls.style.display = "none";

  const badgeBox = document.getElementById("table-qr-badge-box");
  if (badgeBox) badgeBox.style.display = "none";

  const titlePrefix = t("qrModalTitlePrefix") || "QR Code";
  const titleEl = document.getElementById("table-qr-modal-title");
  if (titleEl) titleEl.innerText = `${titlePrefix} · ${descriptor.label}`;

  const brandEl = document.getElementById("table-qr-brand-display");
  if (brandEl) brandEl.innerText = descriptor.label;

  const instrEl = document.getElementById("i18n-table-qr-instruction-text");
  if (instrEl) instrEl.innerText = t("tableQrInstruction") || "請掃描 QR Code 線上點餐";

  const subEl = document.getElementById("i18n-table-qr-sub-text");
  if (subEl) subEl.innerText = descriptor.subtitle || descriptor.badgeSubtitle;

  const inputUrl = document.getElementById("table-qr-url-input");
  if (inputUrl) inputUrl.value = descriptor.customQrUrl;

  renderModalQrPreview(descriptor.customQrUrl);
  modal.style.display = "flex";
  if (!window.__posConfigLiffResolved && !getOrderPortalBaseUrl().startsWith("https://liff.line.me/")) {
    void ensurePosTenantLiffId().then(resolved => {
      if (resolved && modal.style.display !== "none" && activeQrModalTable?.isChannelQr && activeQrModalTable.fileSlug === descriptor.fileSlug) {
        const updated = buildChannelQrDescriptor(channel);
        activeQrModalTable = updated;
        window.activeQrModalTable = updated;
        if (inputUrl) inputUrl.value = updated.customQrUrl;
        renderModalQrPreview(updated.customQrUrl);
      }
    });
  }
}

function openTableQrModal(tableId) {
  const table = currentRestaurantTables.find(t => t.id === tableId);
  if (!table) return;
  activeQrModalTable = table;
  window.activeQrModalTable = table;

  const modal = document.getElementById("tableQrModal");
  if (!modal) return;

  const controls = document.getElementById("collection-qr-controls");
  if (controls) controls.style.display = "none";

  const badgeBox = document.getElementById("table-qr-badge-box");
  if (badgeBox) badgeBox.style.display = "inline-block";

  const titleEl = document.getElementById("table-qr-modal-title");
  if (titleEl) titleEl.innerText = t("tableQrTitle") || "桌號 QR Code";

  const badgeEl = document.getElementById("i18n-table-qr-dinein-badge");
  if (badgeEl) badgeEl.innerText = t("tableQrDineInBadge") || "內用桌號 / Table";

  const instrEl = document.getElementById("i18n-table-qr-instruction-text");
  if (instrEl) instrEl.innerText = t("tableQrInstruction") || "請掃描 QR Code 線上點餐";

  const subEl = document.getElementById("i18n-table-qr-sub-text");
  if (subEl) subEl.innerText = t("tableQrSubInstruction") || "掃描上方 QR Code 開啟菜單並送出訂單";

  const storeName = window.currentTenantBrandName || "BLAB Store";
  const brandEl = document.getElementById("table-qr-brand-display");
  if (brandEl) brandEl.innerText = storeName;

  const labelEl = document.getElementById("table-qr-label-display");
  if (labelEl) labelEl.innerText = table.label;

  const qrUrl = generateTableQrUrl(table.label);
  const inputUrl = document.getElementById("table-qr-url-input");
  if (inputUrl) inputUrl.value = qrUrl;

  renderModalQrPreview(qrUrl);
  modal.style.display = "flex";
  if (!window.__posConfigLiffResolved && !getOrderPortalBaseUrl().startsWith("https://liff.line.me/")) {
    void ensurePosTenantLiffId().then(resolved => {
      if (resolved && modal.style.display !== "none" && activeQrModalTable?.id === table.id) {
        const updatedUrl = generateTableQrUrl(table.label);
        if (inputUrl) inputUrl.value = updatedUrl;
        renderModalQrPreview(updatedUrl);
      }
    });
  }
}

function closeTableQrModal() {
  const modal = document.getElementById("tableQrModal");
  if (modal) modal.style.display = "none";
}

function copyTableQrUrl() {
  const input = document.getElementById("table-qr-url-input");
  if (!input || !input.value) return;
  navigator.clipboard.writeText(input.value).then(() => {
    const btn = document.getElementById("i18n-table-qr-copy-btn");
    const originalText = btn ? btn.innerText : "";
    if (btn) btn.innerText = t("tableQrCopied") || "已複製！";
    setTimeout(() => {
      if (btn) btn.innerText = originalText || t("tableQrCopyLink") || "複製連結";
    }, 2000);
  }).catch(() => {
    input.select();
    document.execCommand("copy");
    alert(t("tableQrCopied") || "已複製！");
  });
}

async function downloadTableQrPng(tableId) {
  const table = (tableId && currentRestaurantTables.find(t => t.id === tableId)) || activeQrModalTable;
  if (!table) return;

  const storeName = window.currentTenantBrandName || "BLAB Store";
  const qrUrl = table.customQrUrl || generateTableQrUrl(table.label);
  const badgeTitle = table.badgeSubtitle || (t("tableQrDineInBadge") || "內用桌號 / Table");

  const canvas = document.createElement("canvas");
  canvas.width = 600;
  canvas.height = 800;
  const ctx = canvas.getContext("2d");

  // White card background with subtle border
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

  // Store Name
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 36px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(storeName, canvas.width / 2, 80);

  // Table Badge Container
  ctx.fillStyle = "#f0fdf4";
  ctx.strokeStyle = "#86efac";
  ctx.lineWidth = 3;
  const badgeW = 300;
  const badgeH = 100;
  const badgeX = (canvas.width - badgeW) / 2;
  const badgeY = 115;
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 14);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
    ctx.strokeRect(badgeX, badgeY, badgeW, badgeH);
  }

  ctx.fillStyle = "#166534";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText(badgeTitle, canvas.width / 2, badgeY + 32);

  ctx.font = "900 44px sans-serif";
  ctx.fillStyle = "#15803d";
  ctx.fillText(table.label, canvas.width / 2, badgeY + 80);

  // QR Code
  if (typeof qrcode === "function") {
    const qr = qrcode(0, "M");
    qr.addData(qrUrl);
    qr.make();
    const qrImg = new Image();
    await new Promise((resolve, reject) => {
      qrImg.onload = resolve;
      qrImg.onerror = reject;
      qrImg.src = qr.createDataURL(12, 2);
    });

    const qrSize = 360;
    ctx.drawImage(qrImg, (canvas.width - qrSize) / 2, 245, qrSize, qrSize);
  }

  // Footer Instructions
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 26px sans-serif";
  ctx.fillText("請掃描 QR Code 線上點餐", canvas.width / 2, 650);

  ctx.font = "600 18px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("Quét mã QR để đặt món", canvas.width / 2, 688);

  ctx.font = "500 14px sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("Powered by BLAB Multi-Tenant Order Platform", canvas.width / 2, 750);

  const link = document.createElement("a");
  link.download = table.fileSlug
    ? `QR_Menu_${table.fileSlug}.png`
    : `QR_Table_${table.label.replace(/\s+/g, '_')}.png`;
  link.href = canvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

async function printTableQrToPrinter(tableId) {
  const table = (tableId && currentRestaurantTables.find(t => t.id === tableId)) || activeQrModalTable;
  if (!table) return;

  if (typeof PrinterService === "undefined" || !PrinterService.isStationConfigured("cashier")) {
    alert(t("tableNoPrinterConfigured") || "尚未設定出單機，請至「出單與印表機」設定後再行列印");
    return;
  }

  const btn = document.getElementById("btn-print-pos-table-qr");
  if (btn) btn.disabled = true;

  try {
    const cashierConfig = PrinterService.getSettings()?.cashier;
    const storeName = window.currentTenantBrandName || "BLAB Store";
    const qrUrl = table.customQrUrl || generateTableQrUrl(table.label);
    const badgeTitle = table.badgeSubtitle || (t("tableQrDineInBadge") || "內用桌號 / Table");

    const canvas = document.createElement("canvas");
    canvas.width = 576;
    canvas.height = 760;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "#000000";
    ctx.font = "bold 32px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(storeName, canvas.width / 2, 60);

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(30, 85);
    ctx.lineTo(canvas.width - 30, 85);
    ctx.stroke();

    ctx.font = "bold 26px sans-serif";
    ctx.fillText(badgeTitle, canvas.width / 2, 130);

    ctx.font = "900 48px sans-serif";
    ctx.fillText(table.label, canvas.width / 2, 190);

    ctx.beginPath();
    ctx.moveTo(60, 220);
    ctx.lineTo(canvas.width - 60, 220);
    ctx.stroke();

    if (typeof qrcode === "function") {
      const qr = qrcode(0, "M");
      qr.addData(qrUrl);
      qr.make();
      const qrImg = new Image();
      await new Promise((resolve, reject) => {
        qrImg.onload = resolve;
        qrImg.onerror = reject;
        qrImg.src = qr.createDataURL(10, 2);
      });

      const qrSize = 340;
      ctx.drawImage(qrImg, (canvas.width - qrSize) / 2, 250, qrSize, qrSize);
    }

    ctx.font = "bold 28px sans-serif";
    ctx.fillText("請掃描 QR Code 線上點餐", canvas.width / 2, 640);

    ctx.font = "normal 22px sans-serif";
    ctx.fillText("Quét mã QR để đặt món", canvas.width / 2, 680);

    ctx.beginPath();
    ctx.moveTo(30, 715);
    ctx.lineTo(canvas.width - 30, 715);
    ctx.stroke();

    const base64Png = canvas.toDataURL("image/png");
    await PrinterService.transmitReceiptBitmap(base64Png, cashierConfig, `Table QR - ${table.label}`);
    if (typeof showToast === "function") {
      showToast(t("tablePrintSuccess") || "已送出列印任務");
    }
  } catch (err) {
    console.error("[TableQR] Print error:", err);
    alert(t("tablePrintFail") || "列印失敗，請檢查印表機連線");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function renderPrintQrCardHtml(table, storeName, qrDataUrl) {
  const badgeHtml = table.isChannelQr
    ? `<div class="print-table-badge">${escapeHtml(table.label)}${table.badgeSubtitle ? ` (${escapeHtml(table.badgeSubtitle)})` : ''}</div>`
    : `<div class="print-table-badge">${escapeHtml(table.badgePrefix || "內用桌號")}: ${escapeHtml(table.label)}</div>`;
  return `
    <div class="print-table-qr-card">
      <div class="print-store-name">${escapeHtml(storeName)}</div>
      ${badgeHtml}
      <img src="${qrDataUrl}" alt="QR" class="print-qr-img">
      <div class="print-instruction-primary">請掃描 QR Code 線上點餐</div>
      <div class="print-instruction-secondary">Quét mã QR để đặt món</div>
    </div>
  `;
}

function buildQrDataUrl(qrUrl) {
  if (typeof qrcode !== "function") return "";
  const qr = qrcode(0, "M");
  qr.addData(qrUrl);
  qr.make();
  return qr.createDataURL(10, 2);
}

function printQrBatchA4(cards) {
  const printSheet = document.getElementById("tables-qr-print-sheet");
  if (!printSheet || !Array.isArray(cards) || cards.length === 0) return;
  const storeName = window.currentTenantBrandName || "BLAB Store";
  printSheet.innerHTML = cards.map(item => renderPrintQrCardHtml(item, storeName, buildQrDataUrl(item.qrUrl))).join("");
  printSheet.style.display = "grid";
  window.print();
  setTimeout(() => {
    printSheet.style.display = "none";
  }, 1000);
}

function printSingleTableQrA4(tableId) {
  const table = (tableId && currentRestaurantTables.find(t => t.id === tableId)) || activeQrModalTable;
  if (!table) return;
  const qrUrl = table.customQrUrl || generateTableQrUrl(table.label);
  printQrBatchA4([{ ...table, qrUrl }]);
}

function printAllQrChannelsA4(channels) {
  const list = Array.isArray(channels) ? channels : (Array.isArray(window.storeQrChannels) ? window.storeQrChannels : []);
  const active = list.filter(c => c && c.isActive !== false && c.is_active !== 0);
  if (active.length === 0) {
    alert(t("qrNoActiveChannels") || "目前無任何已啟用的 QR 渠道");
    return;
  }
  printQrBatchA4(active.map(ch => {
    const desc = buildChannelQrDescriptor(ch);
    return { ...desc, qrUrl: desc.customQrUrl };
  }));
}

function printAllTablesQrA4() {
  const activeTables = currentRestaurantTables.filter(t => t.is_active === 1 || t.is_active === true);
  if (activeTables.length === 0) {
    alert(t("staffNoTables") || "目前無任何已啟用的桌號");
    return;
  }
  printQrBatchA4(activeTables.map(table => ({ ...table, qrUrl: generateTableQrUrl(table.label) })));
}

function openBatchTableModal() {
  const modal = document.getElementById("batchTableModal");
  if (!modal) return;
  document.getElementById("batch-table-prefix").value = "";
  document.getElementById("batch-table-start").value = "1";
  document.getElementById("batch-table-end").value = "10";
  document.getElementById("batch-table-sort").value = String(getNextRestaurantTableSortOrder(false));
  modal.style.display = "flex";
}

function closeBatchTableModal() {
  const modal = document.getElementById("batchTableModal");
  if (modal) modal.style.display = "none";
}

async function submitBatchTable() {
  const tenantId = (typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || "";
  if (!tenantId) return;

  const prefix = document.getElementById("batch-table-prefix").value.trim();
  const start = parseInt(document.getElementById("batch-table-start").value, 10);
  const end = parseInt(document.getElementById("batch-table-end").value, 10);
  const sortStart = parseInt(document.getElementById("batch-table-sort").value, 10) || 1;

  if (isNaN(start) || isNaN(end) || start < 1 || end < start) {
    alert(t("paymentInvalidRange") || "請輸入有效的起始與結束編號");
    return;
  }

  if (end - start > 100) {
    alert("單次最多批次建立 100 個桌號 / Mỗi lần tối đa 100 bàn");
    return;
  }

  const btn = document.getElementById("btn-save-batch-tables");
  if (btn) btn.disabled = true;

  try {
    const workerUrl = typeof WORKER_BASE !== "undefined" ? WORKER_BASE : "https://benmi-worker-official.thuanmnc.workers.dev";
    const res = await _settingsApiFetch(`${workerUrl}/api/staff/tables/batch?tenant_id=${encodeURIComponent(tenantId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix, start, end, sort_start: sortStart })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data && data.ok) {
      closeBatchTableModal();
      await loadRestaurantTables();
      if (typeof showToast === "function") {
        showToast(t("tableBatchSuccess", { count: data.created_count }) || `成功新增 ${data.created_count} 個桌號`);
      }
    } else {
      alert(t("tableBatchFail") || "批次建立桌號失敗，請重試");
    }
  } catch (err) {
    console.error("[BatchTable] Error:", err);
    alert(t("staffNetworkError") || "網路連線異常，請稍後再試");
  } finally {
    if (btn) btn.disabled = false;
  }
}

window.checkStaffOrderingCapability = checkStaffOrderingCapability;
window.loadRestaurantTablesSetting = loadRestaurantTablesSetting;
window.loadRestaurantTables = loadRestaurantTables;
window.renderRestaurantTablesList = renderRestaurantTablesList;
window.openAddTableModal = openAddTableModal;
window.openEditTableModal = openEditTableModal;
window.closeTableEditorModal = closeTableEditorModal;
window.submitTableEditor = submitTableEditor;
window.toggleTableActive = toggleTableActive;
window.openStaffOrderWindow = openStaffOrderWindow;
window.openTableQrModal = openTableQrModal;
window.openChannelQrModal = openChannelQrModal;
window.printAllQrChannelsA4 = printAllQrChannelsA4;
window.openCollectionQrModal = openCollectionQrModal;
window.generateCollectionQrUrl = generateCollectionQrUrl;
window.refreshCollectionQrPreview = refreshCollectionQrPreview;
window.createQuickQrChannel = createQuickQrChannel;
window.closeTableQrModal = closeTableQrModal;
window.generateTableQrUrl = generateTableQrUrl;
window.copyTableQrUrl = copyTableQrUrl;
window.downloadTableQrPng = downloadTableQrPng;
window.printTableQrToPrinter = printTableQrToPrinter;
window.printSingleTableQrA4 = printSingleTableQrA4;
window.printAllTablesQrA4 = printAllTablesQrA4;
window.openBatchTableModal = openBatchTableModal;
window.closeBatchTableModal = closeBatchTableModal;
window.submitBatchTable = submitBatchTable;


function acceptMenuShiftsSnapshot(data) {
  storeOperatingShifts = data.operatingShifts;
  window.storeOperatingShifts = storeOperatingShifts;
  storeScheduleRevision = data.scheduleRevision;
  // Hours are loaded freshly when Settings is opened; never overwrite its unsaved DOM draft here.
}
window.acceptMenuShiftsSnapshot = acceptMenuShiftsSnapshot;
function formatScheduleError(detail) {
  if (detail.error === 'MENU_SCHEDULE_CONFLICT') return t('menuScheduleConflict');
  if (detail.error === 'SHIFTS_OUTSIDE_OPERATING_HOURS') return t('shiftCoverageError') + ' ' + [...new Set((detail.conflicts || []).map(c => c.shiftName))].join(', ');
  if (detail.error === 'INVALID_OPERATING_HOURS') return t('shiftInvalidTime');
  return detail.error || t('saveFail');
}

if (typeof setInterval === 'function') {
  setInterval(() => {
    if (typeof rawStoreStatus === 'string' && rawStoreStatus.startsWith('closed:')) {
      renderStoreStatusUI(rawStoreStatus);
    }
  }, 30000);
}
