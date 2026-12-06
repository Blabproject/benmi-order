# Pilot gọi thêm món mang đi

Pilot ban đầu dành cho 貓掌櫃 với tenant `maozhanggui`. Đơn được thu tiền khi giao món. Chỉ đơn mang đi mới, có tài khoản LINE đã xác minh khi đặt đơn, được gửi yêu cầu gọi thêm.

## Trạng thái khóa thiết bị (tạm thời bỏ qua)

Hiện `requireTakeawayDeviceLock` (`benmi-worker-official/src/modules/takeaway-add-ons.ts`) và `pairingEnabled` (`js/orders-takeaway-add-ons.js`) đang tắt tạm thời: chỉ cần bật `takeaway_add_ons` trong `features` của tenant, khách và POS có thể gọi thêm / duyệt / in ngay mà chưa cần ghép `takeaway_pos_devices`.

## Ghép POS và bật pilot (khi bật lại khóa thiết bị)

1. Phát hành migration `0105_takeaway_add_ons.sql`, Worker và bản frontend cùng phiên bản lên staging. Dùng thiết bị quầy đã cấu hình máy in bếp. Bật chế độ in tự động trên thiết bị nếu quán muốn tự gửi phiếu sau khi duyệt.
2. Gọi `POST /api/admin/tenants/<tenant>/takeaway-devices` với khóa quản trị đã cấu hình và JSON `{"label":"POS quầy"}`. Giữ lại ID thiết bị để quản lý. Gắn `pairingFragment` từ phản hồi vào cuối URL POS hiện có của đúng tenant. Liên kết hết hạn sau 10 phút và chỉ đổi được một lần. Với Android POS, có thể dán liên kết vào nút **Ghép thiết bị xử lý gọi thêm** sau khi bật cờ.
3. Trên tenant thử nghiệm, thêm `takeaway_add_ons` vào `features` bằng API quản trị tenant. Worker chỉ đánh dấu đơn mới đủ điều kiện sau khi POS đã ghép và còn hiệu lực. Nhân viên không cần nhập mã PIN.
4. Đặt thử qua LINE, dùng **Đơn của tôi → Chi tiết → Gọi thêm món**, rồi duyệt hoặc từ chối từ chi tiết đơn trên POS. Xác minh giờ nhận giữ nguyên, tổng bill chỉ tăng khi duyệt và phiếu bếp chỉ có đợt mới. Thử một yêu cầu đang chờ và bấm **Món đã sẵn sàng** để xác minh POS mở bước duyệt trước.
5. Khi máy in báo kết quả chưa rõ, kiểm tra phiếu ở bếp trước khi bấm in lại. Phiếu đang chờ in vẫn xem được khi mở chi tiết đơn sau khi tải lại POS.
6. Sau khi đạt nghiệm thu staging và thử trên thiết bị thực tế, áp dụng quy trình tương tự riêng cho `maozhanggui`.

## Tắt pilot hoặc thay thiết bị

Gỡ `takeaway_add_ons` khỏi `features` để đóng nhận yêu cầu mới. Giữ máy đã ghép cho tới khi xử lý các yêu cầu và đơn còn mở. Dùng `DELETE /api/admin/tenants/<tenant>/takeaway-devices/<id>` để thu hồi một thiết bị, sau đó ghép thiết bị thay thế khi cần. Thông tin xác thực thiết bị hết hạn sau 90 ngày.
