# Kịch bản Quay Nghiệm thu Hệ thống AIoTLibTQB (10 Clip Chức năng)

Tài liệu này là **storyboard chi tiết từng bước** dùng cho buổi quay video nghiệm thu hoặc trình bày trực tiếp trước hội đồng, bao phủ **toàn bộ 17 màn hình** của hệ thống **AIoTLibTQB** (Thư viện Tạ Quang Bửu). Tài liệu đồng bộ hoàn toàn với bộ công cụ quay tự động tại [tools/acceptance-recorder/](../../tools/acceptance-recorder/README.md).

---

## 1. Checklist chuẩn bị trước khi quay thủ công

| Hạng mục | Yêu cầu chuẩn bị | Ghi chú |
| :--- | :--- | :--- |
| **Độ phân giải & Zoom** | `1440×900` hoặc `1920×1080`, Zoom trình duyệt `100%` | Tránh phóng to/thu nhỏ làm lệch tỉ lệ Canvas 2D |
| **Trình duyệt & Hồ sơ** | Chrome/Edge ẩn thanh bookmark, bật chế độ Do Not Disturb | Không để popup thông báo hệ điều hành lọt vào khung hình |
| **Phần mềm quay** | OBS Studio (khuyến nghị `MP4 / H.264 / 30 FPS`), QuickTime hoặc Xbox Game Bar | Ghi kèm micro nếu cần thuyết minh trực tiếp |
| **Ngôn ngữ** | Mặc định **Tiếng Việt** cho Clip 01–09; kiểm chứng `VN ↔ EN` ở Clip 10 | Có thể nhấn `Settings` để chuyển nhanh toàn hệ thống |
| **Dữ liệu mẫu** | Kịch bản quay tự động dùng tập dữ liệu mock riêng (`TQB_301`, `TQB_302`, `TQB_402`...) trong `tools/acceptance-recorder/mock_state.py` *(lưu ý: bộ giả lập live `tools/iot-simulator` hiện seed 1 phòng demo `TQB_411` kèm `8` cảm biến trên mô hình kiến trúc `10` tầng / `96` preset)* | Xem cấu hình giả lập mock tại `tools/acceptance-recorder/mock_state.py` |
| **An toàn thông tin** | Không sử dụng mật khẩu thật hoặc khóa API production khi quay công khai | Chỉ hiển thị tài khoản & khóa demo cô lập |

---

## 2. Danh mục 10 Clip Nghiệm thu

| Clip | Phân hệ nghiệm thu | Route | Thời lượng dự kiến |
| :---: | :--- | :--- | :---: |
| **01** | Xác thực, Kiosk công khai & Điều hướng 404 | `/login`, `/kiosk`, `/`, `/_not-found` | 1.5 phút |
| **02** | Tổng quan Hệ thống & Chuông Cảnh báo | `/dashboard` | 1.5 phút |
| **03** | Bản đồ Tầng 2D, Lớp nhiệt & Sửa Nội thất | `/floorplan` | 2.5 phút |
| **04** | Trung tâm Cảnh báo & Quy trình Xử lý Sự cố | `/alerts` | 2.0 phút |
| **05** | Chi tiết Phòng đọc & Khám phá Dữ liệu CSV | `/rooms/[id]`, `/telemetry-explorer` | 2.0 phút |
| **06** | Quản trị Phòng đọc & Vẽ Đa giác Mặt bằng | `/admin/rooms`, `/admin/rooms/[id]/polygon` | 2.5 phút |
| **07** | Quản trị Thiết bị IoT & Tự động Phát hiện | `/admin/devices/discovery`, `/admin/devices`, `/admin/devices/[id]` | 2.5 phút |
| **08** | Quản trị Người dùng & Phân quyền RBAC | `/admin/users`, `/admin/roles` | 2.0 phút |
| **09** | Hồ sơ Cá nhân & Bảo mật Tài khoản | `/profile` | 1.5 phút |
| **10** | Cài đặt Hệ thống & Kiểm chứng Song ngữ `VN ↔ EN` | `/settings`, `/dashboard`, `/floorplan`, `/alerts`, `/admin/rooms` | 2.0 phút |

---

## 3. Kịch bản chi tiết từng Clip

