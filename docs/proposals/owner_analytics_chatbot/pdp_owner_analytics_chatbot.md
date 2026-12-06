# PDP: Owner Analytics AI Chatbot (New)

- **Status:** Draft / Proposed
- **Author:** Principal Engineering
- **Target System:** `benmi-worker-official` (Cloudflare Workers + D1 + KV + Workers AI + AI Gateway + Durable Objects) & POS Dashboard (`orders.html`)
- **Multi-Tenant Feature Flag:** `ai_analytics_assistant` (cấu hình qua `tenant_config.features`, không hardcode theo tenant)

---

## 1. Executive Summary & Objectives

### Problem Statement
Chủ quán F&B trên nền tảng Benmi hiện có thể xem báo cáo tĩnh trong POS (`GET /api/reports/items-analytics`, `GET /api/orders/history-summary`), nhưng khi cần trả lời các câu hỏi kinh doanh nhanh và đa chiều — ví dụ:
- *"Hôm nay doanh thu so với hôm qua tăng hay giảm bao nhiêu %?"*
- *"Tuần này top 5 món bán chạy nhất và topping nào khách gọi nhiều nhất?"*
- *"Khung giờ nào đông khách nhất cuối tuần để xếp thêm nhân viên?"*
- *"Tháng này khách trả tiền mặt hay LINE Pay nhiều hơn?"*

chủ quán phải tự bấm lọc nhiều màn hình, tự so sánh và tự tính toán.

### Goals (In-Scope)
1. **100% Cloudflare-Native Architecture (Zero External Infra Required):** Tận dụng tối đa hạ tầng đang có (`Workers`, `D1`, `KV`, `Cron Triggers`, `Workers AI`, `AI Gateway`, và `Agents SDK / Durable Objects` ở Phase 2).
2. **Strict Multi-Tenant Security (Zero Cross-Tenant Leakage):** Tuyệt đối không cho LLM tự sinh SQL chạy vào D1. Toàn bộ số liệu đi qua Semantic Tool Layer với `tenant_id` được ép cứng từ server-side session (`pos-session.ts`).
3. **Deterministic Accuracy:** Mọi phép toán (tổng, trung bình AOV, % tăng trưởng, tỷ lệ huỷ) được tính bằng TypeScript/SQL xác định trước khi trả JSON cho LLM diễn giải.
4. **Scale-Ready for 1,000+ Tenants:** Truy vấn dữ liệu ngắn hạn (1–7 ngày) dưới `300ms` và dài hạn (1–12 tháng) dưới `50ms` nhờ bảng **D1 Daily Rollup** cập nhật định kỳ qua Cron Trigger.
5. **Bilingual POS Parity (`zh-TW` & `vi`):** Hiểu và trả lời tự nhiên bằng ngôn ngữ của chủ quán (tiếng Việt hoặc tiếng Trung phồn thể), tuân thủ thiết kế tối giản Tablet-first trên `orders.html`.

### Non-Goals (Out-of-Scope for v1)
- Không cho phép chatbot thực hiện hành động ghi/sửa dữ liệu (đổi giá món, hủy đơn, tắt món) — chatbot **chỉ đọc (Read-Only)**.
- Không tích hợp external Data Warehouse (BigQuery, ClickHouse, Snowflake) trong giai đoạn hiện tại.
- Không dự báo tồn kho nguyên liệu (BOM/Inventory) do schema hiện tại chưa quản lý định lượng nguyên liệu.

---

## 2. Context & Current Architecture

Hệ thống hiện tại đã có sẵn gần như toàn bộ mảnh ghép nền tảng trong `benmi-worker-official`:

- **Bindings & Triggers** tại [cloudflare.config.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/cloudflare.config.ts):
  - `AI: bindings.ai()` (Cloudflare Workers AI đã được bind sẵn cho `dev`, `staging`, `production`).
  - `DB: bindings.d1(...)` (`blab-db-dev`, `blab-db-test`, `blab-db-production`).
  - `ORDER_STATE: bindings.kv(...)` (Edge cache).
  - `triggers.scheduled({ schedule: "* * * * *" })` (Cron Trigger đã hoạt động).
  - `OPENROUTER_API_KEY` và `GROQ_API_KEY` đã có trong Secrets Store (dùng làm fallback provider tùy chọn qua AI Gateway nếu cần).
