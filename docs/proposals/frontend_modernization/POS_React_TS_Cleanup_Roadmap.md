# Lộ Trình Dọn Dẹp & Chuyển Đổi Toàn Diện POS Sang ReactJS + TypeScript

- **Trạng thái**: Draft (Đã chốt yêu cầu qua `/grill-me`)
- **Ngày lập**: 2026-12-13
- **Phạm vi**: Toàn bộ ứng dụng POS (`orders.html`, `js/orders-*.js`, `js/printer-service.js`, `frontend/apps/pos/**`, `frontend/shared/**`)
- **Ngoài phạm vi**: Khách hàng LIFF (`index.html`), Marketplace, và Backend Worker (trừ trường hợp cần audit/migrate D1 ở Phase 0). `#view-staff-order` giữ nguyên kiến trúc iframe nhúng `staff-order.html -> index.html?mode=staff` (đã chạy trên React `frontend/apps/staff-order/`).

---

## 1. Các Quyết Định Kiến Trúc Đã Chốt

| Quyết định | Lựa chọn đã chốt |
| :--- | :--- |
| **Mục tiêu cuối (End-State)** | 100% **1 React SPA + TypeScript duy nhất**: `orders.html` chỉ còn `#root` + early bootstrap tối thiểu; xóa sạch `js/orders-*.js`, `js/printer-service.js` và toàn bộ 16 file `*-bridge.tsx`. |
| **Chiến lược release** | **Strangler Fig** cuốn chiếu từng Phase (1–2 PR nhỏ mỗi Phase), giữ xanh 100% test hiện hành và có thể deploy lên Production ngay sau mỗi Phase. Chỉ gỡ cầu nối `window.*` ở Phase cuối. |
| **Tương thích Android POS** | Bảo toàn 100% contract Capacitor/WebView (`orders.html` URL, `window.Capacitor.Plugins.ThermalPrinter`, `window.AndroidBridge`, `localStorage` keys) — **không yêu cầu build lại APK**. |
| **UI & Thư viện** | **100% UI Parity** (giữ nguyên layout, CSS class, hành vi và chuẩn cảm ứng ≥48px). Cho phép thêm thư viện nhẹ như **Zustand** (quản lý client state xuyên suốt các slice) và **TanStack Query** (nếu cần cho polling/server cache), song song tương thích với các `useSyncExternalStore` hiện có. |
| **Nhánh `customizations-legacy.ts`** | Audit Production D1 (`blab-db-production`) ở **Phase 0**: nếu không còn quán nào dùng schema tùy chọn cũ thì **xóa hẳn** (~1.519 dòng); nếu còn thì migrate dữ liệu D1 quán đó trước rồi xóa, không viết lại sang React. |
| **Thứ tự triển khai** | **Leaf-first (rủi ro thấp → cao)**: Foundation/I18N → Settings → Menu Editor UI → Printer Service → Live Orders & Modals → PosApp Shell Cutover. |

---

## 2. Bản Đồ Kiến Trúc Chuyển Đổi

```mermaid
flowchart LR
    P0["Phase 0: Foundation & Audit\nD1 Audit, I18N, Helpers, Zustand"] --> P1["Phase 1: Settings\nThay orders-settings.js (3.4k)\n+ 4 Modals"]
    P1 --> P2["Phase 2: Menu Editor UI\nChuyển menu/*.ts + #view-menu\nsang React"]
    P2 --> P3["Phase 3: Printer Service\nThay printer-service.js (1.5k)\nsang TS + Adapter"]
    P3 --> P4["Phase 4: Live Orders & Modals\nThay orders-live.js (1.7k)\n+ orders-modals.js + Add-ons"]
    P4 --> P5["Phase 5: PosApp SPA Cutover\nThay orders-core.js (2.2k)\nXóa toàn bộ bridges & legacy JS"]
```

---

## 3. Chi Tiết Từng Phase

### Phase 0: Audit D1, Hợp Nhất I18N & Nền Tảng Chung (Foundation)
**Mục tiêu**: Dọn sạch nợ kỹ thuật thừa trước khi migrate màn hình lớn, tránh viết lặp I18N và loại bỏ các file helper JS rời rạc.

