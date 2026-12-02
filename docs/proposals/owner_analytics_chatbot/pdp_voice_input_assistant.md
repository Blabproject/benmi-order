# PDP: Hỗ Trợ Voice Input (Speech-to-Text) Cho POS AI Assistant

**Trạng thái:** Đã chốt thiết kế qua `/grill-me` (2026-12-02)  
**Phạm vi:** POS AI Operations & Analytics Assistant (`orders.html` / `PosAnalyticsChatDrawer.tsx` + Cloudflare Worker `benmi-worker-official` + Android Capacitor `apps/android-pos`)

---

## 1. Các Quyết Định Đã Chốt Qua `/grill-me`

1. **Phạm vi & Chiều giao tiếp**:
   - Chỉ làm **Voice Input (Speech-to-Text)** cho **POS AI Assistant** (`PosAnalyticsChatDrawer.tsx`).
   - Câu trả lời của AI giữ nguyên dạng **text + highlight cards + Confirmation Card** như hiện tại (không cần TTS đọc loa).
2. **Động cơ Speech-to-Text (STT)**:
   - Dùng **Server-side Cloudflare Workers AI Whisper** (`@cf/openai/whisper-large-v3-turbo`, ~$0.0005 / phút audio) qua binding `env.AI` có sẵn — hoạt động đồng nhất trên Chrome, iPadOS Safari, Desktop Tauri và Android POS Capacitor WebView.
3. **Luồng thao tác UX (Safety-First trong môi trường quầy/bếp ồn)**:
   - **Tap-to-record**: Chạm nút Micro (`>= 48px`) để bắt đầu ghi âm -> Chạm **Dừng & Chuyển chữ** (hoặc nút **Hủy** nếu lỡ bấm nhầm).
   - **Review trước khi gửi**: Văn bản nhận diện tự điền vào ô chat `<input>` để chủ quán liếc kiểm tra/sửa nhanh 1 giây rồi mới bấm **Gửi**. Tuyệt đối không auto-send hay auto-confirm.
4. **Xử lý Ngôn Ngữ & Ngữ Cảnh Thực Đơn**:
   - **Auto-detect ngôn ngữ** (không truyền cứng `language` để nhận được cả Tiếng Việt, 繁體中文, hoặc câu nói pha trộn tên món).
   - Tự động bật **`vad_filter: true`** (lọc khoảng lặng / tiếng ồn nền quầy bếp).
   - Tự động chèn danh sách rút gọn tên món & danh mục thực đơn hiện tại của quán (tối đa ~40–60 tên) vào **`initial_prompt`** để Whisper phiên âm chuẩn tên món riêng (`雞胸肉`, `雞軟骨`, `無骨鳳爪`, `松阪豬`...).
5. **Đóng gói, Quota & Giới hạn Kỹ thuật**:
   - Gộp sẵn trong package **`ai_analytics_assistant`** (không tách flag mới).
   - Giới hạn ghi âm: tối đa **30 giây / lượt** (tự ngắt + gửi chuyển chữ khi chạm 30s) và tối đa **2 MB** audio payload.
   - **Không trừ `analytics_chat_daily_quota`** ở bước nhận diện giọng (chỉ áp dụng rate limit **10 lần/phút** + cap **100 lượt transcribe/ngày/quán** trên KV để chống spam). Quota chat LLM chỉ trừ khi người dùng thực sự bấm Gửi.