### Clip 01 — Xác thực, Màn hình Kiosk công khai & Trang 404
- **Route**: `/login`, `/kiosk`, `/`, `/_not-found` | **Vai trò**: Chưa đăng nhập → `ADMIN`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Mở `/login`, bấm nút chuyển đổi `EN` rồi bấm lại `VN` góc trên phải | Toàn bộ nhãn `Đăng nhập / Sign in`, tên trường đổi tức thì | "Hệ thống hỗ trợ chuyển đổi song ngữ Việt – Anh ngay từ màn hình đăng nhập." |
| 2 | Nhập `admin` và mật khẩu sai, bấm `Đăng nhập` | Hiện khung cảnh báo lỗi rõ ràng, không tải lại trang | "Khi nhập sai thông tin xác thực, giao diện hiển thị thông báo lỗi thân thiện." |
| 3 | Nhập mật khẩu đúng, bấm `Đăng nhập` | Điều hướng mượt về `/dashboard` với thanh điều hướng bên trái | "Sau khi xác thực JWT thành công, cán bộ thư viện được đưa về trang Tổng quan." |
| 4 | Mở `/kiosk`, chuyển chọn Tầng 4 rồi Tầng 3, đổi chỉ số `Nhiệt độ` → `Tiện nghi` | Thẻ `Phòng tốt nhất hiện tại`, tóm tắt tổng quan và sơ đồ tầng công khai hiển thị sạch | "Màn hình Kiosk đặt tại sảnh giúp sinh viên xem chất lượng phòng đọc mà không cần đăng nhập." |
| 5 | Truy cập một đường dẫn sai (ví dụ `/duong-dan-sai-404`) | Hiển thị trang `Không tìm thấy trang` kèm nút quay về Tổng quan | "Các đường dẫn không hợp lệ được xử lý bằng trang 404 đồng bộ." |

**Tiêu chí Đạt**: Chuyển `EN/VN` phản hồi tức thì; sai mật khẩu không văng lỗi console; Kiosk hiển thị đầy đủ bản đồ và thẻ phòng tốt nhất.

---

### Clip 02 — Tổng quan Hệ thống (`/dashboard`)
- **Route**: `/dashboard` | **Vai trò**: `ADMIN` hoặc `ZONE_MANAGER`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Quan sát hàng thẻ tóm tắt (`SummaryStrip`) và bảng phòng đọc | 4 chỉ số tổng quan rõ ràng; phòng `TQB_301` (`Poor`, `52` điểm, `71,8 dBA`) tự động xếp trên cùng | "Bảng phòng đọc luôn ưu tiên đưa các phòng có chỉ số tiện nghi kém hoặc đang cảnh báo lên đầu." |
| 2 | Bấm các nút lọc `Tầng 3`, `Tầng 4`, rồi quay về `Tất cả` | Bảng lọc đúng các phòng thuộc tầng được chọn | "Cán bộ trực tầng có thể lọc nhanh từng tầng chỉ với một thao tác." |
| 3 | Bấm biểu tượng Chuông cảnh báo trên thanh tiêu đề | Mở `AlertBellPopover` liệt kê sự cố chưa xử lý kèm mức độ & phòng | "Thông báo sự cố mới được cập nhật trực tiếp tại chuông cảnh báo góc trên phải." |
| 4 | Bấm `Tiếp nhận` (`Acknowledge`) ngay trên sự cố trong popover | Hiển thị phản hồi thành công và giảm số cảnh báo chưa tiếp nhận | "Nhân sự có thể tiếp nhận xử lý ngay từ popover mà không cần chuyển trang." |

**Tiêu chí Đạt**: Phòng mức `Poor` đứng đầu bảng; lọc tầng chính xác; tiếp nhận cảnh báo cập nhật trạng thái tức thì.

---

