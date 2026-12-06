# Blab Brand Guidelines v1.0

> Cập nhật lần cuối: 2026-12-06  
> Trạng thái: Official Baseline  
> Phạm vi áp dụng: `blabfood.app` (Landing), `explore.blabfood.app` (Marketplace), `pos.blabfood.app` (POS Dashboard), `order.blabfood.app` (Customer Menu fallback & attribution), `blab-admin` (Admin Console), hóa đơn in nhiệt & vật phẩm QR tại bàn.

---

## Tổng quan nhanh (Quick Reference)

| Thành phần | Giá trị chuẩn |
| :--- | :--- |
| **Tên thương hiệu** | **Blab** (Nền tảng đặt món & POS cho F&B) |
| **Màu chủ đạo (Primary Anchor)** | **Blab Green** `#088924` |
| **Màu nhấn đậm (Hover / Header)** | **Deep Green** `#115C1E` |
| **Màu nền trang (Canvas)** | **Warm White** `#FBF8F5` |
| **Màu chữ chính (Ink)** | **Near Black** `#2C2C2C` |
| **Font hiển thị & Đa ngữ** | `Outfit` / `Inter` + `Noto Sans TC` / `PingFang TC` + `Be Vietnam Pro` |
| **Phong cách giao diện** | Tối giản, ấm áp (Warm Editorial), Tablet-First cho POS, Mobile-First cho LIFF |
| **Tính cách thương hiệu** | Tin cậy · Nhanh gọn · Chuyên nghiệp · Thân thiện ngành F&B |

---

## 1. Kiến trúc Thương hiệu & Hệ sinh thái Domain

Blab vận hành theo mô hình **B2B2C Multi-Tenant** (hỗ trợ cả nền tảng Blab lẫn thương hiệu riêng của từng quán đối tác):

| Điểm chạm | Domain / File | Vai trò thương hiệu |
| :--- | :--- | :--- |
| **Trang giới thiệu B2B** | `blabfood.app` (`landing.html`) | 100% nhận diện **Blab** (logo, bảng màu Blab, case study, CTA tư vấn). |
| **Sàn khám phá món ăn B2C** | `explore.blabfood.app` (`marketplace.html`) | Nền tảng **Blab** làm khung (header, bản đồ, filter), thẻ quán hiển thị logo và `brandColor` của từng quán. |
| **Hệ thống POS tại quầy** | `pos.blabfood.app` (`orders.html`) | Giao diện chuẩn **Blab POS** (hiện tên + logo quán khi đã ghép nối tenant; mặc định thương hiệu **Blab POS** khi chưa chọn quán). |
| **Thực đơn khách hàng (LIFF)** | `order.blabfood.app/<tenant>` (`index.html`) | **Ưu tiên thương hiệu quán** (tên quán, logo, `brandColor` của quán nếu cấu hình), kèm attribution tinh tế `Powered by Blab` ở chân trang / chân bill. |
| **Quản trị nội bộ** | `blab-admin` | 100% nhận diện **Blab Platform**. |

> **Quy tắc tách tên cũ (`Benmi` vs `Blab`):**  
> `Benmi` là một cửa hàng đối tác (tenant `benmi`), **không phải tên nền tảng**. Tuyệt đối không dùng `"Benmi"` làm tiêu đề, email, User-Agent hiển thị hay nhãn thương hiệu chung trên các giao diện mới.

---

## 2. Hệ thống Màu sắc (Color Palette)

### 2.1 Primary Color Palette (Bảng màu xanh chủ đạo)

Màu xanh **Blab Green (`#088924`)** đại diện cho sự tăng trưởng, vận hành mượt mà và tươi mới của ngành F&B — đủ nổi bật để đồng điệu với hệ sinh thái LINE nhưng trầm, sang và đạt chuẩn tương phản WCAG AA hơn hẳn màu xanh neon thuần.

