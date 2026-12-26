import { showModalFromTop } from './order-detail-controller';

interface GlobalModalsHost extends Window {
  WORKER_BASE?: string;
  currentLang?: string;
  currentTenantBrandName?: string;
  I18N?: Record<string, Record<string, string>>;
  posShellBranding?: { logoUrl?: string; brandName?: string; name?: string } | null;
  t?: (key: string, params?: Record<string, string | number>) => string;
  getTenantIdFromUrl?: () => string;
  isNativeAppPlatform?: () => boolean;
  setPosSessionToken?: (token: string, tenantId: string) => void;
  setPosAuthMode?: (mode: 'store_pin' | 'power_user' | null, tenantId: string) => void;
  unlockPosAfterLogin?: (tenantId: string) => void;
  safePosStorageSet?: (key: string, value: string, tenantId: string, persistSession: boolean) => void;
}

type BlabModalElement = HTMLElement & { blabReturnFocus?: Element | null };

function getHost(): GlobalModalsHost {
  return window as unknown as GlobalModalsHost;
}

function tr(key: string): string | undefined {
  const fn = getHost().t;
  return typeof fn === 'function' ? fn(key) : undefined;
}

export function openBlabContactModal(topic: 'general' | 'history' | 'upgrade' = 'general'): void {
  const modal = document.getElementById('blabContactModal') as BlabModalElement | null;
  if (!modal) return;

  const host = getHost();
  const lang = host.currentLang || 'zh-TW';
  const dict = host.I18N ? host.I18N[lang] || host.I18N['zh-TW'] || {} : {};
  const bannerEl = document.getElementById('blab-contact-context-banner');
  const titleEl = document.getElementById('blab-context-banner-title');
  const descEl = document.getElementById('blab-context-banner-desc');
  const iconEl = document.getElementById('blab-context-banner-icon');

  // The support card already explains general help; show a banner only for a specific request.
  if (bannerEl && titleEl && descEl) {
    bannerEl.style.display = topic === 'history' || topic === 'upgrade' ? 'flex' : 'none';
    if (topic === 'history') {
      bannerEl.style.background = '#f0fdf4';
      bannerEl.style.borderColor = '#86efac';
      if (iconEl) {
        iconEl.innerHTML =
          '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v5h5M3 8a9 9 0 1 1-1 4"/><path d="M12 7v5l4 2"/></svg>';
      }
      titleEl.textContent = dict.blabContextHistoryTitle || '';
      descEl.textContent = dict.blabContextHistoryDesc || '';
    } else if (topic === 'upgrade') {
      bannerEl.style.background = '#faf5ff';
      bannerEl.style.borderColor = '#d8b4fe';
      if (iconEl) {
        iconEl.innerHTML =
          '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9333ea" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m13 2-3 8H3l8 12 3-8h7L13 2z"/></svg>';
      }
      titleEl.textContent = dict.blabContextUpgradeTitle || '';
      descEl.textContent = dict.blabContextUpgradeDesc || '';
    }
  }

  if (modal.style.display !== 'flex') modal.blabReturnFocus = document.activeElement;
  modal.onclick = (event: MouseEvent) => {
    if (event.target === modal) closeBlabContactModal();
  };
  modal.onkeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Esc') {
      event.preventDefault();
      event.stopPropagation();
      closeBlabContactModal();
    } else if (event.key === 'Tab') {
      const controls = modal.querySelectorAll<HTMLElement>('button, a[href]');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  showModalFromTop(modal);
  (document.getElementById('blab-support-close') as HTMLElement | null)?.focus({
    preventScroll: true,
  });
}

export function closeBlabContactModal(): void {
  const modal = document.getElementById('blabContactModal') as BlabModalElement | null;
  if (!modal) return;
  modal.style.display = 'none';
  if (modal.blabReturnFocus && (modal.blabReturnFocus as HTMLElement).isConnected) {
    (modal.blabReturnFocus as HTMLElement).focus?.({ preventScroll: true });
  }
  modal.blabReturnFocus = null;
}

