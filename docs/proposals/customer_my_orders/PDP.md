# Đơn hàng của tôi trên thực đơn khách

## Mục tiêu

Trong trình duyệt ngoài LINE, đặt nút Đơn hàng của tôi ở bên phải header. Trong LINE LIFF, bố trí nút nổi hình hóa đơn phía trên giỏ, mở hai mục Đơn hiện tại và Lịch sử đơn qua menu cung 90°. Cả hai nút đều hiển thị số đơn đang xử lý. Nút nổi mở rộng để hiện trạng thái, ưu tiên đơn sẵn sàng, và thu gọn khi cuộn. Khi Worker xác nhận đơn mới, mở thẳng màn hình theo dõi cho khách đã đăng nhập LINE. Nút quay lại đưa khách về menu.

## Luồng dữ liệu

```mermaid
flowchart LR
  Checkout[Checkout LIFF] --> Writer[API tạo đơn]
  Writer --> D1[(Đơn và bản ghi chi tiết trong D1)]
  POS[POS] --> D1
  UI[Đơn hàng của tôi] --> API[API đơn khách]
  API --> LINE[Xác minh tài khoản LINE]
  API --> D1
  API --> Engine[Kiểm tra menu và tính giá hiện tại]
  Engine --> UI
  UI --> Cart[Giỏ hàng hiện tại]
```

- API xác minh token theo channel LIFF của quán, rồi lọc đồng thời theo quán và tài khoản LINE. Dữ liệu riêng tư lấy từ D1 với `Cache-Control: private, no-store`. Chỉ mục lịch sử có sẵn từ migration 0079.
- Đơn chờ quán, cần khách xác nhận thay đổi, đang chuẩn bị hoặc đã sẵn sàng nằm ở tab hiện tại. Đơn đã giao, hoàn tất hoặc hủy nằm ở lịch sử. Luồng xác nhận thanh toán vẫn diễn ra tại màn hình kết quả LINE Pay và có lối dẫn về Đơn hàng của tôi sau khi trả tiền.
- Chi tiết hiển thị snapshot theo giá lúc đặt. Đơn cũ dùng thông tin món hoặc nội dung lưu được. Màn hình theo dõi ưu tiên trạng thái, mã lấy món và giờ hẹn theo hình thức phục vụ.
- Đặt lại lấy ID món và lựa chọn từ snapshot, gộp với giỏ hiện tại để chạy bộ kiểm tra checkout ở chế độ báo giá. Khách xem tổng giỏ mới trước khi đồng ý. Worker báo giá lại lúc xác nhận. Nếu dữ liệu lịch sử không đủ, hoặc cấu hình hiện tại yêu cầu chọn lại, khách kiểm tra menu trước khi tiếp tục.
- Khách chưa đăng nhập được hướng dẫn đăng nhập LINE. Đơn vãng lai sử dụng luồng thông báo checkout hiện hành.

## Kế hoạch triển khai

1. Nối API đọc đơn và báo giá vào Worker, dùng dữ liệu D1 hiện có.
2. Nối giao diện với trạng thái POS, checkout và kết quả LINE Pay. Kiểm tra bố cục LIFF ở màn hình hẹp.
3. Chạy kiểm thử quyền truy cập, hiển thị đơn đang xử lý và lịch sử, đặt lại khi đổi giá hoặc hết món, cùng các kiểm tra hồi quy checkout.
4. Phát triển từ main, tích hợp thay đổi vào dev, kiểm tra Worker và trang đặt hàng Dev. Có thể rollback bằng cách revert commit trên dev vì tính năng sử dụng schema hiện có.