### Clip 03 — Bản đồ Tầng 2D, Lớp nhiệt & Sửa Nội thất (`/floorplan`)
- **Route**: `/floorplan` | **Vai trò**: `ADMIN`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Mở `/floorplan?floor=3` | Bản đồ kiến trúc nền trắng hiển thị rõ đa giác phòng, trạm cảm biến và lớp nhiệt `Tiện nghi` | "Bản đồ tầng 2D kết hợp bản vẽ kiến trúc CAD và lớp nội suy nhiệt theo thời gian thực." |
| 2 | Chuyển lần lượt qua `Nhiệt độ`, `Độ ồn`, `PM2,5`, `CO₂`, rồi về `Điểm tiện nghi` | Màu heatmap, đơn vị trên chú giải và giá trị tại từng phòng cập nhật tương ứng | "Người vận hành theo dõi độc lập từng thông số âm học, nhiệt ẩm, bụi mịn và CO₂." |
| 3 | Bật/tắt nút `Chỉ vùng vượt ngưỡng`, `Độ tin cậy dữ liệu`, `Nền CAD` | Bản đồ tô nổi vùng vượt ngưỡng hoặc hiển thị nhãn độ tin cậy đo/nội suy/mù cảm biến | "Chế độ Độ tin cậy giúp nhận biết vùng đo trực tiếp và điểm mù thiếu cảm biến." |
| 4 | Chọn phòng `TQB_301` → mở bảng chi tiết bên phải → bấm nút `Nội thất` | Mở trình `FurnitureLayerEditor` và phóng to vào phòng P.301 | "Hệ thống cho phép bố trí nội thất 1:100 theo đúng kích thước thực mét." |
| 5 | Thêm `Ghế đơn` từ danh mục → bấm `Lưu bố cục` → bấm `Xong nội thất` → nhấn `Esc` | Gửi `PUT /rooms/{id}/furniture`, tăng phiên bản lưu và nhấn `Esc` đưa zoom về `1.00x` | "Mỗi thay đổi bố cục đều kiểm tra va chạm và lưu lịch sử phiên bản chống ghi đè." |

**Tiêu chí Đạt**: Đổi lớp mượt không giật khung; bật sửa nội thất & lưu thành công; phím `Esc` đặt lại lựa chọn và mức zoom `1.00x`.

---

### Clip 04 — Trung tâm Cảnh báo & Quy trình Xử lý (`/alerts`)
- **Route**: `/alerts` | **Vai trò**: `ADMIN` hoặc `LIBRARIAN`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Quan sát bảng cảnh báo trên `/alerts` | Hiển thị đúng đơn vị (`dBA`, `°C`, `%RH`, `µg/m³`), gợi ý hành động 1 dòng cho cảnh báo đang mở và `Mất kết nối` cho node offline | "Mọi cảnh báo đều chuẩn hóa đơn vị đo lường, gợi ý hành động nhanh cho quản trị viên và phân biệt rõ sự cố mất kết nối thiết bị." |
| 2 | Lọc theo `Loại sự cố = Vượt ngưỡng ồn` và `Trạng thái = Đang phát`, sau đó đặt lại | Danh sách lọc chính xác theo tiêu chí | "Bộ lọc đơn hàng giúp khoanh vùng nhanh sự cố đang phát sinh." |
| 3 | Bấm `Tiếp nhận` trên cảnh báo P.301 → bấm `Xử lý` để mở Drawer chi tiết | Trạng thái chuyển sang đã tiếp nhận (`ACKNOWLEDGED`); Drawer hiển thị đầy đủ chỉ số, cảm biến và gợi ý hành động xử lý | "Quy trình khép kín gồm Tiếp nhận, gợi ý hành động nhanh, ghi chú hướng xử lý và đóng sự cố." |
| 4 | Nhập ghi chú xử lý → bấm `Lưu ghi chú` → chọn nhãn kết luận nhanh | Đóng sự cố (`RESOLVED`), hiển thị toast thành công và cập nhật số lượng chưa xử lý | "Các nhãn kết luận nhanh giúp thống kê nguyên nhân sự cố chuẩn xác." |
| 5 | Mở chi tiết cảnh báo khác và bấm `Xem trên bản đồ` | Chuyển đúng sang `/floorplan` đúng tầng, phòng và lớp chỉ số tương ứng | "Liên kết sâu cho phép nhảy thẳng từ sự cố tới đúng vị trí cảm biến trên bản đồ." |

**Tiêu chí Đạt**: Đơn vị hiển thị chính xác; luồng Tiếp nhận → Lưu ghi chú → Đóng sự cố hoạt động trơn tru; deep-link bản đồ đúng tầng/phòng.

---