1. **Audit Production D1 cho nhánh tùy chọn cũ (`customizations-legacy.ts`)**:
   - Truy vấn read-only trên `blab-db-production` để kiểm tra xem còn quán nào dùng danh mục `type IN ('modifier', 'customization')` hoặc `applied_modifiers` chưa chuyển sang Unified Option Groups hay không.
   - **Kết quả Audit D1 Production (2026-12-13)**: `option-groups-bridge.tsx` luôn đặt `win.UnifiedMenu.enabled = true`, nên `frontend/apps/pos/menu/customizations-legacy.ts` (~1.519 dòng) và `#itemModifiersModal` đã là dead UI ở POS live. Trên D1 `blab-db-production` vẫn còn 12 tenant có dòng `menu_categories.category_type` cũ (`modifier`, `order_customization`, `bundle_pool`) nhưng đều đã có `modifier_groups`; chỉ `jidangaodashu` còn `applied_modifiers` mà chưa có `modifier_groups` (được xử lý ở tầng đọc backend/client, độc lập với UI POS cũ). Vì 6 test VM cũ trong `tests/` & `scripts/test-menu-safety.cjs` vẫn gọi trực tiếp `customizations-legacy.ts`, không xóa trong Phase 0 mà lên lịch xóa trọn bộ trong Phase 2 cùng lúc thay thế `frontend/apps/pos/menu/`.
2. **Hợp nhất nguồn I18N POS**:
   - Đưa toàn bộ key POS còn lại từ `i18n/pos/locales/*.json` vào hệ thống từ điển TypeScript có kiểm tra parity lúc biên dịch tại `frontend/shared/i18n/pos-dictionary.ts` (kết hợp từ điển JSON gốc với các từ điển TS theo miền).
   - Giữ shim `window.t` / `js/orders-i18n.js` trong giai đoạn chuyển tiếp để không vỡ các file legacy JS chưa migrate.
3. **Chuyển các utility JS thuần logic sang TypeScript (`frontend/shared/` & `frontend/apps/pos/lib/`)**:
   - Các file dùng chung với `index.html`, `benmi-worker-official/src/`, hoặc test Node (`js/order-code.js`, `js/store-notice-format.js`, `js/orders-display.js`, `js/order-detail-view.js`, `js/order-legacy-adapter.js`, `js/menu-schedule.js`, `js/orders-orientation.js`) vẫn giữ nguyên trong `js/` suốt Phase 0 để không làm gãy Client LIFF / Worker / legacy tests, trong khi phía POS dùng các module TS có type chặt (`@shared/contracts/store-notice-format.ts`, `frontend/apps/pos/lib/orders-audio.ts`, `frontend/apps/pos/lib/screen-orientation.ts`).
4. **Thiết lập State Foundation (Zustand)**:
   - Cài đặt `zustand` (và `@tanstack/react-query` nếu dùng cho polling/fetch).
   - Tạo `PosSessionStore` (tenantId, locale, features, auth token, workerBase) đọc/đồng bộ với `window.*` trong giai đoạn Strangler Fig.

**Tiêu chí nghiệm thu (Exit Criteria)**:
- `npm run check && npm run typecheck:frontend && npm run test:frontend:unit` xanh.
- `npm run test:pos-display && npm run test:order-details` xanh.
- Đã chốt số phận `customizations-legacy.ts` bằng dữ liệu thật từ D1.

---

### Phase 1: Chuyển Toàn Bộ Logic & Modal Cài Đặt (Gỡ `js/orders-settings.js`)
**Mục tiêu**: Thay thế file JS lớn nhất của POS (`js/orders-settings.js` – 3.425 dòng) khi UI panel đã nằm sẵn ở `frontend/apps/pos/settings/`.

**Phạm vi công việc**:
1. **Tạo `settings-store.ts` (Zustand) & API layer (`settings-api.ts`)**:
   - Quản lý state & API cho toàn bộ các thẻ cài đặt: Store Status (open/busy/paused/closed + auto-reopen), Pickup & Prep Time, Payment Methods, Operating Hours (7 ngày + nhiều ca), Store Info (logo upload/delete, tên, địa chỉ, thông báo, preview), Language & Customer Locales, Dine-in & Tables, Printer Config (dual-station, Bluetooth paired list, alignment), Reports shortcut, Device / PIN Change / Logout.
2. **Chuyển 4 Modal Cài Đặt từ HTML tĩnh sang React (`frontend/apps/pos/settings/modals/`)**:
   - `TableEditorModal.tsx` (thay `#tableEditorModal`)
   - `BatchTableModal.tsx` (thay `#batchTableModal`)
   - `TableQrModal.tsx` + `TablesQrPrintSheet.tsx` (thay `#tableQrModal`, `#tables-qr-print-sheet`, dùng gói `qrcode-generator` đã có sẵn trong `package.json` thay cho `js/qrcode.min.js`)
   - `PrinterGuideModal.tsx` (thay `#printerGuideModal`)
