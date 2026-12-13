import { menuUiActions } from './menu-ui-actions';

export function BundleGuideModal() {
  return (
    <div
      className="modal"
      id="bundleGuideModal"
      style={{ display: 'none' }}
      onClick={e => {
        if (e.target === e.currentTarget) menuUiActions.closeBundleGuideModal();
      }}
    >
      <div
        className="modal-content bundle-guide-modal-content"
        style={{ maxWidth: '860px', borderRadius: '18px', padding: '24px', boxShadow: '0 24px 48px rgba(0, 0, 0, 0.22)' }}
      >
        <div
          className="modal-title"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '14px', borderBottom: '1px solid var(--border)' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                background: '#eef2ff',
                border: '1.5px solid #c7d2fe',
                color: '#4f46e5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.9a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
                <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
                <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
              </svg>
            </div>
            <div>
              <div style={{ fontWeight: 1000, fontSize: '18px', color: '#0f172a' }} id="i18n-bundle-guide-modal-title">
                套餐組合設定指南與實例
              </div>
              <div style={{ fontSize: '13px', color: '#64748b', marginTop: '2px' }} id="i18n-bundle-guide-modal-sub">
                深入了解套餐概念、3步驟設定流程與常見餐飲實例
              </div>
            </div>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={() => menuUiActions.closeBundleGuideModal()}
            aria-label="Close"
            style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: '#94a3b8', padding: '4px 8px', borderRadius: '8px' }}
          >
            ✕
          </button>
        </div>

        <div
          className="modal-body"
          style={{ padding: '20px 4px 10px 4px', maxHeight: '72vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px' }}
        >
          <div className="bundle-guide-section" style={{ background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '18px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
              <span
                style={{ fontSize: '12px', fontWeight: 800, background: '#e0e7ff', color: '#4338ca', padding: '2px 8px', borderRadius: '6px', textTransform: 'uppercase' }}
                id="i18n-bundle-guide-what-tag"
              >
                概念
              </span>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: '#1e293b' }} id="i18n-bundle-guide-what-title">
                1. 套餐組合 (Combo / Bundle) 是什麼？
              </h3>
            </div>
            <p style={{ margin: 0, fontSize: '13.5px', color: '#475569', lineHeight: 1.6 }} id="i18n-bundle-guide-what-desc">
              套餐組合是將多樣餐點（如：主餐 + 配菜 + 飲料）綁定在一起以固定套餐價販售的功能。顧客在手機（LINE LIFF）或店員於 POS 點餐時，需依各群組規定選滿指定數量方可加入購物車。此功能有助於提高客單價、加快出單與備料流程。
            </p>
          </div>

          <div className="bundle-guide-section" style={{ background: '#ffffff', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '18px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <span
                style={{ fontSize: '12px', fontWeight: 800, background: '#ecfdf5', color: '#065f46', padding: '2px 8px', borderRadius: '6px', textTransform: 'uppercase' }}
                id="i18n-bundle-guide-steps-tag"
              >
                流程
              </span>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: '#1e293b' }} id="i18n-bundle-guide-steps-title">
                2. 套餐設定 3 步驟
              </h3>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#6366f1', marginBottom: '4px' }} id="i18n-bundle-guide-step1-tag">
                  步驟 1
                </div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }} id="i18n-bundle-guide-step1-title">
                  新增自選分組
                </div>
                <div style={{ fontSize: '12.5px', color: '#64748b', lineHeight: 1.5 }} id="i18n-bundle-guide-step1-desc">
                  點擊左側「+ 新增自選分組」，設定繁中與越南語名稱（例：請選擇 1 樣主餐、請選擇 6 樣配菜）。
                </div>
              </div>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#10b981', marginBottom: '4px' }} id="i18n-bundle-guide-step2-tag">
                  步驟 2
                </div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }} id="i18n-bundle-guide-step2-title">
                  設定數量與重複規則
                </div>
                <div style={{ fontSize: '12.5px', color: '#64748b', lineHeight: 1.5 }} id="i18n-bundle-guide-step2-desc">
                  使用 [ - ] 和 [ + ] 調整顧客必須選滿的數量。若顧客可重複選相同品項（如：2 份玉米筍），請勾選「允許重複選同一品項」。
                </div>
              </div>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#f59e0b', marginBottom: '4px' }} id="i18n-bundle-guide-step3-tag">
                  步驟 3
                </div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }} id="i18n-bundle-guide-step3-title">
                  指定選菜來源
                </div>
                <div style={{ fontSize: '12.5px', color: '#64748b', lineHeight: 1.5 }} id="i18n-bundle-guide-step3-desc">
                  可選擇「依整個分類自動匯入」（如：所有蔬菜類或飲料類），或切換至「手動勾選特定品項」。
                </div>
              </div>
            </div>
          </div>

          <div className="bundle-guide-section" style={{ background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: '14px', padding: '18px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <span
                style={{ fontSize: '12px', fontWeight: 800, background: '#fef3c7', color: '#92400e', padding: '2px 8px', borderRadius: '6px', textTransform: 'uppercase' }}
                id="i18n-bundle-guide-examples-tag"
              >
                範例
              </span>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: '#1e293b' }} id="i18n-bundle-guide-examples-title">
                3. 常見餐飲實例 (Example Use Cases)
              </h3>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0f172a' }} id="i18n-bundle-ex1-title">
                    🍗 鹹水雞 / 滷味 / 炸物店實例 (例：蔣姐姐鹹水雞)
                  </div>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#059669', background: '#ecfdf5', padding: '2px 8px', borderRadius: '6px' }} id="i18n-bundle-ex1-badge">
                    1 組 • 6 樣菜
                  </span>
                </div>
                <div style={{ fontSize: '13px', color: '#475569', lineHeight: 1.5 }} id="i18n-bundle-ex1-desc">
                  <strong>品項：</strong>套餐 A (3隻鹹水雞翅+6樣菜) - $150<br />
                  <strong>設定：</strong>建立 1 個自選分組「請選擇 6 樣配菜」，需求數量設為 6，<strong>勾選</strong>「允許重複選同一品項」。選菜來源勾選「海裡」、「時蔬」、「內臟」、「滷味」等分類。
                </div>
              </div>

              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0f172a' }} id="i18n-bundle-ex2-title">
                    🥖 越式法國麵包 / 早午餐 / 輕食店實例
                  </div>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#2563eb', background: '#eff6ff', padding: '2px 8px', borderRadius: '6px' }} id="i18n-bundle-ex2-badge">
                    2 組 • 主餐 + 飲料
                  </span>
                </div>
                <div style={{ fontSize: '13px', color: '#475569', lineHeight: 1.5 }} id="i18n-bundle-ex2-desc">
                  <strong>品項：</strong>元氣早午餐特惠套餐 - $99<br />
                  <strong>設定：</strong><br />
                  • 分組 1：「選 1 樣主餐麵包」（數量 = 1，來源：法國麵包分類）<br />
                  • 分組 2：「選 1 杯飲品」（數量 = 1，來源：咖啡與茶飲分類）
                </div>
              </div>

              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0f172a' }} id="i18n-bundle-ex3-title">
                    🍲 火鍋 / 燒烤 / 雙人便當店實例
                  </div>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#d97706', background: '#fffbeb', padding: '2px 8px', borderRadius: '6px' }} id="i18n-bundle-ex3-badge">
                    3 組 • 湯底 + 肉品 + 副餐
                  </span>
                </div>
                <div style={{ fontSize: '13px', color: '#475569', lineHeight: 1.5 }} id="i18n-bundle-ex3-desc">
                  <strong>品項：</strong>雙人特選火鍋套餐 - $450<br />
                  <strong>設定：</strong><br />
                  • 分組 1：「選 1 款湯底」（數量 = 1，來源：原味、麻辣、番茄等）<br />
                  • 分組 2：「選 2 盤肉品」（數量 = 2，允許重複，來源：牛肉片、豬五花、雞腿肉）<br />
                  • 分組 3：「選 2 樣副餐」（數量 = 2，來源：白飯、冬粉、王子麵）
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ paddingTop: '16px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => menuUiActions.closeBundleGuideModal()}
            style={{ minHeight: '44px', padding: '0 24px', fontSize: '14.5px', fontWeight: 800, borderRadius: '10px' }}
            id="i18n-btn-bundle-guide-gotit"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
}
