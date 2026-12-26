import {
  byId,
  getHost,
  getTenantId,
  getWorkerBase,
  inputById,
  settingsApiFetch,
  settingsState,
  tr
} from './shared';

export function renderStorePinChangeState(): void {
  const form = byId<HTMLFormElement>('store-pin-form');
  if (!form) return;
  const workerBase = getWorkerBase();
  const paymentFlow = Boolean(
    settingsState.storePinChangeOrigin &&
      settingsState.storePinChangeOrigin.scope === `${workerBase}|${getTenantId()}`
  );
  const context = byId('store-pin-payment-context');
  if (context) context.hidden = !paymentFlow;
  const back = byId('store-pin-back-to-payments');
  if (back) back.hidden = !paymentFlow;

  form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button').forEach(el => {
    el.disabled = settingsState.storePinChangePending;
  });
  form.setAttribute('aria-busy', String(settingsState.storePinChangePending));
  form.querySelectorAll<HTMLButtonElement>('[data-store-pin-toggle]').forEach(button => {
    const targetId = button.dataset.storePinToggle || '';
    const input = inputById(targetId);
    const visible = Boolean(input && input.type === 'text');
    const label = tr(visible ? 'pinHide' : 'pinShow');
    button.textContent = label;
    button.setAttribute('aria-pressed', String(visible));
    button.setAttribute('aria-label', `${label} ${tr(input?.dataset?.pinLabel || '')}`);
  });

  const submit = byId('store-pin-submit');
  if (submit) submit.textContent = tr(settingsState.storePinChangePending ? 'pinSaving' : 'pinChange');
  const feedback = byId('store-pin-feedback');
  if (feedback) {
    feedback.textContent = form.dataset.feedbackKey ? tr(form.dataset.feedbackKey) : '';
    feedback.classList.toggle('is-error', form.dataset.feedbackKind === 'error');
    feedback.classList.toggle('is-success', form.dataset.feedbackKind === 'success');
  }
}

export function setStorePinFeedback(
  key: string,
  fieldId: string | null = null,
  kind: 'error' | 'success' = 'error'
): void {
  const form = byId<HTMLFormElement>('store-pin-form');
  if (!form) return;
  form.querySelectorAll('input').forEach(input => input.removeAttribute('aria-invalid'));
  form.dataset.feedbackKey = key;
  form.dataset.feedbackKind = kind;
  renderStorePinChangeState();
  if (fieldId) {
    const input = inputById(fieldId);
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  }
}

export function resetStorePinChangeForm(preserveOrigin = false): void {
  const form = byId<HTMLFormElement>('store-pin-form');
  if (!form) return;
  settingsState.storePinFormRevision += 1;
  if (preserveOrigin !== true) {
    settingsState.storePinChangeOrigin = null;
  }
  form.reset();
  form.querySelectorAll('input').forEach(input => {
    input.type = 'password';
    input.removeAttribute('aria-invalid');
  });
  delete form.dataset.feedbackKey;
  delete form.dataset.feedbackKind;
  renderStorePinChangeState();
}

export function clearStorePinChangeForm(): void {
  resetStorePinChangeForm(true);
}

export function beginStorePinChangeForPayments(scope: string, currentDefaultPin = '12345678'): void {
  if (scope !== `${getWorkerBase()}|${getTenantId()}`) return;
  resetStorePinChangeForm();
  settingsState.storePinChangeOrigin = { scope };
  const currentInput = inputById('store-pin-current');
  if (currentInput) {
    currentInput.value = currentDefaultPin === '88888888' ? '88888888' : '12345678';
  }
  renderStorePinChangeState();
  byId('store-pin-form')?.scrollIntoView({ block: 'start' });
  inputById('store-pin-new')?.focus({ preventScroll: true });
}

export function cancelStorePinChangeReturn(): void {
  const origin = settingsState.storePinChangeOrigin;
  resetStorePinChangeForm();
  const paymentPos = getHost().PaymentPOS;
  if (origin && paymentPos) {
    paymentPos.returnFromPinChange(origin);
  }
}

export function toggleStorePinVisibility(fieldId: string): void {
  const input = inputById(fieldId);
  if (!input || settingsState.storePinChangePending) return;
  input.type = input.type === 'password' ? 'text' : 'password';
  renderStorePinChangeState();
}

