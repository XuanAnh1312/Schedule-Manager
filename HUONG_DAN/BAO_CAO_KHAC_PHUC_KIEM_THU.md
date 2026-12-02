# Khắc phục báo cáo kiểm thử Schedule Manager

Ngày thực hiện: 15/11/2026. Nguồn yêu cầu: `BaoCao_KiemThu_Schedule_Manager.docx`, báo cáo ngày 12/11/2026 trên commit `a8a6da6`. Đợt này đối chiếu và sửa code đang có trong workspace; không coi số liệu 1.993 ca của báo cáo cũ là kết quả chạy lại bản mới.

## Các thay đổi

| Mã | Kết quả sửa | Bằng chứng kiểm tra |
|---|---|---|
| BUG-01 | Sai mật khẩu hiển thị thông báo đăng nhập; chỉ lỗi 401 của phiên đang dùng mới xóa phiên. Sai mật khẩu hiện tại khi đổi mật khẩu không làm đăng xuất. | Kiểm thử trình duyệt đăng nhập sai; kiểm thử auth |
| BUG-02 | Hình thức đổi/làm thay bắt buộc, mặc định `cover`. | Form yêu cầu trên trình duyệt |
| BUG-03 | Admin đọc tiến độ/tổng hợp/danh sách đã gửi của kỳ nháp nhận 200, số liệu đúng trạng thái chưa đăng ký. Nhân viên vẫn không xem/ghi đăng ký kỳ nháp. | Unit availability và 3 endpoint SQL thật |
| BUG-04 | Iframe gửi sự kiện logout về đúng origin/trang cha; workspace xóa token trong bộ nhớ, storage và đóng các màn hình. | Trình duyệt logout trong iframe; token cũ trả 401 |
| BUG-05 | Chỉ hiện Rút đăng ký khi đăng ký của chính nhân viên đang `pending`. | Trình duyệt nhân viên chưa đăng ký |
| BUG-06 | Chỉ hỏi thêm về thiếu người khi readiness thực sự có ca thiếu; hủy xác nhận dừng thao tác. | Công bố phương án đủ người chỉ có một hộp xác nhận |
| BUG-07 | Chi tiết phân công và lựa chọn chuyển ca hiển thị tên/ngày thay mã ca. | Chi tiết phương án trên trình duyệt |
| BUG-08 | Admin chọn kỳ ngay trong màn hình Ca trống trước khi mở ca. | Bộ chọn kỳ trên trình duyệt |
| BUG-09 | Ngày đăng ký bắt buộc; mật khẩu mới/ban đầu có `minlength=8`; ô giờ trống hiển thị notice cụ thể. Backend tiếp tục kiểm tra độc lập. | Form nhân viên, tạo kỳ, đăng ký giờ |
| BUG-10 | Select bắt buộc chọn sẵn phương án đầu khi chưa có giá trị. | Form yêu cầu có ca và hình thức được chọn mặc định |
| BUG-11 | JWT có ID duy nhất và phiên bản tài khoản. Logout lưu ID bị thu hồi trong SQL; đổi mật khẩu tăng phiên bản để hủy mọi token cũ. | Auth unit, SQL/API thật; phiên khác vẫn dùng được sau logout một phiên |
| BUG-12 | Ứng viên làm thay chỉ gồm nhân viên active thuộc kỳ của ca; không đưa người ngoài kỳ vào validator và không lộ danh sách toàn công ty. | API so sánh chính xác tập ứng viên |
| BUG-13 | Lỗi JSON dùng `{code,error,details}`; mã lỗi chuyên biệt được giữ; attendance dùng camelCase; tạo nhân viên/Level trả 201; sử dụng phân công của người khác trả 403. | Unit contract, MVC, HTTP E2E và trình duyệt |
| BUG-14 | Admin không truyền `userId` được xem tối đa 200 nhật ký mới nhất toàn hệ thống; truyền `userId` để lọc. Nhân viên chỉ xem chính mình. | API nhật ký và kiểm tra quyền |
| OBS-01 | Bật CSP phù hợp UI/iframe cùng origin; HSTS trên HTTPS; CORS cho PUT/DELETE ở origin phát triển được phép. Giữ `/actuator/**` cần đăng nhập, dùng `/api/health` và `/api/health/database` cho giám sát. | Test HTTPS headers; preflight origin hợp lệ và origin lạ; browser |
| OBS-02 | Cập nhật hướng dẫn setup/API/phiên; xóa JWT chép sẵn trong `api.http`; sửa tên test không tồn tại, fixture `period_id`, kiểm tra migration tối thiểu và cấu hình SQL cho runner. Giữ nguyên migration V1–V18. | Đối chiếu mã/tài liệu, chạy migration V1–V19 trên SQL thật |
| OBS-03 | Handler dự phòng chuyển vi phạm toàn vẹn dữ liệu ở mọi module thành 409 `DATA_CONFLICT`, không lộ SQL. | MVC period chủ động phát sinh lỗi DAO; unit hợp đồng |
| OBS-04 | Ca đang diễn ra trong fixture không bắt đầu trước ngày hiệu lực của rules trong khung 00:00–01:00. Không nới quy tắc cấm sửa ngược ngày hiệu lực. | 4 test mốc giờ: 00:00, 00:30, 01:01 và 23:59 |

`details` luôn là mảng; API lịch có thể giữ thêm `violations`, `warnings`, `errors` để client cũ vẫn đọc được dữ liệu nghiệp vụ. Các mã tham số như `target_hours` là định danh quy tắc, giữ nguyên snake_case. Các consumer attendance cần đổi sang `clockInAt`, `clockOutAt`, `shiftDate`, `fullName`…; hai giao diện chính và test có sẵn đã được cập nhật.

