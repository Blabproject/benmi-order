import { useEffect, useRef } from 'react';
import { tr, usePosMenuStore } from '../store';

export function StockDrawer() {
  const modal = usePosMenuStore(s => s.stockModal);
  const closeStockModal = usePosMenuStore(s => s.closeStockModal);
  const chooseStockStatus = usePosMenuStore(s => s.chooseStockStatus);
  const setStockDate = usePosMenuStore(s => s.setStockDate);
  const saveStockStatus = usePosMenuStore(s => s.saveStockStatus);

  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const prevOpenRef = useRef(false);

  const isOpen = Boolean(modal);

  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
      closeBtnRef.current?.focus({ preventScroll: true });
      if (typeof document !== 'undefined' && document.body) {
        document.body.style.overflow = 'hidden';
      }
    } else if (!isOpen && prevOpenRef.current) {
      if (typeof document !== 'undefined' && document.body) {
        document.body.style.overflow = '';
      }
    }
    prevOpenRef.current = isOpen;
    return () => {
      if (isOpen && typeof document !== 'undefined' && document.body) {
        document.body.style.overflow = '';
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const modalEl = document.getElementById('stockModal');
      if (!modalEl || modalEl.style.display !== 'flex') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeStockModal();
      } else if (event.key === 'Tab') {
        const controls = [
          ...modalEl.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled):not([type="hidden"])'
          )
        ].filter(control => control.getClientRects().length);
        if (!controls.length) {
          event.preventDefault();
          return;
        }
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
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen, closeStockModal]);

  const saving = modal?.saving ?? false;
  const duration = modal?.duration ?? '';
  const needsDate = modal?.status === 'out_of_stock' && duration === 'multiple_days';
  const hasError = Boolean(modal?.error);
  const invalidDate = Boolean(needsDate && (!modal?.date || modal.date < modal.minDate));

  return (
    <div
      id="stockModal"
      className="modal stock-drawer"
      data-react-managed-modal="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-modal-title"
      aria-describedby="stock-drawer-hint"
      aria-busy={saving}
      style={{ display: isOpen ? 'flex' : 'none' }}
      onClick={e => {
        if (e.target === e.currentTarget) closeStockModal();
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') closeStockModal();
      }}
    >
      <div className="stock-drawer-panel">
        <header className="stock-drawer-header">
          <div className="stock-drawer-heading">
            <p id="stock-item-name" className="stock-item-name">
              {modal?.displayName || ''}
            </p>
            <h2 id="stock-modal-title">{tr('stockModalTitle')}</h2>
            <span
              id="stock-current-status"
              className={`stock-current-status${modal?.currentlyOos ? ' is-oos' : ''}`}
            >
              {modal ? tr(modal.currentlyOos ? 'stockOptOutOfStock' : 'stockOptInStock') : ''}
            </span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="stock-drawer-close"
            id="btn-stock-close"
            disabled={saving}
            onClick={closeStockModal}
            aria-label={tr('btnClose')}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        <div ref={bodyRef} className="stock-drawer-body">
          <p id="stock-drawer-hint" className="stock-drawer-hint">
            {tr('stockInstantHint')}
          </p>
          <p id="stock-linked-notice" className="stock-linked-notice" hidden={!modal?.isCustomization}>
            {tr('stockLinkedNotice')}
          </p>
          <button
            type="button"
            className="stock-restore"
            id="btn-stock-restore"
            disabled={saving}
            onClick={() => void chooseStockStatus('in_stock')}
            hidden={!modal?.currentlyOos}
          >
            {tr('stockRestore')}
          </button>
          <fieldset className="stock-choices" id="oos-options-container">
            <legend id="i18n-stock-label-duration">{tr('stockLabelDuration')}</legend>
            <label className="stock-choice">
              <input
                type="radio"
                name="stock-choice"
                id="stock-choice-today"
                value="today"
                checked={duration === 'today'}
                disabled={saving}
                onChange={() => void chooseStockStatus('today')}
              />
              <span>
                <strong id="stock-opt-today">{tr('stockOptToday')}</strong>
                <small id="stock-today-hint">{tr('stockTodayHint')}</small>
              </span>
            </label>
            <label className="stock-choice">
              <input
                type="radio"
                name="stock-choice"
                id="stock-choice-multiple_days"
                value="multiple_days"
                checked={duration === 'multiple_days'}
                disabled={saving}
                onChange={() => {
                  void chooseStockStatus('multiple_days');
                  setTimeout(() => dateInputRef.current?.focus(), 0);
                }}
              />
              <span>
                <strong id="stock-opt-multiple-days">{tr('stockOptMultipleDays')}</strong>
                <small id="stock-date-choice-hint">{tr('stockDateChoiceHint')}</small>
              </span>
            </label>
            <label className="stock-choice">
              <input
                type="radio"
                name="stock-choice"
                id="stock-choice-indefinite"
                value="indefinite"
                checked={duration === 'indefinite'}
                disabled={saving}
                onChange={() => void chooseStockStatus('indefinite')}
              />
              <span>
                <strong id="stock-opt-indefinite">{tr('stockOptIndefinite')}</strong>
                <small id="stock-indefinite-hint">{tr('stockIndefiniteHint')}</small>
              </span>
            </label>
          </fieldset>

          <input type="hidden" id="stock-status-select" value={modal?.status || 'in_stock'} readOnly />
          <input type="hidden" id="stock-duration-select" value={duration || 'today'} readOnly />

          <div
            id="oos-date-container"
            className="stock-date-container"
            style={{ display: needsDate ? 'block' : 'none' }}
          >
            <label htmlFor="oos-until-date" id="i18n-stock-label-date">
              {tr('stockLabelDate')}
            </label>
            <input
              ref={dateInputRef}
              type="date"
              id="oos-until-date"
              value={modal?.date || ''}
              min={modal?.minDate || ''}
              disabled={saving}
              onChange={e => setStockDate(e.currentTarget.value)}
              aria-describedby="stock-date-hint"
            />
            <small id="stock-date-hint">{tr('stockDateHint')}</small>
          </div>

          <p id="stock-drawer-error" className="stock-drawer-error" role="alert" hidden={!hasError}>
            {modal?.error || ''}
          </p>
        </div>

        <footer className="stock-drawer-footer">
          <p id="stock-drawer-status" role="status" aria-live="polite">
            {tr(saving ? 'menuSaving' : 'stockInstantHint')}
          </p>
          <div className="stock-drawer-actions">
            <button
              type="button"
              className="btn btn-ghost"
              id="btn-stock-cancel"
              disabled={saving}
              onClick={closeStockModal}
            >
              {tr('btnCancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              id="btn-stock-save"
              hidden={!needsDate && !hasError}
              disabled={saving || invalidDate}
              onClick={() => {
                if (invalidDate) {
                  dateInputRef.current?.focus();
                }
                void saveStockStatus();
              }}
            >
              {tr(saving ? 'menuSaving' : hasError ? 'stockRetry' : 'btnStockSave')}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
