// ==========================================
// Benmi POS - Module: Modals & Change/Reject
// ==========================================

// Reset after display: hidden elements have no scrollable layout to reset.
function showModalFromTop(modal) {
  if (!modal) return;
  modal.style.display = "flex";
  modal.scrollTop = 0;
  modal.scrollLeft = 0;
  modal.querySelectorAll(".modal-body, .modal-content").forEach(region => {
    region.scrollTop = 0;
    region.scrollLeft = 0;
  });
}
window.showModalFromTop = showModalFromTop;

if (typeof window !== "undefined" && !window.__orderModalEscRegistered) {
  window.__orderModalEscRegistered = true;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Esc") {
      if (document.querySelector("dialog[open]")) return;
      const alertEl = document.getElementById("new-alert");
      if (alertEl && alertEl.style.display === "flex") {
        dismissNewAlert();
        return;
      }
      if (document.getElementById("quickStickerModal")?.style.display === "flex") {
        closeQuickStickerModal();
        return;
      }
      if (["changeModal", "rejectModal"].some(id => document.getElementById(id)?.style.display === "flex")) {
        closeModal();
        return;
      }
      const revModal = document.getElementById("reviewModal");
      if (revModal?.style.display === "flex") {
        if (typeof dismissReviewModal === "function") {
          dismissReviewModal();
        } else {
          closeModal();
        }
        return;
      }
      const bundleGuideModal = document.getElementById("bundleGuideModal");
      if (bundleGuideModal && bundleGuideModal.style.display !== "none") {
        if (typeof closeBundleGuideModal === "function") {
          closeBundleGuideModal();
          return;
        }
      }
      const bundleModal = document.getElementById("modal-bundle-editor");
      if (bundleModal && bundleModal.style.display !== "none") {
        if (typeof closeBundleEditorModal === "function") {
          closeBundleEditorModal();
          return;
        }
      }
    }
  });
}

function initOrderDetailHeaderScroll() {
  const reviewModal = document.getElementById("reviewModal");
  if (reviewModal && !reviewModal.dataset.headerScrollInit) {
    const detailTopbar = reviewModal.querySelector(".order-detail-topbar");
    if (detailTopbar) {
      reviewModal.dataset.headerScrollInit = "true";
      detailTopbar.classList.remove("topbar-hidden");
      reviewModal.addEventListener("scroll", () => {
        detailTopbar.classList.toggle("is-scrolled", reviewModal.scrollTop > 20);
      }, { passive: true });
    }
  }

  const bundleModal = document.getElementById("modal-bundle-editor");
  if (bundleModal && !bundleModal.dataset.headerScrollInit) {
    const bundleTopbar = bundleModal.querySelector(".bundle-modal-topbar");
    if (bundleTopbar) {
      bundleModal.dataset.headerScrollInit = "true";
      bundleModal.addEventListener("scroll", () => {
        bundleTopbar.classList.toggle("is-scrolled", bundleModal.scrollTop > 20);
      }, { passive: true });
    }
  }
}
window.initOrderDetailHeaderScroll = initOrderDetailHeaderScroll;

function openReview(orderKey) {
  const order = (latestOrders || []).find(o => o && o.key === orderKey)
    || (typeof posHistoryController !== "undefined" ? posHistoryController?.findOrder(orderKey) : null);
  if (!order) return;
  reviewingOrder = order;
  if (typeof unacknowledgedAppends !== "undefined") {
    unacknowledgedAppends.delete(orderKey);
  }

  const hasPendingTakeawayAddOn = Boolean(window.TakeawayPOS?.pending?.(orderKey));
  if (order.status === "NEW") {
    if (typeof captureReturnContext === "function") {
      captureReturnContext();
    }
    dismissNewAlert();
  } else if (hasPendingTakeawayAddOn && typeof dismissNewAlert === "function") {
    dismissNewAlert();
  } else if (typeof updateNewAlert === "function") {
    updateNewAlert();
  }

  window.PosOrderDetail?.render(order);
  try {
    window.PaymentPOS?.mount(order);
  } catch (error) {
    console.error('[OrderDetail] Payment mount failed:', error);
  }
  try {
    if (typeof updatePrintActionAvailability === "function") updatePrintActionAvailability();
  } catch (error) {
    console.error('[OrderDetail] Print availability update failed:', error);
  }

  const modal = document.getElementById("reviewModal");
  if (modal) {
    modal.querySelector(".order-detail-topbar")?.classList.remove("topbar-hidden", "is-scrolled");
    initOrderDetailHeaderScroll();
    showModalFromTop(modal);
    modal.focus?.({ preventScroll: true });
  }

  if (typeof ensureTenantCustomizations === "function") {
    ensureTenantCustomizations().then(custs => {
      if (Array.isArray(custs) && custs.length > 0 && reviewingOrder?.key === order.key) {
        refreshOrderDetail();
      }
    });
  }
}

