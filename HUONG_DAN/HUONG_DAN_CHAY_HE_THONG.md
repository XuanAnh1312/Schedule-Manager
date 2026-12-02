# Hướng dẫn chạy Schedule Manager trên Windows

Chỉ cần mở **`CHAY_HE_THONG.bat`**. Một ứng dụng Spring Boot phục vụ cả giao diện và API tại **http://localhost:8080**, dùng database SQL Server trong `.env`. Hai file chạy FE/BE cũ đã được thay thế. Giữ thư mục `HUONG_DAN` trong thư mục dự án, cạnh `pom.xml`.

## 1. Chuẩn bị

- JDK 21 trở lên và Maven trong `PATH`. Kiểm tra bằng `java -version` và `mvn -version`; Maven phải dùng JDK 21 trở lên.
- SQL Server đang chạy, bật TCP/IP, biết đúng cổng và có database dành cho hệ thống. Môi trường kiểm thử lần bàn giao dùng SQL Server 2022.
- Không cần Node.js/npm để sử dụng hệ thống. Node.js/Playwright chỉ cần khi chạy các công cụ nạp fixture và kiểm thử.
- Lần build Maven đầu tiên cần mạng để tải dependencies.

Nếu máy đã có `.env` và kết nối SQL Server được, **bỏ qua bước tạo file**, giữ nguyên thông tin của máy. Chỉ tạo file khi mới tải dự án và chưa có `.env`:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Mở `.env` bằng trình soạn thảo (`notepad .env`) để cấu hình nếu đây là file mới hoặc thông tin kết nối đang sai. Các giá trị dưới đây là mẫu, **không copy đè lên mật khẩu SQL/JWT đang dùng được**:

```properties
DB_HOST=localhost
DB_PORT=1433
DB_NAME=ScheduleManager
DB_USERNAME=ten_tai_khoan_sql
DB_PASSWORD=mat_khau_sql_cua_ban
DB_TRUST_SERVER_CERTIFICATE=true
JWT_SECRET=chuoi_ngau_nhien_it_nhat_32_ky_tu
JWT_EXPIRATION_MS=86400000
```

Có thể tạo JWT secret bằng PowerShell: `[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))` trên PowerShell 7, hoặc dùng trình quản lý mật khẩu tạo chuỗi ngẫu nhiên. Không đưa `.env`, database backup hoặc fixture chứa mật khẩu vào Git. Tài khoản DB cần quyền tạo/sửa schema khi Flyway chạy; khi triển khai thật nên tách tài khoản migration và tài khoản runtime.

## 2. Chạy toàn bộ hệ thống

Nhấp đúp `CHAY_HE_THONG.bat`, hoặc chạy:

```powershell
.\HUONG_DAN\CHAY_HE_THONG.bat
```

Script kiểm tra `.env`, Java và cổng; đóng gói JAR vào `target` khi chưa có build hoặc mã nguồn thay đổi. Lần sau dùng lại JAR nếu fingerprint nguồn và hash JAR vẫn khớp. Maven ưu tiên cache offline, chỉ tải mạng khi thiếu dependency. Build lúc khởi động bỏ qua test; kiểm thử chất lượng chạy riêng ở mục 6.

Script đọc cấu hình hiện có, không ghi đè `.env`, không reset hoặc nạp lại database. Frontend gọi API cùng origin và mọi mutation nghiệp vụ được ghi vào SQL Server. Node proxy cũ không nằm trong luồng chạy chính.

Chỉ khi `/api/health` và `/api/health/database` đều `UP`, script mới báo **SAN SANG** và mở địa chỉ của ứng dụng. Cổng mặc định khi khởi động mới là 8080. Giữ cửa sổ đang chạy. Nếu mở lại `.bat` mà chưa chỉ định cổng, script dùng lại địa chỉ của phiên hiện tại, kể cả khi phiên đó chạy ở cổng 8081. Để đổi cổng hoặc nạp mã nguồn mới, chạy `CHAY_HE_THONG.bat --stop` rồi mở lại. Nếu cổng được chọn đang do ứng dụng khác sử dụng, launcher sẽ báo lỗi.

**Database cũ:** nếu đã chạy migration riêng của từng nhánh có V6/V7 khác nhau, cần backup và đối chiếu `flyway_schema_history` trước. Không sửa checksum, xóa history hay dùng `repair` để bỏ qua lỗi. V18 bổ sung tổ chức/hồ sơ; không thay nội dung migration đã chạy trước đó. Hướng dẫn tích hợp tại `Docs/integration-baseline-moc-a.md`.