export async function submitStorePinChange(event?: Event): Promise<void> {
  if (event) event.preventDefault();
  if (settingsState.storePinChangePending) return;
  const form = byId<HTMLFormElement>('store-pin-form');
  if (!form) return;
  const currentInput = inputById('store-pin-current');
  const newInput = inputById('store-pin-new');
  const confirmInput = inputById('store-pin-confirm');
  if (!currentInput || !newInput || !confirmInput) return;

  for (const input of [currentInput, newInput, confirmInput]) {
    if (!input.value) {
      setStorePinFeedback('pinRequired', input.id);
      return;
    }
  }
  if (newInput.value !== newInput.value.trim() || !/^[0-9]{4,8}$/.test(newInput.value)) {
    setStorePinFeedback('pinInvalidFormat', newInput.id);
    return;
  }
  if (settingsState.storePinChangeOrigin && (newInput.value === '88888888' || newInput.value === '12345678')) {
    setStorePinFeedback('pinPaymentDefaultNotAllowed', newInput.id);
    return;
  }
  if (newInput.value !== confirmInput.value) {
    setStorePinFeedback('pinMismatch', confirmInput.id);
    return;
  }
  const tenantId = getTenantId();
  if (!tenantId) {
    setStorePinFeedback('pinTenantRequired');
    return;
  }

  const revision = settingsState.storePinFormRevision;
  settingsState.storePinChangePending = true;
  setStorePinFeedback('');
  const isCurrentForm = () => revision === settingsState.storePinFormRevision && tenantId === getTenantId();
  let resultKey = 'pinSaveError';
  let resultField: string | null = null;
  let saved = false;
  const host = getHost();
  const workerBase = getWorkerBase();

  try {
    const response = await settingsApiFetch(
      `${workerBase}/api/auth/change?tenant_id=${encodeURIComponent(tenantId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current: currentInput.value,
          newPassword: newInput.value,
          tenant_id: tenantId
        })
      }
    );
    const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    saved = response.ok && data.ok === true;
    if (saved) {
      try {
        sessionStorage.removeItem(`staff_session_token_${tenantId}`);
      } catch {
        // Ignore storage restrictions.
      }
      host.clearPosSessionToken?.(tenantId);
      if (
        typeof host.isPosWebLoginEnabled === 'function' &&
        host.isPosWebLoginEnabled(tenantId) &&
        typeof host.setPosSessionToken === 'function'
      ) {
        try {
          const refreshRes = await fetch(`${workerBase}/api/pos/session?tenant_id=${encodeURIComponent(tenantId)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pin: newInput.value, tenant_id: tenantId })
          });
          const refreshData = (await refreshRes.json().catch(() => ({}))) as { token?: string };
          if (refreshRes.ok && refreshData?.token) {
            host.setPosSessionToken(refreshData.token, tenantId);
          }
        } catch {
          // Ignore optional refresh failure.
        }
      }
    } else if (response.status === 401) {
      resultKey = 'pinWrongCurrent';
      resultField = currentInput.id;
    } else if (data.error === 'INVALID_NEW_PIN') {
      resultKey = 'pinInvalidFormat';
      resultField = newInput.id;
    } else if (response.status === 404 || response.status === 410) {
      resultKey = 'pinTenantRequired';
    }
  } catch {
    resultKey = 'pinNetworkError';
  } finally {
    settingsState.storePinChangePending = false;
    renderStorePinChangeState();
  }

  if (!isCurrentForm()) return;
  if (saved) {
    const origin = settingsState.storePinChangeOrigin;
    resetStorePinChangeForm();
    setStorePinFeedback('pinChangeSuccess', null, 'success');
    if (origin && host.PaymentPOS) {
      host.PaymentPOS.returnFromPinChange(origin, true);
    }
  } else {
    setStorePinFeedback(resultKey, resultField);
  }
}

export function renderStorePairingSection(): void {
  const tenantId = getTenantId();
  const elTenant = byId('display-pairing-tenant-id');
  if (elTenant) {
    elTenant.innerText = tenantId || tr('unpaired', '未綁定');
  }
}

export async function promptUnlinkStoreDevice(): Promise<void> {
  const currentTenant = getTenantId();
  if (!currentTenant) {
    getHost().showStoreActivationModal?.();
    return;
  }

  const promptMsg = tr('promptUnlinkPin', '請輸入門市管理 PIN 碼以解除綁定：');
  const pin = prompt(promptMsg);
  if (!pin || !pin.trim()) return;

  try {
    const workerUrl = getWorkerBase();
    const res = await fetch(
      `${workerUrl}/api/auth?pw=${encodeURIComponent(pin.trim())}&tenant_id=${encodeURIComponent(currentTenant)}`
    );
    const data = (await res.json().catch(() => ({ ok: false }))) as { ok?: boolean };

    if (data?.ok) {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('pos_device_tenant_id');
        localStorage.removeItem(`tenant_branding_${currentTenant}`);
        localStorage.removeItem(`tenant_theme_${currentTenant}`);
      }
      alert(tr('unlinkSuccess', '已成功解除設備綁定！即將返回門市啟用畫面。'));

      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.delete('tenant');
      currentUrl.searchParams.delete('tenant_id');
      window.location.href = currentUrl.toString();
    } else {
      alert(tr('unlinkWrongPin', '管理 PIN 碼錯誤，無法解除綁定。'));
    }
  } catch {
    alert(tr('activationErrorNetwork', '連線驗證失敗，請檢查網路連線。'));
  }
}

export async function logoutPosSession(): Promise<void> {
  const currentTenant = getTenantId();
  if (!currentTenant) return;
  const host = getHost();
  const token = typeof host.getPosSessionToken === 'function' ? host.getPosSessionToken(currentTenant) : null;
  if (token) {
    try {
      await fetch(`${getWorkerBase()}/api/pos/session?tenant_id=${encodeURIComponent(currentTenant)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch {
      // Ignore network errors during logout.
    }
  }
  host.handlePosUnauthorizedResponse?.(currentTenant);
}