function refreshOrderDetail(refreshItems = true) {
  const modal = document.getElementById("reviewModal");
  if (!reviewingOrder || modal?.style.display !== "flex") return;
  const etaOrder = latestOrders.find(order => order?.key === reviewingOrder.key) || reviewingOrder;
  if (etaOrder.takeawayAddOnManaged && (etaOrder.revision !== reviewingOrder.revision || etaOrder.status !== reviewingOrder.status)) {
    refreshItems ||= etaOrder.detailRevision !== reviewingOrder.detailRevision;
    reviewingOrder = etaOrder;
  }
  window.PosOrderDetail?.render(reviewingOrder, etaOrder, refreshItems);
}

function completeOrderFromReview(btn) {
  if (!reviewingOrder) return;
  const targetStatus = isOrderDineIn(reviewingOrder) ? "PAID" : "PICKED_UP";
  return updateStatus(reviewingOrder.key, targetStatus, {}, btn).then(saved => { if (saved) closeModal(); });
}
window.completeOrderFromReview = completeOrderFromReview;

function cancelOrderFromReview() {
  if (!reviewingOrder?.key || !confirm(t("confirmCancelOrder"))) return;
  return updateStatus(reviewingOrder.key, "REJECTED", { reason: "取消並不回復客戶" }).then(saved => { if (saved) closeModal(); });
}

function getOrderBaseTime() {
  const now = new Date();
  if (reviewingOrder?.time) {
    const timeStr = String(reviewingOrder.time);
    const dateMatch = timeStr.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    const timeMatch = timeStr.match(/(\d{1,2}):(\d{2})/);
    if (timeMatch) {
      const h = parseInt(timeMatch[1], 10);
      const m = parseInt(timeMatch[2], 10);
      const orderDate = new Date();
      if (dateMatch) {
        orderDate.setFullYear(parseInt(dateMatch[1], 10), parseInt(dateMatch[2], 10) - 1, parseInt(dateMatch[3], 10));
      }
      orderDate.setHours(h, m, 0, 0);
      return orderDate;
    }
  }
  return now;
}

let tenantMenuItemsCache = null;

async function fetchTenantMenuItems() {
  if (tenantMenuItemsCache && tenantMenuItemsCache.length > 0) {
    return tenantMenuItemsCache;
  }
  const tenantId = getTenantIdFromUrl();
  if (!tenantId) return [];
  try {
    const res = await fetch(`${WORKER_BASE}/api/tenant/bootstrap?tenant_id=${tenantId}&_t=${Date.now()}`);
    if (res.ok) {
      const data = await res.json();
      const itemsMap = new Map();

      const catalogList = Array.isArray(data.catalog) ? data.catalog : (Array.isArray(data.categories) ? data.categories : []);
      catalogList.forEach(cat => {
        if (Array.isArray(cat.items)) {
          cat.items.forEach(item => {
            if (item && item.name && !itemsMap.has(item.name)) {
              itemsMap.set(item.name, {
                name: item.name,
                category: cat.name || cat.title || ""
              });
            }
          });
        }
      });

      if (Array.isArray(data.items)) {
        data.items.forEach(item => {
          if (item && item.name && !itemsMap.has(item.name)) {
            itemsMap.set(item.name, {
              name: item.name,
              category: ""
            });
          }
        });
      }

      if (itemsMap.size > 0) {
        tenantMenuItemsCache = Array.from(itemsMap.values());
        return tenantMenuItemsCache;
      }
    }
  } catch (e) {
    console.warn("[SoldOutGrid] fetchTenantMenuItems error:", e);
  }

  return [];
}