| Tên token | Tên hiển thị | HEX | RGB | HSL | Mục đích sử dụng |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `--blab-green` | **Blab Green** | `#088924` | `rgb(8, 137, 36)` | `hsl(133, 89%, 28%)` | Nút CTA chính, trạng thái active, link nổi bật, badge thương hiệu. |
| `--blab-green-bright` | **Bright Green** | `#0CB230` | `rgb(12, 178, 48)` | `hsl(133, 88%, 37%)` | Chấm trạng thái "Đang mở / Live", đường viền focus, điểm nhấn gradient, icon trên nền tối. |
| `--blab-green-deep` | **Deep Green** | `#115C1E` | `rgb(17, 92, 30)` | `hsl(130, 69%, 21%)` | Trạng thái `:hover` của nút chính, chữ nhấn trên nền kem/be, tiêu đề thẻ nổi bật. |
| `--blab-green-darkest` | **Darkest Green** | `#094413` | `rgb(9, 68, 19)` | `hsl(130, 77%, 15%)` | Nền section tối (Hero/Contact/Footer cao cấp), chữ tương phản cao trên nền sáng. |

### 2.2 Warm Neutral Palette (Bảng màu trung tính tông ấm)

Sử dụng hệ trung tính thiên ấm (Hue ~30–32°) thay cho xám lạnh kỹ thuật để tạo cảm giác gần gũi, sạch sẽ và kích thích vị giác cho ứng dụng ẩm thực.

| Tên token | Tên hiển thị | HEX | RGB | HSL | Mục đích sử dụng |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `--blab-ink` | **Near Black** | `#2C2C2C` | `rgb(44, 44, 44)` | `hsl(0, 0%, 17%)` | Văn bản chính (H1–H4, tên món, số tiền), icon nét mảnh. Không dùng `#000000` thuần. |
| `--blab-white` | **White** | `#FFFFFF` | `rgb(255, 255, 255)` | `hsl(0, 0%, 100%)` | Nền thẻ (card), modal/dialog, chữ trên nền xanh đậm/đen. |
| `--blab-warm-white` | **Warm White** | `#FBF8F5` | `rgb(251, 248, 245)` | `hsl(30, 43%, 97%)` | Màu nền trang mặc định (Page Canvas) cho `landing`, `marketplace` và khung nền sáng. |
| `--blab-warm-cream` | **Warm Cream** | `#F9F3ED` | `rgb(249, 243, 237)` | `hsl(30, 50%, 95%)` | Nền section phụ xen kẽ, sidebar, vùng tóm tắt đơn hàng. |
| `--blab-warm-beige` | **Warm Beige** | `#F6EEE5` | `rgb(246, 238, 229)` | `hsl(32, 49%, 93%)` | Nền chip tag, trạng thái hover nhẹ của hàng/thẻ, khung ghi chú phụ. |
| `--blab-warm-gray` | **Warm Gray** | `#DDD6CE` | `rgb(221, 214, 206)` | `hsl(32, 18%, 84%)` | Đường viền (border), đường kẻ phân cách (`separator`), thanh track switch tắt. |
| `--blab-warm-gray-dark` | **Warm Gray Dark** | `#C5BEB7` | `rgb(197, 190, 183)` | `hsl(30, 11%, 75%)` | Placeholder input, icon trạng thái vô hiệu hóa (disabled), viền nhấn nhẹ. |

> **Lưu ý về chữ phụ (Muted Text):** `Warm Gray Dark` (`#C5BEB7`) dùng cho viền/placeholder/disabled; với chữ phụ mô tả cần đọc rõ trên nền trắng/kem, dùng biến pha trung tính đậm hơn (`#6E6862`) để đảm bảo độ tương phản đọc trên màn hình tablet quầy và điện thoại ngoài trời.

### 2.3 Semantic & Ecosystem Colors (Màu trạng thái & tích hợp)

| Vai trò | HEX | Quy tắc sử dụng |
| :--- | :--- | :--- |
| **Success (Hoàn tất / Mở cửa)** | `#088924` / `#0CB230` | Dùng chung hệ xanh Blab cho xác nhận thành công, đơn hoàn tất. |
| **Warning / Busy (Đang bận / Chờ xử lý)** | `#D97706` | Cảnh báo nhẹ, trạng thái quán bận, món sắp hết, badge cần chú ý. |
| **Error / Danger (Hết hàng / Hủy / Lỗi)** | `#DC2626` | Báo lỗi, hết món, nút từ chối/hủy đơn, đóng cửa khẩn cấp. |
| **Dine-in Accent (Tại bàn)** | `#7C3AED` | Phân biệt trực quan đơn **Tại bàn (Dine-in)** với đơn **Mang về** trên POS & LINE Flex. |
| **LINE Official Login (Ngoại lệ hệ sinh thái)** | `#06C755` | **Chỉ dùng** cho nút *"Đăng nhập bằng LINE"* hoặc badge nhận diện LINE Official Account, giúp tách biệt rõ nút hệ thống LINE với nút thương hiệu Blab (`#088924`). |