### Clip 05 — Chi tiết Phòng đọc & Khám phá Dữ liệu (`/rooms/[id]`, `/telemetry-explorer`)
- **Route**: `/rooms/room-301`, `/telemetry-explorer` | **Vai trò**: `ADMIN`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Truy cập `/rooms/room-301` | Hiển thị đồng hồ điểm tiện nghi, 4 điểm thành phần (Nhiệt ẩm, Âm học, Không khí, Ánh sáng) và thông số chi tiết gồm `CO₂ (ppm)` | "Trang chi tiết phòng tổng hợp toàn diện 4 nhóm tiêu chí đánh giá môi trường đọc và nồng độ CO₂." |
| 2 | Cuộn xuống xem biểu đồ xu hướng 24 giờ & danh sách cảnh báo tại phòng | Biểu đồ Min–Max–Avg hiển thị rõ ràng (bao gồm chuỗi `CO₂`), không đè chữ | "Biểu đồ theo bucket giúp đánh giá biến động theo từng khung giờ trong ngày." |
| 3 | Chuyển sang `/telemetry-explorer`, chọn `Phòng đọc = TQB_301`, mốc nhanh `24 giờ` → bấm `Tra cứu` | Bảng dữ liệu thô (`raw`) hiển thị thời gian, thiết bị, nhiệt độ, độ ẩm, độ ồn, PM2.5, CO₂ (ppm), RSSI | "Cán bộ kỹ thuật có thể tra cứu từng gói tin thô phục vụ đối chiếu và kiểm định." |
| 4 | Bấm nút `Xuất CSV` | Tải xuống file `.csv` UTF-8 và hiển thị toast xác nhận số bản ghi đã xuất | "Dữ liệu tra cứu được xuất nhanh ra CSV phục vụ lập báo cáo." |

**Tiêu chí Đạt**: Biểu đồ render rõ; tra cứu dữ liệu trả về bảng đầy đủ cột; nút `Xuất CSV` tải file sạch có BOM UTF-8.

---

### Clip 06 — Quản trị Phòng đọc & Vẽ Đa giác Mặt bằng (`/admin/rooms`, `/admin/rooms/[id]/polygon`)
- **Route**: `/admin/rooms`, `/admin/rooms/[id]/polygon` | **Vai trò**: `ADMIN` hoặc `MANAGE_ZONES`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Vào `/admin/rooms`, lọc nhanh `Tầng 3` rồi quay về `Tất cả` | Bảng phòng hiển thị mã phòng, loại phòng, sức chứa, điểm mục tiêu và trạng thái mặt bằng | "Danh sách cho phép kiểm tra phòng nào đã vẽ đa giác mặt bằng và phòng nào chưa." |
| 2 | Bấm `Thêm phòng` → mở phần `Ngưỡng cảnh báo` (mặc định thu gọn) → chọn Loại phòng `Kho sách` | Phần ngưỡng mở ra và tự động cập nhật cặp `Độ ẩm tối thiểu 45%RH` / `Tối đa 60%RH` theo chuẩn kho sách | "Ngưỡng cảnh báo được thu gọn mặc định; khi chọn Kho sách, ngưỡng độ ẩm bảo quản tự điền theo chuẩn." |
| 3 | Thử nhập `Ồn TB tối đa = 78` ≥ `Ồn đỉnh = 70` và bấm `Tạo phòng` | Chặn submit ở client và báo lỗi `Ngưỡng ồn trung bình phải nhỏ hơn ngưỡng đỉnh` | "Hệ thống kiểm tra chặt chẽ tính nhất quán của ngưỡng trước khi lưu." |
| 4 | Sửa lại `Ồn TB = 55`, `Ồn đỉnh = 75`, điền `KHO_499`, Tầng `4`, tên `Kho Tài Liệu Mới 499` → bấm **`Tạo & vẽ mặt bằng`** | Tạo phòng thành công và điều hướng thẳng tới `/admin/rooms/{id}/polygon` | "Nút Tạo & vẽ mặt bằng rút ngắn thao tác mở ngay trình vẽ ranh giới phòng mới." |
| 5 | Chấm 4 đỉnh thành hình chữ nhật trên nền CAD (có đệm 4 phía, zoom/pan/toàn màn hình, tọa độ mét gắn hướng và đường gióng căn lề khi đặt cảm biến) → thấy nhãn `Đa giác hợp lệ` → bấm `Lưu đa giác` | Lưu polygon thành công (`PUT /rooms/{id}`); bấm `Thoát` khi có nháp sẽ hiện hộp thoại xác nhận `Thoát`/`Hủy` | "Trình vẽ hỗ trợ bắt lưới, phóng to toàn màn hình, kiểm tra đa giác tự cắt và gióng hàng cảm biến theo mét thực." |
| 6 | Quay lại `/admin/rooms` kiểm tra dòng `KHO_499` | Cột Mặt bằng cập nhật thành chấm xanh `4 đỉnh` | "Phòng mới sẵn sàng hiển thị chính xác trên bản đồ tầng mà không đè vào phòng cũ." |

**Tiêu chí Đạt**: `Ngưỡng cảnh báo` thu gọn khi mới mở; validation chặn ngưỡng sai; `Tạo & vẽ mặt bằng` chuyển đúng ID phòng mới; lưu 4 đỉnh cập nhật cột Mặt bằng thành `4 đỉnh`.