function reviewOpenChange() {
  if (!reviewingOrder?.key) return;
  const order = reviewingOrder;
  const base = getOrderBaseTime();
  closeModal();
  reviewingOrder = order;
  currentOrderKey = order.key;
  window.PosOrderDetailDialogs?.openChange(order, base);
  showModalFromTop(document.getElementById("changeModal"));
}

function reviewOpenReject() {
  if (!reviewingOrder?.key) return;
  const order = reviewingOrder;
  closeModal();
  reviewingOrder = order;
  currentOrderKey = order.key;
  window.PosOrderDetailDialogs?.openReject();
  showModalFromTop(document.getElementById("rejectModal"));
}

// Pre-fetch menu items for instant modal responsiveness
fetchTenantMenuItems();

async function confirmAction(type, reason, note) {
  const key = currentOrderKey;
  if (!key) return;
  const status = type === "CHANGE" ? "CHANGED" : "REJECTED";
  if (type === "CHANGE" && !note) {
    alert(t(reason === "口味售完" ? "alertSelectSoldout" : "alertInputTime"));
    return;
  }
  if (!await updateStatus(key, status, { reason, note })) return;

  const nextKey = typeof getRemainingNewOrderKey === "function" ? getRemainingNewOrderKey(key) : null;
  if (nextKey && typeof openReview === "function") {
    closeModal();
    openReview(nextKey);
  } else if (typeof finishReviewFlow === "function") {
    finishReviewFlow();
  } else {
    closeModal();
  }
}