## Kiểm thử và bằng chứng

- Bộ Java/SQL đầy đủ: **364 ca đạt, 0 failure/error/skip**. Sau đó chạy bổ sung **20 ca auth/contract đạt**, gồm hai ca mới cho HSTS/CSP và health lỗi. Tổng danh mục Java hiện có 366 ca, không cộng các lần chạy lặp thành số ca mới.
- Fixture nửa đêm: **4/4 đạt** bằng `node --test tests/attendance-window.test.mjs`.
- Kiểm tra cú pháp **26 file JavaScript** và các script PowerShell thay đổi đạt; `git diff --check` không có lỗi khoảng trắng.
- API end-to-end: **20 nhóm đạt**. Bộ trình duyệt có sẵn đạt trên 6 viewport 320/360/390/768/1024/1280, phiên dùng chung và dữ liệu sau refresh/logout/login; không có lỗi JavaScript runtime.
- Hồi quy theo báo cáo: **11 nhóm đạt**, bao gồm các nhánh lỗi của 14 BUG và kiểm tra bảo mật liên quan. Proxy frontend: **2 nhóm đạt**.
- Restart JVM QA: token đã thu hồi vẫn trả **401**, token của phiên khác vẫn trả **200**; schema V19 khởi động lại không cần thay đổi dữ liệu.
- Đã backup `ScheduleManager` bằng COPY_ONLY/CHECKSUM và RESTORE VERIFYONLY, triển khai V19, rồi thu hồi quyền DDL tạm. Checksum hồ sơ/mật khẩu nhân viên trước/sau không đổi; cả 5 tài khoản email đã có vẫn đăng nhập bằng `Test@123`. Database health trả UP tại **http://localhost:8080**.
- Đã dừng JVM QA và xóa đúng hai database tạm của đợt này. Sau dọn dẹp, số database `ScheduleManager_MocA_Test_*` còn lại là **0**; database thật vẫn ONLINE. Backup được giữ trong `.local-test/backups`; log cũ đã được dọn theo cập nhật 22/11/2026.
- Cập nhật dọn dẹp 22/11/2026: đã xóa log/ảnh/JSON kết quả cũ, build QA và bản review thừa theo yêu cầu. Các con số ở đây là tóm tắt lịch sử, không còn bộ log gốc trong repo. Bộ test tự động vẫn được giữ để chạy lại và sinh bằng chứng mới trong `.local-test/` (ignored); backup database được giữ nguyên.
- `tests/report-regressions.mjs` chạy trên server QA cổng 8082 sau khi `tests/moc-a-http.mjs` chuẩn bị fixture. `tests/verify-moc-a.ps1` đã gọi cả bộ hồi quy báo cáo và test nửa đêm.
- Runner có `-SqlServer` cho tên instance/host khác. Nếu không dùng Windows Auth, đặt `SM_SQL_ADMIN_USER` và `SM_SQL_ADMIN_PASSWORD` cho tài khoản quản trị tạo database QA; thông tin app vẫn lấy từ `.env`. Không đưa mật khẩu SQL vào đối số lệnh.

## Migration và sử dụng

V19 thêm `users.token_version` và bảng `revoked_tokens`, không sửa hồ sơ hay mật khẩu nhân viên. Token phát trước thay đổi này cần đăng nhập lại. Logout chỉ thu hồi phiên hiện tại; đổi mật khẩu thu hồi mọi phiên cũ, kể cả phiên trên máy khác. ID token bị thu hồi được giữ tới hết hạn, dọn trong các lần logout tiếp theo. Thông tin thu hồi nằm trong SQL, không phụ thuộc bộ nhớ Java.

Chạy hệ thống bằng `HUONG_DAN\CHAY_HE_THONG.bat`. Khi thay mã đang chạy, dừng bằng `HUONG_DAN\CHAY_HE_THONG.bat --stop`, rồi khởi động lại. Flyway cần quyền DDL khi triển khai V19; không cấp quyền quản trị SQL lâu dài cho tài khoản runtime.

Phạm vi đợt này không bao gồm mở hệ thống ra Internet hay triển khai server dùng chung. HSTS chỉ có tác dụng khi triển khai HTTPS; chạy HTTP localhost không gửi HSTS. CSP cho phép inline style vì UI tạo độ rộng biểu đồ bằng JavaScript, nhưng không cho inline script. Tham khảo [Spring Security headers](https://docs.spring.io/spring-security/reference/servlet/exploits/headers.html) và [OWASP REST security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).

## Phần còn lại để nghiệm thu mốc A

**Không đánh dấu AC-09 đạt bằng DPR/zoom headless.** Cần người kiểm tra đổi Windows Settings → System → Display → Scale sang 125% hoặc 150%, mở trình duyệt thật, kiểm tra đăng nhập, navigation, bảng, form đăng ký, lịch, modal và iframe chấm công, gồm thao tác bàn phím. Ghi cấu hình màn hình, bản mã, ngày/người kiểm tra, kết quả và ảnh; sau đó cập nhật MA-R01/MA-R02 trong `task_v1.1.md`.

Mốc B dùng migration tiếp theo **V20**, giữ tương thích envelope lỗi/camelCase và chạy lại kiểm thử thu hồi phiên khi thay auth hoặc tách frontend. Nên đưa SQL integration/browser regression vào CI trước khi thêm module HRM mới.
