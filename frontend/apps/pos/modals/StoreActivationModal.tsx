import { translatePos } from '@shared/i18n/pos-dictionary';
import { usePosSessionStore } from '../stores/pos-session-store';
import { submitStoreActivation, toggleActivationPinVisibility } from './global-modals-controller';

export function StoreActivationModal() {
  const locale = usePosSessionStore((s) => s.locale);
  const tr = (key: Parameters<typeof translatePos>[1]) => translatePos(locale, key);

  return (
    <div
      id="storeActivationModal"
      className="modal store-activation-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="i18n-modal-activation-title"
    >
      <div className="store-activation-box">
        <div className="store-activation-logo-wrap">
          <img id="activation-store-logo" src="blab_icon.png" alt="BLAB Logo" />
        </div>

        <div id="activation-store-name" className="store-activation-store-name" style={{ display: 'none' }} />

        <h2 className="store-activation-title" id="i18n-modal-activation-title">
          {tr('modalActivationTitle')}
        </h2>
        <p className="store-activation-sub" id="i18n-modal-activation-sub">
          {tr('modalActivationSub')}
        </p>

        <form
          id="storeActivationForm"
          onSubmit={(e) => {
            e.preventDefault();
            void submitStoreActivation(e.nativeEvent);
          }}
          className="store-activation-form"
        >
          <div id="activation-tenant-group">
            <label
              className="store-activation-label"
              id="i18n-activation-tenant-label"
              htmlFor="activation-tenant-id"
            >
              {tr('activationTenantLabel')}
            </label>
            <input
              type="text"
              id="activation-tenant-id"
              className="store-activation-input"
              placeholder={tr('activationTenantPlaceholder')}
              required
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>

          <div>
            <label className="store-activation-label" id="i18n-activation-pin-label" htmlFor="activation-pin">
              {tr('activationPinLabel')}
            </label>
            <div className="store-activation-pin-wrap">
              <input
                type="password"
                id="activation-pin"
                className="store-activation-input store-activation-pin-input"
                placeholder={tr('activationPinPlaceholder')}
                required
                autoComplete="current-password"
                enterKeyHint="done"
              />
              <button
                type="button"
                id="activation-pin-toggle"
                className="store-activation-pin-toggle"
                onClick={() => toggleActivationPinVisibility()}
                aria-controls="activation-pin"
                aria-pressed="false"
                aria-label={locale === 'vi' ? 'Hiện mã PIN' : '顯示 PIN 碼'}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </div>
          </div>

          <div id="activation-error-msg" className="store-activation-error" role="alert" aria-live="assertive" />

          <button type="submit" id="btn-submit-activation" className="store-activation-btn">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
            <span id="i18n-btn-submit-activation-text">{tr('btnSubmitActivation')}</span>
          </button>
        </form>
        <a
          id="pos-activation-privacy-link"
          className="store-activation-privacy-link"
          href="https://blabfood.app/privacy"
          target="_blank"
          rel="noopener noreferrer"
        >
          {tr('privacyPolicyLink')}
        </a>
      </div>
    </div>
  );
}