---

### Clip 07 — Quản trị Thiết bị IoT & Tự động Phát hiện (`/admin/devices/*`)
- **Route**: `/admin/devices/discovery`, `/admin/devices`, `/admin/devices/[id]` | **Vai trò**: `ADMIN`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Vào `/admin/devices/discovery` | Thấy thiết bị mới `ESP32-NEW-T4-09` vừa kết nối kèm RSSI & số gói tin | "Các trạm ESP32 mới kết nối MQTT được tự động đưa vào hàng chờ cấp phát." |
| 2 | Bấm `Cấp phát` → chọn phòng `TQB_402`, đặt tên thiết bị → bấm `Xác nhận cấp phát` | Mở modal `OneTimeKeyDialog` hiển thị API Key 1 lần; chỉ cho đóng sau khi tick `Tôi đã lưu khóa` | "API Key chỉ hiển thị đúng một lần nhằm bảo mật chứng thực phần cứng." |
| 3 | Vào `/admin/devices` (bảng gọn 5 cột: `Thiết bị`, `Phòng`, `Kết nối`, `Wi-Fi (dBm)`, `Thao tác`), thử lọc `Sóng Wi-Fi yếu (< -75 dBm)`, gõ tìm kiếm `T3-01` rồi bấm `Đặt lại` | Hiển thị bảng 5 cột không tràn ngang kèm cột `Wi-Fi (dBm)` và lọc tức thì theo cường độ sóng hoặc tên/mã phần cứng | "Người quản trị dễ dàng tra cứu hàng loạt trạm cảm biến trên bảng tối giản 5 cột và lọc nhanh theo trạng thái hoặc sóng Wi-Fi." |
| 4 | Vào chi tiết `/admin/devices/dev-301`, kiểm tra thẻ `Wi-Fi RSSI`, sửa tên thiết bị & bấm `Lưu thay đổi` | Toast xác nhận lưu thành công; thẻ tóm tắt hiển thị `Wi-Fi RSSI` và sơ đồ `RoomSensorPositionPicker` hiển thị tọa độ đặt cảm biến | "Có thể theo dõi cường độ sóng Wi-Fi, chỉnh sửa thông tin trạm và trực quan hóa vị trí lắp đặt theo mét thực tế." |
| 5 | Bấm `Cấp lại API Key` → xác nhận `Cấp khóa mới` → tick xác nhận lưu; thử bấm `Tạm ngưng` / `Kích hoạt` | Khóa cũ bị vô hiệu hóa, khóa mới sinh 1 lần; trạng thái hoạt động chuyển đổi tương ứng | "Hỗ trợ xoay vòng khóa API an toàn và tạm ngưng thiết bị khi bảo trì." |

**Tiêu chí Đạt**: Modal API Key khóa nút `Đóng` tới khi người dùng tick xác nhận; thiết bị đã cấp phát biến mất khỏi danh sách chờ và xuất hiện ở `/admin/devices`.

---

### Clip 08 — Quản trị Người dùng & Phân quyền RBAC (`/admin/users`, `/admin/roles`)
- **Route**: `/admin/users`, `/admin/roles` | **Vai trò**: `ADMIN` ↔ `VIEWER`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Vào `/admin/users` → bấm `Thêm người dùng` | Mở modal nhập tài khoản mới | "Phân hệ Người dùng quản lý tài khoản theo vai trò và phạm vi phân vùng phụ trách." |
| 2 | Điền `nhanvien_t4`, chọn vai trò `ZONE_MANAGER`, quan sát cảnh báo thiếu phân vùng rồi bấm chọn chip `ZONE_A`, `ZONE_B` → bấm `Tạo tài khoản` | Tài khoản mới xuất hiện ngay trong bảng kèm nhãn phân vùng `ZONE_A`, `ZONE_B` | "Việc gắn phân vùng đảm bảo nhân sự chỉ nhận cảnh báo đúng khu vực được giao." |
| 3 | Vào `/admin/roles` → tick cấp quyền `ACKNOWLEDGE_ALERT` cho vai trò `LIBRARIAN` | Thanh lưu nổi `roles-save-bar` xuất hiện báo có 1 vai trò thay đổi | "Ma trận Vai trò × Quyền hạn trực quan giúp kiểm soát quyền theo từng tác vụ." |
| 4 | Bấm `Lưu thay đổi` | Cập nhật thành công qua `PUT /roles/LIBRARIAN`, thanh lưu biến mất | "Mọi thay đổi phân quyền được lưu đồng bộ." |
| 5 | Mở phiên với vai trò `VIEWER` trên `/dashboard` | Menu bên trái tự động ẩn toàn bộ mục quản trị (`Phòng đọc`, `Thiết bị`, `Người dùng`, `Vai trò & quyền`) | "Giao diện luôn đồng bộ kiểm soát quyền truy cập theo phạm vi JWT thực tế." |