- **Analytics Repository** tại [report.repository.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/repositories/report.repository.ts):
  - Đã có `getItemAnalytics(tenantId, startUtcIso, endUtcIso)` tổng hợp từ `order_items`, `orders`, `channel_label`, `dining_option`, và phân tích `optionsBreakdown` từ `selected_options`.
- **Auth & Tenant Context**:
  - [pos-session.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/modules/pos-session.ts) bảo vệ các route POS qua `PROTECTED_POS_ROUTES` và `requirePosSessionIfEnabled()`.
  - [tenant.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/types/tenant.ts) quản lý `TenantContext` (`features`, `locale`, `operatingHours`).
- **D1 Migrations**: Hiện đang ở migration `0099_order_delivery_details.sql`.

**Hạn chế của kiến trúc hiện tại nếu gọi trực tiếp cho Chatbot:**
1. `getItemAnalytics()` đang quét trực tiếp `order_items JOIN orders` theo khoảng thời gian. Nếu chủ quán hỏi *"Doanh thu cả năm nay theo từng tháng"*, câu query quét hàng trăm nghìn dòng `order_items` có thể chạm giới hạn CPU/latency của D1.
2. Chưa có tầng Semantic Tools chuẩn hóa (so sánh kỳ trước, phân tích khung giờ cao điểm, cơ cấu phương thức thanh toán từ bảng `payments`).
3. Chưa có cơ chế quản lý hội thoại nhiều lượt (multi-turn context) và giới hạn chi phí token/lượt hỏi theo từng tenant.

---

## 3. Proposed Architecture

### 3.1. Overview & System Diagram

Kiến trúc tách bạch thành **4 lớp độc lập**:
1. **Channel Layer:** Chat Drawer trên POS (`orders.html`) — và mở rộng sang LINE OA Owner Bot mà không đổi logic lõi.
2. **Orchestration Layer:** `AnalyticsChatService` (Phase 1: Stateless Worker + KV session history; Phase 2: Cloudflare Agents SDK trên Durable Objects hỗ trợ WebSocket streaming & SQLite memory).
3. **LLM Gateway Layer:** **Cloudflare AI Gateway** bọc ngoài **Workers AI** (mặc định) và có thể định tuyến dự phòng sang model mạnh hơn (Gemini Flash / Claude Haiku / OpenRouter) theo cấu hình mà không sửa code nghiệp vụ.
4. **Semantic Analytics & Data Layer:** Bộ **Read-Only Tools** kiểm soát chặt tham số, tự quy đổi múi giờ/ngày kinh doanh của quán, đọc nóng từ `orders`/`order_items`/`payments` (dữ liệu hôm nay) và đọc nhanh từ **D1 Rollup Tables** (dữ liệu ngày cũ).

```mermaid
graph TD
    Owner["Chủ quán (POS orders.html / LINE OA)"] -->|"POST /api/analytics/chat (Bearer POS Session)"| Worker["benmi-worker-official"]
    Worker -->|"1. Verify Session & Feature Flag"| Auth["pos-session.ts (Ép tenant_id)"]
    Auth -->|"2. Rate Limit & Quota Check"| Quota["D1 / KV Quota Guard"]
    Quota -->|"3. Orchestrate Tool-Calling Loop (Max 3 steps)"| Orch["AnalyticsChatOrchestrator / DO Agent"]
    Orch -->|"4. LLM Inference + Cache + Logs"| AIGW["Cloudflare AI Gateway"]
    AIGW -->|"Primary (Cloudflare-native)"| WAI["Workers AI (Llama 3.3 / Qwen 2.5)"]
    AIGW -.->|"Optional Fallback (Complex Query)"| Ext["Gemini Flash / OpenRouter"]
    Orch -->|"5. Execute Read-Only Semantic Tools"| Tools["AnalyticsToolRegistry"]
    Tools -->|"Cache Hit (5-15m)"| KV[("KV: ORDER_STATE")]
    Tools -->|"Today / Live Data"| D1Live[("D1: orders / order_items / payments")]
    Tools -->|"Historical (> 1 day)"| D1Rollup[("D1: daily_tenant_sales / daily_item_sales")]
    Cron["Cron Trigger (scheduled)"] -->|"Aggregate Hourly & EOD"| D1Rollup
```

