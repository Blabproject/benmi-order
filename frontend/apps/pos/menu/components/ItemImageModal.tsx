import { useRef } from 'react';
import { tr, usePosMenuStore } from '../store';

export function ItemImageModal() {
  const modal = usePosMenuStore(s => s.imageModal);
  const closeImageModal = usePosMenuStore(s => s.closeImageModal);
  const uploadModalImage = usePosMenuStore(s => s.uploadModalImage);
  const deleteModalImage = usePosMenuStore(s => s.deleteModalImage);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isOpen = Boolean(modal);

  return (
    <div
      id="imageModal"
      className="modal"
      data-react-managed-modal="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-modal-title"
      style={{ display: isOpen ? 'flex' : 'none' }}
      onClick={e => {
        if (e.target === e.currentTarget) closeImageModal();
      }}
    >
      <div className="modal-content" style={{ maxWidth: '520px' }}>
        <div className="modal-title">
          <h3 id="image-modal-title">
            {modal ? tr('imageModalItem', { name: modal.itemName }) : tr('imageModalTitle')}
          </h3>
          <button type="button" className="modal-close" onClick={closeImageModal} aria-label={tr('btnClose')}>
            ✕
          </button>
        </div>
        <div className="modal-body">
          <div style={{ marginTop: '10px', textAlign: 'center' }}>
            <img
              id="image-preview"
              src={modal?.previewUrl || undefined}
              alt={modal?.itemName || ''}
              style={{
                maxWidth: '100%',
                maxHeight: '180px',
                borderRadius: '12px',
                display: modal?.previewUrl ? 'block' : 'none',
                margin: '0 auto 12px',
                objectFit: 'cover',
                border: '1px solid #eee'
              }}
            />
            <div id="image-status" style={{ marginBottom: '12px', fontWeight: 900, color: '#666' }}>
              {modal ? tr(modal.statusKey) : ''}
            </div>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            id="image-file-input"
            accept="image/png, image/jpeg, image/webp"
            style={{ display: 'none' }}
            onChange={e => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void uploadModalImage(file);
            }}
          />
        </div>
        <div className="modal-actions two">
          <button
            type="button"
            className="btn btn-primary"
            id="btn-image-select"
            disabled={modal?.uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {tr('btnImageSelect')}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            id="btn-delete-image"
            disabled={modal?.uploading}
            style={{ display: modal?.hasImage ? 'block' : 'none' }}
            onClick={() => void deleteModalImage()}
          >
            {tr('btnImageDelete')}
          </button>
        </div>
        <div className="modal-actions" style={{ gridTemplateColumns: '1fr', marginTop: '8px', borderTop: 'none', paddingTop: 0 }}>
          <button type="button" className="btn btn-ghost btn-block" id="btn-image-close" onClick={closeImageModal}>
            {tr('btnClose')}
          </button>
        </div>
      </div>
    </div>
  );
}
