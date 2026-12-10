# PDP: Unified 4-Layer Order & Sub-Order (`order_rounds`) Architecture

## 1. Executive Summary & Objectives

### Problem Statement
Hiện tại, luồng gọi thêm món mang đi (`takeaway_add_ons`) đã giải quyết tốt bài toán thêm món cho đơn mang đi chưa thanh toán, nhưng đang tồn tại 4 giới hạn kiến trúc khi mở rộng ra các loại đơn khác (`dine_in`, `delivery`, `pre_order`, `staff`):
1. **Gắn cứng theo kênh (`takeaway`)**: Bảng `takeaway_add_ons` và các trigger trong [0105_takeaway_add_ons.sql](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/migrations/0105_takeaway_add_ons.sql) lọc cứng `o.dining_option = 'takeaway'`. Nếu mở rộng sang tại bàn hoặc giao hàng sẽ phải lặp lại logic hoặc tách thêm bảng con.
2. **Tách đôi mô hình giữa Đợt 1 và Đợt gọi thêm**: Đợt 1 ghi thẳng vào `order_detail_snapshots` + `order_items`, còn đợt 2+ đi qua `takeaway_add_ons` rồi khi `ACCEPTED` mới sao chép sang `order_detail_snapshots` + `order_items`.
3. **Ép cứng 1 sub-đơn `PENDING` trên toàn hệ thống**: Unique index `takeaway_one_pending` chặn khách gửi tiếp đợt mới khi quán chưa kịp duyệt đợt trước, dù một số quán/kênh (như tại bàn hoặc mang đi hẹn giờ xa) muốn cho phép gửi nhiều đợt liên tiếp.
4. **Ràng buộc thanh toán 1:1 (`payments`)**: [0075_line_pay_v4.sql](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/migrations/0075_line_pay_v4.sql#L19) đặt `UNIQUE(tenant_id, order_key)` và trigger `payment_order_money_guard` khóa toàn bộ đơn ngay khi có 1 bản ghi thanh toán, chặn kịch bản khách thanh toán trước đợt 1 rồi gọi thêm đợt 2 và trả phần chênh lệch.

### Goals (In-Scope)
- **Kiến trúc 4 tầng thống nhất**: `orders` → `order_rounds` (sub-đơn) → `order_items` → `payments`, áp dụng chung cho mọi loại đơn (`takeaway`, `dine_in`, `delivery`, `staff`).
- **Bật/tắt theo từng kênh ở cấp Tenant (1,000+ Multi-Tenant, Zero Hardcoding)**: Hỗ trợ toàn bộ các loại đơn, quyền bật/tắt gọi thêm cho từng `dining_option` được cấu hình qua `tenant_config`.
- **Quy tắc duyệt thống nhất (đã chốt)**:
  - Mọi kênh do **khách gửi** (`takeaway`, `dine_in`, `delivery`) khi đơn gốc đang `NEW` sẽ gộp thẳng vào đơn gốc (`AUTO_ACCEPTED`); khi đơn gốc đã `ACCEPTED` sẽ tạo sub-đơn ở trạng thái `PENDING` chờ POS duyệt.
  - Sub-đơn do **nhân viên tạo trên POS** (`staff`) mặc định `AUTO_ACCEPTED`.
  - Đơn gốc **giữ nguyên cột hiện tại trên POS** (không đẩy ngược về `NEW`, chỉ hiển thị badge và đếm chuông báo); khóa gọi thêm trên **mọi kênh** khi đơn đạt `DONE` trở đi hoặc đã có `payments`.
  - Cho phép nhiều sub-đơn `PENDING` liên tiếp (mặc định tối đa `5` đợt `PENDING`/đơn, cấu hình được); POS hỗ trợ duyệt từng đợt hoặc bấm **"Nhận tất cả"**.
- **Vòng đời in ấn & bếp độc lập cho từng sub-đơn**: Mỗi đợt là 1 kitchen ticket độc lập (`print_state`, `kitchen_state`), không bao giờ in trùng món cũ.
- **Zero-Downtime Migration trên Cloudflare D1**: Làm thẳng kiến trúc Unified `order_rounds` theo chuỗi PR 1 → PR 4 (Dual-Write → Multi-Pending Backend → POS/LIFF UI → Multi-Channel Rollout), giữ tương thích 100% với Rust Pricing Engine (`pricing-core`) và `order_detail_snapshots`.

### Non-Goals (Out-of-Scope)
- Không viết lại thuật toán tính giá trong `benmi-pricing-rs/crates/pricing-core`.
- Không tách bảng `order_item_modifiers` ngay trong giai đoạn đầu (tiếp tục dùng JSON snapshot `selected_options` để tối ưu tốc độ đọc trên SQLite/D1).

---

## 2. Context & Current Architecture

Hiện trạng các bảng cốt lõi trong D1:
- [0005_create_orders_table.sql](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/migrations/0005_create_orders_table.sql): Bảng `orders` chứa thông tin đơn, `total_amount`, `order_content`, `status`.
- [0032_create_order_items.sql](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/migrations/0032_create_order_items.sql): Bảng `order_items` đã có cột `round_number`, nhưng chưa có FK `round_id` trỏ về bảng sub-đơn.
- [0069_order_detail_snapshots.sql](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/migrations/0069_order_detail_snapshots.sql): Bảng `order_detail_snapshots` lưu bản chụp bất biến theo `detail_revision` (sử dụng bởi [order-detail.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/modules/order-detail.ts)).
- [0105_takeaway_add_ons.sql](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/migrations/0105_takeaway_add_ons.sql): Bảng `takeaway_add_ons` đóng vai trò sub-đơn riêng cho mang đi, bị giới hạn 1 `PENDING` qua `takeaway_one_pending`.
- [0075_line_pay_v4.sql](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/migrations/0075_line_pay_v4.sql): Bảng `payments` có `UNIQUE(tenant_id, order_key)` và khóa toàn bộ `orders` / `order_items` / `order_detail_snapshots` khi đã tạo thanh toán.

---

## 3. Proposed Architecture

### Overview: 4-Layer Unified Model

```mermaid
erDiagram
    ORDERS ||--o{ ORDER_ROUNDS : "has 1..N sub-orders"
    ORDER_ROUNDS ||--o{ ORDER_ITEMS : "contains immutable items"
    ORDERS ||--o{ ORDER_DETAIL_SNAPSHOTS : "audit & read projection"
    ORDERS ||--o{ PAYMENTS : "1..N payments (initial + delta)"
    ORDER_ROUNDS }o--o{ PAYMENTS : "covered via payment_round_links"

    ORDERS {
        text key PK
        text tenant_id
        text display_key
        text dining_option
        text status
        real total_amount
        int revision
        int detail_revision
        int round_count
    }

    ORDER_ROUNDS {
        text id PK
        text tenant_id
        text order_key FK
        int round_number
        text round_type
        text source
        text approval_state
        text kitchen_state
        text print_state
        real round_total
        text operation_id
        text request_hash
        text input_json
        text round_json
        int submitted_revision
        int decision_revision
        text reason
        int created_at
        int decided_at
    }

    ORDER_ITEMS {
        int id PK
        text tenant_id
        text order_key FK
        text round_id FK
        int round_number
        text item_id
        text item_name
        int quantity
        real unit_price
        real subtotal
        text selected_options
        int voided_at
    }

    PAYMENTS {
        text id PK
        text tenant_id
        text order_key FK
        int amount
        text status
        text payment_scope
    }
```

### Luồng xử lý thống nhất theo Policy (Zero Hardcoding)

```mermaid
flowchart LR
    Client["Client (LIFF / Table QR / Staff POS)"] --> Submit["POST /orders/{id}/rounds"]
    Submit --> Policy["Resolve Tenant Round Policy<br/>(dining_option + order.status)"]
    Policy -->|"source = staff_pos<br/>hoặc order.status = NEW"| AutoAccept["INSERT order_rounds (AUTO_ACCEPTED)<br/>+ order_items + snapshot + print=QUEUED"]
    Policy -->|"Khách gửi khi order.status = ACCEPTED<br/>(takeaway / dine_in / delivery)"| Pending["INSERT order_rounds (PENDING)<br/>(check max_pending_rounds <= 5)"]
    Pending --> PosReview["POS Review (Accept / Decline / Accept All)"]
    PosReview -->|Accept| Merge["UPDATE order_rounds -> ACCEPTED<br/>+ order_items + snapshot + print=QUEUED"]
    PosReview -->|Decline| Decline["UPDATE order_rounds -> DECLINED<br/>+ LINE Push Notification"]
```

### Detailed Design

#### 1. Layer 1 — `orders` (Aggregate Root)
Giữ nguyên vai trò **1 lần phục vụ / 1 mã nhận hàng / 1 bàn**:
- `display_key` duy nhất cho khách đọc tại quầy hoặc nhân viên tìm bàn.
- `total_amount`: chỉ phản ánh **tổng tiền đã được xác nhận** (`approval_state IN ('AUTO_ACCEPTED', 'ACCEPTED')`), không bị nhiễu bởi các sub-đơn đang `PENDING` hoặc `DECLINED`.
- `revision`: optimistic concurrency counter tăng mỗi khi đổi trạng thái đơn hoặc quyết định sub-đơn.

#### 2. Layer 2 — `order_rounds` (Unified Sub-Orders / Tickets)
Thay thế dần `takeaway_add_ons` bằng bảng dùng chung cho **mọi loại đơn và mọi đợt (kể cả đợt 1)**:

```sql
CREATE TABLE order_rounds (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_key TEXT NOT NULL REFERENCES orders(key) ON DELETE CASCADE,
  round_number INTEGER, -- 1 cho đợt đầu; gán tuần tự (2, 3...) khi AUTO_ACCEPTED/ACCEPTED
  round_type TEXT NOT NULL CHECK (round_type IN ('INITIAL', 'ADD_ON', 'STAFF_ADJUST')),
  source TEXT NOT NULL CHECK (source IN ('customer_liff', 'table_qr', 'staff_pos', 'system')),
  approval_state TEXT NOT NULL CHECK (approval_state IN ('AUTO_ACCEPTED', 'PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED')),
  kitchen_state TEXT NOT NULL DEFAULT 'WAITING_APPROVAL'
    CHECK (kitchen_state IN ('WAITING_APPROVAL', 'QUEUED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED')),
  print_state TEXT CHECK (print_state IN ('QUEUED', 'CLAIMED', 'SENT', 'UNKNOWN')),
  print_claim TEXT,
  print_device TEXT,
  print_claimed_at INTEGER,
  round_total REAL NOT NULL CHECK (round_total >= 0),
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  submitted_revision INTEGER NOT NULL,
  decision_revision INTEGER,
  input_json TEXT NOT NULL CHECK (json_valid(input_json)),
  round_json TEXT NOT NULL CHECK (json_valid(round_json)),
  reason TEXT,
  created_by TEXT, -- LINE userId hoặc staffId
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  UNIQUE (tenant_id, operation_id),
  UNIQUE (tenant_id, order_key, round_number)
);

CREATE INDEX idx_order_rounds_order ON order_rounds(tenant_id, order_key, created_at);
CREATE INDEX idx_order_rounds_pending ON order_rounds(tenant_id, approval_state, created_at)
  WHERE approval_state = 'PENDING';
CREATE INDEX idx_order_rounds_print ON order_rounds(tenant_id, print_state, decided_at)
  WHERE print_state IS NOT NULL;
```

> [!TIP]
> **Không đặt `UNIQUE INDEX` ép 1 `PENDING` ở tầng DB.** Thay vào đó, ràng buộc số lượng `PENDING` tối đa (`max_pending_rounds = 1` hoặc `5` hoặc không giới hạn) được kiểm tra theo `tenant_config` ở tầng application (kết hợp `revision` guard trong D1 batch). Nhờ vậy, khi một quán muốn cho khách gọi thêm nhiều đợt liên tiếp, chỉ cần đổi cấu hình chứ không phải chạy migration sửa index.

#### 3. Layer 3 — `order_items` (Line Items gắn theo `round_id`)
- Thêm cột `round_id TEXT` và `voided_at INTEGER`, `void_reason TEXT` vào `order_items`.
- Chỉ insert `order_items` khi `order_rounds` đạt `AUTO_ACCEPTED` hoặc `ACCEPTED` (đảm bảo báo cáo doanh số theo món từ `order_items` không bao giờ đếm nhầm món chưa duyệt / bị từ chối).
- Khi nhân viên hủy món sau khi đã vào bếp, đánh dấu `voided_at` thay vì `DELETE` để giữ dấu vết đối soát.

#### 4. Layer 4 — `payments` (Hỗ trợ Multi-Payment / Delta Payment)
Trong giai đoạn hiện tại (`payments` có `UNIQUE(tenant_id, order_key)`), đơn đã thanh toán sẽ khóa gọi thêm. Để hỗ trợ **gọi thêm sau khi đã thanh toán đợt đầu** (rất phổ biến với cả mang đi trả trước LINE Pay lẫn tại bàn trả theo đợt):
- Giai đoạn mở rộng sẽ bỏ `UNIQUE(tenant_id, order_key)` trên `payments` và bổ sung bảng liên kết:
  ```sql
  CREATE TABLE payment_round_links (
    tenant_id TEXT NOT NULL,
    payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    round_id TEXT NOT NULL REFERENCES order_rounds(id) ON DELETE RESTRICT,
    allocated_amount INTEGER NOT NULL CHECK (allocated_amount > 0),
    PRIMARY KEY (tenant_id, payment_id, round_id)
  );
  ```
- Lúc đó trigger bảo vệ tiền sẽ đổi từ *"khóa toàn bộ `orders` nếu có payment"* sang *"khóa sửa/xóa các `order_rounds` đã được gắn `payment_round_links`"* — tức là Round 1 đã thanh toán thì bất biến tuyệt đối, còn Round 2 mới vẫn có thể tạo và thu tiền bổ sung độc lập!

#### 5. Config-Driven Policy trong `tenant_config` (Multi-Tenant)
Mọi hành vi bật/tắt theo kênh được khai báo trong cấu hình JSON của tenant (cùng quy tắc chung: khách gửi gộp khi `NEW`, chờ duyệt `PENDING` khi `ACCEPTED`, khóa khi `DONE`; tối đa 5 `PENDING` mặc định; khóa sau khi thanh toán):

```json
{
  "round_policies": {
    "takeaway": {
      "allow_add_on": true,
      "allowed_order_statuses": ["NEW", "ACCEPTED"],
      "approval_mode": "manual_after_accept",
      "max_pending_rounds": 5,
      "allow_add_on_after_payment": false
    },
    "dine_in": {
      "allow_add_on": true,
      "allowed_order_statuses": ["NEW", "ACCEPTED"],
      "approval_mode": "manual_after_accept",
      "max_pending_rounds": 5,
      "allow_add_on_after_payment": false
    },
    "delivery": {
      "allow_add_on": false,
      "allowed_order_statuses": ["NEW", "ACCEPTED"],
      "approval_mode": "manual_after_accept",
      "max_pending_rounds": 5,
      "allow_add_on_after_payment": false
    }
  }
}
```

#### 6. Unified API Contract
Thay vì endpoint riêng cho từng kênh, thống nhất dưới 1 nhóm tài nguyên `rounds`:
- Khách hàng: `POST /api/customer/orders/:orderId/rounds` (tương thích `/add-ons`)
- POS đọc hàng đợi chờ duyệt & in: `GET /api/pos/order-rounds` (tương thích `/api/pos/takeaway-add-ons`)
- POS duyệt 1 sub-đơn hoặc duyệt tất cả: `PATCH /api/pos/orders/:orderId/rounds/:roundId` và `POST /api/pos/orders/:orderId/rounds/accept-all` (tương thích `/add-ons/*`)
- POS xác nhận in phiếu bếp: `POST /api/pos/order-rounds/:roundId/print`.

---

## 4. Migration & Rollout Strategy (Zero-Downtime trên D1)

### Phase 1: Additive Schema (An toàn 100%, không ảnh hưởng traffic)
- Tạo migration `0106_unified_order_rounds.sql` thêm bảng `order_rounds`, `orders.add_on_owner`, và các cột `order_items.round_id`, `voided_at`, `void_reason`; gỡ unique index `takeaway_one_pending`.

### Phase 2: Dual-Write (Shadow Write)
- Khi tạo đơn mới (`orders.ts` / `order-detail-write.ts`), ngoài ghi `orders` + `order_detail_snapshots` + `order_items`, ghi đồng thời Round 1 (`INITIAL`, `AUTO_ACCEPTED`) vào `order_rounds` trong cùng 1 `env.DB.batch([...])`.
- Khi gửi/duyệt `takeaway_add_ons`, ghi song song sang `order_rounds` cùng `id` và `operation_id`.

### Phase 3: Read Cutover & Multi-Channel Expansion
- LIFF & POS đọc danh sách sub-đơn từ `order_rounds` (fallback an toàn về `takeaway_add_ons` nếu thiếu bảng/cột).
- Hỗ trợ nhiều sub-đơn `PENDING` trên cả LIFF (giữ nút `+ 加點`, footer cộng tổng tất cả `PENDING`) và POS (hiển thị danh sách từng đợt chờ duyệt + nút "Nhận tất cả").
- Mở `round_policies` cho `dine_in` / `delivery` theo `tenant_config` (`features`: `takeaway_add_ons`, `dine_in_add_ons`, `delivery_add_ons`).

### Phase 4: Payment 1:N Evolution (PR độc lập khi cần trả thêm sau thanh toán)
- Thêm `payment_round_links`, nới `UNIQUE(tenant_id, order_key)` và cập nhật trigger bảo vệ theo từng `round_id`.

### Phase 5: Decommission Legacy Table
- Sau khi toàn bộ đơn cũ đã hoàn tất và ổn định 2–4 tuần, ngừng ghi vào `takeaway_add_ons` và giữ read-only hoặc archive.

### Rollback Plan
- Có thể tắt feature từng kênh hoặc quay lại đọc `takeaway_add_ons` nhờ Dual-Write mà không làm gián đoạn đơn đang xử lý.

---

## 5. Alternatives Considered & Trade-offs

| Phương án | Ưu điểm | Nhược điểm | Kết luận |
| :--- | :--- | :--- | :--- |
| **A. Unified `order_rounds` (Đề xuất)** | 1 bảng duy nhất cho mọi kênh (`takeaway`, `dine_in`, `delivery`, `staff`), hỗ trợ nhiều `PENDING`, tách sạch vòng đời in bếp & thanh toán. | Cần lộ trình Dual-Write để chuyển đổi an toàn. | **Chọn làm kiến trúc dài hạn** |
| **B. Giữ `takeaway_add_ons` + thêm `dine_in_add_ons`...** | Nhanh lúc đầu cho 1 kênh. | Nhân bản bảng, trigger, API, UI POS và hàng đợi in theo từng kênh; khó bảo trì ở quy mô 1,000+ quán. | Loại |
| **C. Tạo row `orders` con với `parent_order_key`** | Tái sử dụng bảng `orders`. | Phức tạp hóa `display_key`, dễ đếm trùng doanh thu/số lượng đơn, khóa chéo trạng thái cha-con khi thanh toán. | Loại |
| **D. Tạm gỡ `takeaway_one_pending` trước (Tactical)** | Chỉ sửa nhỏ trên `takeaway_add_ons` + POS/LIFF. | Vẫn gắn tên/scope với `takeaway`, tốn công làm 2 lần khi mở đa kênh. | Đã loại — chọn làm thẳng **Phương án A (`order_rounds`)** |

---

## 6. Cross-Cutting Concerns

- **Security & Multi-Tenant Isolation**: Mọi query, index và `UNIQUE` constraint trên `order_rounds` đều bắt đầu bằng `tenant_id`. Xác thực chủ đơn qua LINE token đã verify.
- **Atomicity & Concurrency (Cloudflare D1)**: Mọi thao tác `Accept` / `Accept All` / `Auto-Accept` chạy trong 1 `env.DB.batch([...])` duy nhất: kiểm tra `revision` → cập nhật `order_rounds` → ghi `order_detail_snapshots` → cập nhật `orders` → ghi `order_items` (với `round_id`) → ghi LINE notification outbox.
- **Performance**: Query danh sách đơn đang chạy dùng `idx_order_rounds_pending`, giữ độ trễ đọc D1 thấp và không làm phình KV bootstrap cache.
- **Observability**: Log có cấu trúc `[OrderRound]` / `[TakeawayAddOn]` mang `{ tenantId, order, requestId, event }`.

---

## 7. Step-by-Step Execution Plan

- [x] **PDP & Thiết kế**: Hoàn thiện và lưu PDP tại `docs/proposals/unified_order_rounds/PDP.md`.
- [ ] **PR 1 (Schema & Core Module)**: Tạo migration `0106_unified_order_rounds.sql`, viết module `order-rounds.ts` kèm policy resolver từ `tenant_config`, bật Dual-Write với `order-detail-write.ts` và `takeaway-add-ons.ts`.
- [ ] **PR 2 (Multi-Pending Backend + API)**: Mở endpoint `/api/customer/orders/:id/rounds`, `/api/pos/order-rounds`, `accept-all`, hỗ trợ `max_pending_rounds = 5` và kiểm tra tổng `max_per_order` xuyên suốt các đợt `PENDING`.
- [ ] **PR 3 (POS & LIFF Multi-Round UI)**: Cập nhật POS hiển thị nhiều sub-đơn chờ duyệt + nút "Nhận tất cả" + cập nhật LIFF giữ nút `+ 加點` và cộng tổng các đợt `PENDING` ở footer.
- [ ] **PR 4 (Mở rộng kênh `dine_in` / `delivery`)**: Hỗ trợ policy theo từng kênh qua `tenant_config`, kiểm thử E2E đa kênh và deploy staging.

---

## 8. Verification & Test Plan

- **Automated**:
  - SQLite integration tests (`tests/test_takeaway_add_ons.cjs`, `tests/test_customer_my_orders.cjs`): Dual-write `order_rounds`, `order_items.round_id`, multi-pending up to 5 + `ADD_ON_LIMIT_REACHED`, `accept-all` atomic merge, `dine_in` add-on flow, lock at `DONE`.
  - Browser E2E (`tests/test_customer_my_orders_browser.cjs` trên WebKit + Chromium): 2 đợt `PENDING` cùng lúc -> footer cộng tổng chính xác và vẫn hiển thị nút `+ 加點`.
  - Static & build checks: `npm --prefix benmi-worker-official run check`, `npm run check:cache-busters`, `npm run test:frontend-scope`, `npm run build`.
- **Manual / Staging**:
  - Apply D1 migration lên `blab-db-test`, push `staging`, deploy `platform-worker-staging`, verify `staging.benmi-order.pages.dev`, chạy `npm run test:smoke:staging`.
