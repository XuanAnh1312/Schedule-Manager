# Bật email lịch làm

Trên máy chạy HRM, thêm ba dòng sau vào file `.env` ở thư mục gốc. Thay hai giá trị mẫu bằng địa chỉ Gmail gửi thư và mật khẩu ứng dụng của tài khoản đó.

```properties
SCHEDULE_EMAIL_ENABLED=true
SMTP_USERNAME=dia_chi_gui@gmail.com
SMTP_PASSWORD=mat_khau_ung_dung
```

Kiểm tra trường **Email** trong hồ sơ của Admin và từng nhân viên. Hệ thống gửi đến địa chỉ này. Mỗi người nhận một thư riêng có bảng lịch chung của ngày.

Chạy `HUONG_DAN\CHAY_HE_THONG.bat --stop` rồi mở lại `HUONG_DAN\CHAY_HE_THONG.bat`. Giữ máy hoạt động và có Internet để gửi lịch ngày mai lúc **05:00 giờ Việt Nam**. Khi khởi động sau 05:00 cùng ngày, hệ thống kiểm tra và xếp hàng gửi bù.

Khi một yêu cầu chuyển ca thành công, hệ thống xếp hàng gửi lịch cập nhật cho cả đội làm ngày đó, người chuyển, người nhận và Admin. Thư gửi lỗi được thử lại sau hai phút. Giờ có mặt trên bảng hiện lấy theo giờ bắt đầu ca.
