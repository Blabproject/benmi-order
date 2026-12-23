import type { PosLocale } from "../pos-dictionary";

export const CANCELLATIONS_I18N = {
  cancelTitle: { "zh-TW": "取消申請", vi: "Yêu cầu hủy đơn" },
  cancelClear: { "zh-TW": "顧客申請取消", vi: "Khách yêu cầu hủy" },
  cancelReview: { "zh-TW": "請向顧客確認", vi: "Cần xác nhận với khách" },
  cancelWithdrew: { "zh-TW": "顧客撤回取消", vi: "Khách thay đổi ý định (rút lại hủy)" },
  cancelWithdrewHint: {
    "zh-TW": "顧客仍希望取餐。處理前請先查看最新訊息。",
    vi: "Khách vẫn muốn nhận món. Xem tin mới nhất trước khi xử lý."
  },
  cancelTechnicalCount: {
    "zh-TW": "有 {count} 則訊息尚未完成辨識",
    vi: "Có {count} tin chưa phân loại được"
  },
  cancelTechnicalMessage: {
    "zh-TW": "尚未完成訊息辨識，請查看 LINE 對話；此提醒不會暫停訂單。",
    vi: "Chưa phân loại được tin nhắn — kiểm tra hội thoại LINE. Cảnh báo này không giữ đơn."
  },
  cancelAcknowledge: { "zh-TW": "已查看", vi: "Đã xem" },
  cancelUnclassified: { "zh-TW": "訊息需要確認", vi: "Tin nhắn cần xem" },
  cancelCount: {
    "zh-TW": "有 {count} 筆取消申請待處理",
    vi: "Có {count} yêu cầu hủy cần xử lý"
  },
  cancelFailedCount: {
    "zh-TW": "有 {count} 則通知尚未發送",
    vi: "Có {count} thông báo chưa gửi được"
  },
  cancelOpen: { "zh-TW": "查看並處理", vi: "Xem và xử lý" },
  cancelOffline: {
    "zh-TW": "取消申請同步中斷，請檢查連線",
    vi: "Mất đồng bộ yêu cầu hủy; vui lòng kiểm tra kết nối"
  },
  cancelHold: {
    "zh-TW": "請先處理取消申請，再更新訂單狀態",
    vi: "Cần xử lý yêu cầu hủy trước khi chuyển trạng thái đơn"
  },
  cancelClose: { "zh-TW": "關閉", vi: "Đóng" },
  cancelBack: { "zh-TW": "返回申請列表", vi: "Về danh sách yêu cầu" },
  cancelOrderState: { "zh-TW": "訂單狀態", vi: "Trạng thái đơn" },
  cancelPickup: { "zh-TW": "取餐時間", vi: "Giờ nhận" },
  cancelTotal: { "zh-TW": "總金額", vi: "Tổng tiền" },
  cancelLatest: {
    "zh-TW": "顧客未提供編號，已選擇最新的進行中訂單",
    vi: "Khách chưa nêu mã; hệ thống đã chọn đơn đang hoạt động mới nhất"
  },
  cancelChanged: {
    "zh-TW": "訊息或處理狀態已更新，請重新確認",
    vi: "Tin nhắn hoặc kết quả đã cập nhật; vui lòng kiểm tra lại"
  },
  cancelUnsent: { "zh-TW": "顧客已收回此訊息", vi: "Khách đã thu hồi tin nhắn này" },
  cancelRemoved: { "zh-TW": "訊息內容已清除", vi: "Nội dung tin nhắn đã được xóa" },
  cancelReason: { "zh-TW": "拒絕取消的原因（必填）", vi: "Lý do từ chối hủy (bắt buộc)" },
  cancelApprove: { "zh-TW": "同意取消訂單", vi: "Đồng ý hủy đơn" },
  cancelDecline: { "zh-TW": "拒絕取消", vi: "Từ chối hủy" },
  cancelDismiss: { "zh-TW": "不是取消申請", vi: "Không phải yêu cầu hủy" },
  cancelReasonRequired: {
    "zh-TW": "請填寫拒絕取消的原因",
    vi: "Vui lòng nhập lý do từ chối hủy"
  },
  cancelConfirm: {
    "zh-TW": "確定同意取消訂單 #{order}？顧客將收到通知。",
    vi: "Đồng ý hủy đơn #{order}? Khách sẽ nhận thông báo."
  },
  cancelConflict: {
    "zh-TW": "其他裝置或新訊息已更新此申請，請確認後重新操作",
    vi: "POS khác hoặc tin nhắn mới đã cập nhật yêu cầu. Kiểm tra lại trước khi xử lý"
  },
  cancelFailed: {
    "zh-TW": "操作失敗，請檢查連線並重試",
    vi: "Thao tác thất bại; kiểm tra kết nối và thử lại"
  },
  cancelSending: { "zh-TW": "正在發送顧客通知", vi: "Đang gửi thông báo cho khách" },
  cancelSent: { "zh-TW": "通知已提交 LINE", vi: "Đã gửi thông báo tới LINE" },
  cancelSendFailed: { "zh-TW": "顧客通知發送失敗", vi: "Chưa gửi được thông báo cho khách" },
  cancelNoSend: { "zh-TW": "此操作不發送顧客通知", vi: "Thao tác này không gửi thông báo cho khách" },
  cancelRetry: { "zh-TW": "重新發送通知", vi: "Gửi lại thông báo" },
  cancelEmpty: { "zh-TW": "目前沒有待處理申請", vi: "Không có yêu cầu cần xử lý" },
  cancelStatusAPPROVED: { "zh-TW": "已同意取消", vi: "Đã đồng ý hủy" },
  cancelStatusDECLINED: { "zh-TW": "已拒絕取消", vi: "Đã từ chối hủy" },
  cancelStatusDISMISSED: { "zh-TW": "已確認不是取消申請", vi: "Đã xác nhận không phải yêu cầu hủy" },
  cancelStatusSUPERSEDED: { "zh-TW": "訂單已由其他流程結束", vi: "Đơn đã kết thúc qua flow khác" },
  cancelOrderNew: { "zh-TW": "等待接單", vi: "Chờ nhận đơn" },
  cancelOrderAccepted: { "zh-TW": "製作中", vi: "Đang làm" },
  cancelOrderReady: { "zh-TW": "可取餐", vi: "Sẵn sàng lấy" },
  cancelOrderWaiting: { "zh-TW": "等待顧客回覆", vi: "Chờ khách phản hồi" },
  cancelOrderCancelled: { "zh-TW": "已取消", vi: "Đã hủy" },
  cancelOrderPicked: { "zh-TW": "已取餐", vi: "Đã lấy" },
  cancelOrderPaid: { "zh-TW": "已結帳", vi: "Đã thanh toán" },
  cancelSettingTitle: { "zh-TW": "LINE 取消申請", vi: "Yêu cầu hủy qua LINE" },
  cancelSettingHint: {
    "zh-TW": "辨識顧客取消需求，交由員工確認。待處理期間暫停更新該筆訂單狀態。",
    vi: "Nhận diện tin nhắn hủy và chuyển nhân viên xử lý. Đơn có yêu cầu chưa xử lý sẽ tạm chặn chuyển trạng thái."
  },
  cancelUnavailableSetting: { "zh-TW": "此功能尚未開放", vi: "Tính năng chưa sẵn sàng" },
  cancelSettingFailed: {
    "zh-TW": "儲存失敗，請聯繫支援人員確認門市的 LINE 連線。",
    vi: "Lưu thất bại. Vui lòng liên hệ hỗ trợ để kiểm tra kết nối LINE của quán."
  },
  cancelSaved: { "zh-TW": "設定已儲存", vi: "Đã lưu cài đặt" },
  cancelHandleOrder: { "zh-TW": "處理取消", vi: "Xử lý hủy" },
  cancelApproveConfirmBtn: { "zh-TW": "確認取消訂單", vi: "Xác nhận hủy đơn" },
  cancelDeclineConfirmBtn: { "zh-TW": "確認拒絕取消", vi: "Xác nhận từ chối" },
  cancelStepBack: { "zh-TW": "返回", vi: "Quay lại" },
  cancelReasonPlaceholder: {
    "zh-TW": "例如：餐點已完成、正在製作中...",
    vi: "VD: Món đã làm xong, đang chế biến..."
  },
  cancelQuickReasonDone: { "zh-TW": "餐點已完成", vi: "Món đã làm xong" },
  cancelQuickReasonCooking: { "zh-TW": "正在製作中，無法取消", vi: "Đang chế biến, không thể hủy" },
  cancelQuickReasonDelivered: { "zh-TW": "已交給外送員", vi: "Đã giao cho tài xế" },
  cancelJustNow: { "zh-TW": "剛剛", vi: "Vừa xong" },
  cancelMinutesAgo: { "zh-TW": "{count} 分鐘前", vi: "{count} phút trước" },
  cancelHoursAgo: { "zh-TW": "{count} 小時前", vi: "{count} giờ trước" },
  cancelLatestTag: { "zh-TW": "最新", vi: "Mới nhất" },
  cancelItemCount: { "zh-TW": "{count} 項餐點", vi: "{count} món" },
  cancelRetryAction: { "zh-TW": "重試", vi: "Thử lại" },
  cancelMessagesHeading: { "zh-TW": "顧客訊息紀錄", vi: "Tin nhắn của khách" },
} as const satisfies Record<string, Record<PosLocale, string>>;
