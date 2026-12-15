import { translatePos } from '@shared/i18n/pos-dictionary';
import { usePosSessionStore } from '../stores/pos-session-store';
import { closeBlabContactModal } from './global-modals-controller';

export function BlabContactModal() {
  const locale = usePosSessionStore((s) => s.locale);
  const tr = (key: Parameters<typeof translatePos>[1]) => translatePos(locale, key);

  return (
    <div className="modal blab-support-modal" id="blabContactModal" style={{ display: 'none' }}>
      <div
        className="modal-content blab-support-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="i18n-modal-blab-title"
        aria-describedby="i18n-modal-blab-subtitle"
        tabIndex={-1}
      >
        <header className="blab-support-header">
          <div className="blab-support-heading">
            <div className="blab-support-icon blab-support-icon--header" aria-hidden="true">
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" />
              </svg>
            </div>
            <div className="blab-support-heading-copy">
              <h2 id="i18n-modal-blab-title">{tr('modalBlabTitle')}</h2>
              <p id="i18n-modal-blab-subtitle">{tr('modalBlabSubtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            className="blab-support-close"
            id="blab-support-close"
            onClick={() => closeBlabContactModal()}
            aria-label={tr('btnModalBlabClose')}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
          <div className="blab-support-status">
            <span className="blab-support-status-dot" aria-hidden="true" />
            <span id="i18n-blab-support-channel">{tr('blabSupportChannel')}</span>
          </div>
        </header>

        <div className="modal-body blab-support-body">
          <div className="blab-support-context" id="blab-contact-context-banner" style={{ display: 'none' }}>
            <div id="blab-context-banner-icon" aria-hidden="true" />
            <div>
              <h3 id="blab-context-banner-title" />
              <p id="blab-context-banner-desc" />
            </div>
          </div>

          <article className="blab-support-card blab-support-card--primary">
            <div className="blab-support-icon blab-support-icon--line" aria-hidden="true">
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
            </div>
            <div className="blab-support-card-copy">
              <div className="blab-support-card-heading">
                <h3 id="i18n-blab-support-direct-title">{tr('blabSupportDirectTitle')}</h3>
                <span className="blab-support-badge" id="i18n-blab-support-direct-badge">
                  {tr('blabSupportDirectBadge')}
                </span>
              </div>
              <p className="blab-support-card-subtitle" id="i18n-blab-support-direct-sub">
                {tr('blabSupportDirectSub')}
              </p>
              <p className="blab-support-card-description" id="i18n-blab-support-direct-desc">
                {tr('blabSupportDirectDesc')}
              </p>
            </div>
            <a
              className="blab-support-action blab-support-action--line"
              href="https://line.me/ti/p/8k-DsB-f5Y"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span id="i18n-btn-modal-blab-line">{tr('btnModalBlabLine')}</span>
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
                <path d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </a>
          </article>

          <article className="blab-support-card">
            <div className="blab-support-icon blab-support-icon--upgrade" aria-hidden="true">
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M16 8h-6a2 2 0 0 0 0 4h4a2 2 0 0 1 0 4H8m4-10v12" />
              </svg>
            </div>
            <div className="blab-support-card-copy">
              <h3 id="i18n-blab-upgrade-title">{tr('blabUpgradeTitle')}</h3>
              <p className="blab-support-card-description" id="i18n-blab-upgrade-sub">
                {tr('blabUpgradeSub')}
              </p>
              <div className="blab-support-tags">
                <span id="i18n-blab-upgrade-tag-dine-in">{tr('blabUpgradeTagDineIn')}</span>
                <span id="i18n-blab-upgrade-tag-reports">{tr('blabUpgradeTagReports')}</span>
                <span id="i18n-blab-upgrade-tag-history">{tr('blabUpgradeTagHistory')}</span>
              </div>
            </div>
            <a
              className="blab-support-action blab-support-action--secondary"
              href="https://line.me/ti/p/8k-DsB-f5Y"
              target="_blank"
              rel="noopener noreferrer"
              id="i18n-btn-modal-blab-upgrade"
            >
              {tr('btnModalBlabUpgrade')}
            </a>
          </article>
        </div>

        <footer className="blab-support-footer">
          <p className="blab-support-hours">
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
              <circle cx="12" cy="12" r="10" />
              <path d="M12 6v6l4 2" />
            </svg>
            <span id="i18n-blab-hours-commitment">{tr('blabHoursCommitment')}</span>
          </p>
          <button
            type="button"
            className="blab-support-action blab-support-action--close"
            onClick={() => closeBlabContactModal()}
            id="i18n-btn-modal-blab-close"
          >
            {tr('btnModalBlabClose')}
          </button>
        </footer>
      </div>
    </div>
  );
}