export function openPrinterGuideModal(): void {
  const modal = document.getElementById('printerGuideModal');
  if (modal) showModalFromTop(modal);
}

export function closePrinterGuideModal(): void {
  const modal = document.getElementById('printerGuideModal');
  if (modal) modal.style.display = 'none';
}

export function openBundleGuideModal(): void {
  const modal = document.getElementById('bundleGuideModal');
  if (modal) showModalFromTop(modal);
}

export function closeBundleGuideModal(): void {
  const modal = document.getElementById('bundleGuideModal');
  if (modal) modal.style.display = 'none';
}

let storeActivationPinOnly = false;

export function getStoreActivationPinOnly(): boolean {
  return storeActivationPinOnly;
}

export function setStoreActivationPinOnly(value: boolean): void {
  storeActivationPinOnly = Boolean(value);
}

export function getActivationPinToggleSvg(visible: boolean): string {
  if (visible) {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"></path><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"></path><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"></path><line x1="2" x2="22" y1="2" y2="22"></line></svg>';
  }
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
}

export function toggleActivationPinVisibility(): void {
  const inpPin = document.getElementById('activation-pin') as HTMLInputElement | null;
  const btnToggle = document.getElementById('activation-pin-toggle');
  if (!inpPin || !btnToggle) return;
  const nextVisible = inpPin.type === 'password';
  inpPin.type = nextVisible ? 'text' : 'password';
  btnToggle.setAttribute('aria-pressed', nextVisible ? 'true' : 'false');
  const labelKey = nextVisible ? 'posPinHideAria' : 'posPinShowAria';
  const fallbackLabel = nextVisible ? '隱藏 PIN 碼' : '顯示 PIN 碼';
  btnToggle.setAttribute('aria-label', tr(labelKey) || fallbackLabel);
  btnToggle.innerHTML = getActivationPinToggleSvg(nextVisible);
}

export function syncActivationModalBranding(tenantId?: string): void {
  const host = getHost();
  const logoEl = document.getElementById('activation-store-logo') as HTMLImageElement | null;
  const badgeEl = document.getElementById('activation-store-name');
  const tid = tenantId || (typeof host.getTenantIdFromUrl === 'function' ? host.getTenantIdFromUrl() : '');
  let branding = host.posShellBranding || null;
  if (!branding && tid && typeof localStorage !== 'undefined') {
    try {
      const raw =
        localStorage.getItem(`tenant_branding_${tid}`) || localStorage.getItem(`tenant_theme_${tid}`);
      if (raw) branding = JSON.parse(raw) as { logoUrl?: string; brandName?: string; name?: string };
    } catch {
      // Ignore storage errors.
    }
  }
  if (logoEl) {
    logoEl.src = storeActivationPinOnly && branding?.logoUrl ? branding.logoUrl : 'blab_icon.png';
  }
  if (badgeEl) {
    const displayName =
      (storeActivationPinOnly &&
        ((branding && (branding.brandName || branding.name)) ||
          host.currentTenantBrandName ||
          tid)) ||
      '';
    if (storeActivationPinOnly && displayName) {
      badgeEl.innerText = displayName;
      badgeEl.style.display = 'inline-flex';
    } else {
      badgeEl.style.display = 'none';
      badgeEl.innerText = '';
    }
  }
}

