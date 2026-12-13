import { menuUiActions } from './menu-ui-actions';

export function ItemImageModal() {
  return (
    <div id="imageModal" className="modal">
      <div className="modal-content" style={{ maxWidth: '520px' }}>
        <div className="modal-title">
          <h3 id="image-modal-title">圖片管理</h3>
          <div className="modal-close" onClick={() => menuUiActions.closeModal()}>✕</div>
        </div>
        <div className="modal-body">
          <div style={{ marginTop: '10px', textAlign: 'center' }}>
            <img
              id="image-preview"
              src={undefined}
              style={{
                maxWidth: '100%',
                maxHeight: '180px',
                borderRadius: '12px',
                display: 'none',
                margin: '0 auto 12px',
                objectFit: 'cover',
                border: '1px solid #eee'
              }}
            />
            <div id="image-status" style={{ marginBottom: '12px', fontWeight: 900, color: '#666' }}>
              正在檢查圖片...
            </div>
          </div>
          <input
            type="file"
            id="image-file-input"
            accept="image/png, image/jpeg, image/webp"
            style={{ display: 'none' }}
            onChange={e => menuUiActions.handleImageSelect(e.nativeEvent)}
          />
        </div>
        <div className="modal-actions two">
          <button
            className="btn btn-primary"
            id="btn-image-select"
            onClick={() => (document.getElementById('image-file-input') as HTMLInputElement | null)?.click()}
          >
            選擇圖片
          </button>
          <button
            className="btn btn-danger"
            id="btn-delete-image"
            style={{ display: 'none' }}
            onClick={() => menuUiActions.deleteItemImage()}
          >
            刪除圖片
          </button>
        </div>
        <div className="modal-actions" style={{ gridTemplateColumns: '1fr', marginTop: '8px', borderTop: 'none', paddingTop: 0 }}>
          <button className="btn btn-ghost btn-block" id="btn-image-close" onClick={() => menuUiActions.closeModal()}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
