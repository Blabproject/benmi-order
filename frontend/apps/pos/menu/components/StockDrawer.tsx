import { menuUiActions } from './menu-ui-actions';

export function StockDrawer() {
  return (
    <div
      id="stockModal"
      className="modal stock-drawer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-modal-title"
      aria-describedby="stock-drawer-hint"
      style={{ display: 'none' }}
      onClick={e => {
        if (e.target === e.currentTarget) menuUiActions.closeStockModal();
      }}
    >
      <div className="stock-drawer-panel">
        <header className="stock-drawer-header">
          <div className="stock-drawer-heading">
            <p id="stock-item-name" className="stock-item-name" />
            <h2 id="stock-modal-title">供應狀態</h2>
            <span id="stock-current-status" className="stock-current-status" />
          </div>
          <button
            type="button"
            className="stock-drawer-close"
            id="btn-stock-close"
            onClick={() => menuUiActions.closeStockModal()}
            aria-label="關閉"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>
        <div className="stock-drawer-body">
          <p id="stock-drawer-hint" className="stock-drawer-hint">選擇售完時限後立即儲存。</p>
          <p id="stock-linked-notice" className="stock-linked-notice" hidden>此變更會套用至所有使用此選項的餐點。</p>
          <button
            type="button"
            className="stock-restore"
            id="btn-stock-restore"
            onClick={() => menuUiActions.chooseStockStatus('in_stock')}
            hidden
          >
            恢復供應
          </button>
          <fieldset className="stock-choices" id="oos-options-container">
            <legend id="i18n-stock-label-duration">暫停供應至</legend>
            <label className="stock-choice">
              <input
                type="radio"
                name="stock-choice"
                id="stock-choice-today"
                defaultValue="today"
                onChange={e => menuUiActions.chooseStockStatus(e.currentTarget.value)}
              />
              <span>
                <strong id="stock-opt-today">今日結束</strong>
                <small id="stock-today-hint">明日凌晨 4:00 自動恢復供應</small>
              </span>
            </label>
            <label className="stock-choice">
              <input
                type="radio"
                name="stock-choice"
                id="stock-choice-multiple_days"
                defaultValue="multiple_days"
                onChange={e => menuUiActions.chooseStockStatus(e.currentTarget.value)}
              />
              <span>
                <strong id="stock-opt-multiple-days">指定日期</strong>
                <small id="stock-date-choice-hint">選擇恢復供應日期</small>
              </span>
            </label>
            <label className="stock-choice">
              <input
                type="radio"
                name="stock-choice"
                id="stock-choice-indefinite"
                defaultValue="indefinite"
                onChange={e => menuUiActions.chooseStockStatus(e.currentTarget.value)}
              />
              <span>
                <strong id="stock-opt-indefinite">手動恢復前</strong>
                <small id="stock-indefinite-hint">準備好後，再手動恢復供應</small>
              </span>
            </label>
          </fieldset>
          <input type="hidden" id="stock-status-select" />
          <input type="hidden" id="stock-duration-select" />
          <div id="oos-date-container" className="stock-date-container" style={{ display: 'none' }}>
            <label htmlFor="oos-until-date" id="i18n-stock-label-date">恢復供應日期</label>
            <input
              type="date"
              id="oos-until-date"
              onChange={() => menuUiActions.updateStockSaveState()}
              aria-describedby="stock-date-hint"
            />
            <small id="stock-date-hint">所選日期凌晨 4:00 恢復供應</small>
          </div>
          <p id="stock-drawer-error" className="stock-drawer-error" role="alert" hidden />
        </div>
        <footer className="stock-drawer-footer">
          <p id="stock-drawer-status" role="status" aria-live="polite" />
          <div className="stock-drawer-actions">
            <button
              type="button"
              className="btn btn-ghost"
              id="btn-stock-cancel"
              onClick={() => menuUiActions.closeStockModal()}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              id="btn-stock-save"
              onClick={() => menuUiActions.saveStockStatus()}
              hidden
            >
              套用
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