### 2.4 Kiểm tra tương phản (WCAG 2.1 Accessibility)

| Cặp màu (Chữ / Nền) | Tỷ lệ tương phản | Chuẩn WCAG | Hướng dẫn bắt buộc |
| :--- | :---: | :---: | :--- |
| `#FFFFFF` trên `#088924` (Blab Green) | **4.55 : 1** | **AA** | Đạt chuẩn cho nút CTA chính chữ trắng. |
| `#FFFFFF` trên `#115C1E` (Deep Green) | **8.16 : 1** | **AAA** | An toàn tuyệt đối cho nút hover, header bar. |
| `#FFFFFF` trên `#094413` (Darkest Green) | **11.36 : 1** | **AAA** | Tốt nhất cho banner tối, footer chữ trắng. |
| `#FFFFFF` trên `#0CB230` (Bright Green) | **2.83 : 1** | *Không đạt* | **CẤM** đặt chữ trắng nhỏ lên `#0CB230`. Chỉ dùng `#0CB230` cho dot, viền, icon hoặc đi cùng chữ tối `#094413` / `#2C2C2C`. |
| `#2C2C2C` trên `#FBF8F5` (Warm White) | **13.20 : 1** | **AAA** | Chuẩn đọc văn bản dài trên nền ấm. |
| `#115C1E` trên `#F6EEE5` (Warm Beige) | **7.10 : 1** | **AAA** | Chuẩn cho chữ trên chip/tag/pill nổi bật. |
| `#088924` trên `#FFFFFF` (White) | **4.55 : 1** | **AA** | Đạt chuẩn cho link và nhãn xanh trên thẻ trắng. |

### 2.5 CSS Design Tokens chuẩn (`:root`)

```css
:root {
  /* Primary Brand Greens */
  --blab-green: #088924;
  --blab-green-bright: #0CB230;
  --blab-green-deep: #115C1E;
  --blab-green-darkest: #094413;

  /* Warm Neutrals */
  --blab-ink: #2C2C2C;
  --blab-ink-muted: #6E6862;
  --blab-white: #FFFFFF;
  --blab-warm-white: #FBF8F5;
  --blab-warm-cream: #F9F3ED;
  --blab-warm-beige: #F6EEE5;
  --blab-warm-gray: #DDD6CE;
  --blab-warm-gray-dark: #C5BEB7;

  /* Semantic Aliases */
  --primary: var(--blab-green);
  --primary-hover: var(--blab-green-deep);
  --primary-accent: var(--blab-green-bright);
  --primary-dark: var(--blab-green-darkest);
  --bg: var(--blab-warm-white);
  --surface: var(--blab-white);
  --surface-subtle: var(--blab-warm-cream);
  --surface-highlight: var(--blab-warm-beige);
  --text: var(--blab-ink);
  --muted: var(--blab-ink-muted);
  --border: var(--blab-warm-gray);

  /* Status & Ecosystem */
  --status-success: var(--blab-green);
  --status-warning: #D97706;
  --status-danger: #DC2626;
  --status-dine-in: #7C3AED;
  --line-official: #06C755;
}
```

---

## 3. Typography (Hệ thống Chữ)

### 3.1 Font Stack đa ngữ (`zh-TW` · `vi` · `en`)

Do sản phẩm phục vụ đồng thời tiếng Trung Phồn thể (Đài Loan), tiếng Việt và tiếng Anh:

```css
:root {
  --font-display: 'Outfit', 'Inter', 'Noto Sans TC', 'PingFang TC', sans-serif;
  --font-sans: 'Inter', 'Noto Sans TC', 'PingFang TC', 'Be Vietnam Pro', 'Microsoft JhengHei', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
}
```

* **`Outfit` / `Inter`**: Dùng cho chữ cái Latin, số tiền (`$120`), mã đơn hàng (`#B1206-T001`), tiêu đề Landing và tên thương hiệu `Blab`.
* **`Noto Sans TC` / `PingFang TC`**: Dùng cho tiếng Trung Phồn thể trên menu và POS.
* **`Be Vietnam Pro`**: Đảm bảo dấu tiếng Việt hiển thị sắc nét trên giao diện POS và admin.

### 3.2 Quy chuẩn kích thước & thao tác

