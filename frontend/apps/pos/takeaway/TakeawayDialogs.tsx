import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  closePairDialog,
  resolveConfirmDialog,
  submitPairDialog,
  takeawayMessage,
  usePosTakeawayStore,
} from './store';

function tr(key: string): string {
  const win = window as Window & { t?: (k: string) => string };
  return typeof win.t === 'function' ? win.t(key) : key;
}

function CloseIconSvg() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

export function TakeawayPairDialog() {
  const open = usePosTakeawayStore((s) => s.pairDialogOpen);
  const error = usePosTakeawayStore((s) => s.pairDialogError);
  const submitting = usePosTakeawayStore((s) => s.pairSubmitting);
  const [inputValue, setInputValue] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setInputValue('');
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
      inputRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const ok = await submitPairDialog(inputValue);
    if (!ok) {
      inputRef.current?.focus();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      id="takeaway-pair-dialog"
      className="takeaway-pos-dialog"
      aria-labelledby="takeaway-pair-title"
      onCancel={(event) => {
        event.preventDefault();
        closePairDialog();
      }}
      onClose={() => {
        if (open) closePairDialog();
      }}
    >
      <form className="takeaway-pos-dialog-form" id="takeaway-pair-form" onSubmit={(e) => void handleSubmit(e)}>
        <div className="takeaway-pos-dialog-header">
          <h2 id="takeaway-pair-title">{takeawayMessage('Pair') || '配對加點收銀裝置'}</h2>
          <button
            type="button"
            className="takeaway-pos-dialog-close"
            data-dialog-close
            aria-label={tr('btnClose') || '關閉'}
            onClick={closePairDialog}
          >
            <CloseIconSvg />
          </button>
        </div>
        <p id="takeaway-pair-desc" className="takeaway-pos-dialog-desc">
          {takeawayMessage('PairDesc')}
        </p>
        <label htmlFor="takeaway-pair-input" className="takeaway-pos-dialog-label" id="takeaway-pair-label">
          {takeawayMessage('PairPrompt')}
        </label>
        <input
          ref={inputRef}
          type="text"
          id="takeaway-pair-input"
          className="takeaway-pos-dialog-input"
          autoComplete="off"
          spellCheck={false}
          placeholder={takeawayMessage('PairPlaceholder')}
          value={inputValue}
          onChange={(e) => setInputValue(e.currentTarget.value)}
        />
        <p id="takeaway-pair-error" className="takeaway-pos-dialog-error" role="alert" hidden={!error}>
          {error}
        </p>
        <div className="takeaway-pos-dialog-actions">
          <button
            type="button"
            className="btn btn-ghost"
            id="takeaway-pair-cancel"
            data-dialog-close
            onClick={closePairDialog}
          >
            {tr('btnCancel')}
          </button>
          <button type="submit" className="btn btn-primary" id="takeaway-pair-submit" disabled={submitting}>
            {takeawayMessage('PairSubmit')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function TakeawayConfirmDialog() {
  const open = usePosTakeawayStore((s) => s.confirmDialogOpen);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
      cancelBtnRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      id="takeaway-confirm-dialog"
      className="takeaway-pos-dialog"
      aria-labelledby="takeaway-confirm-title"
      onCancel={(event) => {
        event.preventDefault();
        resolveConfirmDialog(false);
      }}
      onClose={() => {
        if (open) resolveConfirmDialog(false);
      }}
    >
      <form
        className="takeaway-pos-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          resolveConfirmDialog(true);
        }}
      >
        <div className="takeaway-pos-dialog-header">
          <h2 id="takeaway-confirm-title">{takeawayMessage('ReprintTitle')}</h2>
          <button
            type="button"
            className="takeaway-pos-dialog-close"
            aria-label={tr('btnClose') || '關閉'}
            onClick={() => resolveConfirmDialog(false)}
          >
            <CloseIconSvg />
          </button>
        </div>
        <p id="takeaway-confirm-desc" className="takeaway-pos-dialog-desc">
          {takeawayMessage('ReprintConfirm')}
        </p>
        <div className="takeaway-pos-dialog-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn btn-ghost"
            id="takeaway-confirm-cancel"
            onClick={() => resolveConfirmDialog(false)}
          >
            {tr('btnCancel')}
          </button>
          <button type="submit" className="btn btn-primary" id="takeaway-confirm-ok">
            {takeawayMessage('Reprint')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function TakeawayDialogs() {
  return (
    <>
      <TakeawayPairDialog />
      <TakeawayConfirmDialog />
    </>
  );
}