---

### 3.2. Database Schema Updates (D1 Rollup & Audit Tables)

Migration mới: `benmi-worker-official/migrations/0100_analytics_rollup_and_chat_quota.sql`

```sql
-- 1. Tổng hợp doanh thu theo ngày kinh doanh & kênh (giảm 99% chi phí đọc lịch sử)
CREATE TABLE IF NOT EXISTS analytics_daily_sales (
  tenant_id TEXT NOT NULL,
  business_date TEXT NOT NULL,           -- YYYY-MM-DD theo múi giờ quán (VD: Asia/Taipei)
  channel_id TEXT NOT NULL DEFAULT 'direct',
  dining_option TEXT NOT NULL DEFAULT 'takeaway', -- dine_in | takeaway | delivery
  completed_orders INTEGER NOT NULL DEFAULT 0,
  cancelled_orders INTEGER NOT NULL DEFAULT 0,
  gross_revenue REAL NOT NULL DEFAULT 0,
  discount_total REAL NOT NULL DEFAULT 0,
  net_revenue REAL NOT NULL DEFAULT 0,
  cash_revenue REAL NOT NULL DEFAULT 0,
  digital_revenue REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, business_date, channel_id, dining_option)
);

CREATE INDEX IF NOT EXISTS idx_analytics_daily_sales_tenant_date
  ON analytics_daily_sales (tenant_id, business_date);

-- 2. Tổng hợp hiệu suất theo món & ngày (trả lời "món hot / món ế" trong <10ms)
CREATE TABLE IF NOT EXISTS analytics_daily_items (
  tenant_id TEXT NOT NULL,
  business_date TEXT NOT NULL,
  item_name TEXT NOT NULL,
  category_name TEXT NOT NULL DEFAULT '',
  total_quantity INTEGER NOT NULL DEFAULT 0,
  total_sales REAL NOT NULL DEFAULT 0,
  order_appearances INTEGER NOT NULL DEFAULT 0,
  top_options_json TEXT,                 -- JSON map top 10 options: {"Ít đá": 42, "Thêm trứng": 19}
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, business_date, item_name)
);

CREATE INDEX IF NOT EXISTS idx_analytics_daily_items_tenant_date
  ON analytics_daily_items (tenant_id, business_date, total_quantity DESC);

-- 3. Tổng hợp mật độ đơn theo khung giờ (0-23)
CREATE TABLE IF NOT EXISTS analytics_hourly_traffic (
  tenant_id TEXT NOT NULL,
  business_date TEXT NOT NULL,
  hour_of_day INTEGER NOT NULL,          -- 0..23 theo giờ địa phương quán
  completed_orders INTEGER NOT NULL DEFAULT 0,
  net_revenue REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, business_date, hour_of_day)
);

-- 4. Checkpoint đồng bộ rollup & Nhật ký sử dụng AI theo tenant (cost governance)
CREATE TABLE IF NOT EXISTS analytics_rollup_checkpoints (
  tenant_id TEXT PRIMARY KEY,
  last_rolled_date TEXT NOT NULL,
  last_run_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_chat_usage (
  tenant_id TEXT NOT NULL,
  usage_date TEXT NOT NULL,              -- YYYY-MM-DD
  request_count INTEGER NOT NULL DEFAULT 0,
  tool_calls_count INTEGER NOT NULL DEFAULT 0,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, usage_date)
);
```

> **Lưu ý thiết kế:** Toàn bộ bảng rollup đều dùng `INSERT ... ON CONFLICT DO UPDATE` (idempotent upsert), đảm bảo Cron chạy lại nhiều lần không bao giờ bị trùng hoặc sai số.

---

### 3.3. KV Cache Key Structure (`ORDER_STATE`)

| Key Pattern | TTL | Mục đích |
| :--- | :--- | :--- |
| `analytics:tool:{tenantId}:{toolName}:{sha256(params)}` | `300s` (5 phút) với dữ liệu có chứa hôm nay; `3600s` (1 giờ) với dữ liệu quá khứ thuần | Tránh query D1 lặp lại khi chủ quán hỏi nối tiếp về cùng một khoảng thời gian |
| `analytics:chat:{tenantId}:{sessionId}` | `1800s` (30 phút) | Lưu tối đa 6 lượt hội thoại gần nhất (Phase 1 trước khi chuyển sang Durable Object SQLite) |

