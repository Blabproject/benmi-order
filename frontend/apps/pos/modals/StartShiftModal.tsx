import { translatePos } from '@shared/i18n/pos-dictionary';
import { usePosSessionStore } from '../stores/pos-session-store';
import { startOrderShift } from '../core/audio';

export function StartShiftModal() {
  const locale = usePosSessionStore((s) => s.locale);
  const tr = (key: Parameters<typeof translatePos>[1]) => translatePos(locale, key);

  return (
    <div id="startShiftModal" className="modal start-shift-modal">
      <div className="start-shift-box">
        <div className="start-shift-badge-wrap">
          <div className="start-shift-pulse-ring" />
          <div className="start-shift-icon">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              <path d="M4 2C2.8 3.7 2 5.7 2 8" />
              <path d="M22 8c0-2.3-.8-4.3-2-6" />
            </svg>
          </div>
        </div>

        <h2 className="start-shift-title" id="i18n-start-shift-title">
          {tr('startShiftTitle')}
        </h2>

        <p className="start-shift-sub" id="i18n-start-shift-desc">
          {tr('startShiftDesc')}
        </p>

        <div className="start-shift-status-pill">
          <span className="start-shift-status-dot" />
          <span id="i18n-start-shift-status">{tr('startShiftStatus')}</span>
        </div>

        <div className="start-shift-actions">
          <button
            type="button"
            className="start-shift-btn"
            onClick={() => void startOrderShift()}
            id="i18n-btn-start-shift"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            <span id="i18n-btn-start-shift-text">{tr('btnStartShift')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
