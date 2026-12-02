# Cài đặt và chạy hệ thống

Ứng dụng chính dùng Spring Boot, Java 21 trở lên và SQL Server. Dữ liệu nghiệp vụ lưu trong database cấu hình ở `.env`; trình duyệt chỉ giữ token phiên.

1. Chuẩn bị Java, Maven và SQL Server theo [hướng dẫn chạy](../HUONG_DAN/HUONG_DAN_CHAY_HE_THONG.md).
2. Điền `.env` trên máy chạy server. Không ghi đè file đang có bằng file mẫu.
3. Chạy `HUONG_DAN\CHAY_HE_THONG.bat`, rồi truy cập http://localhost:8080.

Admin khởi tạo ở database mới là `admin` / `Admin@123`; cần đổi mật khẩu trước khi triển khai. Nhân viên phải dùng tài khoản Admin cấp, không tự đăng ký. Các tài khoản dữ liệu thử được mô tả trong [hướng dẫn tài khoản](../HUONG_DAN/TAI_KHOAN_NHAN_VIEN_TEST.md).

`demo.html` là demo cũ dùng localStorage, không phải hệ thống chính. Không chạy máy chủ tĩnh ở gốc repo để phục vụ hệ thống thật.

Sau đổi mật khẩu, mọi phiên cũ hết hiệu lực. Đăng xuất thu hồi token của phiên hiện tại trong database. Migration mới được Flyway chạy bằng tài khoản triển khai có quyền DDL; tài khoản runtime chỉ cần quyền đọc/ghi.
