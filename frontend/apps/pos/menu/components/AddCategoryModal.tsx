import { useEffect, useState } from 'react';
import { tr, usePosMenuStore } from '../store';

export function AddCategoryModal() {
  const open = usePosMenuStore(s => s.addCategoryOpen);
  const closeAddCategoryModal = usePosMenuStore(s => s.closeAddCategoryModal);
  const confirmAddCategory = usePosMenuStore(s => s.confirmAddCategory);

  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');

  useEffect(() => {
    if (open) {
      setName('');
      setShortName('');
    }
  }, [open]);

  return (
    <div
      className="modal"
      id="addCategoryModal"
      data-react-managed-modal="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="i18n-add-cat-modal-title"
      style={{ display: open ? 'flex' : 'none' }}
      onClick={e => {
        if (e.target === e.currentTarget) closeAddCategoryModal();
      }}
    >
      <div className="modal-content" style={{ maxWidth: '440px', padding: '24px', borderRadius: '16px' }}>
        <div className="modal-title" style={{ marginBottom: '16px' }}>
          <h3 style={{ fontSize: 'var(--pos-text-body)', fontWeight: 800, margin: 0, color: '#111827' }} id="i18n-add-cat-modal-title">
            {tr('addCategoryModalTitle')}
          </h3>
          <button
            type="button"
            className="modal-close"
            onClick={closeAddCategoryModal}
            aria-label={tr('btnClose')}
          >
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div style={{ marginBottom: '16px' }}>
            <label
              htmlFor="add-cat-input-name"
              style={{ display: 'block', fontSize: 'var(--pos-text-meta)', fontWeight: 700, color: '#374151', marginBottom: '6px' }}
              id="i18n-add-cat-label-name"
            >
              {tr('categoryNameLabel')}
            </label>
            <input
              type="text"
              id="add-cat-input-name"
              className="input"
              value={name}
              onChange={e => setName(e.currentTarget.value)}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px 12px',
                fontSize: 'var(--pos-text-body)',
                borderRadius: '8px',
                border: '1.5px solid var(--border)'
              }}
              placeholder={tr('categoryNamePlaceholder')}
            />
          </div>
          <div style={{ marginBottom: '16px' }}>
            <label
              htmlFor="add-cat-input-short-name"
              style={{ display: 'block', fontSize: 'var(--pos-text-meta)', fontWeight: 700, color: '#374151', marginBottom: '6px' }}
              id="i18n-add-cat-label-short-name"
            >
              {tr('categoryShortNameLabel')}
            </label>
            <input
              type="text"
              id="add-cat-input-short-name"
              className="input"
              value={shortName}
              onChange={e => setShortName(e.currentTarget.value)}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px 12px',
                fontSize: 'var(--pos-text-body)',
                borderRadius: '8px',
                border: '1.5px solid var(--border)'
              }}
              placeholder={tr('categoryShortNamePlaceholder')}
            />
          </div>
        </div>

        <div className="modal-actions two">
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => confirmAddCategory(name, shortName)}
            id="btn-add-cat-confirm"
          >
            {tr('btnConfirm')}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={closeAddCategoryModal}
            id="btn-add-cat-cancel"
          >
            {tr('btnCancel')}
          </button>
        </div>
      </div>
    </div>
  );
}