**Tiêu chí Đạt**: Tạo user hiển thị ngay ở bảng; `roles-save-bar` hoạt động chuẩn; phiên `VIEWER` ẩn hoàn toàn link quản trị.

---

### Clip 09 — Hồ sơ Cá nhân & Bảo mật Tài khoản (`/profile`)
- **Route**: `/profile` | **Vai trò**: Bất kỳ tài khoản đã đăng nhập

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Mở `/profile` | Hiển thị thông tin tài khoản, phân vùng và danh sách quyền gom nhóm rõ ràng | "Trang Hồ sơ minh bạch vai trò và quyền hạn của tài khoản hiện tại." |
| 2 | Sửa Email / Số điện thoại → bấm `Lưu thay đổi` | Toast xác nhận `Đã lưu thông tin liên hệ.` | "Người dùng chủ động cập nhật thông tin liên hệ nhận cảnh báo." |
| 3 | Nhập Mật khẩu hiện tại + Mật khẩu mới (2 lần) → bấm `Đổi mật khẩu` | Đổi mật khẩu thành công và tự động đăng xuất về `/login` yêu cầu đăng nhập lại | "Sau khi đổi mật khẩu, hệ thống thu hồi phiên cũ nhằm bảo đảm an toàn." |
| 4 | Đăng nhập lại bằng mật khẩu mới → quay lại `/profile` bấm `Đăng xuất` | Xóa phiên làm việc sạch sẽ và quay về `/login` | "Mật khẩu mới có hiệu lực ngay lập tức và chức năng Đăng xuất dọn sạch phiên." |

**Tiêu chí Đạt**: Đổi mật khẩu ép đăng xuất; mật khẩu mới đăng nhập lại thành công; nút `Đăng xuất` quay về `/login`.

---

### Clip 10 — Cài đặt Hệ thống & Song ngữ `VN ↔ EN` (`/settings`)
- **Route**: `/settings`, `/dashboard`, `/floorplan`, `/alerts`, `/admin/rooms` | **Vai trò**: `ADMIN`

| STT | Thao tác thực hiện | Kết quả mong đợi hiển thị | Lời thoại gợi ý |
| :---: | :--- | :--- | :--- |
| 1 | Mở `/settings`, thử bấm `Tắt âm` rồi bật lại `Bật âm` cảnh báo | Nút trạng thái đổi viền nhấn `#2F5D7C`, hiện toast `Đã cập nhật cài đặt.` | "Cán bộ trực có thể tắt/bật âm thanh chuông cảnh báo tùy theo môi trường trực." |
| 2 | Bấm chuyển ngôn ngữ sang `English` (`EN`) | Tiêu đề, menu trái, nút hành động đổi ngay sang tiếng Anh (`Settings`, `Overview`, `Floorplan`...) | "Hệ thống áp dụng từ điển song ngữ tập trung, đồng bộ trên toàn bộ ứng dụng." |
| 3 | Lần lượt đi qua `/dashboard`, `/floorplan?floor=3`, `/alerts` | Không sót chuỗi tiếng Việt chưa dịch trên giao diện điều hành | "Các nhãn chỉ số nhiệt, mức cảnh báo và trạng thái đều chuẩn hóa sang tiếng Anh." |
| 4 | Vào `/admin/rooms` → bấm `Add room` → mở `Alert thresholds` | Hiển thị `Room type defaults` và nút `Create & draw floorplan` đầy đủ | "Kể cả các phần mới bổ sung trong modal tạo phòng đều hỗ trợ đầy đủ 2 ngôn ngữ." |
| 5 | Quay lại `/settings` bấm `Tiếng Việt` | Khôi phục giao diện Tiếng Việt ban đầu | "Người dùng có thể chuyển đổi qua lại bất cứ lúc nào." |

**Tiêu chí Đạt**: Không còn chuỗi tiếng Việt sót lại khi chuyển sang `EN`; `minFont >= 12px`, `docOverflow = false` ở cả 2 ngôn ngữ.