export function applyActivationModalTexts(): void {
  const actModT = document.getElementById('i18n-modal-activation-title');
  const actModS = document.getElementById('i18n-modal-activation-sub');
  const actInpP = document.getElementById('activation-pin') as HTMLInputElement | null;
  const btnActTxt = document.getElementById('i18n-btn-submit-activation-text');
  const btnToggle = document.getElementById('activation-pin-toggle');
  const isPinOnly = Boolean(storeActivationPinOnly);

  if (actModT) {
    actModT.innerText =
      tr(isPinOnly ? 'posWebLoginTitle' : 'modalActivationTitle') ||
      (isPinOnly ? '登入門市 POS' : '門市終端啟用');
  }
  if (actModS) {
    actModS.innerText =
      tr(isPinOnly ? 'posWebLoginSub' : 'modalActivationSub') ||
      (isPinOnly ? '請輸入門市管理 PIN 碼以解鎖並管理訂單' : '請輸入門市代碼與管理 PIN 碼以綁定此終端設備');
  }
  if (actInpP) {
    actInpP.placeholder =
      tr(isPinOnly ? 'activationPinOnlyPlaceholder' : 'activationPinPlaceholder') ||
      (isPinOnly ? '請輸入管理 PIN 碼' : '預設 12345678');
  }
  if (btnActTxt) {
    btnActTxt.innerText =
      tr(isPinOnly ? 'btnSubmitPosLogin' : 'btnSubmitActivation') ||
      (isPinOnly ? '登入 POS' : '啟用終端並開始接單');
  }
  if (btnToggle && actInpP) {
    const visible = actInpP.type === 'text';
    btnToggle.setAttribute(
      'aria-label',
      tr(visible ? 'posPinHideAria' : 'posPinShowAria') || (visible ? '隱藏 PIN 碼' : '顯示 PIN 碼')
    );
  }
}

export function setPosBackgroundInert(active: boolean): void {
  const selectors = ['.app-sidebar', '.main-layout'];
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el) {
      el.inert = Boolean(active);
    }
  }
}

export function syncStoreActivationModalMode(
  modal: HTMLElement,
  tenantId?: string,
  pinOnly?: boolean
): void {
  const host = getHost();
  storeActivationPinOnly = Boolean(pinOnly);
  modal.classList.toggle('pin-only-mode', storeActivationPinOnly);
  const tenantGroup = document.getElementById('activation-tenant-group');
  const inpTenant = document.getElementById('activation-tenant-id') as HTMLInputElement | null;
  const inpPin = document.getElementById('activation-pin') as HTMLInputElement | null;
  const resolvedTenant =
    tenantId || (typeof host.getTenantIdFromUrl === 'function' ? host.getTenantIdFromUrl() : '');

  if (tenantGroup) {
    tenantGroup.style.display = storeActivationPinOnly ? 'none' : '';
  }
  if (inpTenant) {
    inpTenant.required = !storeActivationPinOnly;
    if (storeActivationPinOnly && resolvedTenant) {
      inpTenant.value = resolvedTenant;
    }
  }
  if (inpPin) {
    inpPin.required = true;
  }
  syncActivationModalBranding(resolvedTenant);
  applyActivationModalTexts();
}

export function showStoreActivationModal(
  force?: boolean,
  options?: { pinOnly?: boolean; tenantId?: string }
): void {
  const host = getHost();
  const opts = options && typeof options === 'object' ? options : {};
  const pinOnly = Boolean(opts.pinOnly);
  // Hotfix: Never display login/store activation modal when running in a standard web browser unless explicitly triggered
  if (!force && !pinOnly && typeof host.isNativeAppPlatform === 'function' && !host.isNativeAppPlatform()) {
    return;
  }
  const modal = document.getElementById('storeActivationModal');
  if (!modal) return;
  if (force || pinOnly) {
    modal.classList.add('force-show');
  }
  syncStoreActivationModalMode(modal, opts.tenantId, pinOnly);
  // If already displayed, do not re-initialize or steal focus from active inputs
  if (modal.style.display === 'flex') return;
  showModalFromTop(modal);
  setPosBackgroundInert(true);

  const inpTenant = document.getElementById('activation-tenant-id') as HTMLInputElement | null;
  const inpPin = document.getElementById('activation-pin') as HTMLInputElement | null;
  const btnToggle = document.getElementById('activation-pin-toggle');
  const errDiv = document.getElementById('activation-error-msg');

  if (inpPin) {
    inpPin.type = 'password';
    inpPin.value = '';
  }
  if (btnToggle) {
    btnToggle.setAttribute('aria-pressed', 'false');
    btnToggle.innerHTML = getActivationPinToggleSvg(false);
  }

  if (pinOnly) {
    inpPin?.focus();
  } else if (inpTenant) {
    let saved = '';
    try {
      saved = localStorage.getItem('pos_device_tenant_id') || '';
    } catch {
      // Ignore storage errors.
    }
    if (saved) {
      inpTenant.value = saved;
      inpPin?.focus();
    } else {
      inpTenant.focus();
    }
  }
  if (errDiv) {
    errDiv.style.display = 'none';
    errDiv.innerText = '';
  }
}