3. **Nối trực tiếp `PosSettingsPanels.tsx` vào `settings-store.ts`**:
   - Chuyển các form input sang controlled state trong React thay vì đọc/ghi DOM bằng `document.getElementById`.
   - Xóa `frontend/apps/pos/settings/settings-actions.ts` và xóa `js/orders-settings.js`, `js/qrcode.min.js` khỏi `orders.html`.
   - Chỉ giữ bridge tối thiểu cho hàm gọi từ ngoài tab Settings (ví dụ `loadStoreStatus()`, `openTableQrModal()` từ Schedule nếu còn gọi qua `window`).

**Tiêu chí nghiệm thu**:
- Xóa hẳn `js/orders-settings.js` (3.425 dòng) và 4 modal tĩnh trong `orders.html`.
- Pass `npm run test:store-pin`, `npm run test:table-qr`, `npm run test:payment-workspace`, `npm run test:ai-settings` + unit tests mới cho `settings-store.ts`.

---

### Phase 2: Hoàn Tất React UI Cho Quản Lý Thực Đơn (`#view-menu`)
**Mục tiêu**: Chuyển toàn bộ các module `.ts` thao tác DOM thủ công trong `frontend/apps/pos/menu/` (~6.700 dòng, không tính `customizations-legacy.ts`) và HTML tĩnh trong `#view-menu` sang React components.

**Phạm vi công việc** *(nên tách thành 2–3 PR nhỏ)*:
- **PR 2A — Menu Workspace Shell & Display Order Screen**:
  - Chuyển khung `#view-menu`, thanh header action (Lưu, AI Translate, Lịch thực đơn, Sắp xếp hiển thị), segmented tab (Món ăn / Tùy chọn), và footer đồng bộ sang `MenuWorkspace.tsx`.
  - Chuyển `#menu-display-order-screen` (`categories-manager.ts`) + `#addCategoryModal` + `#creationTypeModal` + `#imageModal` sang React (`MenuDisplayOrderScreen.tsx`, `AddCategoryModal.tsx`, `CreationTypeModal.tsx`, `ItemImageModal.tsx`).
- **PR 2B — Stock Drawer**:
  - Chuyển `#stockModal` (`stock-drawer.ts`) sang `StockDrawer.tsx` dùng Radix Dialog, tái sử dụng cho cả món ăn lẫn tùy chọn trong `PosOptionGroupsWorkspace`.
- **PR 2C — Bundle / Combo Editor & Wizard**:
  - Chuyển `#modal-bundle-editor` (`bundle-editor.ts`), `#bundleGuideModal`, và `#bundle-wizard` (`bundle-wizard.ts`) sang `BundleEditorDrawer.tsx`, `BundleGuideModal.tsx`, `BundleWizard.tsx`.
- **Dọn dẹp cuối Phase 2**:
  - Xóa các file thao tác DOM trong `frontend/apps/pos/menu/` (`workspace.ts`, `catalog-editor.ts`, `categories-manager.ts`, `stock-drawer.ts`, `bundle-editor.ts`, `bundle-wizard.ts`, `item-detail.ts`, `index.ts`) và giữ lại phần pure model/store (`menu-store.ts`, `types.ts`).
  - Xóa toàn bộ HTML tĩnh trong `#view-menu` và 6 modal menu ở `orders.html`.

**Tiêu chí nghiệm thu**:
- Pass toàn bộ `npm run test:menu:local`, `npm run test:new-menu`, `npm run test:unified-menu`, `npm run test:menu-safety`, `tests/test_menu_*.cjs`.
- Kiểm tra thủ công/Playwright 1-to-1 UI Parity trên viewport Tablet (iPad) và Mobile.

---

### Phase 3: Chuyển Dịch Vụ In Ấn Sang TypeScript (`js/printer-service.js`)
**Mục tiêu**: Biến tầng in ấn (1.506 dòng) thành TypeScript module có type chặt, tách biệt rõ tầng tạo lệnh in (pure ESC/POS & TSPL builder) và tầng giao tiếp phần cứng (Capacitor Native / Web Bluetooth / Network), sẵn sàng cho Phase 4 gọi trực tiếp không qua `window`.