---

### 3.4. Semantic Tool Contracts (Read-Only)

LLM chỉ được phép gọi đúng **5 tool** dưới đây. Mọi khoảng ngày đều ở định dạng `YYYY-MM-DD` theo giờ địa phương của quán (Worker tự inject `current_local_date` và `tenant_timezone` vào system prompt, sau đó tự convert sang UTC range ở tầng repository).

#### Tool 1: `get_sales_summary`
- **Mục đích:** Doanh thu, số đơn hoàn thành/hủy, giá trị trung bình đơn (AOV), phân tách kênh & tại chỗ/mang về.
- **Input Schema:**
  ```json
  {
    "type": "object",
    "properties": {
      "start_date": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" },
      "end_date": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" },
      "group_by": { "type": "string", "enum": ["none", "day", "channel", "dining_option"], "default": "none" }
    },
    "required": ["start_date", "end_date"]
  }
  ```
- **Output (Deterministic):** `{ total_revenue, completed_orders, cancelled_orders, cancel_rate_pct, avg_order_value, breakdown: [...] }`

#### Tool 2: `get_item_rankings`
- **Mục đích:** Top món bán chạy (món hot), món bán chậm (món ế), và tùy chọn/topping phổ biến nhất.
- **Input Schema:**
  ```json
  {
    "type": "object",
    "properties": {
      "start_date": { "type": "string" },
      "end_date": { "type": "string" },
      "sort_by": { "type": "string", "enum": ["quantity", "revenue"], "default": "quantity" },
      "order": { "type": "string", "enum": ["desc", "asc"], "default": "desc" },
      "limit": { "type": "integer", "minimum": 1, "maximum": 20, "default": 5 },
      "include_options": { "type": "boolean", "default": false }
    },
    "required": ["start_date", "end_date"]
  }
  ```

#### Tool 3: `compare_periods`
- **Mục đích:** So sánh hai khoảng thời gian (hôm nay vs hôm qua, tuần này vs tuần trước, tháng này vs tháng trước). Code tự tính chênh lệch tuyệt đối và `%`.
- **Input Schema:**
  ```json
  {
    "type": "object",
    "properties": {
      "current_start": { "type": "string" },
      "current_end": { "type": "string" },
      "previous_start": { "type": "string" },
      "previous_end": { "type": "string" }
    },
    "required": ["current_start", "current_end", "previous_start", "previous_end"]
  }
  ```
- **Output:** `{ current, previous, delta: { revenue_diff, revenue_pct, orders_diff, orders_pct, aov_diff, aov_pct } }`

#### Tool 4: `get_hourly_traffic`
- **Mục đích:** Khung giờ cao điểm / thấp điểm (0h–23h) để tối ưu ca làm việc.
- **Input Schema:** `{ start_date, end_date }`
- **Output:** `{ peak_hours: [...], quiet_hours: [...], hourly_series: [{ hour, orders, revenue }] }`

#### Tool 5: `get_payment_breakdown`
- **Mục đích:** Đối soát doanh thu theo phương thức thanh toán (Tiền mặt, LINE Pay, v.v.) dựa trên bảng `payments` và `orders`.
- **Input Schema:** `{ start_date, end_date }`

> **Guardrail khoảng thời gian:** Mọi tool đều chặn `end_date - start_date > 366 ngày` ở tầng validator trước khi chạm D1.

---

### 3.5. API Endpoint Contract

Thêm route mới vào `PROTECTED_POS_ROUTES` trong [pos-session.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/modules/pos-session.ts):
- `POST /api/analytics/chat`
- `GET /api/analytics/chat/suggestions` (trả về 4–6 câu hỏi gợi ý nhanh theo ngôn ngữ POS `zh-TW` / `vi`, giúp chủ quán bấm 1 chạm trên iPad không cần gõ nhiều).

#### `POST /api/analytics/chat`
**Request:**
```json
{
  "session_id": "pos_9f8e7d6c",
  "message": "Tuần này món nào bán chạy nhất và doanh thu tăng bao nhiêu so với tuần trước?",
  "locale": "vi"
}
```

