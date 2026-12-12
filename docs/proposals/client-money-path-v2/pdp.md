# PDP: Viết Lại Money Path Khách Hàng (LIFF Customization, Cart & Checkout) — Safety-First Migration Plan

> [!IMPORTANT]
> **Nguyên tắc tối thượng của kế hoạch này:** Money Path là luồng trực tiếp tạo doanh thu trên LINE LIFF cho toàn bộ nền tảng multi-tenant. Tuyệt đối **không làm Big-Bang Rewrite**. Mọi thay đổi đều đi qua **Strangler Fig + Shadow Mode + Golden Contract Verification + Per-Tenant Canary + Instant Kill-Switch (< 5 giây)**.

---

## 1. Tóm Tắt & Mục Tiêu (Executive Summary)

### Vấn đề hiện tại
Luồng đặt món và thanh toán của khách hàng trên [index.html](file:///Users/duccao/Documents/benmi-order/index.html) đang phân tán trên **> 7,200 dòng Vanilla JS** dùng chung global scope:
- [client-checkout.js](file:///Users/duccao/Documents/benmi-order/js/client-checkout.js) (3,855 dòng) — gom chung validation, thời gian lấy hàng, địa chỉ giao hàng, tính tiền, UI modal, và gọi API đặt đơn/LINE Pay.
- [client-cart.js](file:///Users/duccao/Documents/benmi-order/js/client-cart.js) (1,184 dòng), [client-customizations.js](file:///Users/duccao/Documents/benmi-order/js/client-customizations.js) (1,166 dòng), [client-option-groups.js](file:///Users/duccao/Documents/benmi-order/js/client-option-groups.js) (1,030 dòng) — chứa logic đan xen giữa schema cũ (`applied_modifiers`) và schema mới (`modifier_groups`).
- Rủi ro cao mỗi khi sửa: dễ lệch giá giữa UI và Server, dễ phát sinh trùng tùy chọn trên POS/bill, khó kiểm thử tự động, và phải dựa vào `check-frontend.js` + bump `?v=` thủ công.

### Mục tiêu (In-Scope)
1. **Tuyệt đối không mất doanh thu / không gián đoạn đơn hàng (Zero Revenue Loss, Zero Downtime)** trong toàn bộ quá trình chuyển đổi.
2. **Độ lệch giá Client vs Server = 0%**: Dùng [pricing-wasm.ts](file:///Users/duccao/Documents/benmi-order/frontend/shared/infra/pricing-wasm.ts) (Rust `pricing-core`) làm nguồn tính giá & kiểm định cây tùy chọn duy nhất ở frontend.
3. **Một mô hình dữ liệu nội bộ sạch (Canonical Option Snapshot)**: Cô lập hoàn toàn di sản legacy modifiers ở lớp biên đọc bootstrap; không để dual-key hay string-matching tràn vào lõi.
4. **Checkout & Payment State Machine chống trùng đơn**: Khóa double-submit, đảm bảo idempotency, chịu được trường hợp LINE LIFF WebView reload khi quay lại từ LINE Pay.
5. **Rollback tức thì (< 5 giây)** không cần deploy lại code nếu phát hiện bất kỳ bất thường nào.

### Ngoài phạm vi (Non-Goals)
- Không thiết kế lại giao diện (UI Redesign) trong đợt migration này — **giữ 100% UI/UX parity** để không gây sốc cho khách hàng và không trộn rủi ro sản phẩm với rủi ro kỹ thuật.
- Không thay đổi định dạng lưu trữ D1 hay cách POS ([orders-core.js](file:///Users/duccao/Documents/benmi-order/js/orders-core.js), [printer-service.js](file:///Users/duccao/Documents/benmi-order/js/printer-service.js)) đọc đơn hàng cũ trong giai đoạn đầu.
- Không đụng vào chế độ nhân viên (`window.isStaffOrderMode` / `frontend/apps/staff-order/`).

---

## 2. Kiến Trúc Đề Xuất (Target Architecture)

Tận dụng hạ tầng Vite + React + coexistence đã có sẵn trong [vite.config.mts](file:///Users/duccao/Documents/benmi-order/vite.config.mts) (`index.html` đã là Vite entrypoint, đã có hạ target xuống `es2019 / chrome79 / safari13.1` cho LINE WebView đời cũ).

```mermaid
flowchart TD
    subgraph Client["LINE LIFF / Mobile Web (index.html)"]
        Flag["Bootstrap Feature Gate + Global KV Kill-Switch"]
        Flag -->|"checkout_v2 = OFF hoặc Circuit Breaker"| Legacy["Legacy JS Flow (client-*.js)"]
        Flag -->|"checkout_v2_shadow = ON"| Shadow["Shadow Diff Engine (Silent, Non-Blocking)"]
        Flag -->|"checkout_v2 = ON"| V2["Client Order V2 (TypeScript + React)"]

        Legacy -.->|"Mirror user actions"| Shadow
        Shadow -->|"Mismatch > 0"| Telemetry["/api/telemetry/checkout-event"]

        subgraph V2Core["frontend/apps/client-order/"]
            Adapter["Bootstrap Normalizer (Legacy + Unified -> Canonical)"]
            Core["Pure Domain Core (Cart Store + Option Graph + WASM Adapter)"]
            SM["Checkout & Payment State Machine (Idempotent)"]
            Ser["Backward-Compatible Wire Serializer"]
            UI["UI Components (Customization Modal, Cart Drawer, Checkout Sheet)"]

            Adapter --> Core
            Core --> UI
            UI --> SM
            SM --> Ser
        end
    end

    Core <-->|"Sub-ms Decimal Calc"| Wasm["Rust pricing-wasm"]
    Ser -->|"POST /api/orders + Idempotency-Key"| Worker["Cloudflare Worker (orders.ts)"]
    Worker <-->|"Authoritative Verify"| RustWorker["benmi-pricing-rs (Service Binding)"]
    Worker --> D1[("Cloudflare D1")]
    Worker --> LinePay["LINE Pay API"]
```

### 4 Trụ cột kiến trúc lõi

1. **Bootstrap Normalizer (Biên giới chống ô nhiễm Legacy):**
   - Mọi quán dùng `applied_modifiers` (cũ) hay `modifier_groups` (mới) đều được chuẩn hóa ngay lúc tải `/api/bootstrap` thành 1 cấu trúc bất biến duy nhất (`CanonicalCatalog`).
   - Toàn bộ phần lõi (Cart, Modal, Pricing, Validation) **chỉ biết đến `CanonicalCatalog`**, loại bỏ toàn bộ nhánh `if (legacy)` rải rác.

2. **Immutable Selection Snapshot (Nội bộ) + Wire Serializer (Đầu ra):**
   - Trong giỏ hàng v2, mỗi lựa chọn lưu đủ: `{ groupId, optionId, labelSnapshot, priceDelta, quantity, childGroups }`.
   - Khi gửi lên `POST /api/orders`, `WireSerializer` chịu trách nhiệm chuyển đổi sang đúng contract hiện tại mà `createOrder()`, `writeDetailedOrder()`, POS và máy in bill đang tiêu thụ — **đảm bảo tương thích ngược 100%**.

3. **WASM-First Single Pricing Source:**
   - Dùng trực tiếp adapter [pricing-wasm.ts](file:///Users/duccao/Documents/benmi-order/frontend/shared/infra/pricing-wasm.ts).
   - Nếu thiết bị khách quá cũ không khởi tạo được WebAssembly → Circuit Breaker tự động chuyển về Legacy Flow ngay khi boot, **không tự viết lại bản sao công thức tính giá bằng JS** để tránh logic drift.

4. **Checkout & Payment State Machine (Chống mất đơn / trùng đơn):**
   ```mermaid
   stateDiagram-v2
       [*] --> IDLE
       IDLE --> VALIDATING: Bấm Đặt hàng
       VALIDATING --> IDLE: Lỗi thiếu chọn/giờ/bàn
       VALIDATING --> SUBMITTING: Hợp lệ (gắn Idempotency-Key)
       SUBMITTING --> RECOVERABLE_ERROR: Lỗi mạng / 5xx / Price Changed
       SUBMITTING --> PAYMENT_REDIRECTING: LINE Pay URL trả về
       SUBMITTING --> SUCCEEDED: Cash / Counter / Add-on thành công
       PAYMENT_REDIRECTING --> RECONCILING: Quay lại từ LINE Pay
       RECONCILING --> SUCCEEDED: Xác nhận thanh toán OK
       RECONCILING --> RECOVERABLE_ERROR: Chưa hoàn tất / Hủy thanh toán
       RECOVERABLE_ERROR --> SUBMITTING: Thử lại (giữ nguyên Idempotency-Key)
       SUCCEEDED --> [*]: Xóa draft & reset Idempotency-Key
   ```
   - Mọi state quan trọng (`cartSnapshot`, `idempotencyKey`, `pendingOrderId`, `paymentSession`) được persist vào `sessionStorage` theo `tenantId`, chịu được tình trạng iOS/Android LINE LIFF kill tab khi chuyển sang app LINE Pay.

---

## 3. Hệ Thống Bảo Vệ An Toàn 6 Lớp (Defense-in-Depth)

Đây là phần cốt lõi để đảm bảo quá trình chuyển đổi đạt mức **tuyệt đối an toàn**:

| Lớp bảo vệ | Cơ chế cụ thể | Mục tiêu ngăn chặn |
| :--- | :--- | :--- |
| **1. Golden Corpus Replay** | Trích xuất bộ test vector từ đơn hàng thật (đã ẩn danh PII) phủ đủ các loại quán: Unified options, Legacy modifiers, Category bundles, Multi-portion, Dine-in, Takeaway add-on, Scheduled pickup, Delivery, Đa ngôn ngữ. Chạy tự động trong CI. | Ngăn regression trên edge-case của các quán đặc thù mà test tay không bao giờ phủ hết. |
| **2. Silent Shadow Mode** | Chạy lõi v2 **im lặng trong nền** song song với UI cũ trên production. So sánh từng đồng `total`, `discount`, `lineTotals` và serialized payload trước khi gửi đơn. Không bao giờ chặn hay làm chậm khách hàng (`try/catch` + `queueMicrotask`). | Phát hiện 100% sai lệch logic trên traffic thật trước khi 1 khách hàng nào thấy UI mới. |
| **3. Backend Idempotency & Authoritative Price Guard** | Bắt buộc header/field `idempotency_key` trên `POST /api/orders` (unique index trong D1 hoặc KV lock 5 phút). Backend (`benmi-pricing-rs`) luôn là nguồn quyết định giá cuối cùng; nếu lệch giá client > 0, trả `409 PRICE_MISMATCH` kèm chi tiết mới để UI yêu cầu khách xác nhận lại. | Ngăn tuyệt đối việc trừ tiền sai, tạo 2 đơn khi mạng chập chờn hoặc khách bấm đúp. |
| **4. Per-Tenant Feature Flag (Zero Hardcoding)** | Dùng cơ chế sẵn có [tenantHasFeature()](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/types/tenant.ts#L131) với 2 cờ trong `tenant_config.features`: `checkout_v2_shadow` và `checkout_v2`. | Kiểm soát bán kính ảnh hưởng chính xác theo từng quán (multi-tenant chuẩn 1,000+ quán). |
| **5. Kill-Switch 2 Tầng (< 5 giây)** | **(a) Global KV Kill-Switch:** Key `system:flags:checkout_v2_disabled` trả trong `/api/bootstrap` tắt v2 toàn hệ thống ngay lập tức không cần deploy.<br>**(b) Client Circuit Breaker:** `ErrorBoundary` + `window.onerror` trong vùng v2 tự động unmount v2, khôi phục DOM legacy và báo telemetry nếu crash. | Nếu có sự cố không lường trước trên 1 dòng máy/iOS/LINE version lạ, khách hàng vẫn đặt được món ngay lập tức. |
| **6. Strict SLOs & Auto-Stop Criteria** | Giám sát real-time theo `checkout_version: "v1" | "v2"` trên Worker logs & telemetry. Dừng mở rộng hoặc kích hoạt Kill-Switch ngay nếu chạm ngưỡng đỏ. | Không để lỗi âm ỉ gây sụt giảm tỷ lệ chuyển đổi đơn hàng. |

---

## 4. Lộ Trình Triển Khai Theo Từng Lát Cắt (Phased Rollout)

Không gộp 7,200 dòng vào một đợt phát hành. Chia thành **5 Phase** với các cổng chặn (Hard Gates) bắt buộc:

### Phase 0: Safety Harness & Backend Guardrails (1–2 tuần)
- [ ] **Backend Idempotency Hardening:** Kiểm tra và hoàn thiện xử lý `idempotency_key` trong `createOrder()` ([orders.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/modules/orders.ts#L431)) và `executeAppendOrderInternal()`, trả về đúng đơn hàng đã tạo nếu retry trùng key.
- [ ] **Global Kill-Switch & Feature Flag:** Đọc `system:flags:checkout_v2_disabled` từ KV `ORDER_STATE` và gắn cờ `checkoutV2Mode: "off" | "shadow" | "active"` vào payload `/api/bootstrap`.
- [ ] **Telemetry Endpoint:** Thêm endpoint nhẹ `POST /api/telemetry/checkout-event` (rate-limited, non-blocking) để ghi nhận `shadow_diff`, `circuit_breaker_tripped`, `checkout_funnel_error`.
- [ ] **Golden Corpus Suite:** Xây bộ test tự động từ snapshot các loại menu/đơn thật (ít nhất 30–50 kịch bản đại diện mọi tổ hợp tính năng).
- **Hard Gate qua Phase 1:** `npm run test:release` xanh 100%, test idempotency retry 5 lần song song chỉ tạo đúng 1 đơn và 1 phiên LINE Pay.

### Phase 1: Pure Domain Core + Shadow Mode (2 tuần)
- [ ] Xây dựng `frontend/apps/client-order/core/`:
  - `catalog-normalizer.ts` (Legacy + Unified → Canonical).
  - `cart-engine.ts` (Pure reducer, immutable snapshot, multi-portion, bundle).
  - `pricing-bridge.ts` (Bọc [pricing-wasm.ts](file:///Users/duccao/Documents/benmi-order/frontend/shared/infra/pricing-wasm.ts)).
  - `wire-serializer.ts` (Xuất payload khớp 100% legacy `createOrder`).
- [ ] Gắn **Shadow Diff Runner** vào `index.html`, bật `checkout_v2_shadow` trên Staging trước, sau đó bật cho 10–20% quán trên Production.
- **Hard Gate qua Phase 2 (BẮT BUỘC):**
  - **0% Price Mismatch** (`total`, `discount`, `lineTotals`) trên tối thiểu **1,000 phiên thực tế** hoặc **7 ngày liên tục**.
  - **0% Serialization Diff** trên các trường bắt buộc của đơn hàng.
  - Không làm tăng latency UI (Shadow chạy async < 5ms).

### Phase 2: Strangler Slice 1 — Customization & Bundle Modal (2 tuần)
- [ ] Xây dựng React UI cho modal tùy biến món, chọn nhiều phần (multi-portion) và bundle builder, tái sử dụng CSS gốc từ `styles/client/*.css` để đạt 100% UI parity.
- [ ] Tích hợp qua bridge có **Circuit Breaker** (lỗi mount/runtime tự động fallback về `client-customizations.js` / `client-option-groups.js`).
- [ ] Kiểm thử chéo trên thiết bị thật: **iOS Safari / LINE LIFF**, **Android Chrome / LINE LIFF**, và Desktop guest login.
- **Hard Gate qua Phase 3:** Visual regression & E2E Playwright pass trên cả `zh-TW` và `vi`; chạy ổn định ở nhóm quán pilot ít nhất 5–7 ngày không có circuit-breaker event.

### Phase 3: Strangler Slice 2 — Cart Drawer, Checkout & Payment State Machine (2–3 tuần)
- [ ] Xây dựng Cart Drawer, Checkout Sheet (Dine-in table, Takeaway add-on, Scheduled pickup/operating shifts, Delivery details, Store closed guard, LINE Pay redirect & `payment-result` reconciliation).
- [ ] Tích hợp `CheckoutStateMachine` với persistence chống reload WebView.
- [ ] **Canary Rollout theo 4 sóng (Waves):**
  - **Wave 1 (Staging + Quán nội bộ):** Toàn bộ flow cash + LINE Pay sandbox + in bill POS.
  - **Wave 2 (1–2 quán pilot đơn giản):** Quán đã dùng Unified Option Groups, takeaway/dine-in cơ bản — theo dõi 7 ngày.
  - **Wave 3 (5–10 quán phức tạp):** Quán có bundle, multi-portion, scheduled pickup, delivery, đa ngôn ngữ, lưu lượng cao — theo dõi 7–14 ngày.
  - **Wave 4 (25% → 50% → 100%):** Tăng dần theo lô sau mỗi 48–72 giờ nếu mọi chỉ số xanh.

### Phase 4: Decommission Legacy & Dọn Nợ Kiến Trúc (1–2 tuần)
- [ ] Sau khi 100% quán chạy v2 ổn định tối thiểu **14 ngày liên tục** với 0 sự cố nghiêm trọng:
  - Gỡ bỏ `js/client-checkout.js`, `js/client-cart.js`, `js/client-customizations.js`, `js/client-option-groups.js`, `js/bundle-builder-v2.js` khỏi `index.html`.
  - Gỡ Shadow Diff Runner.
  - Tách gọn các vòng lặp import backend (`bootstrap.ts ↔ option-groups.ts ↔ menu.ts`) trong một đợt riêng sau khi frontend đã sạch.

---

## 5. Ngưỡng Cảnh Báo & Quy Trình Rollback (SLOs & Rollback Playbook)

### Ngưỡng kích hoạt Rollback ngay lập tức (Red-Line Triggers)
Kích hoạt rollback ngay nếu bất kỳ điều kiện nào xảy ra ở nhóm quán đang bật `checkout_v2`:
1. **Price Mismatch > 0** (bất kỳ đơn nào client tính khác server).
2. **Checkout Conversion Rate** (Cart → Order Created) giảm **> 1.5%** so với baseline 7 ngày cùng khung giờ.
3. **Client Circuit Breaker / Uncaught Error Rate > 0.2%** tổng phiên mở menu.
4. **Duplicate Order** hoặc **LINE Pay Reconcile Failure** tăng bất thường so với v1.
5. Báo cáo từ POS/nhà bếp về **thiếu/sai tùy chọn món** trên bill in hoặc LINE Flex receipt.

### Thao tác Rollback (Không cần Deploy)
- **Rollback 1 quán (10 giây):** Gỡ `"checkout_v2"` khỏi `tenant_config.features` của quán đó và gọi `invalidateBootstrapCache(tenantId, env)`.
- **Rollback toàn hệ thống (< 5 giây):** Đặt KV `ORDER_STATE` key `system:flags:checkout_v2_disabled = "1"`. Mọi phiên tải `/api/bootstrap` lập tức chạy lại 100% legacy JS.

---

## 6. Rủi Ro Chính & Cách Hóa Giải

| Rủi ro | Mức độ | Cách hóa giải trong thiết kế |
| :--- | :--- | :--- |
| **LINE LIFF WebView cũ (Android/iOS) không chạy được WASM hoặc JS mới** | Cao | Vite đã build target `es2019 / chrome79 / safari13.1`. Thêm feature-detect `typeof WebAssembly === 'object'` trước khi kích hoạt v2; nếu không hỗ trợ hoặc init WASM lỗi → tự động fallback legacy im lặng. |
| **Độ phình bundle làm chậm thời gian mở menu trong LIFF** | Trung bình | Code-split: chỉ tải chunk `checkout-v2` lazy sau khi menu đầu tiên đã render (FCP không bị ảnh hưởng), đặt ngân sách `< 45KB gzipped` cho core checkout. |
| **Xung đột với `staff-order` trên cùng `index.html`** | Trung bình | Cổng kiểm tra cứng `if (window.isStaffOrderMode) return;` ở đầu bootstrap v2 — hai chế độ hoàn toàn cách ly. |
| **Chế độ Dual-Maintenance quá lâu (vừa sửa bug v1 vừa viết v2)** | Trung bình | Đóng băng tính năng mới trên v1 trong thời gian Phase 2–3 (chỉ nhận hotfix P0), giữ mỗi lát cắt ngắn 2 tuần để sớm hoàn tất cutover. |