**Phạm vi công việc**:
1. Tách `js/printer-service.js` thành `frontend/apps/pos/printer/`:
   - `types.ts`: Kiểu dữ liệu cấu hình máy in (dual-station, paper width, offset X/Y, protocol ESC/POS vs TSPL, print job).
   - `receipt-builder.ts` & `label-builder.ts`: Pure functions sinh dữ liệu hóa đơn & tem nhãn (dễ viết Vitest snapshot test, bảo toàn 100% định dạng tiếng Trung/Việt & phần món/combo).
   - `transport.ts`: Adapter cho `window.Capacitor.Plugins.ThermalPrinter`, `window.AndroidBridge`, Web Bluetooth, và Network TCP relay.
   - `print-queue.ts`: Hàng đợi in tuần tự, retry, chống mất/chồng buffer Bluetooth (tuân thủ quy chuẩn Xprinter buffer).
   - `index.ts`: Service API (`printOrderFull`, `printOrderBillOnly`, `printSingleItemSticker`, `printCustomSticker`, `printTableQr`, `testStation`).
2. Trong lúc chưa tới Phase 4, expose tạm adapter lên `window` để `orders-live.js` và `orders-modals.js` tiếp tục gọi bình thường.
3. Xóa `js/printer-service.js` khỏi `orders.html`.

**Tiêu chí nghiệm thu**:
- Pass `npm run test:pos-reliability` (`test_order_identity_print`, `test_pos_confirmed_print`, `test_pos_print_recovery`, `test_pos_print_recovery_browser`) và `npm run test:staff-ordering` (`test_staff_print`).
- Có Vitest unit test cho `receipt-builder`, `label-builder`, và `print-queue` (chống race condition).

---

### Phase 4: Chuyển Luồng Nhận Đơn Trực Tiếp, Order Modals & Gọi Thêm Mang Đi
**Mục tiêu**: Loại bỏ 3 file JS nóng nhất còn lại (`js/orders-live.js` – 1.699 dòng, `js/orders-modals.js` – 789 dòng, `js/orders-takeaway-add-ons.js` – 303 dòng).

**Phạm vi công việc**:
1. **Tạo `live-orders-store.ts` (Zustand)**:
   - Quản lý danh sách đơn live (Pending / Ready), bộ lọc dining (`all` / `dine_in` / `takeaway`), trạng thái `processingKeys`, `unacknowledgedAppends`, vòng polling có timeout + backoff, phát âm thanh (`orders-audio.ts`), và luồng auto-accept / auto-print (gọi trực tiếp `printer/` từ Phase 3).
2. **Nâng cấp `LiveOrderQueues.tsx` thành `LiveOrdersView.tsx`**:
   - Thay thế toàn bộ DOM tĩnh trong `#view-live` (banner `#payment-live-alert`, filter bar, mobile tabs, 2 cột Pending/Ready).
3. **Tạo `order-detail-store.ts` & hoàn thiện `OrderDetail.tsx` + `OrderDetailDialogs.tsx`**:
   - Chuyển toàn bộ logic điều phối mở/đóng chi tiết đơn, cập nhật trạng thái (`DONE`, `PAID`, `PICKED_UP`, `CHANGE`, `REJECT`), tick chuẩn bị món, in lại từng món/hóa đơn từ `orders-modals.js` vào React/TS.
4. **Chuyển Takeaway Add-ons sang React**:
   - Chuyển logic trong `js/orders-takeaway-add-ons.js` cùng 2 dialog `#takeaway-pair-dialog` và `#takeaway-confirm-dialog` thành `TakeawayPairDialog.tsx` và `TakeawayConfirmDialog.tsx` (kết nối trực tiếp với `TakeawayAddOnReview.tsx` đã có).
5. **Xóa**: `js/orders-live.js`, `js/orders-modals.js`, `js/orders-takeaway-add-ons.js`.

**Tiêu chí nghiệm thu**:
- Pass `npm run test:pos-reliability`, `npm run test:order-identity`, `npm run test:order-details`, `npm run test:order-detail-layout`, và toàn bộ test Playwright liên quan đến live order / takeaway add-on / dine-in confirm.

---

### Phase 5: Gộp Về 1 `PosApp` SPA Duy Nhất & Xóa Toàn Bộ Bridge / Legacy JS
**Mục tiêu**: Hoàn tất chuyển đổi 100% — xóa `js/orders-core.js` (2.228 dòng), `js/orders-i18n.js` (4.459 dòng), toàn bộ 16 file `*-bridge.tsx`, và đưa `orders.html` về 1 React entry duy nhất.

**Phạm vi công việc**:
1. **Tạo `PosApp.tsx` + `PosProviders.tsx` + `pos-app-store.ts`**:
   - Chuyển toàn bộ logic còn lại trong `js/orders-core.js` và inline `<script>` ở `orders.html`:
     - Tenant resolution (URL query / path / `localStorage`), branding & CSS variables.
     - POS Auth / PIN Session (`posApiFetch`, xử lý 401/session expiry, feature flags).
     - Tab routing (`live`, `history`, `payments`, `reports`, `settings`, `menu`, `menu-schedule`, `staff-order`) + đồng bộ URL/tab persistence + sidebar responsive state.
     - Toast notifications & global keyboard shortcuts (Esc).