export function closeStoreActivationModal(): void {
  const modal = document.getElementById('storeActivationModal');
  if (modal) {
    modal.style.display = 'none';
    modal.classList.remove('force-show', 'pin-only-mode');
  }
  storeActivationPinOnly = false;
  setPosBackgroundInert(false);
}

export async function submitStoreActivation(e?: Event): Promise<void> {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();

  const host = getHost();
  const inpTenant = document.getElementById('activation-tenant-id') as HTMLInputElement | null;
  const inpPin = document.getElementById('activation-pin') as HTMLInputElement | null;
  const btnSubmit = document.getElementById('btn-submit-activation') as HTMLButtonElement | null;
  const btnText = document.getElementById('i18n-btn-submit-activation-text');
  const errDiv = document.getElementById('activation-error-msg');

  const isPinOnly = Boolean(storeActivationPinOnly);
  const tenantId = isPinOnly
    ? ((typeof host.getTenantIdFromUrl === 'function' && host.getTenantIdFromUrl()) ||
        (inpTenant ? inpTenant.value : '')
      ).trim()
    : (inpTenant ? inpTenant.value : '').trim().toLowerCase();
  const pin = inpPin ? inpPin.value.trim() : '';

  if (isPinOnly && !pin) {
    if (errDiv) {
      errDiv.innerText = tr('posLoginPinRequired') || '請輸入管理 PIN 碼。';
      errDiv.style.display = 'block';
    }
    inpPin?.focus();
    return;
  }

  if (!tenantId || !pin) {
    if (errDiv) {
      errDiv.innerText = tr('activationErrorRequired') || '請完整填寫門市代碼與管理 PIN 碼。';
      errDiv.style.display = 'block';
    }
    return;
  }

  if (btnSubmit) btnSubmit.disabled = true;
  if (btnText) btnText.innerText = tr('btnVerifying') || '正在驗證中...';
  if (errDiv) {
    errDiv.style.display = 'none';
    errDiv.innerText = '';
  }

  try {
    const workerUrl = host.WORKER_BASE || 'https://benmi-worker-official.thuanmnc.workers.dev';
    if (isPinOnly) {
      const res = await fetch(`${workerUrl}/api/pos/session?tenant_id=${encodeURIComponent(tenantId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, tenant_id: tenantId }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        token?: string;
        auth_mode?: string;
        error?: string;
        message?: string;
      };

      if (res.ok && data && data.ok && data.token) {
        host.setPosSessionToken?.(data.token, tenantId);
        host.setPosAuthMode?.(data.auth_mode === 'power_user' ? 'power_user' : 'store_pin', tenantId);
        if (inpPin) inpPin.value = '';
        closeStoreActivationModal();
        host.unlockPosAfterLogin?.(tenantId);
      } else if (errDiv) {
        if (res.status === 429 || data?.error === 'POS_LOGIN_RATE_LIMIT') {
          errDiv.innerText = tr('posLoginRateLimited') || '嘗試次數過多，請稍後再試。';
        } else if (res.status === 401 || data?.error === 'INVALID_PIN') {
          errDiv.innerText = tr('activationErrorWrongPin') || '管理 PIN 碼錯誤，請重新確認。';
        } else if (data?.error === 'INVALID_TENANT') {
          errDiv.innerText = tr('activationErrorTenantNotFound') || '門市代碼不存在或已停用，請重新確認。';
        } else {
          errDiv.innerText =
            data?.message || tr('activationErrorWrongPin') || '管理 PIN 碼錯誤，請重新確認。';
        }
        errDiv.style.display = 'block';
        inpPin?.focus();
      }
      return;
    }

    const res = await fetch(`${workerUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pin, tenant_id: tenantId }),
    });
    const data = (await res.json().catch(() => ({ ok: false }))) as {
      ok?: boolean;
      auth_mode?: string;
      error?: string;
      message?: string;
    };

    if (res.ok && data && data.ok) {
      host.setPosAuthMode?.(data.auth_mode === 'power_user' ? 'power_user' : 'store_pin', tenantId);
      let tenantRequiresSession = false;
      if (typeof localStorage !== 'undefined') {
        if (typeof host.safePosStorageSet === 'function') {
          host.safePosStorageSet('pos_device_tenant_id', tenantId, tenantId, true);
        } else {
          try {
            localStorage.setItem('pos_device_tenant_id', tenantId);
          } catch {
            // Ignore storage errors.
          }
        }
        try {
          const bootRes = await fetch(
            `${workerUrl}/api/tenant/bootstrap?tenant_id=${tenantId}&_t=${Date.now()}`
          );
          if (bootRes.ok) {
            const bootData = (await bootRes.json()) as {
              tenant?: { features?: string[] };
            };
            if (bootData.tenant) {
              const serialized = JSON.stringify(bootData.tenant);
              if (typeof host.safePosStorageSet === 'function') {
                host.safePosStorageSet(`tenant_branding_${tenantId}`, serialized, tenantId, false);
                host.safePosStorageSet(`tenant_theme_${tenantId}`, serialized, tenantId, false);
              } else {
                try {
                  localStorage.setItem(`tenant_branding_${tenantId}`, serialized);
                  localStorage.setItem(`tenant_theme_${tenantId}`, serialized);
                } catch {
                  // Ignore storage errors.
                }
              }
              if (
                Array.isArray(bootData.tenant.features) &&
                bootData.tenant.features.indexOf('pos_web_login') !== -1
              ) {
                tenantRequiresSession = true;
              }
            }
          }
        } catch {
          // Ignore bootstrap errors.
        }
      }

      if (tenantRequiresSession && typeof host.setPosSessionToken === 'function') {
        try {
          const sessRes = await fetch(
            `${workerUrl}/api/pos/session?tenant_id=${encodeURIComponent(tenantId)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ pin, tenant_id: tenantId }),
            }
          );
          const sessData = (await sessRes.json().catch(() => ({ ok: false }))) as {
            ok?: boolean;
            token?: string;
            auth_mode?: string;
          };
          if (sessRes.ok && sessData && sessData.ok && sessData.token) {
            host.setPosSessionToken(sessData.token, tenantId);
            host.setPosAuthMode?.(sessData.auth_mode === 'power_user' ? 'power_user' : 'store_pin', tenantId);
          }
        } catch {
          // Ignore session errors.
        }
      }

      closeStoreActivationModal();

      // Reload with query param to ensure clean bootstrap
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.set('tenant', tenantId);
      window.location.href = currentUrl.toString();
    } else if (errDiv) {
      if (data?.error === 'invalid_tenant') {
        errDiv.innerText = tr('activationErrorTenantNotFound') || '門市代碼不存在或已停用，請重新確認。';
      } else if (data?.error === 'invalid_password') {
        errDiv.innerText = tr('activationErrorWrongPin') || '管理 PIN 碼錯誤，請重新確認。';
      } else {
        errDiv.innerText =
          data?.message || tr('activationErrorInvalid') || '門市代碼或管理 PIN 碼錯誤，請重新確認。';
      }
      errDiv.style.display = 'block';
    }
  } catch {
    if (errDiv) {
      errDiv.innerText = tr('activationErrorNetwork') || '連線驗證失敗，請檢查網路連線後重試。';
      errDiv.style.display = 'block';
    }
  } finally {
    if (btnSubmit) btnSubmit.disabled = false;
    applyActivationModalTexts();
  }
}
