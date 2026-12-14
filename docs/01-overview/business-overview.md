# Tổng Quan Nghiệp Vụ & Miền Ứng Dụng / Business Overview & Domain Context

> **Đối tượng đọc / Audience:** Product Manager, Business Analyst, Quản lý Thư viện, Stakeholder, Kỹ sư mới gia nhập.  
> **Phạm vi kiểm chứng / Evidence Scope:** Quy tắc phân loại phòng, chuẩn ngưỡng môi trường, vai trò người dùng và tính năng UI được trích xuất từ mã nguồn (`RoomType.java`, `RoomThresholdConfig.java`, `ComfortScoreService.java`, `ApplicationInitConfig.java`, `frontend/src/app/`).

---

## 1. Bối Cảnh & Bài Toán / Context & Problem Statement

**[VI]** **Thư viện Tạ Quang Bửu (ĐH Bách khoa Hà Nội)** là tòa nhà học thuật đa tầng (**10 tầng** trong mô hình CAD `76.0m × 57.2m`, `96` preset không gian) có lưu lượng sinh viên lớn cùng nhiều khu vực chức năng đối lập nhau về yêu cầu môi trường:
- **Phòng đọc sách & tự học (`STUDY_ROOM`)**: Cần sự yên tĩnh, ánh sáng đạt chuẩn đọc sách, không khí ít bụi mịn và nhiệt độ dễ chịu.
- **Kho bảo quản sách (`BOOK_STORAGE`)**: Nhạy cảm nghiêm trọng với độ ẩm cao (nguy cơ nấm mốc hư hại tài liệu) và nhiệt độ không ổn định; không yêu cầu khắt khe về ánh sáng cao hay độ ồn thấp như phòng đọc.
- **Phòng / Sảnh mượn trả (`CIRCULATION_HALL`)**: Khu vực giao dịch đông người, ngưỡng dung sai tiếng ồn và bụi mịn cao hơn.

Nếu chỉ xem từng bảng số rời rạc từ cảm biến, **Quản lý thư viện** rất khó trả lời nhanh trong vài giây: *"Tầng nào đang có phòng bất ổn? Do ồn, nóng, ẩm hay bụi? Đã có ai tiếp nhận xử lý chưa?"*. **AIoTLibTQB** giải quyết bài toán này bằng chỉ số tổng hợp **LCS (0–100)**, bản đồ nhiệt không gian 2D trực quan và luồng điều phối cảnh báo có trách nhiệm giải trình.

**[EN]** **Ta Quang Buu Library (Hanoi University of Science and Technology)** spans multiple floors (`76.0m × 57.2m` footprint across **10 CAD floors**, `96` room presets) with diverse functional zones holding conflicting environmental requirements:
- **Study Rooms (`STUDY_ROOM`)**: Require quiet acoustics, proper reading illumination, clean air, and comfortable temperature.
- **Book Storage (`BOOK_STORAGE`)**: Strictly sensitive to high humidity (mold risk to archival books) and thermal drift, while tolerant of moderate noise and dim lighting.
- **Circulation Halls (`CIRCULATION_HALL`)**: High-traffic service lobbies with wider acoustic and particulate tolerances.

Raw telemetry tables alone fail to let **Library Managers** answer within seconds: *"Which rooms need intervention right now, why, and who is handling it?"*. **AIoTLibTQB** solves this by synthesizing sensor streams into a 0–100 **Library Comfort Score (LCS)**, projecting them onto a 2D AutoCAD spatial heatmap, and driving a tracked 4-stage alert workflow.

---

## 2. Nhóm Người Dùng & Vai Trò / Actors & Target Personas

