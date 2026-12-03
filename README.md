# Schedule Manager

Quản lý kỳ đăng ký, thời gian rảnh, quy tắc, phân ca, duyệt/công bố lịch, đổi/nhận ca, nghỉ phép, thông báo, chấm công và báo cáo.

## Chạy ứng dụng

1. Chuẩn bị Java 21+, Maven và SQL Server; tạo `.env` theo `.env.example` với thông tin môi trường của bạn.
2. Mở [CHAY_HE_THONG.bat](HUONG_DAN/CHAY_HE_THONG.bat). Một ứng dụng Spring Boot phục vụ cả giao diện lẫn API, chờ SQL Server sẵn sàng rồi tự mở trình duyệt.
3. Truy cập **http://localhost:8080/**. Tạo/sửa dữ liệu qua API và lưu trực tiếp vào SQL Server theo `.env`.

Chỉ cần một file `.bat`, không cần Node.js hoặc server frontend riêng để sử dụng. Giữ cửa sổ chạy, nhấn Ctrl+C để dừng. Xem [hướng dẫn chạy chi tiết](HUONG_DAN/HUONG_DAN_CHAY_HE_THONG.md).

Giao diện chính là `workspace.html`, đọc/ghi dữ liệu nghiệp vụ bằng API và chỉ lưu JWT của phiên trong sessionStorage. `demo.html` giữ giao diện localStorage cũ để tham khảo, không phải nguồn dữ liệu của ứng dụng chính.

## Kiểm thử và tích hợp

- Unit/controller test: `mvn test`.
- Hướng dẫn kiểm thử: [Docs/testing.md](Docs/testing.md).
- Playwright chỉ dùng cho kiểm thử: `npm ci`, `npm run browser:install`.

Các nhánh thành viên từng có migration trùng số. Trước khi nâng cấp database đã chạy migration của một nhánh riêng, đối chiếu lịch sử theo hướng dẫn tích hợp; không bỏ qua lỗi checksum bằng `repair`.

Phân công trong nhóm như sau:

┌──────────────────┬─────────────────────────────────────────────────────┐
│    Thành viên    │                   Phần phụ trách                    │
├──────────────────┼─────────────────────────────────────────────────────┤
│ Nguyễn Thanh     │ Kỳ đăng ký, thời khóa biểu đăng ký ca, thời gian    │
│ Tuấn (nhóm       │ rảnh của nhân viên, quy tắc phân lịch               │
│ trưởng)          │                                                     │
├──────────────────┼─────────────────────────────────────────────────────┤
│ Nguyễn Phạm Xuân │ Nền tảng hệ thống, đăng nhập/xác thực, phân quyền,  │
│  Anh             │ hồ sơ nhân viên, nhật ký hệ thống (kể cả sửa lỗi    │
│                  │ "Invalid Date")                                     │
├──────────────────┼─────────────────────────────────────────────────────┤
│ Võ Duy Tường     │ Ca làm, thuật toán phân lịch tự động, kiểm tra ràng │
│                  │  buộc, vòng đời lịch (tạo → duyệt → công bố)        │
├──────────────────┼─────────────────────────────────────────────────────┤
│ Đỗ Lê Hoài Bảo   │ Đổi ca / làm thay, ca trống, nghỉ phép, thông báo   │
├──────────────────┼─────────────────────────────────────────────────────┤
│ Nguyễn Chí Bình  │ Chấm công, dashboard, báo cáo – thống kê, kiểm thử  │
│                  │ tích hợp                                            │
└──────────────────┴─────────────────────────────────────────────────────┘