## 3. Sử dụng và xem log

Một địa chỉ duy nhất cho cả hai vai trò:

```text
http://localhost:8080
```

Đăng nhập Admin để quản lý hoặc đăng nhập bằng tài khoản nhân viên được cấp. Khi tạo/sửa qua giao diện, dữ liệu đi qua backend, kiểm tra quyền và lưu vào database thật `ScheduleManager` theo cấu hình local hiện tại. Đăng xuất/đăng nhập lại hoặc trình duyệt khác vẫn đọc cùng dữ liệu; browser storage không phải nguồn nghiệp vụ.

Log nằm trong `.local-run/build.log`, `.local-run/application.log`, `.local-run/application-error.log`. Nếu lỗi, cửa sổ `.bat` giữ thông báo để đọc. JWT lưu trong `sessionStorage`, nên mở tab mới hoặc đổi cổng có thể cần đăng nhập lại.

Không chạy `file://workspace.html`, không dùng `demo.html` để nghiệm thu, và không phục vụ toàn bộ repository bằng HTTP server thông thường. `demo.html` và các file giao diện cũ là bản tham khảo dùng dữ liệu local.

## 4. Đăng nhập và thao tác ban đầu

Tài khoản nhân viên do Admin cấp khi thêm hồ sơ; không có tự đăng ký. Nhân viên được tự đổi mật khẩu sau khi đăng nhập. Năm tài khoản thử và cách nạp chủ động: [Tài khoản nhân viên test](TAI_KHOAN_NHAN_VIEN_TEST.md).

Database mới có tài khoản seed `admin`, mật khẩu ban đầu `Admin@123` từ migration V4. Đây là tài khoản khởi tạo cho môi trường phát triển. Sau khi đăng nhập, chọn **Đổi mật khẩu** và đặt mật khẩu riêng trước khi cho người khác dùng. Mật khẩu mới tối thiểu 8 ký tự, tối đa 72 byte UTF-8 do BCrypt.

Thứ tự cấu hình và vận hành:

1. **Nhân viên & danh mục:** tạo chi nhánh, bộ phận, nhóm, loại nhân viên, Level; tạo nhân viên, liên hệ, ngày vào làm và quản lý trực tiếp. Gán địa điểm/chức vụ/kỹ năng/chứng chỉ cùng hạn dùng. Loại nhân viên, Level, chức vụ và role là các khái niệm riêng.
2. **Kỳ làm việc** cho Admin thiết lập ca mặc định, tạo kỳ, chọn nhân viên, hạn đăng ký và chế độ đóng tự động. Khi mở đăng ký, Admin có thể xem lại thời khóa biểu và sửa từng ca. Thời gian hiển thị theo giờ Việt Nam.
3. Nhân viên vào **Đăng ký thời gian**, chọn các ô ca phù hợp rồi lưu nháp hoặc gửi. Sau hạn, hệ thống chặn ghi. Mở lại kỳ cần xác nhận, lý do và hạn mới theo chính sách.
4. Trong **Ca làm**, Admin chọn một tuần ở mục **Tạo ca từ đăng ký** rồi bấm **Tạo ca**. Hệ thống tạo các ca đủ điều kiện và mở **Lịch xếp ca theo tuần** để admin kiểm tra giờ, nhân viên được đề xuất và số người còn thiếu. Dùng **Tuần đã tạo** để xem lại tuần khác của kỳ đang chọn.
5. Sau khi khóa đăng ký, Admin kiểm tra **Lịch xếp ca theo tuần** và bấm **Công bố lịch tuần**. Hệ thống yêu cầu xác nhận nếu còn ca thiếu người. Nhân viên vào **Lịch làm việc** để xem ca được giao và xác nhận lịch.
6. Trong **Lịch làm việc**, chọn **Từ ngày** và **Đến ngày**, rồi bấm **Xem lịch**. Khoảng xem bao gồm cả hai ngày và tối đa 93 ngày. Chọn hai mốc giống nhau để xem một ngày.
7. **Đổi/thay ca** và **Nghỉ phép** dùng luồng gửi và duyệt yêu cầu. Khi duyệt, hệ thống kiểm tra lại điều kiện và phiên bản.
8. **Chấm công** cho nhân viên check-in/out ca đã công bố được giao. Quản trị viên duyệt công, xử lý đề nghị sửa và khóa kỳ sau đối soát.
9. **Báo cáo** hiển thị giờ lịch đã công bố, giờ làm thực tế và giờ công đã duyệt theo kỳ. Có thể xuất CSV/XLSX và tra cứu thao tác ở **Nhật ký hệ thống**.
10. **Thống kê** mặc định mở ở tháng này. Chọn khoảng ngày để xem số ca, giờ theo lịch, giờ thực tế, giờ đã duyệt và giờ chờ duyệt. Admin có bộ lọc nhóm và nhân viên. Nhân viên xem ca của mình theo từng ngày. Ca qua đêm được tính vào ngày bắt đầu ca.
11. Trong **Hồ sơ của tôi**, mở **Sửa thông tin cá nhân** để cập nhật họ tên, ngày sinh, số điện thoại, email liên hệ và địa chỉ. Tên đăng nhập do admin cấp. Nút **Đổi mật khẩu** yêu cầu nhập mật khẩu hiện tại rồi đăng nhập lại bằng mật khẩu mới.