6. **Tương thích Đa Thiết bị & Android POS APK**:
   - Web POS hỗ trợ chọn MIME động tương thích cả Chromium (`audio/webm;codecs=opus` / `audio/webm`) và Apple iPadOS Safari (`audio/mp4`), hiển thị rõ ràng trạng thái xin quyền mic / lỗi không có mic.
   - Bổ sung sẵn `<uses-permission android:name="android.permission.RECORD_AUDIO" />` và `<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />` vào [AndroidManifest.xml](file:///Users/duccao/Documents/benmi-order/apps/android-pos/android/app/src/main/AndroidManifest.xml) để các bản build Android APK sau hỗ trợ mic WebView trực tiếp (chưa cần build APK ngay trong đợt này).

---

## 2. Kiến Trúc End-to-End

```mermaid
sequenceDiagram
    participant Staff as Chủ quán / POS UI
    participant Media as Browser MediaRecorder
    participant Worker as Worker /api/analytics/chat/transcribe
    participant D1 as D1 (menu_items, categories)
    participant Whisper as Workers AI (@cf/openai/whisper-large-v3-turbo)

    Staff->>Media: Chạm nút Micro (>=48px)
    Media-->>Staff: Đếm giờ 00:00 -> tối đa 00:30 + nút Hủy / Dừng
    Staff->>Media: Chạm Dừng
    Media->>Worker: POST audio (Base64/binary <= 2MB) + X-Tenant-ID + PIN Session
    Worker->>Worker: Check package 'ai_analytics_assistant' + KV rate/daily voice cap
    Worker->>D1: Đọc tối đa ~50 tên món/danh mục làm initial_prompt
    Worker->>Whisper: env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio, initial_prompt, vad_filter: true })
    Whisper-->>Worker: { text }
    Worker-->>Staff: { ok: true, text } -> Điền vào ô chat <input>
    Staff->>Worker: Kiểm tra nhanh -> Bấm Gửi -> Đi qua Clef + Chat flow hiện có
```

### A. Backend (`benmi-worker-official`)
1. **Endpoint mới**: `POST /api/analytics/chat/transcribe`
   - Khai báo trong `PROTECTED_POS_ROUTES` tại [pos-session.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/modules/pos-session.ts) và route ở [index.ts](file:///Users/duccao/Documents/benmi-order/benmi-worker-official/src/index.ts).
   - Xác thực gói `isAnalyticsChatEnabled(tenantCtx)` (403 `ANALYTICS_CHAT_DISABLED`).
   - Giới hạn body size `<= 2 MB` (hỗ trợ cả `multipart/form-data` hoặc JSON `{ audio_base64, mime_type }` -> decode an toàn, 400 nếu rỗng, 413 nếu vượt 2 MB).
   - Rate-limit KV: `analytics:voice_rl:{tenantId}:{minBucket}` (10/phút) và `analytics:voice_quota:{tenantId}:{todayTw}` (100/ngày).
   - Xây `initial_prompt` từ `fetchCatalogMenuRows(env.DB, tenantId)` (lấy tối đa 50 tên danh mục + món ăn, giới hạn ~450 ký tự để tối ưu latency & prompt budget của Whisper).
   - Gọi `env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: audioBase64, task: 'transcribe', initial_prompt, vad_filter: true })`.
   - Trả `{ ok: true, text, voice_quota_remaining_today }` với `Cache-Control: no-store`.

### B. Frontend POS (`frontend/apps/pos/PosAnalyticsChatDrawer.tsx` & `pos-analytics-chat.css`)
1. **Thanh nhập liệu Footer (Tablet-first `>= 48px`)**:
   - Thêm nút **MicIcon** (`48x48px`) bên cạnh ô `<input>` (ẩn gọn nếu trình duyệt không hỗ trợ `navigator.mediaDevices?.getUserMedia` / `MediaRecorder`).
   - Khi đang ghi âm (`recording`): footer chuyển sang thanh ghi âm rõ ràng (chấm đỏ nhấp nháy dùng CSS + bộ đếm `00:05 / 00:30` + nút **Hủy** `48px` + nút **Xong** `48px`, toàn bộ icon dùng Lucide/Feather stroke SVG MIT).
   - Khi đang nhận diện (`transcribing`): hiển thị spinner gọn `"Đang chuyển giọng nói..."` / `"語音辨識中..."`.
   - Khi nhận về `text`: chèn vào `input` (nối khoảng trắng nếu đang có sẵn chữ) và focus vào ô input để người dùng bấm **Gửi** hoặc chỉnh 1-2 ký tự nếu cần.
   - Bắt lỗi rõ ràng bằng I18N (`zh-TW` & `vi`): từ chối quyền mic, không tìm thấy micro, ghi âm quá ngắn, hoặc lỗi mạng/quota.

### C. Android POS Capacitor (`apps/android-pos`)
- Bổ sung `RECORD_AUDIO` và `MODIFY_AUDIO_SETTINGS` trong [AndroidManifest.xml](file:///Users/duccao/Documents/benmi-order/apps/android-pos/android/app/src/main/AndroidManifest.xml).

---

## 3. Kế Hoạch Kiểm Thử
- **Backend (`scripts/test-analytics-chat.cjs`)**:
  - Test `handleAnalyticsChatTranscribe`: check package gate, payload > 2MB (413), empty payload (400), KV rate limit / daily cap (không trừ `analytics:quota`), xây dựng `initial_prompt` đúng theo tenant từ D1, và trích `response.text` từ Whisper mock.
  - Check route protection trong `pos-session.ts`.
- **Frontend (`vitest` & static check)**:
  - Render & tương tác nút mic, I18N đủ 2 bộ từ điển `zh-TW` và `vi`, `npm run typecheck:frontend`, `npm run check`, `npm run build`.
- **Live trên `dev`**:
  - Deploy lên `platform-worker-dev` + `dev.benmi-order.pages.dev`, test gọi `/api/analytics/chat/transcribe` với file audio thật/mẫu trên Workers AI `@cf/openai/whisper-large-v3-turbo`.