* **POS Dashboard (`orders.html` — Tablet/iPad First):**
  * Vùng chạm tối thiểu cho nút bấm, checkbox, chip tùy chọn: **$\ge$ 48px**.
  * Hỗ trợ biến `--pos-font-scale` (`1`, `1.125`, `1.25`) cho nhân viên thao tác nhanh tại quầy.
* **Customer Menu (`index.html` — Mobile/LIFF First):**
  * Tên quán H1: `20px–22px` Bold (`#2C2C2C`).
  * Tên món ăn: `15px–16px` SemiBold; mô tả/tùy chọn phụ: `13px` (`--blab-ink-muted`).
  * Giá tiền & tổng giỏ hàng: dùng `font-variant-numeric: tabular-nums` để thẳng hàng.

---

## 4. Logo & Tài sản Nhận diện (Logo Usage)

### 4.1 Tài sản chính thức hiện có

| Biến thể | File trong repo | Nơi sử dụng |
| :--- | :--- | :--- |
| **Full Logo / Wordmark** | [blab_logo.png](file:///Users/duccao/Documents/benmi-order/blab_logo.png) | Header `landing.html`, header `explore.blabfood.app`, màn hình đăng nhập POS, tài liệu đối tác. |
| **Brand Icon (Mark)** | [blab_icon.png](file:///Users/duccao/Documents/benmi-order/blab_icon.png) | Favicon (`16x16` / `32x32`), `apple-touch-icon` (`180x180`), PWA manifest icon, badge `Powered by Blab`, avatar POS khi chưa chọn tenant. |
| **Product Mockup** | [hero_app_mockup.png](file:///Users/duccao/Documents/benmi-order/hero_app_mockup.png) | Hero banner trang `blabfood.app` và ảnh Open Graph mặc định cho nền tảng. |

*(Khuyến nghị bổ sung bản vector `.svg` cho cả `blab-logo.svg` và `blab-icon.svg` để hiển thị sắc nét trên màn hình Retina và khi in kích thước nhỏ).*

### 4.2 Vùng an toàn & Kích thước tối thiểu

* **Khoảng trắng an toàn (Clear Space):** Tối thiểu bằng **chiều cao của icon mark (`blab_icon`)** ở cả 4 phía xung quanh logo.
* **Kích thước tối thiểu:**
  * Web / Mobile header: Wordmark rộng tối thiểu `96px`; Icon tối thiểu `24px`.
  * In ấn (tờ rơi / QR standee tại quán): Logo rộng tối thiểu `25mm`; Icon tối thiểu `8mm`.

### 4.3 Quy tắc cấm (Don'ts)

* Không xoay nghiêng, kéo giãn hoặc bóp méo tỷ lệ logo.
* Không đổi màu logo ngoài 4 màu xanh Blab (`#088924`, `#115C1E`, `#094413`), `#2C2C2C` hoặc đơn sắc trắng `#FFFFFF` trên nền tối.
* Không thêm đổ bóng nặng (drop-shadow lòe loẹt) hoặc viền phát sáng quanh logo.
* Không dùng icon bong bóng chat LINE làm logo đại diện của Blab.

### 4.4 Chuẩn Attribution (`Powered by Blab`)

* **Hóa đơn in nhiệt (`printer-service.js`):** Dòng chân bill căn giữa `Powered by Blab` (hoặc kèm `blabfood.app`).
* **Trang đặt món (`index.html`) & Thẻ QR đặt bàn (`orders-settings.js`):** Đặt nhãn nhỏ tinh tế màu `--blab-ink-muted` / `--blab-green-deep` ở chân trang hoặc góc dưới thẻ QR: `Powered by Blab · blabfood.app`.

---

## 5. Phong cách Tối giản & Iconography

Tuân thủ đồng bộ với [ui-design-principles.md](file:///Users/duccao/Documents/benmi-order/.agents/rules/ui-design-principles.md):

1. **Phân cấp bằng khoảng trống & chữ:** Dùng nền phân tầng (`#FBF8F5` → `#F9F3ED` → `#FFFFFF`), viền mảnh (`#DDD6CE`) và độ đậm chữ thay vì đóng khung dày hoặc nhồi nhét icon.
2. **Nghiêm cấm emoji trẻ con:** Tuyệt đối không dùng `🪑`, `➕`, `🛍️`, `📦`, `🎁`, `💬` trong tiêu đề UI, thông báo POS, hóa đơn hay LINE Flex Message.
3. **Icon SVG chuẩn thương mại:** Chỉ dùng icon vector nét mảnh (`stroke-width: 2px – 2.2px`, `stroke-linecap: round`, `stroke-linejoin: round`) từ các thư viện MIT/Apache 2.0/CC0 như **Lucide**, **Feather**, **Tabler** hoặc **Heroicons**.

---

## 6. Giọng văn & Đa ngôn ngữ (Voice & Tone)

* **Tách bạch ngôn ngữ tuyệt đối:**
  * `zh-TW`: Tiếng Trung Phồn thể tự nhiên theo văn phong F&B Đài Loan (không chèn phụ chú tiếng Việt vào chuỗi `zh-TW`).
  * `vi`: Tiếng Việt ngắn gọn, chuẩn nghiệp vụ thu ngân/POS và thân thiện với chủ quán.
  * `en`: Tiếng Anh súc tích, rõ nghĩa hành động.
* **Tông giọng theo ngữ cảnh:**
  * **Marketing (`landing.html`, `marketplace`):** Tập trung lợi ích thực tế (giảm xếp hàng, không mất phí hoa hồng sàn, giữ khách quay lại qua LINE OA), không dùng từ sáo rỗng ("cách mạng", "số 1", "đột phá").
  * **POS & Thao tác quầy:** Ngắn 2–5 chữ, rõ hành động (*Nhận đơn*, *In lại bill*, *Báo hết món*).
  * **Thông báo cho thực khách (UI & LINE Flex):** Lịch sự, rõ ràng về trạng thái đơn, giờ nhận món và lý do nếu cần điều chỉnh.

---

## 7. Quy chuẩn White-Label cho Quán đối tác (Tenant Overrides)

Khi một quán cấu hình thương hiệu riêng (`brandName`, `logoUrl`, `brandColor`):

* **Nền & Trung tính giữ nguyên hệ Warm Neutrals của Blab** (`#FBF8F5`, `#FFFFFF`, `#2C2C2C`, `#DDD6CE`) để đảm bảo tính thẩm mỹ, khả năng đọc và sự đồng nhất toàn hệ thống.
* **Chỉ ghi đè token `--primary` và `--primary-hover`** bằng `brandColor` của quán (khi quán có cấu hình; nếu chưa cấu hình thì mặc định dùng **Blab Green `#088924`** và **Deep Green `#115C1E`**).
* Khi `brandColor` của quán quá sáng (độ tương phản với `#FFFFFF` < 4.5:1), hệ thống UI phải tự chuyển màu chữ trên nút CTA sang `#2C2C2C` hoặc dùng biến tối hơn cho trạng thái hover.

---

## 8. Lộ trình áp dụng vào Codebase

1. **Gắn Favicon & Logo thật:** Tạo bộ favicon từ [blab_icon.png](file:///Users/duccao/Documents/benmi-order/blab_icon.png), gắn [blab_logo.png](file:///Users/duccao/Documents/benmi-order/blab_logo.png) vào header [landing.html](file:///Users/duccao/Documents/benmi-order/landing.html) và [MarketplaceApp.tsx](file:///Users/duccao/Documents/benmi-order/frontend/apps/marketplace/MarketplaceApp.tsx).
2. **Đồng bộ token màu:** Thay dần `#00b900` / `#06C755` (trừ nút LINE Login) và nền xám lạnh (`#f4f6f8` / `#F8FAFC`) bằng bộ token **Blab Green (`#088924`)** + **Warm Neutrals (`#FBF8F5`, `#F9F3ED`, `#2C2C2C`, `#DDD6CE`)** trong `landing.html`, `index.css`, `orders.css`, `marketplace.css`.
3. **Mở khóa `brandColor` cho từng quán:** Không ghi đè cứng `#00b900` trong `bootstrap.ts`, `client-core.js` và `orders-core.js`; chỉ fallback về `#088924` khi tenant chưa đặt màu riêng.
4. **Open Graph & QR/Bill:** Thêm OG meta động theo quán trong `functions/_middleware.js` và bổ sung logo + `Powered by Blab` trên thẻ QR in tại bàn / header LINE Flex.

---

## Nhật ký thay đổi

| Phiên bản | Ngày | Nội dung |
| :--- | :--- | :--- |
| `1.0` | `2026-12-06` | Khởi tạo Brand Guidelines chính thức cho **Blab** dựa trên bảng màu Green + Warm Neutrals và kiến trúc hiện tại của dự án. |