Logout thu hồi token của phiên hiện tại trong SQL Server rồi xóa token ở trình duyệt. Đổi mật khẩu tăng `token_version`, vô hiệu hóa mọi phiên cũ và yêu cầu đăng nhập lại. Khóa/lưu trữ tài khoản hoặc đổi quyền cũng chặn token cũ. V19 thêm cột phiên và bảng `revoked_tokens`; Flyway cần tài khoản triển khai có quyền DDL, tài khoản runtime vẫn chỉ cần đọc/ghi. Token được phát trước V19 cần đăng nhập lại.

## 5. Đổi cổng, dừng và xử lý lỗi

```powershell
$env:APP_PORT='8090'
.\HUONG_DAN\CHAY_HE_THONG.bat
# Tùy chọn:
.\HUONG_DAN\CHAY_HE_THONG.bat --offline
.\HUONG_DAN\CHAY_HE_THONG.bat --rebuild
.\HUONG_DAN\CHAY_HE_THONG.bat --no-browser
.\HUONG_DAN\CHAY_HE_THONG.bat --stop
```

Ứng dụng lắng nghe loopback trên máy cục bộ. Cách chạy này cập nhật SQL Server thật và dùng quyền/API thật; triển khai truy cập từ xa cần cấu hình HTTPS, mạng và quản lý secret phù hợp.

Nhấn **Ctrl+C ở cửa sổ hệ thống**, hoặc chạy `CHAY_HE_THONG.bat --stop`, để dừng đúng tiến trình Java mà launcher đã tạo; dữ liệu đã lưu vẫn ở SQL Server. Lệnh stop kiểm tra PID/thời điểm tạo để không tắt nhầm tiến trình khác. Không cần chạy thêm FE/BE hay mở thêm cửa sổ dịch vụ. Khi sửa `.env`, dừng rồi chạy lại để ứng dụng nạp cấu hình mới; không cần build lại JAR nếu mã nguồn chưa đổi.