Ma trận vai trò thực tế được khởi tạo trong [`ApplicationInitConfig.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/ApplicationInitConfig.java) kết hợp cổng công khai [`PublicController.java`](../../src/main/java/com/example/AIoTLibTQB/controller/PublicController.java):

| Vai trò / Role | Mô tả nghiệp vụ / Business Responsibility | Khu vực màn hình chính / Primary Screens |
| :--- | :--- | :--- |
| **Quản lý & Thủ thư chính**<br>`LIBRARIAN` / `ADMIN` | Giám sát toàn bộ phân khu (`VIEW_ALL_ZONES`) trên `/dashboard` và `/floorplan`, xử lý sự cố từ Alert Inspector Drawer & `/alerts`, tạo/sửa phòng & điều chỉnh ngưỡng phòng, vẽ đa giác/đặt cảm biến, chỉnh sửa nội thất `1:100`, duyệt thiết bị mới, tra cứu raw & xuất CSV. `ADMIN` có toàn quyền IAM (user/role/permission) và quyền xóa phòng/thiết bị. | `/floorplan`, `/dashboard`, `/alerts`, `/rooms/[id]`, `/telemetry-explorer`, `/admin/*` |
| **Thủ thư phụ trách khu vực**<br>`ZONE_MANAGER` | Giám sát dữ liệu telemetry tổng hợp trên bản đồ phòng; xem raw telemetry explorer, thiết bị và xử lý cảnh báo bị **cô lập chặt trong phạm vi `assignedZones`** được giao. | `/floorplan`, `/dashboard`, `/alerts`, `/rooms/[id]`, `/telemetry-explorer` |
| **Kỹ thuật viên bảo trì**<br>`MAINTENANCE` | Kiểm tra sức khỏe trạm đo (`ONLINE/OFFLINE`, `wifiRssi`) trong phân khu `assignedZones`, bật lớp **Data Reliability / Vùng mù (Blindspots)**, chỉnh sửa bố trí nội thất `1:100` (`EDIT_FURNITURE`), xử lý sự cố thiết bị (không xem raw telemetry detail). | `/floorplan` (Tech Overlay & Furniture Editor), `/alerts`, `/admin/devices` |
| **Bạn đọc đã đăng nhập**<br>`VIEWER` / `USER` | Tra cứu độ yên tĩnh và gợi ý khu bàn đọc phù hợp (ẩn thông tin phần cứng theo quy tắc `FE-VIZ-09`; chỉ dùng dữ liệu tóm tắt `READ_SENSOR_DATA` + `VIEW_ZONE_SUMMARY`, không truy cập `/telemetry-explorer`). `VIEWER` có thêm quyền xem cảnh báo được gán zone. | `/floorplan`, `/dashboard`, `/rooms/[id]` |
| **Khách / Sinh viên tại Kiosk**<br>*(Public Unauthenticated)* | Xem màn hình Kiosk sảnh thư viện không cần đăng nhập: điểm LCS, nhiệt độ/ẩm/ồn và gợi ý khu vực đọc bài (ẩn hoàn toàn dữ liệu thiết bị & nhật ký bảo trì). | `/kiosk` |
| **Trạm cảm biến phần cứng**<br>`DEVICE` *(Machine Account)* | Gửi telemetry, heartbeat và trạng thái LWT thông qua MQTT `:1883` (dev) / MQTTS TLS `:8883` (prod) hoặc REST API dự phòng; bị chặn đọc API phòng đọc/người dùng. | Mosquitto `:1883` / MQTTS `:8883`, `/api/v1/devices/authenticate` |

---

## 3. Tính Năng Cốt Lõi Theo Góc Nhìn Sản Phẩm / Core Product Capabilities

1. **Giám sát Bản đồ Nhiệt Không gian 2D (Spatial Heatmap 2D — `/floorplan`)**
   - **[VI]** Hiển thị **10 bản vẽ AutoCAD SVG** chuẩn tỉ lệ thực `76.0m × 57.2m` (**96 preset phòng** từ Tầng 1 đến Tầng 10; khung thông tầng `ATRIUM_VOID` chỉ vẽ trên Tầng 2–5), thanh công cụ tối giản 1 hàng (`flex-nowrap`), hộp chú giải nổi đóng/mở linh hoạt, **8 lớp bản đồ nhiệt** (`comfortScore`, `noiseAvg`, `temperature`, `humidity`, `lux`, `pm2_5`, `co2`, `wifiRssi`), Semantic Zoom 3 cấp (`Overview → Intermediate → Detail`, phóng tới `8.0x`), gom cụm cảm biến khi thu nhỏ, bảng màu thân thiện người mù màu kèm 4 ký hiệu hình học (`● ▲ ◆ ○`). *(Các bảng phụ cũ như `ManagerSummaryStrip`, `FloorRoomTree`, `TimeComparisonBar` và `FloorplanMinimap` đã được tinh gọn/gỡ khỏi `/floorplan` theo `[MAP-01]` để tối đa hóa không gian bản đồ.)*
   - **[EN]** Renders **10 scaled `76.0m × 57.2m` AutoCAD SVG floorplans** (**96 room presets** across Floors 1–10; atrium void rendered on Floors 2–5) with a streamlined single-row toolbar, collapsible floating legend, **8 heatmap layers**, 3-tier Semantic Zoom (up to `8.0x`), node clustering, and colorblind-safe palettes paired with 4 geometric status symbols (`● ▲ ◆ ○`). *(Legacy auxiliary panels such as `ManagerSummaryStrip`, `FloorRoomTree`, `TimeComparisonBar`, and `FloorplanMinimap` were intentionally removed/unmounted from `/floorplan` under `[MAP-01]` to maximize map canvas space.)*
2. **Phân tích Lịch sử Chuỗi Thời gian & Xuất Dữ liệu / Historical Analytics & CSV Export**
   - **[VI]** Biểu đồ `Min/Max/Avg` đa khung (`6h`, `24h`, `7d` với bước gộp `15m`, `1h`, `1d` kết hợp bảng rollup `telemetry_hourly` 1 năm & `telemetry_daily` 5 năm) tại `/rooms/[id]`, cùng trang tra cứu dữ liệu thô 24h (tối đa `2.000` bản ghi/lần, gắn header `X-Data-Truncated`) và xuất tệp CSV an toàn tại `/telemetry-explorer`, hỗ trợ liên kết sâu URL (`Deep Link`) trên `/floorplan`.
   - **[EN]** Multi-range `Min/Max/Avg` bucket charts (`6h`/`24h`/`7d` at `15m`/`1h`/`1d` backed by `telemetry_hourly` 1y and `telemetry_daily` 5y rollups) on `/rooms/[id]`, plus a 24h raw explorer (capped at `2,000` rows with `X-Data-Truncated` banner) with safe CSV export on `/telemetry-explorer` and shareable `/floorplan` URL deep links.
3. **Bố trí Nội thất Tỉ lệ 1:100 & Độ Tin Cậy Dữ Liệu / 1:100 Furniture Layout & Data Reliability**
   - **[VI]** Kỹ thuật viên/Quản trị chỉnh sửa vị trí bàn, ghế, ghế băng, giá sách, quầy, PC, cửa và trạm IoT ngay trên bản đồ (snap lưới, chống chồng lấn SAT OBB, lưu lịch sử phiên bản `@Version`). Lớp chẩn đoán 4 trạng thái (`Đo trực tiếp`, `Ước lượng`, `Vùng mù`, `Dữ liệu cũ > 2 phút`) cho thấy nơi nào thiếu cảm biến phủ sóng.
   - **[EN]** Authorized roles edit 1:100 room furniture layouts (grid snap, SAT OBB overlap prevention, optimistic `@Version` audit log). A 4-state Data Reliability overlay flags `Measured`, `Interpolated`, `Blindspot`, and `Stale (> 2 min)` areas.
4. **Động cơ Cảnh báo & Điều phối Sự cố / Alert Engine & 4-Step Incident Workflow**
   - **[VI]** Lọc nhiễu bằng bộ đếm bền vững `30s` (`60s` cho độ ồn tại `STUDY_ROOM`/`CIRCULATION_HALL` kèm lệnh LED `WARN_PULSE` nhắc nhở tại chỗ) và hồi phục chống rung `60s`; phân cấp mức độ `LOW / MEDIUM / HIGH / CRITICAL`; hiển thị gợi ý hành động 1 dòng trên UI (`actionHints.ts`); theo dõi 4 bước `Mới (NEW) → Đã tiếp nhận (ACKNOWLEDGED) → Đang xử lý (IN_PROGRESS) → Đã đóng (RESOLVED)` kèm người phụ trách, ghi chú, nhãn kết luận, snooze (`0–240` phút, mặc định `15` phút) và leo thang Email SMTP bất đồng bộ.
   - **[EN]** Anti-flapping FSM (`30s` sustain, `60s` Tier-1 LED window for reading/hall noise, `60s` recovery hysteresis), 4 severity ranks (`LOW..CRITICAL`), 1-line frontend action hints (`actionHints.ts`), 4-stage incident workflow (`NEW → ACKNOWLEDGED → IN_PROGRESS → RESOLVED`) with assignee tracking, resolution tags, snooze (`0–240` min, default `15m`), and async SMTP email escalation.

---

## 4. Quy Chuẩn Môi Trường Áp Dụng Trong Code / Standards Implemented in Code

Bảng dưới đây đối chiếu chuẩn quốc tế được trích dẫn trong [`ComfortScoreService.java`](../../src/main/java/com/example/AIoTLibTQB/service/ComfortScoreService.java), cấu hình ngưỡng mặc định lưu ở [`RoomThresholdConfig.java`](../../src/main/java/com/example/AIoTLibTQB/document/RoomThresholdConfig.java) và luật phát cảnh báo tự động thực thi tại [`AlertRuleEngine.java`](../../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java):

| Loại phòng (`RoomType`) | Tham chiếu chuẩn / Referenced Standards | Độ ồn TB / Đỉnh (`dBA`) | Nhiệt độ (`°C`) | Độ ẩm (`%RH`) | Bụi mịn `PM2.5` (`µg/m³`) | Ánh sáng tối ưu (`Lux`) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `STUDY_ROOM` *(Phòng đọc)* | ANSI/ASA S12.60, EN 12464-1, ASHRAE 55 | Cảnh báo `> 65` / `> 75` (tức thời `≥ 85`) | Tối ưu `23.5–25.5`<br>Cảnh báo tự động `< 18.0` hoặc `> 32.0` | Tối ưu `40–60`<br>Mặc định `35–70` *(chỉ bắn alert khi phòng cấu hình ngưỡng độ ẩm tường minh)* | Cảnh báo `> 50` (tối ưu `≤ 10`) | `400–600` |
| `BOOK_STORAGE` *(Kho sách)* | ISO 11799, IFLA | Cảnh báo `> 70` / `> 80` (tức thời `≥ 85`) | Tối ưu `18.0–22.0`<br>Cảnh báo tự động `< 18.0` hoặc `> 24.0` | Tối ưu `45–55`<br>**Cảnh báo tự động `< 45` hoặc `> 60`** | Cảnh báo `> 35` (tối ưu `≤ 10`) | `≤ 100` *(chống phai mực/giấy)* |
| `CIRCULATION_HALL` *(Sảnh mượn trả)* | Thực tế vận hành dịch vụ bạn đọc | Cảnh báo `> 70` / `> 80` (tức thời `≥ 85`) | Tối ưu `24.0–26.5`<br>Cảnh báo tự động `< 20.0` hoặc `> 32.0` | Tối ưu `40–65`<br>Mặc định `35–70` *(chỉ bắn alert khi phòng cấu hình ngưỡng độ ẩm tường minh)* | Cảnh báo `> 50` (tối ưu `≤ 15`) | `300–500` |

> **Lưu ý từ [`AlertRuleEngine.java:630-683`](../../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java):** Động cơ cảnh báo Backend đánh giá **cả 2 chiều nhiệt độ** (`TEMPERATURE` khi `temp > tempMax` và `TEMPERATURE_LOW` khi `temp < tempMin`). Với độ ẩm (`HUMIDITY_HIGH` / `HUMIDITY_LOW`), Backend luôn tự động kích hoạt cho kho sách `BOOK_STORAGE`, và cũng kích hoạt cho `STUDY_ROOM`/`CIRCULATION_HALL` nếu phòng đó được quản trị viên cấu hình ngưỡng độ ẩm tường minh (`hasExplicitHumidityThresholds`).

---

## 5. Thông Tin Nghiệp Vụ Cần Bổ Sung / Business Information Pending Confirmation

- `[CẦN BỔ SUNG / TO BE ADDED: Mục tiêu KPI & SLA vận hành chính thức của Thư viện Tạ Quang Bửu — ví dụ: thời gian phản hồi tối đa khi có cảnh báo HIGH/CRITICAL, thời gian trực ca kỹ thuật và chủ sở hữu quy trình bàn giao thực địa.]`
- `[CẦN BỔ SUNG / TO BE ADDED: Quy trình đào tạo thủ thư và danh mục phân khu Zone vật lý chính thức khi mở rộng lắp đặt cảm biến cho toàn bộ 96 không gian trên 10 tầng.]`