2. **Chuyển 3 Global Modals cuối cùng sang React**:
   - `StoreActivationModal.tsx` (thay `#storeActivationModal`)
   - `StartShiftModal.tsx` (thay `#startShiftModal`)
   - `BlabContactModal.tsx` (thay `#blabContactModal`)
3. **Gộp tất cả màn hình vào 1 cây React duy nhất (`frontend/apps/pos/main.tsx`)**:
   - Thay `App.tsx` (bản sandbox History cũ) bằng `PosApp.tsx` (hoặc giữ sandbox riêng ở `sandbox-main.tsx` nếu còn dùng).
   - Mount duy nhất `<div id="pos-root"></div>` trong `orders.html` (chỉ giữ lại `<script>` inline cực nhỏ trong `<head>` để chống FOUC cho platform detection `IS_NATIVE_APP` và `pos-auth-locked` trước khi bundle load).
4. **Dọn dẹp toàn diện**:
   - Xóa 16 file bridge (`*-bridge.tsx`, `history-entry.tsx`, các đoạn `createRoot` lẻ trong `PosShell.tsx`, `LiveOrderQueues.tsx`, `OrderDetail.tsx`, `OrderDetailDialogs.tsx`, `MenuCatalogLists.tsx`, `ItemDetailForm.tsx`).
   - Xóa `js/orders-core.js`, `js/orders-i18n.js`, và các file JS POS đã migrate ở Phase 0–4.
   - Cập nhật `scripts/check-frontend.js`, `scripts/frontend-scope-allowlist.json`, `scripts/build-i18n.mjs` (bỏ build `js/orders-i18n.js`, chỉ giữ client nếu `index.html` vẫn dùng).
   - Chạy `npm run graphify:update` để đồng bộ đồ thị kiến trúc.

**Tiêu chí nghiệm thu cuối cùng (Release Gate)**:
- `npm run build` (bao gồm `check`, `typecheck:frontend`, `build:frontend`) xanh 100%.
- `npm run test:frontend:unit` xanh 100%.
- `npm run test:release` xanh 100%.
- Kiểm tra smoke test trên Dev (`npm run test:smoke:dev`) và test thực tế trên WebView Android POS (Capacitor) cho luồng: đăng nhập PIN → mở ca → nhận đơn + tiếng chuông → in hóa đơn & tem → sửa menu → cấu hình cài đặt.

---

## 4. Tổng Hợp Khối Lượng Dọn Dẹp Dự Kiến

| Hạng mục | Hiện tại | Sau Phase 5 |
| :--- | :--- | :--- |
| File JS legacy của POS (`js/orders-*.js`, `printer-service.js`, helpers) | ~15.600 dòng (15 file) | **0 dòng** (xóa hoàn toàn) |
| Code TS thao tác DOM thủ công (`frontend/apps/pos/menu/*.ts`) | ~7.700 dòng (10 file) | **0 dòng** (thay bằng React components) |
| Số React roots / bridges trong `orders.html` | 16 entry/bridge riêng lẻ | **1 SPA root duy nhất** |
| Độ dài `orders.html` | 1.453 dòng | ~80–120 dòng (head + FOUC guard + `#pos-root`) |
| Hệ thống I18N POS | 2 hệ thống song song (JSON->JS + TS) | **1 nguồn TS duy nhất** có compile-time parity |

---

## 5. Quy Tắc Thực Thi Trong Suốt Lộ Trình

1. **Không trộn sửa tính năng mới vào PR dọn dẹp**: Mỗi PR chỉ tập trung migrate đúng lát cắt của Phase đó để dễ review và rollback.
2. **Kiểm thử phân tầng**: Trong lúc code chỉ chạy `npm run check` + `npm run typecheck:frontend` + file test mục tiêu của module đang sửa; chỉ chạy `npm run test:release` trước khi merge từng Phase.
3. **Cache-busting**: Trong giai đoạn chuyển tiếp (Phase 0–4), bất kỳ chỉnh sửa nào lên CSS hoặc file JS còn lại trong `orders.html` vẫn bắt buộc bump `?v=...` theo quy chuẩn repo.
4. **Cập nhật Graphify**: Chạy `npm run graphify:update` sau mỗi Phase để giữ ngữ cảnh tra cứu luôn khớp mã nguồn mới.