**Response (`200 OK`):**
```json
{
  "ok": true,
  "session_id": "pos_9f8e7d6c",
  "reply": "Trong 7 ngày gần đây (25/11–01/12), doanh thu đạt 48,500元 (+12.4% so với tuần trước) với 214 đơn hoàn thành...",
  "highlights": [
    { "label": "Doanh thu tuần này", "value": "48,500", "delta": "+12.4%" },
    { "label": "Top 1 món bán chạy", "value": "Bánh mì thập cẩm", "sub": "86 phần" }
  ],
  "tools_used": ["compare_periods", "get_item_rankings"],
  "data_freshness": "live",
  "quota_remaining_today": 47
}
```

---

### 3.6. Frontend Integration (POS `orders.html` — Tablet-First)

Tuân thủ [ui-design-principles.md](file:///Users/duccao/Documents/benmi-order/.agents/rules/ui-design-principles.md):
- **Vị trí:** Một nút SVG mảnh (Lucide `sparkles` / `bar-chart-3`, kích thước chạm `>= 48px`) trên thanh header của tab Báo cáo trong `orders.html`, mở ra **Slide-over Drawer** bên phải (`width: 420px` trên iPad/Desktop, full-screen trên Mobile).
- **Quick Prompt Chips:** 4 chip chạm nhanh (`>= 48px` height): *"Doanh thu hôm nay"*, *"Top 5 món hot tuần này"*, *"So sánh với hôm qua"*, *"Giờ cao điểm"*.
- **Highlight Cards:** Hiển thị mảng `highlights` dạng thẻ số liệu tối giản phía trên câu trả lời chữ để chủ quán liếc nhanh trong 2 giây.
- **I18N đầy đủ:** Khai báo 100% key cho cả `I18N["zh-TW"]` (tiếng Trung phồn thể thuần túy) và `I18N["vi"]`.
- **Cache Busting:** Bump `?v=YYYYMMDD_analytics_chat_v1` cho CSS/JS tương ứng trong `orders.html`.

---

## 4. Migration & Rollout Strategy

### Rollout Phases
1. **Phase 0 — Silent Rollup Backfill (Zero User Impact):**
   - Apply migration `0100_analytics_rollup_and_chat_quota.sql`.
   - Kích hoạt Cron Job chạy tổng hợp lùi dần (backfill 90 ngày gần nhất theo từng batch tenant nhỏ để không chiếm CPU Worker) và cập nhật định kỳ mỗi 15 phút.
   - Chạy script đối chiếu `SUM(analytics_daily_sales.net_revenue)` vs query trực tiếp từ `orders` (sai số yêu cầu `= 0`).
2. **Phase 1 — Internal Canary (Feature Flag):**
   - Bật feature flag `ai_analytics_assistant` chỉ cho `blab_demo` trên `staging` -> `production`.
   - Theo dõi độ chính xác gọi tool trên 50 câu hỏi mẫu (song ngữ `vi` + `zh-TW`), latency P95, và chi phí token trên Cloudflare AI Gateway Dashboard.
3. **Phase 2 — Controlled Beta & GA:**
   - Bật cho 5–10 quán thử nghiệm, thu thập log các câu hỏi chatbot chưa trả lời được để bổ sung tool mới (nếu có).
   - Nâng cấp tầng session từ KV sang **Cloudflare Agents SDK (Durable Objects)** khi cần WebSocket streaming và lịch sử chat dài hạn.

### Rollback Plan
- **Trigger:** Sai lệch số liệu > 0%, latency P95 > 8s, hoặc lỗi 5xx > 2% trên `/api/analytics/chat`.
- **Action (< 30 giây):** Tắt feature flag `ai_analytics_assistant` trong `tenant_config.features` (hoặc kill-switch env var `ANALYTICS_CHAT_ENABLED="false"`). Toàn bộ POS và luồng đặt món không bị ảnh hưởng do tính năng tách biệt hoàn toàn.

---

## 5. Alternatives Considered & Trade-offs

### 5.1. Tool Calling vs. Text-to-SQL
| Tiêu chí | Semantic Tool Calling (Chọn) | Text-to-SQL trực tiếp |
| :--- | :--- | :--- |
| **An toàn Multi-tenant** | Tuyệt đối (`tenant_id` ép cứng ở code) | Rủi ro cao (prompt injection / sai `WHERE`) |
| **Độ chính xác nghiệp vụ** | 100% khớp báo cáo POS | Dễ sai status đơn, múi giờ, làm tròn |
| **Độ linh hoạt câu hỏi** | Trả lời tốt ~90% câu hỏi F&B chuẩn | Trả lời được câu hỏi ad-hoc lạ |
| **Hiệu năng D1** | Được index & rollup kiểm soát | Dễ sinh full-table scan làm chậm POS |

### 5.2. 100% Workers AI vs. AI Gateway Hybrid
- **100% Workers AI (`env.AI`):** Rẻ nhất, 100% nằm trong mạng Cloudflare, không cần API key bên thứ ba. Phù hợp làm mặc định cho các câu hỏi 1–2 tool.
- **AI Gateway Hybrid (Chọn):** Vẫn dùng **Cloudflare AI Gateway** làm cổng duy nhất (100% Cloudflare control plane). Mặc định gọi **Workers AI** (VD: `@cf/meta/llama-3.3-70b-instruct-fp8-fast` hoặc `@cf/qwen/qwen2.5-72b-instruct`). Nếu phát hiện model Workers AI trả về tool-call lỗi JSON hoặc chất lượng tiếng Việt/`zh-TW` chưa đạt, chuyển cấu hình route trong AI Gateway sang Gemini Flash / OpenRouter (key đã có sẵn trong `cloudflare.config.ts`) mà **không cần sửa code**.

### 5.3. D1 Rollup Tables vs. External OLAP (BigQuery / ClickHouse)
- Ở quy mô 1,000 quán (~100–300 đơn/quán/ngày), bảng `analytics_daily_sales` chỉ phát sinh ~2,000–3,000 dòng/ngày toàn hệ thống (~1 triệu dòng/năm) — D1 xử lý thừa sức trong `< 10ms` với chi phí gần như bằng 0.
- Chỉ cần cân nhắc đẩy lịch sử sang **Cloudflare R2 (Parquet)** hoặc OLAP ngoài khi vượt mốc > 50 triệu dòng rollup.

---

## 6. Cross-Cutting Concerns

### Security & Tenant Isolation
1. **Auth Boundary:** Endpoint bắt buộc đi qua `requirePosSessionIfEnabled()` (chỉ tài khoản POS/Owner đã xác thực PIN hoặc Staff session mới được gọi).
2. **Zero LLM-Controlled Scope:** Tool signature không có tham số `tenant_id`. Orchestrator truyền `tenantCtx.tenantId` trực tiếp từ closure đã xác thực.
3. **Prompt Injection Mitigation:**
   - Dữ liệu tên món (`item_name`) và ghi chú từ DB được gói trong block JSON thuần, system prompt chỉ rõ mọi nội dung bên trong tool output chỉ là dữ liệu, không phải chỉ thị.
   - Giới hạn tối đa `3` vòng tool-calling / 1 request để chống vòng lặp vô hạn.
4. **Rate Limiting & Quota:**
   - Giới hạn tốc độ: `10 requests / phút / tenant` (dùng cơ chế rate limit hiện có).
   - Giới hạn ngày theo gói cước: VD `50 câu hỏi / ngày / tenant` lưu tại `analytics_chat_usage`.

### Observability
- **Structured Logs** (Cloudflare Workers Logs đã bật sẵn trong `cloudflare.config.ts`):
  ```json
  {
    "event": "analytics_chat_completed",
    "trace_id": "req_...",
    "tenant_id": "...",
    "locale": "vi",
    "model": "workers-ai/llama-3.3-70b",
    "tools_used": ["get_sales_summary"],
    "tool_latency_ms": 24,
    "llm_latency_ms": 1420,
    "cache_hit": false
  }
  ```
- **AI Gateway Analytics:** Theo dõi tập trung tỷ lệ cache hit, token usage, lỗi 429/5xx, và chi phí ước tính theo tháng.

### Performance
- Dữ liệu **ngày hôm nay** đọc trực tiếp từ `orders`/`order_items` (đã có `idx_orders_tenant_created` và `idx_orders_tenant_status`).
- Dữ liệu **từ hôm qua trở về trước** đọc từ `analytics_daily_sales` / `analytics_daily_items`.
- Khi khoảng thời gian trải dài cả quá khứ lẫn hôm nay (VD: *"7 ngày qua"*), Tool tự gộp `Rollup (6 ngày trước) + Live (hôm nay)` ở tầng TypeScript — vừa chính xác real-time, vừa siêu nhanh.

---

## 7. Step-by-Step Execution Plan

- [ ] **PR 1 — Database & Rollup Pipeline:**
  - Tạo migration `benmi-worker-official/migrations/0100_analytics_rollup_and_chat_quota.sql`.
  - Viết `src/modules/analytics-rollup.ts` và hook vào handler `scheduled()` trong `src/index.ts`.
  - Viết script backfill an toàn + đối chiếu số liệu.
- [ ] **PR 2 — Semantic Analytics Tools:**
  - Mở rộng [report.repository.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/repositories/report.repository.ts) với 5 hàm đọc kết hợp `Rollup + Live`: `getSalesSummary`, `getItemRankings`, `comparePeriods`, `getHourlyTraffic`, `getPaymentBreakdown`.
  - Thêm KV cache wrapper và unit test đối chiếu toán học.
- [ ] **PR 3 — AI Chat Orchestrator & API Endpoint:**
  - Cấu hình AI Gateway binding/endpoint trong [cloudflare.config.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/cloudflare.config.ts).
  - Tạo `src/modules/analytics-chat.ts` (tool-calling loop, system prompt song ngữ `zh-TW`/`vi`, quota guard).
  - Đăng ký `POST /api/analytics/chat` và `GET /api/analytics/chat/suggestions` vào `PROTECTED_POS_ROUTES` trong [pos-session.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/modules/pos-session.ts).
- [ ] **PR 4 — POS Dashboard UI (`orders.html`):**
  - Thêm Analytics Chat Drawer (Tablet-first, quick prompt chips, highlight cards, I18N `zh-TW`/`vi`).
  - Bump cache-buster `?v=...` trong `orders.html` và chạy `npm run check`.
- [ ] **PR 5 (Optional Scale) — Agents SDK & LINE Owner Digest:**
  - Chuyển session chat sang Durable Objects (Cloudflare Agents SDK) cho WebSocket streaming.
  - Bổ sung Cron gửi tóm tắt doanh thu cuối ngày qua LINE cho chủ quán.

---

## 8. Verification & Test Plan

### Automated Verification
1. **Unit Tests (Tool Math & Isolation):**
   - Test `comparePeriods` (chia cho 0 khi kỳ trước = 0, số âm, làm tròn).
   - Test `Rollup + Live merge` đảm bảo không bị tính đúp ngày ranh giới (midnight boundary theo múi giờ quán).
   - Test **Tenant Isolation**: gọi tool với session của `tenant_a` nhưng truyền chuỗi prompt yêu cầu xem dữ liệu `tenant_b` -> xác nhận chỉ đọc đúng `tenant_a`.
2. **Frontend Static Check:**
   - Chạy `npm run check` để kiểm tra cú pháp, trùng biến global và I18N keys trong `orders.html`.
3. **Release Gate:**
   - Chạy `npm run test:release` trước khi merge vào `staging` / `main`.

### Manual Verification (Staging)
1. Chạy bộ 20 câu hỏi kiểm thử (10 tiếng Việt, 10 tiếng Trung phồn thể) qua `curl`:
   ```bash
   curl -X POST "https://platform-worker-staging.thuanmnc.workers.dev/api/analytics/chat?tenant_id=blab_demo" \
     -H "Authorization: Bearer <POS_SESSION_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{"session_id":"test_1","message":"Tuần này 5 món nào bán chạy nhất và doanh thu so với tuần trước ra sao?","locale":"vi"}'
   ```
2. So sánh từng con số trong phản hồi của chatbot với kết quả từ `GET /api/reports/items-analytics` trên cùng khoảng thời gian — yêu cầu khớp tuyệt đối `100%`.
3. Kiểm tra giao diện Chat Drawer trên iPad viewport (ngang & dọc), xác nhận kích thước nút chạm `>= 48px` và chuyển đổi ngôn ngữ `zh-TW` <-> `vi` không bị pha trộn ngôn ngữ.