function openBlabContactModal(topic = 'general') {
  const modal = document.getElementById("blabContactModal");
  if (!modal) return;

  const lang = typeof currentLang !== 'undefined' ? currentLang : 'zh-TW';
  const dict = typeof I18N !== 'undefined' ? (I18N[lang] || I18N['zh-TW']) : {};
  const bannerEl = document.getElementById("blab-contact-context-banner");
  const titleEl = document.getElementById("blab-context-banner-title");
  const descEl = document.getElementById("blab-context-banner-desc");
  const iconEl = document.getElementById("blab-context-banner-icon");

  // The support card already explains general help; show a banner only for a specific request.
  if (bannerEl && titleEl && descEl) {
    bannerEl.style.display = topic === 'history' || topic === 'upgrade' ? "flex" : "none";
    if (topic === 'history') {
      bannerEl.style.background = "#f0fdf4";
      bannerEl.style.borderColor = "#86efac";
      if (iconEl) {
        iconEl.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v5h5M3 8a9 9 0 1 1-1 4"/><path d="M12 7v5l4 2"/></svg>`;
      }
      titleEl.textContent = dict.blabContextHistoryTitle;
      descEl.textContent = dict.blabContextHistoryDesc;
    } else if (topic === 'upgrade') {
      bannerEl.style.background = "#faf5ff";
      bannerEl.style.borderColor = "#d8b4fe";
      if (iconEl) {
        iconEl.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9333ea" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m13 2-3 8H3l8 12 3-8h7L13 2z"/></svg>`;
      }
      titleEl.textContent = dict.blabContextUpgradeTitle;
      descEl.textContent = dict.blabContextUpgradeDesc;
    }
  }

  if (modal.style.display !== "flex") modal.blabReturnFocus = document.activeElement;
  modal.onclick = (event) => {
    if (event.target === modal) closeBlabContactModal();
  };
  modal.onkeydown = (event) => {
    if (event.key === "Escape" || event.key === "Esc") {
      event.preventDefault();
      event.stopPropagation();
      closeBlabContactModal();
    } else if (event.key === "Tab") {
      const controls = modal.querySelectorAll('button, a[href]');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  showModalFromTop(modal);
  document.getElementById("blab-support-close")?.focus({ preventScroll: true });
}

function closeBlabContactModal() {
  const modal = document.getElementById("blabContactModal");
  if (!modal) return;
  modal.style.display = "none";
  if (modal.blabReturnFocus?.isConnected) modal.blabReturnFocus.focus({ preventScroll: true });
  modal.blabReturnFocus = null;
}

function openPrinterGuideModal() {
  const modal = document.getElementById("printerGuideModal");
  if (modal) showModalFromTop(modal);
}

function closePrinterGuideModal() {
  const modal = document.getElementById("printerGuideModal");
  if (modal) modal.style.display = "none";
}

function openBundleGuideModal() {
  const modal = document.getElementById("bundleGuideModal");
  if (modal) showModalFromTop(modal);
}
window.openBundleGuideModal = openBundleGuideModal;

function closeBundleGuideModal() {
  const modal = document.getElementById("bundleGuideModal");
  if (modal) modal.style.display = "none";
}
window.closeBundleGuideModal = closeBundleGuideModal;

var __storeActivationPinOnly = false;

function getActivationPinToggleSvg(visible) {
  if (visible) {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"></path><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"></path><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"></path><line x1="2" x2="22" y1="2" y2="22"></line></svg>';
  }
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
}

function toggleActivationPinVisibility() {
  var inpPin = document.getElementById("activation-pin");
  var btnToggle = document.getElementById("activation-pin-toggle");
  if (!inpPin || !btnToggle) return;
  var nextVisible = inpPin.type === "password";
  inpPin.type = nextVisible ? "text" : "password";
  btnToggle.setAttribute("aria-pressed", nextVisible ? "true" : "false");
  var labelKey = nextVisible ? "posPinHideAria" : "posPinShowAria";
  var fallbackLabel = nextVisible ? "隱藏 PIN 碼" : "顯示 PIN 碼";
  btnToggle.setAttribute("aria-label", (typeof t === "function" && t(labelKey)) || fallbackLabel);
  btnToggle.innerHTML = getActivationPinToggleSvg(nextVisible);
}

function syncActivationModalBranding(tenantId) {
  var logoEl = document.getElementById("activation-store-logo");
  var badgeEl = document.getElementById("activation-store-name");
  var tid = tenantId || (typeof getTenantIdFromUrl === "function" ? getTenantIdFromUrl() : "");
  var branding = window.posShellBranding || null;
  if (!branding && tid && typeof localStorage !== "undefined") {
    try {
      var raw = localStorage.getItem("tenant_branding_" + tid) || localStorage.getItem("tenant_theme_" + tid);
      if (raw) branding = JSON.parse(raw);
    } catch (e) {}
  }
  if (logoEl) {
    logoEl.src = (__storeActivationPinOnly && branding && branding.logoUrl) ? branding.logoUrl : "blab_icon.png";
  }
  if (badgeEl) {
    var displayName = (__storeActivationPinOnly && ((branding && (branding.brandName || branding.name)) || window.currentTenantBrandName || tid)) || "";
    if (__storeActivationPinOnly && displayName) {
      badgeEl.innerText = displayName;
      badgeEl.style.display = "inline-flex";
    } else {
      badgeEl.style.display = "none";
      badgeEl.innerText = "";
    }
  }
}

function applyActivationModalTexts() {
  var actModT = document.getElementById("i18n-modal-activation-title");
  var actModS = document.getElementById("i18n-modal-activation-sub");
  var actInpP = document.getElementById("activation-pin");
  var btnActTxt = document.getElementById("i18n-btn-submit-activation-text");
  var btnToggle = document.getElementById("activation-pin-toggle");
  var isPinOnly = Boolean(__storeActivationPinOnly);

  if (actModT) {
    actModT.innerText = (typeof t === "function" && t(isPinOnly ? "posWebLoginTitle" : "modalActivationTitle"))
      || (isPinOnly ? "登入門市 POS" : "門市終端啟用");
  }
  if (actModS) {
    actModS.innerText = (typeof t === "function" && t(isPinOnly ? "posWebLoginSub" : "modalActivationSub"))
      || (isPinOnly ? "請輸入門市管理 PIN 碼以解鎖並管理訂單" : "請輸入門市代碼與管理 PIN 碼以綁定此終端設備");
  }
  if (actInpP) {
    actInpP.placeholder = (typeof t === "function" && t(isPinOnly ? "activationPinOnlyPlaceholder" : "activationPinPlaceholder"))
      || (isPinOnly ? "請輸入管理 PIN 碼" : "預設 88888888");
  }
  if (btnActTxt) {
    btnActTxt.innerText = (typeof t === "function" && t(isPinOnly ? "btnSubmitPosLogin" : "btnSubmitActivation"))
      || (isPinOnly ? "登入 POS" : "啟用終端並開始接單");
  }
  if (btnToggle && actInpP) {
    var visible = actInpP.type === "text";
    btnToggle.setAttribute("aria-label", (typeof t === "function" && t(visible ? "posPinHideAria" : "posPinShowAria")) || (visible ? "隱藏 PIN 碼" : "顯示 PIN 碼"));
  }
}

function setPosBackgroundInert(active) {
  var selectors = [".app-sidebar", ".main-layout"];
  for (var i = 0; i < selectors.length; i += 1) {
    var el = document.querySelector(selectors[i]);
    if (el) {
      el.inert = Boolean(active);
    }
  }
}

function syncStoreActivationModalMode(modal, tenantId, pinOnly) {
  __storeActivationPinOnly = Boolean(pinOnly);
  modal.classList.toggle("pin-only-mode", __storeActivationPinOnly);
  var tenantGroup = document.getElementById("activation-tenant-group");
  var inpTenant = document.getElementById("activation-tenant-id");
  var inpPin = document.getElementById("activation-pin");
  var resolvedTenant = tenantId || (typeof getTenantIdFromUrl === "function" ? getTenantIdFromUrl() : "");

  if (tenantGroup) {
    tenantGroup.style.display = __storeActivationPinOnly ? "none" : "";
  }
  if (inpTenant) {
    inpTenant.required = !__storeActivationPinOnly;
    if (__storeActivationPinOnly && resolvedTenant) {
      inpTenant.value = resolvedTenant;
    }
  }
  if (inpPin) {
    inpPin.required = true;
  }
  syncActivationModalBranding(resolvedTenant);
  applyActivationModalTexts();
}

function showStoreActivationModal(force, options) {
  var opts = options && typeof options === "object" ? options : {};
  var pinOnly = Boolean(opts.pinOnly);
  // Hotfix: Never display login/store activation modal when running in a standard web browser unless explicitly triggered
  if (!force && !pinOnly && typeof isNativeAppPlatform === "function" && !isNativeAppPlatform()) {
    return;
  }
  const modal = document.getElementById("storeActivationModal");
  if (!modal) return;
  if (force || pinOnly) {
    modal.classList.add("force-show");
  }
  syncStoreActivationModalMode(modal, opts.tenantId, pinOnly);
  // If already displayed, do not re-initialize or steal focus from active inputs
  if (modal.style.display === "flex") return;
  showModalFromTop(modal);
  setPosBackgroundInert(true);

  const inpTenant = document.getElementById("activation-tenant-id");
  const inpPin = document.getElementById("activation-pin");
  const btnToggle = document.getElementById("activation-pin-toggle");
  const errDiv = document.getElementById("activation-error-msg");

  if (inpPin) {
    inpPin.type = "password";
    inpPin.value = "";
  }
  if (btnToggle) {
    btnToggle.setAttribute("aria-pressed", "false");
    btnToggle.innerHTML = getActivationPinToggleSvg(false);
  }

  if (pinOnly) {
    if (inpPin) inpPin.focus();
  } else if (inpTenant) {
    let saved = "";
    try { saved = localStorage.getItem("pos_device_tenant_id") || ""; } catch (e) {}
    if (saved) {
      inpTenant.value = saved;
      if (inpPin) inpPin.focus();
    } else {
      inpTenant.focus();
    }
  }
  if (errDiv) {
    errDiv.style.display = "none";
    errDiv.innerText = "";
  }
}

function closeStoreActivationModal() {
  const modal = document.getElementById("storeActivationModal");
  if (modal) {
    modal.style.display = "none";
    modal.classList.remove("force-show", "pin-only-mode");
  }
  __storeActivationPinOnly = false;
  setPosBackgroundInert(false);
}

async function submitStoreActivation(e) {
  if (e && e.preventDefault) e.preventDefault();

  const inpTenant = document.getElementById("activation-tenant-id");
  const inpPin = document.getElementById("activation-pin");
  const btnSubmit = document.getElementById("btn-submit-activation");
  const btnText = document.getElementById("i18n-btn-submit-activation-text");
  const errDiv = document.getElementById("activation-error-msg");

  const isPinOnly = Boolean(__storeActivationPinOnly);
  const tenantId = (isPinOnly
    ? ((typeof getTenantIdFromUrl === "function" && getTenantIdFromUrl()) || (inpTenant ? inpTenant.value : "")).trim()
    : (inpTenant ? inpTenant.value : "").trim().toLowerCase()
  );
  const pin = inpPin ? inpPin.value.trim() : "";

  if (isPinOnly && !pin) {
    if (errDiv) {
      errDiv.innerText = (typeof t === "function" && t("posLoginPinRequired")) || "請輸入管理 PIN 碼。";
      errDiv.style.display = "block";
    }
    if (inpPin) inpPin.focus();
    return;
  }

  if (!tenantId || !pin) {
    if (errDiv) {
      errDiv.innerText = (typeof t === "function" && t("activationErrorRequired")) || "請完整填寫門市代碼與管理 PIN 碼。";
      errDiv.style.display = "block";
    }
    return;
  }

  // Loading state
  if (btnSubmit) btnSubmit.disabled = true;
  if (btnText) btnText.innerText = (typeof t === "function" && t("btnVerifying")) || "正在驗證中...";
  if (errDiv) {
    errDiv.style.display = "none";
    errDiv.innerText = "";
  }

  try {
    const workerUrl = typeof WORKER_BASE !== "undefined" ? WORKER_BASE : "https://benmi-worker-official.thuanmnc.workers.dev";
    if (isPinOnly) {
      const res = await fetch(`${workerUrl}/api/pos/session?tenant_id=${encodeURIComponent(tenantId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin, tenant_id: tenantId })
      });
      const data = await res.json().catch(() => ({ ok: false }));

      if (res.ok && data && data.ok && data.token) {
        if (typeof setPosSessionToken === "function") {
          setPosSessionToken(data.token, tenantId);
        }
        if (inpPin) inpPin.value = "";
        closeStoreActivationModal();
        if (typeof unlockPosAfterLogin === "function") {
          unlockPosAfterLogin(tenantId);
        }
      } else if (errDiv) {
        if (res.status === 429 || (data && data.error === "POS_LOGIN_RATE_LIMIT")) {
          errDiv.innerText = (typeof t === "function" && t("posLoginRateLimited")) || "嘗試次數過多，請稍後再試。";
        } else if (res.status === 401 || (data && data.error === "INVALID_PIN")) {
          errDiv.innerText = (typeof t === "function" && t("activationErrorWrongPin")) || "管理 PIN 碼錯誤，請重新確認。";
        } else if (data && data.error === "INVALID_TENANT") {
          errDiv.innerText = (typeof t === "function" && t("activationErrorTenantNotFound")) || "門市代碼不存在或已停用，請重新確認。";
        } else {
          errDiv.innerText = (data && data.message) || (typeof t === "function" && t("activationErrorWrongPin")) || "管理 PIN 碼錯誤，請重新確認。";
        }
        errDiv.style.display = "block";
        if (inpPin) inpPin.focus();
      }
      return;
    }

    const res = await fetch(`${workerUrl}/api/auth?pw=${encodeURIComponent(pin)}&tenant_id=${encodeURIComponent(tenantId)}`);
    const data = await res.json().catch(() => ({ ok: false }));

    if (res.ok && data && data.ok) {
      let tenantRequiresSession = false;
      if (typeof localStorage !== "undefined") {
        if (typeof safePosStorageSet === "function") {
          safePosStorageSet("pos_device_tenant_id", tenantId, tenantId, true);
        } else {
          try { localStorage.setItem("pos_device_tenant_id", tenantId); } catch (err) {}
        }
        try {
          const bootRes = await fetch(`${workerUrl}/api/tenant/bootstrap?tenant_id=${tenantId}&_t=${Date.now()}`);
          if (bootRes.ok) {
            const bootData = await bootRes.json();
            if (bootData.tenant) {
              const serialized = JSON.stringify(bootData.tenant);
              if (typeof safePosStorageSet === "function") {
                safePosStorageSet("tenant_branding_" + tenantId, serialized, tenantId, false);
                safePosStorageSet("tenant_theme_" + tenantId, serialized, tenantId, false);
              } else {
                try {
                  localStorage.setItem("tenant_branding_" + tenantId, serialized);
                  localStorage.setItem("tenant_theme_" + tenantId, serialized);
                } catch (err) {}
              }
              if (Array.isArray(bootData.tenant.features) && bootData.tenant.features.indexOf("pos_web_login") !== -1) {
                tenantRequiresSession = true;
              }
            }
          }
        } catch (err) {}
      }

      if (tenantRequiresSession && typeof setPosSessionToken === "function") {
        try {
          const sessRes = await fetch(`${workerUrl}/api/pos/session?tenant_id=${encodeURIComponent(tenantId)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pin, tenant_id: tenantId })
          });
          const sessData = await sessRes.json().catch(() => ({ ok: false }));
          if (sessRes.ok && sessData && sessData.ok && sessData.token) {
            setPosSessionToken(sessData.token, tenantId);
          }
        } catch (err) {}
      }

      closeStoreActivationModal();

      // Reload with query param to ensure clean bootstrap
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.set("tenant", tenantId);
      window.location.href = currentUrl.toString();
    } else {
      if (errDiv) {
        if (data && data.error === "invalid_tenant") {
          errDiv.innerText = (typeof t === "function" && t("activationErrorTenantNotFound")) || "門市代碼不存在或已停用，請重新確認。";
        } else if (data && data.error === "invalid_password") {
          errDiv.innerText = (typeof t === "function" && t("activationErrorWrongPin")) || "管理 PIN 碼錯誤，請重新確認。";
        } else {
          errDiv.innerText = (data && data.message) || (typeof t === "function" && t("activationErrorInvalid")) || "門市代碼或管理 PIN 碼錯誤，請重新確認。";
        }
        errDiv.style.display = "block";
      }
    }
  } catch (err) {
    if (errDiv) {
      errDiv.innerText = (typeof t === "function" && t("activationErrorNetwork")) || "連線驗證失敗，請檢查網路連線後重試。";
      errDiv.style.display = "block";
    }
  } finally {
    if (btnSubmit) btnSubmit.disabled = false;
    applyActivationModalTexts();
  }
}

window.toggleActivationPinVisibility = toggleActivationPinVisibility;
window.syncActivationModalBranding = syncActivationModalBranding;
window.applyActivationModalTexts = applyActivationModalTexts;
window.showStoreActivationModal = showStoreActivationModal;
window.closeStoreActivationModal = closeStoreActivationModal;
window.submitStoreActivation = submitStoreActivation;

// ==========================================
// Quick Sticker / Emergency Note Sticker Modal
// ==========================================
var quickStickerOrderKey = null;

function openQuickStickerModal(orderKey) {
  quickStickerOrderKey = orderKey || (typeof reviewingOrder !== "undefined" && reviewingOrder ? reviewingOrder.key : null);
  window.PosOrderDetailDialogs?.openSticker();
  showModalFromTop(document.getElementById("quickStickerModal"));
  document.getElementById("quick-sticker-custom-input")?.focus();
}

function closeQuickStickerModal() {
  const modal = document.getElementById("quickStickerModal");
  if (modal) modal.style.display = "none";
  quickStickerOrderKey = null;
}

function getQuickStickerGroups() {
  const currentLanguage = (typeof currentLang !== "undefined" && currentLang) || (typeof window !== "undefined" && window.currentLang) || "zh-TW";
  const isVi = currentLanguage === "vi";

  const groups = [];

  // If menu data has modifier categories
  if (typeof currentMenuData !== "undefined" && Array.isArray(currentMenuData) && currentMenuData.length > 0) {
    const modCats = currentMenuData.filter(c => c && (c.type === 'modifier' || (c.name && (c.name.includes('辣') || c.name.includes('客製') || c.name.includes('加料') || c.name.includes('甜度') || c.name.includes('冰量') || c.name.toLowerCase().includes('topping') || c.name.toLowerCase().includes('cay') || c.name.toLowerCase().includes('đường')))));
    modCats.forEach(cat => {
      if (Array.isArray(cat.items) && cat.items.length > 0) {
        groups.push({
          title: cat.name || (isVi ? "Tùy chọn món" : "客製選項"),
          options: cat.items.map(it => typeof it === 'string' ? it : (it.name || '')).filter(Boolean)
        });
      }
    });
  }

  // Fallback / Standard F&B Fast-Tap groups if empty or supplementary
  if (groups.length === 0) {
    if (isVi) {
      groups.push({
        title: (typeof t === "function" && t("quickStickerGroupSpice")) || "Gia vị cay",
        options: ["Không cay", "Cay nhẹ", "Cay vừa", "Cay nhiều", "Ớt hiểm tươi"]
      });
      groups.push({
        title: (typeof t === "function" && t("quickStickerGroupVeggie")) || "Rau gia vị",
        options: ["Không ngò / rau mùi", "Không hành tây", "Không đồ chua", "Không hành lá", "Thêm ngò", "Thêm hành"]
      });
      groups.push({
        title: (typeof t === "function" && t("quickStickerGroupIceSugar")) || "Đá & Đường",
        options: ["Không đá", "Ít đá", "Đá vừa", "Uống nóng", "Không đường", "Ít đường", "50% đường"]
      });
      groups.push({
        title: (typeof t === "function" && t("quickStickerGroupKitchen")) || "Ghi chú bếp",
        options: ["Để riêng từng món", "Kèm muỗng nĩa", "Nước sốt để riêng", "Làm gấp đơn này", "In lại tem"]
      });
    } else {
      groups.push({
        title: (typeof t === "function" && t("quickStickerGroupSpice")) || "辣度選項",
        options: ["不辣", "微辣", "小辣", "中辣", "大辣", "生辣椒"]
      });
      groups.push({
        title: (typeof t === "function" && t("quickStickerGroupVeggie")) || "蔥花與香菜",
        options: ["不要香菜", "不要洋蔥", "不要酸菜", "不要蔥花", "加量香菜", "加量洋蔥"]
      });
      groups.push({
        title: (typeof t === "function" && t("quickStickerGroupIceSugar")) || "甜度與冰量",
        options: ["去冰", "微冰", "少冰", "熱飲", "無糖", "微糖", "半糖"]
      });
      groups.push({
        title: (typeof t === "function" && t("quickStickerGroupKitchen")) || "出餐與分裝",
        options: ["外帶分裝", "餐具另外放", "醬汁另外裝", "先做此單", "補印單品"]
      });
    }
  }

  return groups;
}

async function printQuickModifierOption(text) {
  if (!text) return;
  const order = (typeof latestOrders !== "undefined" ? latestOrders.find(o => o && o.key === quickStickerOrderKey) : null) || (typeof reviewingOrder !== "undefined" ? reviewingOrder : null);
  if (typeof PrinterService !== "undefined" && typeof PrinterService.printQuickModifierSticker === "function") {
    await PrinterService.printQuickModifierSticker(text, order);
  }
}

window.openQuickStickerModal = openQuickStickerModal;
window.closeQuickStickerModal = closeQuickStickerModal;
window.printQuickModifierOption = printQuickModifierOption;