| Hiện tượng | Cách xử lý |
|---|---|
| Maven không chạy hoặc báo release 21 | Kiểm tra `JAVA_HOME`, `PATH`, `mvn -version` và phiên bản JDK |
| `UnsupportedClassVersionError`, class 65 nhưng runtime chỉ hỗ trợ 61 | Windows đang chọn Java 17 trong khi ứng dụng cần Java 21+. Launcher ưu tiên `JAVA_HOME` phù hợp, rồi Java trong PATH và các thư mục JDK thông dụng; đầu cửa sổ in phiên bản/đường dẫn đã chọn. Nếu chưa tìm thấy, cài JDK 21 trở lên hoặc đặt `JAVA_HOME` đến thư mục JDK đúng. Launcher chỉ điều chỉnh môi trường của phiên chạy, không sửa cấu hình Windows toàn máy. |
| Build không tải được thư viện | Kiểm tra mạng/proxy Maven; `mvn -o` chỉ dùng được khi đã có đủ cache |
| Login lỗi hoặc backend không khởi động | Kiểm tra `.env`, SQL Server/TCP/cổng, database, quyền DB và độ dài JWT secret; xem log cửa sổ backend |
| Cổng bận | Dừng hai cửa sổ FE/BE cũ hoặc chọn `APP_PORT` khác; không chạy song song proxy cũ và ứng dụng chung trên cùng cổng |
| Khởi động thất bại | Đọc `.local-run/application.log` và `application-error.log`; kiểm tra mật khẩu SQL, quyền migration và trạng thái database |
| Flyway báo `Error Code : 1088` khi chạy V23 | Kiểm tra bảng `dbo.shifts` trong database của `.env`. Nếu bảng đã có, chạy migration bằng tài khoản triển khai có quyền sửa schema. Sau khi áp dụng V23, tiếp tục dùng tài khoản runtime để chạy hệ thống. |
| 401 | Phiên hết hạn, tài khoản bị khóa hoặc quyền đã đổi; đăng nhập lại bằng tài khoản còn hiệu lực |
| 403 | Tài khoản không có quyền thao tác; không sửa userId/branchId để vượt quyền |
| Localhost đăng nhập được nhưng link HTTPS tunnel báo `Invalid CORS request` | Dùng bản mới có `server.forward-headers-strategy=native` và rebuild/restart hệ thống. Backend nhận HTTPS/host từ proxy loopback; không cần thêm wildcard CORS cho mọi tên miền. Giữ cửa sổ cloudflared đang chạy để giữ link hiện tại. |
| 409 / RETRY_REQUIRED | Dữ liệu hoặc khóa đã thay đổi; tải lại, đối chiếu trạng thái rồi thử lại |
| Checklist thiếu cấu hình | Điền quy tắc bắt buộc đúng phạm vi/ngày hiệu lực và xác nhận áp dụng |
| Ca chưa phân loại kỳ | Admin gắn kỳ đúng cho ca trước khi sửa lịch/chấm công |

## 6. Chạy kiểm thử

```powershell
mvn test
npm ci
npm run browser:install
.\tests\verify-moc-a.ps1
# Nếu toàn bộ Maven dependencies đã có:
.\tests\verify-moc-a.ps1 -Offline
```

Script tích hợp cần `sqlcmd` và tài khoản Windows có quyền tạo database QA trên `.\SQLEXPRESS`; tài khoản SQL trong `.env` được cấp quyền trên các database QA riêng. Cổng 8082 phải trống. Script tạo database mới với tiền tố `ScheduleManager_MocA_Test_`, chạy Maven gồm `IntegratedMocAIT` và `IssueFiveFlowIT`, khởi động backend QA, chạy HTTP rồi Playwright và dừng đúng backend do script tạo. Không chạy suite này vào database vận hành.

Log, JSON evidence, manifest SHA-256 và ảnh nằm trong `.local-test`; thư mục này không được commit. Database QA được giữ lại để điều tra, không tự xóa. Playwright có 6 CSS viewport 320/360/390/768/1024/1280, DPR 1.25 và zoom 125%. **Chúng không thay thế bước thử Windows Display Scale thật khác 100%.** Để chốt AC-09, đặt Windows Scale 125% hoặc 150%, chạy lại kiểm tra giao diện và ghi cấu hình thực tế trong báo cáo.

## 7. Backup và phục hồi

Với database vận hành, senior/DBA cần lập lịch backup đầy đủ, giữ bản sao ngoài máy chủ, kiểm soát quyền đọc backup và diễn tập phục hồi. Không ghi đè database đang dùng để thử phục hồi.

Script dưới chỉ nhận tên database QA đúng tiền tố, tạo bản backup `COPY_ONLY` có checksum, `RESTORE VERIFYONLY`, khôi phục vào database QA mới, chạy `DBCC CHECKDB` và đối chiếu số bản ghi các bảng chính:

```powershell
.\tests\verify-backup-restore.ps1 -SourceDatabase ScheduleManager_MocA_Test_TEN_DATABASE_QA
```

Chạy khi các bài test đã xong, không có luồng đang ghi vào database nguồn để đối chiếu số bản ghi ổn định. SQL Server service account cần quyền ghi thư mục `.local-test/backups`. Kết quả ở `.local-test/backup-restore-evidence.json`; không đưa `.bak`, `.mdf`, `.ldf` lên Git.

Tham khảo trạng thái nghiệm thu và kế hoạch mốc B trong `BAO_CAO_BAN_GIAO_MOC_A_VA_KE_HOACH_MOC_B.md` cùng thư mục này. Giữ nguyên `task_v1.1.md` làm chuẩn yêu cầu.
