# CẨM NANG TOÀN DỰ ÁN AIoTLibTQB — HỆ THỐNG GIÁM SÁT VI KHÍ HẬU & ÂM HỌC THƯ VIỆN TẠ QUANG BỬU

- **Dự án:** `AIoTLibTQB` — Hệ thống AIoT Giám sát Môi trường & Âm học Thời gian thực Thư viện Tạ Quang Bửu (ĐHBK Hà Nội)
- **Nguồn trích xuất thực tế:**
  - Repository chính: `AIoTLibTQB` (Backend Java 21 / Spring Boot `3.5.16`, Tomcat `10.1.63`, Jackson `2.21.9`, MongoDB `8.0`, Mosquitto `2.0`, Frontend Next.js `15.5.29` / React `19`, Caddy `2`, Cloudflare Tunnel, IoT Simulator Node.js `22`, `15` Deploy/Ops Scripts, CI/CD).
  - Repository Firmware nhúng song hành: Bên trong repo `AIoTLibTQB`, thư mục mã nguồn nhúng C/C++ là **`[CHƯA CÓ TRONG REPO AIoTLibTQB]`** (repo chính chỉ chứa đặc tả giao thức `docs/03-technical-specs/iot-hardware-protocol.md` và bộ giả lập phần mềm `tools/iot-simulator/`). Toàn bộ mã nguồn Firmware ESP32-S3 thực tế (**`v1.3.0`**, ESP-IDF v4.4.8) của cùng hệ thống nằm tại repo song hành **`firmware`** (`main/*.c`, `main/*.h`, `partitions.csv`, `sdkconfig`, `BANG_BOM_CHI_TIET_MUA_LINH_KIEN_NODE_1.csv`) và được đối chiếu 1:1 kèm `file:line` trong Chương 1, 2, 4, 5, 6.
- **Nguyên tắc biên soạn:** 100% thông số, tên file, chân GPIO/I2C/I2S/ADC, topic MQTT, endpoint API/STOMP, biến môi trường, ngưỡng cảnh báo và tên trạng thái trích xuất trực tiếp từ mã nguồn thực tế; mọi hạng mục không tồn tại trong code được ghi rõ `[CHƯA CÓ TRONG REPO]`. Mọi giá trị mật khẩu/khóa bí mật được che bằng `***`.

---

## CHƯƠNG 1 – DỰ ÁN CÓ GÌ (TỔNG QUAN & TÍNH NĂNG)

### 1.1. Mục tiêu & Giá trị vận hành của hệ thống
`AIoTLibTQB` số hóa công tác quản trị không gian học tập và bảo quản tài liệu tại **Thư viện Tạ Quang Bửu** với 5 trụ cột tính năng đang chạy trong mã nguồn:

1. **Giám sát vi khí hậu, chất lượng không khí và âm học 24/7:** Thu thập liên tục độ ồn (`LAeq` & đỉnh `LApeak`), bụi mịn `PM2.5`, nhiệt độ, độ ẩm, cường độ sáng (`Lux`), khí `CO2` và sóng `Wi-Fi RSSI` từ mạng cảm biến `ESP32-S3`.
2. **Chấm điểm tiện nghi đa chiều — Library Comfort Score (`LCS`, thang `0–100`):** Tính điểm từng thành phần (`acousticScore`, `airScore`, `thermalScore`, `lightScore`) theo loại hình phòng (`STUDY_ROOM`, `BOOK_STORAGE`, `CIRCULATION_HALL`), áp dụng công thức phạt nút cổ chai `lcsRaw = weightedSum * (0.30 + 0.70 * minScore / weightedSum)` (`src/main/java/com/example/AIoTLibTQB/service/ComfortScoreService.java:115-118`) và phân hạng `Platinum` (`>=90`), `Gold` (`>=75`), `Silver` (`>=60`), `Bronze` (`>=45`), `Poor` (`<45`), `N/A` khi thiếu dữ liệu (`frontend/src/config/thresholds.ts:15-89`).
3. **Cảnh báo thông minh 2 tầng (Tại biên & Máy chủ) chống nhiễu:**
   - **Tầng biên (ESP32-S3):** Điều khiển 3 đèn LED PWM (`Xanh lá`, `Xanh dương`, `Đỏ 3Hz`, `Xanh ngọc Cyan`), loa I2S nhắc nhở (`1 kHz`, `160ms`, khóa lặp `30s`) và màn hình OLED 128×64 tại chỗ kể cả khi mất mạng.
   - **Tầng máy chủ (`AlertRuleEngine`):** Máy trạng thái FSM có cửa sổ chờ `PENDING` (`30s` môi trường / `60s` ồn tại phòng đọc & sảnh), phát hiện cụm 3 xung ồn đỉnh, gộp nhiều cảm biến thành 1 sự cố cấp phòng (`roomIncidentKey`), độ trễ hồi phục `HYSTERESIS_WINDOW = 60s` kèm vùng chết `deadband`, quy trình xử lý 4 bước (`NEW` → `ACKNOWLEDGED` → `IN_PROGRESS` → `RESOLVED`), tạm ẩn `Snooze` (mặc định `15 phút`), bắn lệnh ngược `SET_LED_STATE` xuống mạch và gửi Email leo thang (`AlertEmailNotificationService`).
4. **Bản đồ mặt bằng CAD 2D tương tác 1:100 (10 tầng) & Cổng Kiosk công khai:** **10 bản vẽ tầng SVG** (`frontend/public/floorplans/tqb-floor-1.svg` .. `tqb-floor-10.svg`, **96 preset không gian**), 8 lớp nhiệt đồ nội suy không gian (`Gaussian RBF` + LRU 48 bitmap), thanh công cụ tối giản 1 hàng + chú giải đóng/mở (`[MAP-01]`), trình chỉnh sửa đa giác biên phòng & kéo đặt cảm biến theo mét thực, xếp nội thất kiểm tra va chạm `SAT OBB` (`FurnitureGeometryValidator.java`), và màn hình công khai `/kiosk` cho sinh viên tự tìm phòng yên tĩnh (ẩn hoàn toàn kho sách `BOOK_STORAGE` và thông số phần cứng).
5. **Bảo mật & Phân quyền theo Phân khu (`RBAC` + `Zone ABAC`):** 7 vai trò chuẩn, 16 quyền hạn, xác thực JWT `HS512` xoay vòng refresh token (`RTR`), tách phiên nhân viên (`sessionStorage`) và Kiosk (`localStorage`), cô lập người dùng theo `assignedZones` trên cả REST API lẫn WebSocket STOMP (`ZoneAccessService.java`, `StompChannelInterceptor.java`, `StompSessionRegistry.java`), và cô lập MQTT theo từng `hardwareId` (`acl.conf` quy tắc `%u`).

### 1.2. Danh sách 4 Phân khu (Zone), 96 Preset Kiến trúc 10 Tầng & Cụm Demo Chuẩn `TQB_411` (8 Trạm đo)
Định nghĩa 4 phân khu chuẩn nằm tại `src/main/resources/application.yaml:61-70`; cấu hình bộ giả lập mẫu hiện tại nằm tại `tools/iot-simulator/config/rooms.json` (kèm bố trí 61 món nội thất tại `tools/iot-simulator/config/tqb-411-furniture.json`), trong khi 96 preset mặt bằng 10 tầng được khai báo tại `frontend/src/config/tqb-floorplan-presets.ts` và `tqb-floorplan-presets-upper.ts`.

#### A. Danh mục 4 Phân khu (`app.zone.definitions`)
| Mã Zone | Tên phân khu | Phạm vi áp dụng điển hình |
| :--- | :--- | :--- |
| `ZONE_A` | Khu Vực Học Tập Yên Tĩnh & Phòng Đọc Chính | Phòng đọc chuyên ngành chuẩn demo **`TQB_411`** (Tầng 4) và các phòng đọc yên tĩnh cánh Bắc/Tây |
| `ZONE_B` | Khu Vực Thảo Luận Nhóm & Phòng Đọc Cánh Đông | Cụm phòng thảo luận nhóm & phòng đọc cánh Đông |
| `ZONE_C` | Khu Lưu Trữ Đặc Biệt & Phòng Truyền Thống | Các kho sách bảo quản (`BOOK_STORAGE`) & khu lưu trữ quý hiếm |
| `ZONE_HALL` | Khu Vực Sảnh Lưu Thông & Dịch Vụ Bạn Đọc | Sảnh trung tâm & khu mượn trả (`CIRCULATION_HALL`) |

#### B. Cấu hình Demo Chuẩn Hiện Hành trong `tools/iot-simulator/config/rooms.json` (`1` Phòng · `8` Node ESP32-S3 · `61` Món Nội Thất)
| Tầng | Mã phòng | Tên phòng / Khu vực | Loại phòng (`RoomType`) | Sức chứa | Mục tiêu LCS | Danh sách `8` `hardwareId` tối ưu `0%` điểm mù (`firmwareVersion: 1.3.0`) |
| :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| 4 | `TQB_411` *(kế thừa alias `TQB_401`)* | Phòng Đọc Chuyên Ngành 411 (`570.57 m²`, `6` cột kết cấu, `61` món nội thất gồm `8` `IOT_NODE`) | `STUDY_ROOM` (`ZONE_A`) | 200 | 88.0 | `ESP32_TQB_411_NW`, `ESP32_TQB_411_NCW`, `ESP32_TQB_411_NCE`, `ESP32_TQB_411_NE`, `ESP32_TQB_411_SW`, `ESP32_TQB_411_SCW` *(demoSurge)*, `ESP32_TQB_411_SCE`, `ESP32_TQB_411_SE` *(demoSurge)* |

*(95 không gian kiến trúc còn lại từ Tầng 1 đến Tầng 10 hiển thị sẵn dạng preset CAD trống cảm biến trên giao diện để Quản trị viên tạo phòng và gắn mạch thực tế bất cứ lúc nào.)*

### 1.3. Toàn bộ Chỉ số Môi trường & Vận hành đang đo
Trích từ `TelemetrySanitizerService.java:32-45`, `MqttMessageDispatcherService.java:553-558`, `ComfortScoreService.java:59-131` và `C:\Users\chautm\firmware\main\app_config.h:197-210`:

| Chỉ số | Trường JSON MQTT (`@JsonAlias`) | Đơn vị | Dải vật lý hợp lệ | Cảm biến nguồn | Ghi chú xử lý trong code |
| :--- | :--- | :---: | :---: | :--- | :--- |
| Độ ồn trung bình (`LAeq`) | `data.acoustics.noise_avg` (`noiseAvg`) | `dBA` | `[30.0, 110.0]` | `INMP441` (I2S 16 kHz, A-weighting 3 Biquad) | Cấm gửi `0`; có Forward-fill `30s`. |
| Độ ồn đỉnh (`LApeak`) | `data.acoustics.noise_peak` (`noisePeak`) | `dBA` | `[30.0, 130.0]` | `INMP441` | **Không** Forward-fill; kẹp tối thiểu `>= noiseAvg`. |
| Độ ồn đơn *(legacy)* | `data.acoustics.noise` (`sound`, `db`, `dBA`) | `dBA` | `[30.0, 130.0]` | *(Tương thích cũ)* | Nếu có, Server tự tính `noiseAvg` trượt `30s` (tối đa `1,000` mẫu). Firmware `v1.3.0` không gửi kèm trường này. |
| Bụi mịn PM2.5 | `data.air_quality.pm2_5` (`pm25`) | `µg/m³` | `[0.0, 1000.0]` | `Sharp GP2Y1014AU0F` | Lọc trung vị 9 xung + làm mượt EMA (`alpha=0.35`). |
| Bụi PM1.0 / PM4.0 / PM10 | `pm1_0`, `pm4_0`, `pm10` | `µg/m³` | `[0.0, 1000.0]` | `SPS30` *(tùy chọn)* | Backend có hỗ trợ DTO/Sanitizer; driver phần cứng `SPS30` trên Firmware `v1.3.0`: **`[CHƯA CÓ TRONG REPO]`**. |
| Nhiệt độ | `data.environment.temperature` | `°C` | `[0.0, 60.0]` | `Sensirion SHT30` (dự phòng `SCD40`) | Kiểm tra CRC-8; bỏ `0x0000`/`0xFFFF`. |
| Độ ẩm tương đối | `data.environment.humidity` | `%RH` | `[0.0, 100.0]` | `Sensirion SHT30` | Tự bật bộ sấy `heater` `30s` khi `RH > 90%` (`mock_sensor.c:204-209`). |
| Độ rọi ánh sáng | `data.environment.lux` | `Lux` | `[0.0, 65535.0]` | `ROHM BH1750FVI` | Loại bỏ thanh ghi tràn `0xFFFF`. |
| Khí CO₂ | `data.environment.co2` (`CO2`, `co2_ppm`) | `ppm` | `[300.0, 5000.0]` | `Sensirion SCD40` | Trường tùy chọn; ngoài dải bỏ qua âm thầm (`trackOutOfBounds=false`), không báo lỗi cảm biến. |
| Sóng Wi-Fi | `wifi_rssi` (`wifiRssi`) | `dBm` | `[-120, 0]` | ESP32-S3 Wi-Fi STA | Lưu vào `telemetry_records.wifiRssi` và `devices.lastWifiRssi`; UI cảnh báo sóng yếu `< -75 dBm`. |
| Trạng thái nguồn UPS | `ups.power_mode`, `ups.battery_pct` | `0/1`, `%` | — | Firmware `main.c:271` | Firmware gửi kèm cuối JSON; lưu DB & hiển thị UI phía Backend/Frontend: **`[CHƯA CÓ TRONG REPO]`** (bỏ qua an toàn nhờ `@JsonIgnoreProperties`). |
| Điểm tiện nghi (`LCS`) | `comfortScore.*` *(Server sinh)* | `0–100` | `[0.0, 100.0]` | `ComfortScoreService` | Trả kèm `overall`, `grade` và 4 điểm thành phần (`acoustic`, `air`, `thermal`, `light`). |

### 1.4. Bản đồ Thư mục & Vai trò từng Module (Tra cứu nhanh khi cần sửa code)
| Khi cần sửa / tìm... | Mở đúng thư mục hoặc tệp | Vai trò thực tế |
| :--- | :--- | :--- |
| Bảo mật, JWT, CORS, MQTT, WebSocket, Seed Role/Admin | `src/main/java/com/example/AIoTLibTQB/configuration/` | **18** lớp cấu hình (`SecurityConfig`, `TraceIdFilter`, `RequestBodySizeLimitFilter`, `RateLimitFilter`, `RateLimitProperties`, `MqttConfig`, `MqttHealthIndicator`, `WebSocketConfig`, `StompChannelInterceptor`, `StompSessionRegistry`, `MongoTimeSeriesInitConfig`, `AsyncConfig`, `ApplicationInitConfig`, `ZoneProperties`...). |
| REST API Endpoints (`/api/v1/*`) | `src/main/java/com/example/AIoTLibTQB/controller/` | **10** REST Controllers (`56` handler methods: `Authentication`, `User`, `Role`, `Permission`, `Zone`, `Room`, `Device`, `Telemetry`, `Alert`, `Public`). |
| Schema MongoDB, TTL & Indexes | `src/main/java/com/example/AIoTLibTQB/document/` & `repository/` | **11** `@Document` collections (gồm `telemetry_hourly` 1y & `telemetry_daily` 5y) + `10` embedded sub-documents (`21` lớp) và `9` `MongoRepository`. |
| Contract JSON MQTT & Request/Response DTO | `src/main/java/com/example/AIoTLibTQB/dto/` | `dto/mqtt/` (`TelemetryPayload`, `StatusPayload`, `DeviceCommandPayload`), `dto/request/` (19), `dto/response/` (19). |
| Trạng thái, Quyền, Vai trò, Mã lỗi (**60** mã) | `src/main/java/com/example/AIoTLibTQB/enums/` & `exception/` | `AlertSeverity`, `AlertStatus`, `AlertType`, `AlertWorkflowStatus`, `ErrorCode` (`60`), `Permission` (`16`), `Role` (`7`), `RoomType` (`3`), `GlobalExceptionHandler`. |
| Luồng xử lý Telemetry, LCS, FSM Cảnh báo, Rollup, Watchdog, LED | `src/main/java/com/example/AIoTLibTQB/service/` | **31** lớp dịch vụ lõi (`MqttMessageDispatcherService`, `TelemetrySanitizerService`, `ComfortScoreService`, `TelemetryRollupService`, `TqbPresetColumnsRegistry`, `AlertRuleEngine`, `DeviceWatchdogService`, `DeviceCommandPublisherImpl`, `TelemetryConflationService`, `ZoneAccessService`...). |
| Cấu hình Spring & biến môi trường Backend | `src/main/resources/application.yaml`, `application-prod.yaml`, `logback-spring.xml` | Mongo URI timeout, JWT, CORS, MQTT/MQTTS, Zone definitions, Alert Email, Actuator liveness/readiness, Logback JSON prod. |
| Giao diện 17 trang Web (Public & Protected) | `frontend/src/app/` | 3 trang công khai (`/`, `/login`, `/kiosk`) và 14 trang cần đăng nhập dưới `(protected)/`. |
| Khung ứng dụng, Sidebar RBAC, Chuông cảnh báo, UI Kit | `frontend/src/components/` | `layout/AppShell.tsx` và **9** tệp UI primitives trong `ui/`. |
| Ngưỡng màu UI, Cấu hình HMI, Bảng màu thiết kế | `frontend/src/config/` & `frontend/src/styles/tokens.css` | `thresholds.ts`, `floorplan-hmi.config.ts`, `furniture-catalog.ts` (`8` loại), `tqb-floorplan-presets.ts` & `tqb-floorplan-presets-upper.ts` (`96` presets). |
| Nghiệp vụ Frontend theo miền (API, Queries, Components) | `frontend/src/features/` | 8 domain slices: `alerts`, `auth`, `devices`, `floorplan`, `iam`, `rooms`, `telemetry`, `zones`. |
| Bản đồ Gaussian RBF, HTTP Refresh, RBAC, STOMP Realtime | `frontend/src/lib/` | `floorplan/` (`15` module), `http/`, `rbac/capabilities.ts`, `realtime/stomp-client.ts`, `use-room-stream.ts`, `format/`. |
| Đa ngôn ngữ VI / EN & Bản vẽ CAD **10 tầng** | `frontend/src/i18n/`, `frontend/src/messages/`, `frontend/public/floorplans/` | Từ điển song ngữ đối xứng `vi.ts`/`en.ts` (`61` mã) + `floorplanMessages.ts` + **10** tệp `tqb-floor-1..10.svg`. |
| Cấu hình MQTT Broker & ACL `%u` | `mosquitto/config/` | `mosquitto.conf` (Dev), `mosquitto.prod.conf` (TLS `:8883`), `acl.conf` (3 pattern `%u`). |
| Docker, Reverse Proxy Caddy, Tunnel, Script vận hành & CI/CD | `docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.prod.yml`, `docker-compose.tunnel.yml`, `deploy/`, `.github/workflows/ci-cd.yml`, `.trivyignore` | 4 cấu hình Compose, `Caddyfile` & `Caddyfile.tunnel`, **15** script `deploy/*.sh` (`generate-env.sh`, `generate-mqtt-certs.sh`, `up.sh`, `switch-domain.sh`, `verify-prod.sh`, `reset-prod-db.sh`, `mqtt-device-user.sh`, `backup-mongo.sh`, `restore-mongo.sh`, `restore-dr-bundle.sh`, `migrate-telemetry-timeseries.sh`...). |
| Bộ giả lập 8 node `TQB_411` & Công cụ CAD/QA/Quay video | `tools/iot-simulator/`, `tools/floorplan/`, `tools/acceptance-recorder/`, `tools/cloudflared/`, `demo/scripts/` | Giả lập `v1.3.0` (`11` kịch bản, `12` test), `extract_tqb_svgs.py`, quay nghiệm thu Playwright, Cloudflare gateway, QA RBAC (`36`) & STOMP (`12`). |
| **Mã nguồn Firmware nhúng ESP32-S3** | **`firmware/main/`** *(repo song hành; `[CHƯA CÓ TRONG REPO AIoTLibTQB]`)* | `app_config.h`, `main.c`, `audio_i2s.c`, `drv_i2c_sensors.c`, `drv_adc_sensors.c`, `led_alert.c`, `mock_sensor.c`, `offline_storage.c`, `ota_remote_cfg.c`, `partitions.csv`. |

---

## CHƯƠNG 2 – DỰ ÁN ĐƯỢC XÂY DỰNG NHƯ THẾ NÀO (KIẾN TRÚC & LUỒNG DỮ LIỆU)

### 2.1. Tech Stack thực tế theo 7 tầng kiến trúc
| Tầng | Công nghệ & Thư viện thực tế | Phiên bản chính xác | Căn cứ trong code |
| :--- | :--- | :--- | :--- |
| **1. Vi điều khiển & Firmware** | `ESP32-S3` (Dual-Core Xtensa LX7 240 MHz, 16/8 MB Flash, 8 MB PSRAM), `ESP-IDF` / FreeRTOS SMP, C99, `cJSON`, `esp-mqtt`, `esp-tls`, `esp_https_ota`, `NVS`, `SPIFFS` | `ESP-IDF v4.4.8`, Firmware `1.3.0` | `C:\Users\chautm\firmware\main\app_config.h:34`, `partitions.csv:1-8`, `sdkconfig` |
| **2. Giao thức truyền thông** | `MQTTS` (MQTT v3.1.1 over TLS 1.2/1.3 `:8883`, `QoS 1`, `retain=false`, `keepalive=30s`, LWT); `REST HTTPS JSON` (`/api/v1/**`); `WebSocket STOMP` (`/ws-aiot`, conflation `500ms`) | MQTT 3.1.1 / TLS 1.2+ / STOMP 1.2 | `mosquitto.prod.conf:3-8`, `MqttConfig.java`, `WebSocketConfig.java` |
| **3. MQTT Broker** | `Eclipse Mosquitto` (auth mật khẩu băm + ACL `%u`, giới hạn gói `8192B`, `200` kết nối, `160 MiB` RAM) | `2.0` (`eclipse-mosquitto:2.0`) | `docker-compose.yml:88`, `mosquitto/config/*.conf` |
| **4. Backend Server** | `Java` (Virtual Threads cho MQTT inbound/rollup), `Spring Boot`, Spring Security OAuth2 Resource Server (`nimbus-jose-jwt` HS512), Spring Integration MQTT (`Eclipse Paho`), Spring WebSocket STOMP, `Bucket4j`, `Caffeine`, `MapStruct`, `Lombok`, `Spring Mail` | Java `21`, Spring Boot `3.5.16`, Tomcat `10.1.63`, Jackson `2.21.9`, Paho `1.2.5`, Nimbus `10.0.2`, Bucket4j `8.10.1`, MapStruct `1.5.5.Final` | `pom.xml:8-121`, `Dockerfile:1,11`, `MqttConfig.java` |
| **5. Cơ sở dữ liệu** | `MongoDB` (`wiredTigerCacheSizeGB=0.4`) gồm **11 collections**: `telemetry_records` (`@TimeSeries`, TTL `90 ngày`), `telemetry_hourly` (TTL `365 ngày`), `telemetry_daily` (TTL `5 năm`), `alerts` (`@Version`, TTL `365 ngày` trên `resolvedAt`), `devices`, `rooms`, `room_furniture_layouts` (`@Version`), `users`, `roles`, `permissions`, `invalidated_tokens` (TTL `0s`); `31` indexes | `MongoDB 8.0` (`mongo:8.0`) | `docker-compose.yml:10,13`, `document/*.java`, `02-create-timeseries-and-indexes.js` |
| **6. Frontend Dashboard** | `Next.js` (App Router, `output: 'standalone'`), `React`, `TypeScript`, `Tailwind CSS` + Design Tokens (`tokens.css`), `@tanstack/react-query`, `Zustand` (i18n VI/EN + `BroadcastChannel`), `@stomp/stompjs`, `Lucide React`, đồ thị SVG & Heatmap Canvas tự xây (`Vitest ^2.1.4` + `axe-core`) | Next.js `15.5.29`, React `19.0.0`, TS `5.6.3`, Tailwind `3.4.14`, TanStack Query `^5.59.0`, `@stomp/stompjs ^7.0.0` | `frontend/package.json:14-41`, `frontend/Dockerfile:1,20` |
| **7. Hạ tầng, Proxy & CI/CD** | `Docker Compose` (`yml`/`dev`/`prod`/`tunnel`, `aiot_app_net 172.28.0.0/24` + `aiot_db_net internal:true`), `Caddy` (`Caddyfile` Auto TLS Let's Encrypt & `Caddyfile.tunnel` + `cloudflared`, chặn `/actuator/*` `404`, max body `1MB`), `GitHub Actions` (**6 jobs**: Gitleaks, BE/FE/Sim CI, multi-arch GHCR + Trivy `.trivyignore` + SSH deploy/reset), Backup `mongodump` mã hóa `AES-256-CBC`/`age` cron `02:00` | `caddy:2-alpine`, `node:22-alpine`, `eclipse-temurin:21-jre-alpine`, `cloudflared:latest` | `docker-compose*.yml`, `deploy/Caddyfile*`, `.github/workflows/ci-cd.yml`, `.trivyignore` |

### 2.2. Sơ đồ Kiến trúc Tổng thể (Mermaid)
```mermaid
flowchart LR
    subgraph EDGE["Tang Bien - ESP32-S3 v1.3.0 (FreeRTOS Dual-Core)"]
        S1["Core 1: INMP441 I2S + SHT30/SCD40/BH1750 I2C + Sharp ADC"]
        S2["Core 1: LED PWM (G/B/R) + Loa MAX98357A + OLED 128x64"]
        Q1["s_sensor_queue (20) & SPIFFS Ring 64B (10,240 ban ghi)"]
        N1["Core 0: publisher_task + MQTT TLS (mqtt_ca.crt) + HTTPS OTA"]
        S1 --> Q1 --> N1
        N1 --> S2
    end

    subgraph BROKER["MQTT Broker - Mosquitto 2.0"]
        MQ["Listener 8883 TLS / 1883 Dev + ACL %u + LWT"]
    end

    subgraph BE["Backend - Spring Boot 3.5.16 / Java 21"]
        D1["MqttMessageDispatcherService (Anti-Spoof, Bucket4j, Dedup 60s)"]
        D2["TelemetrySanitizerService (Bien vat ly + Forward-fill 30s)"]
        D3["ComfortScoreService (LCS 0-100) + AlertRuleEngine (FSM)"]
        D4["DeviceWatchdogService (15s scan / 120s timeout)"]
        D5["LatestTelemetryCache + Conflation 500ms + RealtimePublisher"]
        D6["DeviceCommandPublisher (SET_LED_STATE) + Email SMTP"]
        D1 --> D2 --> D3 --> D5
        D3 --> D6
        D4 --> D3
    end

    subgraph DB["MongoDB 8.0 (aiot_db_net internal)"]
        M1[("telemetry_records (90d) + hourly (1y) + daily (5y)")]
        M2[("alerts TTL 365d + devices + rooms + users/roles")]
    end

    subgraph FE["Caddy 2 TLS & Frontend Next.js 15"]
        PX["Caddy 2 (443/HTTPS + WS Proxy, chan /actuator/*)"]
        UI["Dashboard / Floorplan 2D / Alerts / Kiosk (STOMP 2Hz + Batch API)"]
        PX --> UI
    end

    N1 -- "MQTTS QoS 1: devices/{id}/telemetry & /status" --> MQ
    MQ -- "devices/+/telemetry & /status" --> D1
    D6 -- "devices/{id}/command" --> MQ
    MQ -- "SET_LED_STATE & /admin" --> N1
    D1 -- "Semaphore(30)" --> M1
    D3 --> M2
    D4 --> M2
    D5 -- "STOMP /ws-aiot & REST /api/v1/*" --> PX
```

### 2.3. Luồng dữ liệu chi tiết từ cảm biến tới Dashboard & chiều phản hồi ngược
```mermaid
sequenceDiagram
    participant MCU as ESP32-S3 (Core 1 & Core 0)
    participant MQ as Mosquitto 2.0 (MQTTS :8883)
    participant BE as Spring Boot Backend
    participant DB as MongoDB 8.0
    participant UI as Next.js 15 Dashboard

    MCU->>MCU: Core 1 doc cam bien (Audio 1s, Lux/OLED 5s, Temp/RH/CO2 10s, PM2.5 30s)
    MCU->>MQ: Publish QoS 1 devices/{hardwareId}/telemetry (5s AC / 30s UPS / tuc thoi khi alert)
    MQ->>BE: Chuyen tiep ban tin sau khi xac thuc password & ACL %u
    BE->>BE: Anti-Spoofing + Rate Limit (10/s) + Dedup 60s + Sanitize + Tinh LCS
    BE->>DB: Luu telemetry_records (Semaphore 30) & cap nhat Device lastSeenAt/RSSI
    BE->>BE: AlertRuleEngine danh gia FSM (PENDING -> FIRING -> HYSTERESIS)
    BE-->>MQ: Publish devices/{hardwareId}/command (SET_LED_STATE: WARN_PULSE/CRITICAL_BLINK)
    MQ-->>MCU: Cap nhat LED PWM + Loa I2S + OLED tren mach
    BE->>UI: Day STOMP /topic/rooms/{roomId}/telemetry (2Hz) & /topic/alerts
    UI->>BE: Thu thu bam Tiep nhan / Dang xu ly (PATCH /api/v1/alerts/{id}/workflow)
    BE-->>MQ: Publish SET_LED_STATE = STAFF_DISPATCHED (LED Cyan + tat loa bip)
```

Diễn giải 8 chặng xử lý thực tế trong mã nguồn:
1. **Đọc mẫu đa tốc độ trên Core 1 (`C:\Users\chautm\firmware\main\main.c:317-393`, `mock_sensor.c:55-276`):** `audio_dsp_task` lấy mẫu DMA `16 kHz` lọc A-weighting IEC 61672-1 cập nhật `LAeq`/`LApeak` mỗi `1s`; `BH1750` & `OLED` làm mới mỗi `5s`; `SCD40` & `SHT30` đọc mỗi `10s`; `Sharp GP2Y1014` kích 9 xung `320µs` lấy trung vị + EMA mỗi `30s`.
2. **Đóng gói JSON hoặc Lưu đệm SPIFFS trên Core 0 (`main.c:199-274,395-439`, `offline_storage.c:90-243`):** `sensor_task` đẩy `sensor_data_t` qua `s_sensor_queue` (20 slot) mỗi `5s` (nguồn AC) hoặc `30s` (pin UPS), hoặc ngay lập tức khi `urgent_alert = true`. Nếu mất mạng/MQTT, `publisher_task` gom 12 bản ghi 64-byte (`offline_record_64b_t` có `CRC32`) trên RAM rồi ghi xoay vòng vào phân vùng SPIFFS `/spiffs/ring_data.bin` (tối đa `10,240` bản ghi ≈ `14.2 giờ` ở chu kỳ `5s`). Khi có mạng lại, mạch xả bù `5` gói mỗi `500ms` kèm cờ `"is_replay": true`.
3. **Kiểm tra an ninh tại Broker (`mosquitto/config/acl.conf:15-18`):** Mỗi thiết bị đăng nhập đúng `username = hardwareId`, chỉ được phép `write` vào `devices/%u/telemetry` và `devices/%u/status`, `read` từ `devices/%u/command`.
4. **Tiếp nhận & Lọc chống tấn công (`MqttMessageDispatcherService.java:107-354`):** Bật `manualAcks = true` (`MqttConfig.java`). Kiểm tra `topicHardwareId == payload.hardware_id` (Anti-Spoofing), giới hạn tốc độ theo thiết bị (`Bucket4j`: `10 gói/s`, burst `60`), chống trùng QoS 1 (`telemetryDedupCache 60s`), chuẩn hóa `timestamp` (10 số giây hoặc 13 số ms; kẹp nếu trước `2020-01-01` hoặc vượt tương lai `> 60s`). Mạch chưa đăng ký được đưa vào hàng đợi Auto-Discovery `DiscoveredDeviceService` (Caffeine `10 phút`, tối đa `1,000` node).
5. **Kiểm định biên vật lý & Chấm điểm (`TelemetrySanitizerService.java:91-339`, `ComfortScoreService.java:59-131`):** Lọc bỏ giá trị vượt biên, áp dụng `Forward-fill 30s` cho các trường trừ `noise_peak` và gói trễ `isStalePacket > 60s`. Tính điểm tiện nghi `LCS` và xếp hạng.
6. **Ghi Database có điều tiết (`MqttMessageDispatcherService.java:403-440`):** Dùng `Semaphore(30, true)` (timeout `3000ms`) ghi vào `telemetry_records` (`@TimeSeries`, TTL `90 ngày`), đồng thời cập nhật nguyên tử `lastSeenAt`, `lastWifiRssi`, `connectionState = ONLINE` vào `devices` (tiết chế mỗi `30s` khi đang online, cập nhật ngay lập tức khi vừa hồi phục từ `OFFLINE`).
7. **Đánh giá Cảnh báo & Lệnh ngược xuống phần cứng (`AlertRuleEngine.java:518-1039`, `DeviceCommandPublisherImpl.java`):** Chỉ đánh giá trên gói tươi (`!isStalePacket`). Chuyển trạng thái FSM, hợp nhất nhiều node trong cùng phòng, đẩy lệnh `SET_LED_STATE` qua MQTT (có bộ nhớ đệm chống gửi lặp cả lệnh `NORMAL`) và gửi email cảnh báo khi bật `ALERT_EMAIL_ENABLED=true`.
8. **Đẩy Realtime 2Hz lên Dashboard (`LatestTelemetryCacheImpl.java`, `TelemetryConflationService.java`, `RealtimePublisherImpl.java`, `stomp-client.ts`):** Lưu cache đơn điệu theo `timestamp`, gộp tần suất tối đa `2Hz` (`500ms`) đẩy qua STOMP `/ws-aiot` tới `/topic/rooms/{roomId}/telemetry`, `/topic/public/rooms/{roomId}/telemetry`, `/topic/alerts` và `/topic/zones/{zoneId}/alerts`. Frontend cập nhật trực tiếp TanStack Query cache; nếu rớt WebSocket sẽ tự kích hoạt batch polling dự phòng `GET /api/v1/telemetry/rooms/latest` mỗi `15s`.

---

## CHƯƠNG 3 – HƯỚNG DẪN CÀI ĐẶT & SỬ DỤNG HỆ THỐNG

### 3.1. Cài đặt Môi trường & Cấu hình tệp `.env`

#### A. Yêu cầu môi trường
- **Triển khai chuẩn (Khuyến nghị):** Docker Engine `24+` & Docker Compose v2.
- **Chạy phát triển thuần không dùng container app:** JDK `21` (`./mvnw`), Node.js `22+`, MongoDB `8.0`, Eclipse Mosquitto `2.0`.

#### B. Các nhóm biến môi trường chính (`.env.example` & `.env.production.example`)
| Nhóm | Biến môi trường | Ý nghĩa & Ràng buộc thực tế |
| :--- | :--- | :--- |
| **Tên miền & Ảnh** *(Prod)* | `DOMAIN`, `ACME_EMAIL`, `GHCR_OWNER`, `IMAGE_TAG`, `COMPOSE_PROFILES` | Tên miền cấp chứng chỉ TLS Caddy, chủ sở hữu ảnh GHCR, profile chạy thêm (`simulator`). |
| **MongoDB** | `MONGO_ROOT_USERNAME`, `MONGO_ROOT_PASSWORD`, `MONGO_DATABASE`, `MONGO_APP_USERNAME`, `MONGO_APP_PASSWORD`, `MONGO_APP_AUTH_SOURCE` | Tài khoản root khởi tạo & user ứng dụng quyền tối thiểu `readWrite` trên `aiot_identity_db` (khởi tạo qua `deploy/mongo-init/01-create-app-user.js`). |
| **Bảo mật Backend** | `JWT_SECRET`, `INITIAL_ADMIN_PASSWORD`, `CORS_ALLOWED_ORIGINS`, `SECURITY_RATE_LIMIT_TRUSTED_PROXIES` | `JWT_SECRET` **bắt buộc `>= 64` ký tự** (HMAC-SHA512); `INITIAL_ADMIN_PASSWORD` đặt mật khẩu lần đầu cho tài khoản `admin`; `SECURITY_RATE_LIMIT_TRUSTED_PROXIES` mặc định `172.28.0.10/32` (IP tĩnh của Caddy). |
| **MQTT Broker** | `MQTT_BIND_HOST` *(Dev `127.0.0.1`)*, `MQTT_TLS_BIND_HOST` *(Prod `0.0.0.0`)*, `MQTT_BROKER_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_ADMIN_USERNAME`, `MQTT_ADMIN_PASSWORD`, `MQTT_DEVICE_PASSWORD`, `SEED_DEMO_MQTT_DEVICES` | Ở Prod dùng `ssl://mosquitto:8883` và đặt `SEED_DEMO_MQTT_DEVICES=false` (chỉ nạp tài khoản thiết bị thật qua `deploy/mqtt-device-user.sh`). |
| **Frontend Public URL** | `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_WS_URL` | Dev local: `http://localhost:8080/api/v1` và `ws://localhost:8080/ws-aiot`. Ở Prod để rỗng để đi cùng domain HTTPS sau Caddy (CI chặn hardcode `localhost` ở build Prod). |
| **Email Cảnh báo** | `ALERT_EMAIL_ENABLED`, `ALERT_EMAIL_FROM`, `ALERT_EMAIL_COOLDOWN_MINUTES` (`30`), `ALERT_EMAIL_HIGH_ESCALATION_MINUTES` (`10`), `SPRING_MAIL_HOST`, `SPRING_MAIL_PORT`, `SPRING_MAIL_USERNAME`, `SPRING_MAIL_PASSWORD` | Mặc định `ALERT_EMAIL_ENABLED=false`; cấu hình SMTP khi bật gửi email tự động. |
| **Sao lưu DB** *(Prod)* | `BACKUP_RETENTION_DAYS` (`7`), `BACKUP_REQUIRE_ENCRYPTION` (`true`), `BACKUP_ENCRYPTION_KEY`, `BACKUP_RCLONE_REMOTE`, `BACKUP_ALERT_WEBHOOK_URL` | Dùng bởi `deploy/backup-mongo.sh` và `deploy/restore-mongo.sh`. |

#### C. Lệnh khởi chạy hệ thống

**1. Chạy trọn bộ Dev + Giả lập 8 thiết bị phòng `TQB_411` bằng Docker Compose:**
```bash
cp .env.example .env
docker compose --profile simulator up -d --build
```
*(Truy cập Frontend tại `http://localhost:3000`, Backend API tại `http://localhost:8080`, Kiosk công khai tại `http://localhost:3000/kiosk`. Nếu cần Mongo Express tại `http://127.0.0.1:8081`, thêm `--profile dev`; muốn chạy cụm dev song song cô lập cổng `3001`/`8088`, dùng `-f docker-compose.yml -f docker-compose.dev.yml`.)*

**2. Chạy lẻ từng tầng phục vụ lập trình (Local Dev):**
```bash
docker compose up -d mongodb mosquitto
./mvnw spring-boot:run
```
```bash
cd frontend
npm ci
npm run dev
```
```bash
cd tools/iot-simulator
npm ci
node src/index.js --provision --scenario demo
```

**3. Triển khai Production chuẩn trên VPS Ubuntu / Oracle Cloud:**
```bash
sudo ./deploy/setup-oracle-ubuntu.sh
./deploy/generate-env.sh <ten-mien-cua-ban> none <email-quan-tri>
./deploy/generate-mqtt-certs.sh <ten-mien-cua-ban>
./deploy/up.sh
./deploy/install-backup-cron.sh
```
*(Script `deploy/generate-env.sh` tự sinh mật khẩu ngẫu nhiên `chmod 600` và tắt `SEED_DEMO_MQTT_DEVICES=false`; `deploy/up.sh` khởi chạy `docker-compose.yml` + `docker-compose.prod.yml` và chờ 5 container đạt `healthy`.)*

### 3.2. Hướng dẫn Vận hành Giao diện Dashboard (Thủ thư & Quản trị viên)

#### A. Bảng 7 Vai trò & Phạm vi quyền (`ApplicationInitConfig.java:146-211`)
| Vai trò (`Role`) | Đối tượng sử dụng | Phạm vi Zone | Quyền vận hành chính |
| :--- | :--- | :---: | :--- |
| `ADMIN` | IT / Quản trị hệ thống | Toàn bộ (`VIEW_ALL_ZONES`) | Toàn bộ 16 quyền (gồm quản trị user/role, xóa phòng, xóa thiết bị). |
| `LIBRARIAN` | Thủ thư trưởng | Toàn bộ (`VIEW_ALL_ZONES`) | 13 quyền: xem & tra cứu raw, xử lý cảnh báo, chỉnh ngưỡng phòng, duyệt/quản lý thiết bị, sửa mặt bằng & nội thất, xuất báo cáo. |
| `ZONE_MANAGER` | Thủ thư phụ trách phân khu | Theo `assignedZones` | 8 quyền: xem chỉ số & raw, tiếp nhận/xử lý cảnh báo, xem trạng thái thiết bị và báo cáo trong zone được giao. |
| `MAINTENANCE` | Kỹ thuật viên bảo trì | Theo `assignedZones` | 7 quyền: xem tổng quan, tiếp nhận/xử lý cảnh báo, xem trạng thái thiết bị, sửa nội thất (không xem dữ liệu raw). |
| `VIEWER` | Sinh viên / Người xem | Theo `assignedZones` | 3 quyền read-only: xem tổng quan & danh sách cảnh báo trong zone, ẩn thiết bị phần cứng trên mặt bằng. |
| `USER` | Tài khoản web cơ bản | Theo `assignedZones` | 2 quyền read-only: xem tổng quan & bản đồ phòng. |
| `DEVICE` | Thiết bị ESP32-S3 | — | Duy nhất `WRITE_SENSOR_DATA` (dành cho REST heartbeat dự phòng). |

#### B. Quy trình thao tác trên 17 trang giao diện thực tế
1. **Cổng Kiosk công khai (`/kiosk`):** Mở trên màn hình sảnh thư viện không cần đăng nhập; hiển thị phòng có điểm tiện nghi tốt nhất, chọn tầng và chuyển lớp nhiệt độ/độ ồn/CO₂/LCS (Backend tự ẩn kho sách `BOOK_STORAGE` và ẩn vị trí cảm biến).
2. **Đăng nhập & Cài đặt cá nhân (`/login`, `/profile`, `/settings`):** Đăng nhập bằng tài khoản được cấp (mặc định `admin` / `INITIAL_ADMIN_PASSWORD`). Tại `/settings` chọn ngôn ngữ Tiếng Việt / Tiếng Anh (đồng bộ tức thời giữa các tab qua `BroadcastChannel`) và bật/tắt âm chuông cảnh báo.
3. **Bảng điều khiển Tổng quan (`/dashboard`):**
   - Theo dõi 4 chỉ số KPI tổng quan và bảng danh sách toàn bộ phòng (tự động đẩy các phòng điểm thấp `Poor`/`Silver` hoặc vượt ngưỡng lên đầu bảng nhờ `sortRoomsBySeverityThenScore`).
   - Lọc theo từng tầng; nhận diện tức thời dấu hiệu **Dữ liệu cũ** nếu phòng quá `2 phút` chưa có gói mới.
4. **Bản đồ Mặt bằng 2D (`/floorplan`) & Chi tiết phòng (`/rooms/[id]`):**
   - Chọn **tầng `1–10`** (`96` preset), chuyển đổi **8 lớp nhiệt đồ**: `Điểm tiện nghi (LCS)`, `Độ ồn`, `PM2.5`, `Nhiệt độ`, `Độ ẩm`, `Ánh sáng (Lux)`, `CO2`, `Sóng Wi-Fi (RSSI)` trên thanh công cụ gọn 1 hàng kèm hộp chú giải đóng/mở.
   - Bấm vào bất kỳ phòng nào để mở ngăn kéo chi tiết hoặc vào `/rooms/[id]` xem biểu đồ `Min/Max/Avg` theo khung `6h`/`24h`/`7d` với bước gộp `15m`/`1h`/`1d` (hỗ trợ truy vấn hybrid rollup).
5. **Trung tâm Cảnh báo (`/alerts`) & Chuông thông báo:**
   - Khi có sự cố mới, biểu tượng chuông ở góc trên phải rung kèm âm báo và hiển thị bộ đếm chưa xử lý.
   - Bấm vào cảnh báo mở `AlertDetailDrawer` để xem **gợi ý hành động tại chỗ** (`actionHints.ts`), rồi thao tác theo chuỗi 4 bước: **Tiếp nhận (`ACKNOWLEDGED`)** → **Nhận xử lý (`IN_PROGRESS`, ghi chú xử lý)** → **Hoàn tất (`RESOLVED`, chọn nhãn kết luận & thời gian `snoozeMinutes` mặc định 15 phút)**.
6. **Tra cứu dữ liệu chi tiết (`/telemetry-explorer`):** Chọn theo Phòng hoặc Thiết bị, chọn khoảng thời gian (ràng buộc bảo vệ trình duyệt tối đa `24 giờ` và `2,000` bản ghi/lần truy vấn) để đối chiếu bảng raw và xuất file CSV đã chống công thức độc hại (`escapeCsvCell`).
7. **Quản trị Hệ thống (`/admin/*`):**
   - `/admin/devices/discovery`: Duyệt các trạm ESP32-S3 mới cắm điện lần đầu gửi tin lên MQTT, gán vào phòng/zone và lưu **API Key hiển thị duy nhất 1 lần** (`OneTimeKeyDialog`).
   - `/admin/devices` & `/admin/devices/[id]`: Bảng thiết bị tối giản 5 cột không tràn ngang (`Thiết bị`, `Phòng`, `Kết nối`, `Wi-Fi`, `Thao tác`), lọc nhanh thiết bị sóng yếu (`< -75 dBm`), bật/tắt `active`, cấp lại API key tại trang chi tiết.
   - `/admin/rooms` & `/admin/rooms/[id]/polygon`: Tạo phòng, tùy chỉnh 8 ngưỡng cảnh báo riêng, vẽ đa giác biên phòng & kéo đặt cảm biến theo mét thực (có đệm 4 phía, nhãn cảm biến hover-only, zoom/fullscreen, đường gióng căn lề & hộp thoại cảnh báo khi thoát) và sắp xếp bàn ghế 1:100.
   - `/admin/users` & `/admin/roles`: Cấp tài khoản, gán `assignedZones`, khóa/mở tài khoản và chỉnh quyền (khóa an toàn không cho tự khóa/xóa chính mình và không cho gỡ quyền lõi của `ADMIN`).

---

## CHƯƠNG 4 – MA TRẬN TÌNH HUỐNG XỬ LÝ THEO TỪNG STATUS

### 4.1. Ánh xạ hệ thống tên trạng thái thực tế trong mã nguồn (3 tầng)
> **Ghi chú minh bạch theo Nguyên tắc 1:** Mã nguồn không dùng một enum đơn lẻ cho cả 3 tầng mà tách chuẩn hóa theo vai trò từng tầng. Đặc biệt, tên enum literal **`"ERROR"`** độc lập là **`[CHƯA CÓ TRONG REPO]`** — mọi tình huống lỗi phần cứng/cảm biến được biểu diễn chính thức bằng **`AlertType.SENSOR_MALFUNCTION`** (Backend), thiếu bit `valid_mask` hiện `--` trên OLED (Firmware) và `ErrorBanner` khi lỗi mạng/API (Frontend).

| Nhóm tình huống | Firmware ESP32-S3 (`led_alert.c`, `drv_i2c_sensors.c`) | Lệnh MQTT Downlink (`DeviceCommandPublisher`) | Backend (`AlertType`, `AlertSeverity`, `AlertStatus`, `AlertWorkflowStatus`, `Device`) | Frontend HMI (`thresholds.ts`, `floorplan-hmi.config.ts`, `tokens.css`) |
| :--- | :--- | :--- | :--- | :--- |
| **Bình thường** | `GREEN_NORMAL` / OLED `NORM` | `NORMAL` | Không có FSM mở; `AlertStatus.RESOLVED`; `Device = ONLINE` | `NORMAL` / `GOOD` / `Platinum`, `Gold` (`#2E6B4F`, nền `#EDF6F1`) |
| **Cảnh báo sớm / Nhắc nhẹ** | `BLUE_WARNING` / OLED `WARN` | `WARN_PULSE` | `AlertStatus.PENDING`; `AlertSeverity.LOW` (1), `MEDIUM` (2) | `WARNING` / `ATTENTION` / `Silver` (`#7A5600`, nền `#FBF4E3`) |
| **Báo động / Khẩn cấp** | `RED_ALERT` / OLED `ALERT` | `CRITICAL_BLINK` | `AlertStatus.FIRING`; `AlertSeverity.HIGH` (3), `CRITICAL` (4) (`NOISE_EXCEEDED`, `AIR_UNHEALTHY`) | `CRITICAL` / `POOR` / `Bronze`, `Poor` (`#A33636`, nền `#FBEEEE`) |
| **Đang xử lý tại chỗ** | `STAFF_DISPATCHED` / OLED `STAFF` | `STAFF_DISPATCHED` | `AlertStatus.ACKNOWLEDGED`; `AlertWorkflowStatus.ACKNOWLEDGED` / `IN_PROGRESS` | Badge `Đã tiếp nhận` / `Đang xử lý` (`#7A5600`); quá `15 phút` chưa nhận gắn cờ `OVERDUE` |
| **Lỗi cảm biến (`ERROR`)** | Xóa bit `valid_mask` sau `3` lần lỗi; OLED hiện `--`; I2C chạy `9-clock recovery` | *(Không đổi LED)* | `AlertType.SENSOR_MALFUNCTION` (`AlertSeverity.MEDIUM`) | Badge `Lỗi cảm biến` (`#5B6770`); giá trị hỏng ẩn / không tính vào LCS |
| **Mất kết nối (`OFFLINE`)** | `status: "offline"` (LWT); lưu đệm SPIFFS `64B` ring; bỏ Server LED override | *(Clear cache)* | `Device.connectionState = "OFFLINE"`; `AlertType.DEVICE_OFFLINE` (`AlertSeverity.HIGH`) | `NO_DATA` (`#5B6770`, nền `#F1F3F4`); nhãn `Mất tín hiệu` / `Dữ liệu cũ (> 2 phút)` |

---

### 4.2. Chi tiết ngưỡng kích hoạt, biểu hiện & Quy trình xử lý (SOP) từng Status

#### 1. `NORMAL` (`GREEN_NORMAL` / `GOOD` / `RESOLVED`)
- **Điều kiện & Ngưỡng kích hoạt chính xác trong code:**
  - *Firmware (`app_config.h:178,181-183`, `led_alert.c:175,218-226`):* `laeq_db <= 45.0 dBA` (`NOISE_LIMIT_SAFE_DB`). Để thoát từ `BLUE_WARNING` về `GREEN_NORMAL`, độ ồn phải hạ dưới `45.0 - 3.0 = 42.0 dBA` và giữ ổn định ít nhất `4000ms` (`NOISE_EXIT_HOLD_MS`).
  - *Backend (`AlertRuleEngine.java:69,101-104,972-985`):* Mọi chỉ số nằm trong ngưỡng cho phép của từng `RoomType` (`RoomThresholdConfig.java:23-57`). Khi đang có cảnh báo mở, hệ thống chỉ tự đóng (`RESOLVED` bởi `SYSTEM`, gắn `AUTO_STABILIZED`) sau khi chỉ số giảm xuống dưới `threshold - deadband` (`2.0 dBA`, `0.8 °C`, `2.0 %RH`, `5.0 µg/m³`) liên tục suốt `HYSTERESIS_WINDOW = 60s`.
  - *Frontend (`thresholds.ts:249-313`):* `LCS >= 75` (`Gold`/`Platinum`); `noiseAvg < 50 dBA` (`STUDY_ROOM`) hoặc `< 60 dBA` (`CIRCULATION_HALL`/`BOOK_STORAGE`); `temperature` trong `[18, 26) °C` (kho sách `[18, 22) °C`); `pm2_5 < 25 µg/m³`; `co2 < 800 ppm`; `lux` trong `[220, 650] Lux`; `wifiRssi >= -67 dBm`.
- **Biểu hiện:**
  - *Phần cứng (`led_alert.c:410-416`, `drv_i2c_sensors.c:510-513`):* LED Xanh lá (`GPIO1`) sáng dịu rồi giảm độ sáng dần và **tắt hẳn sau `5000ms`** (`LED_GREEN_FADE_MS`) để không gây chói mắt sinh viên; loa im lặng; OLED dòng 1 hiển thị `W:OK M:OK NORM`.
  - *Phần mềm:* Màu xanh rêu `#2E6B4F` (nền `#EDF6F1`), phòng hiển thị xanh trên bản đồ tầng và `/kiosk`, không có cảnh báo đang mở.
- **Nguyên nhân & Quy trình vận hành:** Trạng thái mục tiêu khi thư viện vận hành ổn định; thủ thư chỉ cần giám sát định kỳ trên `/dashboard` hoặc màn hình `/kiosk`.

#### 2. `WARNING` (`BLUE_WARNING` / `WARN_PULSE` / `PENDING` & `MEDIUM`)
- **Điều kiện & Ngưỡng kích hoạt chính xác trong code:**
  - *Firmware (`app_config.h:178-182`, `led_alert.c:230-237,310-313`):* `45.0 < laeq_db <= 65.0 dBA` duy trì `>= 1500ms` (`NOISE_ENTER_HOLD_MS`), **hoặc** nhận lệnh Server `SET_LED_STATE = "WARN_PULSE"` (hiệu lực tối đa `180s` theo `SERVER_LED_OVERRIDE_TTL_SEC`).
  - *Backend (`AlertRuleEngine.java:66-67,536-546,623-668,991-998`):*
    - Bước vào pha `PENDING` (chưa nổ lên Dashboard ngay): kéo dài **`60s`** (`NOISE_TIER1_LED_WINDOW`) với cảnh báo ồn tại `STUDY_ROOM`/`CIRCULATION_HALL` (đồng thời bắn `WARN_PULSE` xuống mạch để sinh viên tự điều chỉnh âm lượng trước khi báo thủ thư!), hoặc **`30s`** (`PENDING_WINDOW`) với các chỉ số môi trường khác.
    - Chuyển `FIRING` ở mức **`MEDIUM`** khi hết thời gian chờ với: `NOISE_AVG > noiseAvgMax` (`65 dBA` phòng đọc / `70 dBA` sảnh & kho), `TEMPERATURE > tempMax` (`32°C` phòng đọc / `24°C` kho sách) hoặc `< tempMin` (`18°C` / `20°C`), `HUMIDITY_LOW < humidityMin` (`45%RH` kho sách).
  - *Frontend (`thresholds.ts:249-313`):* Đổi trạng thái `WARNING` khi `LCS` trong `[60, 75)` (`Silver`), `noiseAvg >= 50 dBA` (phòng đọc) hoặc `>= 60 dBA`, `temperature >= 26°C` (`>= 22°C` kho sách), `pm2_5 >= 25 µg/m³`, `co2 >= 800 ppm`, `lux < 220` hoặc `> 650`, `wifiRssi` trong `[-75, -68] dBm`.
- **Biểu hiện:**
  - *Phần cứng (`led_alert.c:401-408`):* LED Xanh dương (`GPIO2`) sáng tỷ lệ cường độ ồn (tại biên) hoặc nhấp nháy nhịp thở mượt hình sin (khi nhận `WARN_PULSE` từ Server); **loa chưa phát tiếng bíp**; OLED hiện `W:OK M:OK WARN`.
  - *Phần mềm:* Màu vàng hổ phách `#7A5600` (nền `#FBF4E3`), phòng đổi sắc vàng trên `/floorplan`. Nếu người đọc tự hạ giọng trước khi hết `60s PENDING`, Backend tự hủy `PENDING` và phát lại `NORMAL` xuống mạch.
- **Nguyên nhân thường gặp & Quy trình xử lý:**
  - *Nguyên nhân:* Nhóm sinh viên trao đổi hơi to, giờ cao điểm đổi ca học, nắng chiều chiếu vào cửa sổ Tây hoặc mật độ người tăng làm CO₂ chạm `800–1199 ppm`.
  - *SOP từng bước:* (1) Quan sát 1–2 phút xem đèn xanh dương nhắc nhở tại chỗ đã giúp phòng tự lắng xuống chưa; (2) Mở `/floorplan` xác định cụm bàn bị vàng; (3) Kéo rèm nắng / tăng quạt thông gió cấp khí tươi / nhắc nhẹ nếu chuyển sang `FIRING`.

#### 3. `CRITICAL` (& `HIGH`) (`RED_ALERT` / `CRITICAL_BLINK` / `FIRING`)
- **Điều kiện & Ngưỡng kích hoạt chính xác trong code:**
  - *Firmware (`app_config.h:180-185,189-190`, `led_alert.c:195-213,279-285,314-320`):* Đỉnh ồn tức thời `spl_peak_db >= 85.0 dBA` (`NOISE_PEAK_INSTANT_DB`) kích hoạt **ngay lập tức** (ghi đè cả trạng thái override từ Server!), hoặc `laeq_db > 65.0 dBA` duy trì `>= 1500ms`, hoặc nhận lệnh `CRITICAL_BLINK` từ Server.
  - *Backend (`RoomThresholdConfig.java:23-57`, `AlertRuleEngine.java:551-688`):*
    - **`CRITICAL` (bắn `FIRING` tức thì, xuyên qua `Snooze`, gửi Email ngay):** `NOISE_PEAK >= 85.0 dBA` (`noisePeakImmediate`).
    - **`HIGH` (`FIRING`):** Cụm `3` xung `NOISE_PEAK > noisePeakMax` (`75 dBA` phòng đọc / `80 dBA` sảnh & kho, khoảng cách tối thiểu `3s` trong cửa sổ `60s`); `HUMIDITY_HIGH > 60.0 %RH` (kho sách `BOOK_STORAGE` sau `30s`); `PM2_5 > 35.0 µg/m³` (kho sách) hoặc `> 50.0 µg/m³` (phòng đọc & sảnh sau `30s`).
  - *Frontend (`thresholds.ts:249-313`):* `LCS < 60` (`Bronze`/`Poor`), `noiseAvg >= noiseAvgMax`, `temperature >= tempMax` hoặc `< 17°C`, `humidity > humidityMax` hoặc `< 30%`, `pm2_5 >= pm25Max`, `co2 >= 1200 ppm`, `lux < 120` hoặc `>= 850`, `wifiRssi < -75 dBm`.
- **Biểu hiện:**
  - *Phần cứng (`led_alert.c:353,388-391`, `audio_i2s.c:191-203`, `mock_sensor.c:99-104`):* LED Đỏ (`GPIO42`) chớp tắt cứng tần số **`3 Hz`**; nếu duy trì đỏ `>= 3000ms` (`SPEAKER_MIN_HOLD_MS`), loa `MAX98357A` phát bíp sóng vuông `1 kHz` trong `160ms` (khóa lặp mỗi `30s` theo `SPEAKER_COOLDOWN_MS`); OLED hiện `W:OK M:OK ALERT`.
  - *Phần mềm:* Màu đỏ sẫm `#A33636` (nền `#FBEEEE`), chuông góc phải `AppShell.tsx` phát âm thanh, vùng phòng nhấp nháy trên bản đồ tầng (`alertPulsePeriodMs = 1800ms`), hiển thị gợi ý xử lý theo loại phòng (`actionHints.ts:89-116`); gửi email ngay với mức `CRITICAL` hoặc sau `10 phút` chưa xử lý với mức `HIGH` (`application.yaml:65`).
- **Nguyên nhân thường gặp & Quy trình xử lý:**
  - *Nguyên nhân:* Nói chuyện ồn/đổ bàn ghế trong phòng đọc (`NOISE_PEAK >= 85 dBA`); hỏng điều hòa/nồm ẩm Hà Nội gây ẩm mốc kho sách (`RH > 60%`); bụi mịn ngoài trời lọt vào khi mở cửa (`PM2.5 > 50`).
  - *SOP từng bước:* (1) Bấm **Tiếp nhận** → **Đang xử lý (`IN_PROGRESS`)** tại `/alerts` để phân công người và giữ dấu vết; (2) Mở bản đồ `/floorplan` xem đúng node tâm chấn (`affectedNodes`); (3) Ra hiện trường nhắc nhở trật tự / bật máy hút ẩm (chế độ Dry cho `BOOK_STORAGE`) / bật máy lọc không khí & đóng cửa sổ; (4) Sau khi chỉ số giảm ổn định, bấm **Hoàn tất (`RESOLVED`)** kèm ghi chú & nhãn kết luận (mặc định `snooze 15 phút` tránh bắn lại trong lúc dọn dẹp).

#### 4. `STAFF_DISPATCHED` (`ACKNOWLEDGED` & `IN_PROGRESS`)
- **Điều kiện & Ngưỡng kích hoạt chính xác trong code:**
  - *Backend (`AlertServiceImpl.java:477-516`, `AlertRuleEngine.java:2108-2167`):* Thủ thư bấm Tiếp nhận (`POST/PATCH /api/v1/alerts/{id}/acknowledge`) hoặc chuyển `workflowStatus = IN_PROGRESS` (`PATCH /api/v1/alerts/{id}/workflow`). Đối với cảnh báo `NOISE_EXCEEDED` tại `STUDY_ROOM`/`CIRCULATION_HALL` chưa ở mức `CRITICAL`, Server gửi lệnh `SET_LED_STATE = "STAFF_DISPATCHED"` xuống các thiết bị ảnh hưởng.
- **Biểu hiện:**
  - *Phần cứng (`led_alert.c:277-278,397-400`):* Cụm LED pha trộn Xanh lá + Xanh dương tạo **màu Xanh ngọc (Cyan) nhịp thở mượt**, **tắt hoàn toàn tiếng bíp loa** (`led_alert_should_beep() == false`) để không tiếp tục gây ồn trong khi thủ thư đang đi vào phòng; OLED hiện `W:OK M:OK STAFF`.
  - *Phần mềm:* Chuyển nhãn `Đã tiếp nhận` / `Đang xử lý`, hiển thị tên người phụ trách (`assignedTo`) và ghi chú xử lý. Cảnh báo ở trạng thái `NEW` (hoặc `ACKNOWLEDGED` chưa có `assignedTo`) kéo dài quá **`15 phút`** sẽ bị gắn cờ **`OVERDUE`** (`floorplan-hmi.config.ts:25,89-106`).
- **Quy trình vận hành:** Nhân sự được phân công xử lý trực tiếp tại phòng, cập nhật `handlingNote` và bấm **Hoàn tất (`RESOLVED`)** để trả LED về `NORMAL`.

#### 5. `ERROR` (Lỗi Phần cứng / Cảm biến) → `SENSOR_MALFUNCTION`
- **Điều kiện & Ngưỡng kích hoạt chính xác trong code:**
  - *Firmware (`app_config.h:176`, `mock_sensor.c:73-82,110-124,146-258`, `drv_i2c_sensors.c:67-123,401-410`, `drv_adc_sensors.c:42-55,108-111`, `audio_i2s.c:19-20`):*
    - SHT30/SCD40 sai mã `CRC-8` hoặc trả `0x0000`/`0xFFFF`; BH1750 tràn `0xFFFF`; Sharp GP2Y1014 chạm biên ADC (`<= 2` hoặc `>= 4093`, hoặc `< 5/9` xung hợp lệ); INMP441 trả `300` khung toàn `0` hoặc `100` khung lỗi liên tiếp.
    - Sau **`SENSOR_FAIL_THRESHOLD = 3`** lần đọc lỗi liên tiếp, firmware tắt bit tương ứng trong `valid_mask` và bỏ hẳn trường đó khỏi gói JSON. Nếu bus I2C timeout `3` lần liên tiếp (`I2C_RECOVERY_THRESHOLD = 3`), firmware tự phát **9 xung clock SCL** để giải phóng đường SDA bị kẹt.
  - *Backend (`TelemetrySanitizerService.java:318-325`, `MqttMessageDispatcherService.java:338-348`, `AlertRuleEngine.java:702-752`):* Bất kỳ thiết bị nào gửi giá trị ngoài biên vật lý (trừ `co2` có `trackOutOfBounds = false`) bị Sanitizer loại bỏ và báo sang `evaluateSensorHealth` → sau `30s PENDING` phát cảnh báo **`AlertType.SENSOR_MALFUNCTION`** (mức **`MEDIUM`**) liệt kê đúng kênh lỗi (ví dụ `acoustics.noiseAvg`, `env.temperature`, `airQuality.pm2_5`). Nếu một kênh mất dữ liệu quá `2 phút` (`STALE_METRIC_RESOLVE_WINDOW`), FSM tự giải phóng cảnh báo treo của kênh đó.
- **Biểu hiện:**
  - *Phần cứng:* Màn hình OLED hiển thị `--` ở đúng chỉ số hỏng (vd `CO2:-- PM:--` hoặc `NOISE: -- dBA`, `drv_i2c_sensors.c:515-550`); log Serial in cảnh báo `SHT30 CRC-8 mismatch` hoặc `I2C bus timeout streak=3 -> executing 9-clock bus recovery`.
  - *Phần mềm:* Cảnh báo `Lỗi cảm biến` (`SENSOR_MALFUNCTION`, mức `Trung bình`) trong `/alerts`; chỉ số lỗi hiển thị `--` và không kéo tụt điểm `LCS` sai lệch.
- **Nguyên nhân thường gặp & Quy trình xử lý:**
  - *Nguyên nhân:* Lỏng header 4 chân I2C (`J_SHT30`, `J_SCD40`, `J_BH1750`), bụi bít khe quang học Sharp GP2Y1014, đứt dây tụ `220µF` nguồn V-LED Sharp, hoặc hỏng module cảm biến.
  - *SOP từng bước:* (1) Xem tên kênh lỗi trong chi tiết cảnh báo `/alerts`; (2) Rút nguồn, vệ sinh khe hút bụi Sharp / kiểm tra chân header & điện áp `3.3V_LDO`; (3) Cắm lại nguồn và quan sát OLED xem thông số hết `--` chưa; (4) Thay module dự phòng (header cắm tháo nóng dễ thay, không cần rã hàn).

#### 6. `OFFLINE` (`DEVICE_OFFLINE` & `STALE / NO_DATA`)
- **Điều kiện & Ngưỡng kích hoạt chính xác trong code:**
  - *Cơ chế 1 — Tức thời qua MQTT LWT (`main.c:618-620,639-644`, `MqttMessageDispatcherService.java:201-260`):* Khi mạch mất kết nối TCP quá `~45s` (`1.5 × keepalive 30s`) hoặc gọi `safe_device_reboot()`, Broker phát bản tin `{"hardware_id":"...","status":"offline","reason":"lwt"}` lên `devices/{hardwareId}/status` → Backend đánh dấu `connectionState = "OFFLINE"` tức thì.
  - *Cơ chế 2 — Watchdog định kỳ (`DeviceWatchdogService.java:83-152`):* Tác vụ `@Scheduled(fixedRate = 15000)` chạy mỗi **`15 giây`**, chuyển sang `OFFLINE` mọi thiết bị `isActive=true` có `lastSeenAt` cũ hơn **`2 phút` (`120s`)** (hoặc thiết bị mới tạo quá `2 phút` chưa có gói tin đầu tiên).
  - *Frontend Stale Data (`floorplan-hmi.config.ts:23`, `datetime.ts:114-131`):* Dữ liệu phòng cũ quá **`120,000 ms` (`2 phút`)** bị đánh dấu `isTelemetryStale = true`.
- **Biểu hiện:**
  - *Phần cứng (`main.c:435-437,466-470`, `drv_i2c_sensors.c:510-513`):* OLED dòng 1 hiện `W:-- M:--` (mất Wi-Fi) hoặc `W:OK M:--` (có Wi-Fi nhưng mất Broker). Mạch xóa LED override từ Server, tiếp tục tự điều khiển LED/loa tại biên bằng pin UPS 18650 (4–6 giờ) và ghi bản ghi 64-byte vào SPIFFS ring buffer (`10,240` bản ghi), đồng thời tự kết nối lại theo hàm mũ backoff `2s → 60s` kèm jitter (`main.c:97-126`).
  - *Phần mềm:* `AlertRuleEngine.triggerDeviceOfflineAlert()` (`:1557-1656`) đóng các cảnh báo môi trường cũ của node đó để tránh báo ảo, mở ngay cảnh báo **`DEVICE_OFFLINE`** mức **`HIGH`** (chống nhấp nháy trong cửa sổ `OFFLINE_FLAP_WINDOW = 30s`). Bảng `/dashboard`, `/floorplan` và `/admin/devices` hiển thị trạng thái `OFFLINE` / `Dữ liệu cũ` (`#5B6770`); riêng phòng chưa gắn cảm biến chỉ hiện `--` (không báo nhầm là mất tín hiệu). Khi node có mạng lại, Server tự đóng `DEVICE_OFFLINE`, đồng bộ lại trạng thái LED và lưu gói xả bù `is_replay: true` vào lịch sử DB mà không nổ cảnh báo giả.
- **Nguyên nhân thường gặp & Quy trình xử lý:**
  - *Nguyên nhân:* Lỏng phích cắm adapter `5V 3A` (và cạn pin UPS 18650 sau > 5 giờ), sóng Wi-Fi AP tầng yếu (`< -75 dBm`), đổi mật khẩu Wi-Fi thư viện, hoặc Broker/tường lửa bị gián đoạn.
  - *SOP từng bước:* (1) Kiểm tra trên `/admin/devices` xem chỉ 1 node hay toàn bộ tầng bị `OFFLINE` (nếu cả tầng → kiểm tra Wi-Fi AP/Switch tầng; nếu toàn thư viện → kiểm tra Mosquitto/VPS); (2) Tại vị trí node, kiểm tra đèn LED nguồn `D1` (xanh lá SMD) và màn hình OLED (`W:`/`M:`); (3) Kiểm tra adapter `5V 3A` và bấm rút/cắm lại nguồn; (4) Nếu đổi Wi-Fi, giữ nút `BOOT (GPIO0)` `5s` để cấu hình lại qua cổng `http://192.168.4.1/`.

---

## CHƯƠNG 5 – HƯỚNG DẪN TÍCH HỢP PHẦN CỨNG

> **Nguồn đối chiếu phần cứng:** Toàn bộ linh kiện, địa chỉ I2C, sơ đồ chân GPIO và lệnh nạp dưới đây được trích trực tiếp từ repo Firmware thực tế **`C:\Users\chautm\firmware`** (`v1.3.0`: `main/app_config.h`, `main/ota_remote_cfg.h`, `main/drv_i2c_sensors.c`, `main/drv_adc_sensors.c`, `main/audio_i2s.c`, `main/led_alert.c`, `BANG_BOM_CHI_TIET_MUA_LINH_KIEN_NODE_1.csv`) và khớp 1:1 với đặc tả `docs/03-technical-specs/iot-hardware-protocol.md` trong repo `C:\Users\chautm\AioT`.

### 5.1. Danh sách Linh kiện & 4 Cấu hình Vai trò Trạm đo

#### A. Danh sách linh kiện lõi trên 1 Node đầy đủ (`BANG_BOM_CHI_TIET_MUA_LINH_KIEN_NODE_1.csv`)
| Nhóm | Ký hiệu | Linh kiện thực tế được code hỗ trợ | Thông số kỹ thuật & Linh kiện thay thế tương đương |
| :--- | :--- | :--- | :--- |
| **MCU** | `U2` | **ESP32-S3-DevKitC-1 N16R8** | Dual-Core LX7 240 MHz, 16 MB Flash, 8 MB Octal PSRAM (thay được bản `N8R8` 8 MB Flash, cùng chuẩn 2×22 chân). |
| **Âm học** | `J_MIC` | **INMP441** (MEMS Mic I2S) | I2S 24-bit DMA, `-26 dBFS`, nối chân `L/R -> GND` (kênh Left). Thay tương đương: `ICS-43434`. |
| **Nhiệt – Ẩm** | `J_SHT30` | **Sensirion SHT30-DIS** | I2C `0x44` (`ADDR -> GND`), sai số `±0.2°C`, `±2%RH`. Thay tương đương 1:1: `SHT31` / `SHT35`. |
| **Khí CO₂** | `J_SCD40` | **Sensirion SCD40** (Photoacoustic NDIR) | I2C `0x62`, dải `400–2000 ppm`. Thay tương đương 1:1: `SCD41` (`400–5000 ppm`). **Không dùng MQ-135**. |
| **Ánh sáng** | `J_BH1750` | **ROHM BH1750FVI** (GY-30 / GY-302) | I2C `0x23` (`ADDR -> GND`), dải `1–65535 Lux`. |
| **Bụi mịn** | `J_DUST` | **Sharp GP2Y1014AU0F** | Quang học LED hồng ngoại + Photodiode; kèm `Q_DUST SS8050`, `R_VLED 150Ω 1206`, `C_VLED 220µF`, cầu phân áp `R2=10kΩ 1%` / `R3=20kΩ 1%` + `Cf=1nF`. Thay tương đương: `GP2Y1010AU0F`. |
| **Hiển thị** | `J_OLED` | **OLED 1.3" SH1106** (128×64) | I2C `0x3C` (hoặc `0x3D`), `OLED_DRIVER_SH1106 = 1` (đổi về `0` nếu lắp OLED 0.96" `SSD1306`). |
| **Âm báo** | `J_SPK`, `SPK1` | **MAX98357A** + Loa mini `4Ω 3W / 8Ω 2W` | Amply Class D I2S Mono; cấp `5V` cho công suất lớn. |
| **Đèn LED** | `G_LED`, `B_LED`, `R_LED` | 3 LED 5mm (Xanh lá, Xanh dương, Đỏ) + `D1` LED nguồn 3.3V | Trở hạn dòng: `330Ω` (Xanh lá, Đỏ, PWR) và `100Ω` (Xanh dương để cân bằng sáng). |
| **Nguồn & UPS** | `JACK1`, `F1`, `D_DC/D_BAT`, `U3`, `BT1`, `U1` | Adapter `5V 3A` + PPTC `2A` + Schottky `SS34` OR-ing + Module UPS `TP4056+Boost 5V` + Pin `18650 >=2600mAh` + LDO `LM1117-3.3V` | Pin `3000mAh` duy trì `4–6 giờ` khi cúp điện; tụ bồn `C5 1000µF` lọc nguồn `+5V_BUS`; LDO riêng cấp sạch `+3.3V` cho dàn cảm biến & OLED. |

#### B. 4 Vai trò Trạm (`node_role` trong `ota_remote_cfg.h:17-20`)
| `node_role` | Hằng số bitmask | Cảm biến & Ngoại vi kích hoạt | Vị trí lắp đặt đề xuất |
| :---: | :--- | :--- | :--- |
| `1` | `ROLE_MASK_NODE1_TABLE` (`0x0007`) | `INMP441` + `BH1750` + `3 LED` | Mặt bàn đọc (giám sát độ ồn & độ rọi tại chỗ) |
| `2` | `ROLE_MASK_NODE2_COLUMN` (`0x018B`) | `SCD40` + `BH1750` + `INMP441` + `Loa` + `OLED` | Cột trung tâm phòng đọc lớn |
| `3` | `ROLE_MASK_NODE3_SHELF` (`0x0032`) | `SHT30` + `BH1750` + `Sharp PM2.5` | Kệ kho sách bảo quản (`BOOK_STORAGE`) |
| `4` *(mặc định)* | `ROLE_MASK_ALL_SENSORS` (`0x01BF`) | Toàn bộ 8 module (đủ cảm biến + LED + Loa + OLED) | Trạm chuẩn đa năng / Phòng đọc chính |

### 5.2. Bảng Sơ đồ Đấu nối Chân chi tiết (ESP32-S3 Pinout — `app_config.h:115-153`)
| Module / Linh kiện | Chân Module | Chân ESP32-S3 | Giao tiếp / Bus / Địa chỉ | Điện áp cấp & Linh kiện phụ trợ bắt buộc |
| :--- | :--- | :---: | :--- | :--- |
| **Shared I2C Bus** (`SHT30`, `SCD40`, `BH1750`, `OLED`) | `SDA` | **`GPIO8`** | `I2C_NUM_0` (`100 kHz`) | Kéo `R5 = 4.7kΩ` lên `+3.3V_LDO` |
| **Shared I2C Bus** (`SHT30`, `SCD40`, `BH1750`, `OLED`) | `SCL` | **`GPIO9`** | `I2C_NUM_0` (`100 kHz`) | Kéo `R6 = 4.7kΩ` lên `+3.3V_LDO` |
| ↳ `BH1750` / `SHT30` / `SCD40` / `OLED` | `VCC`, `GND`, `ADDR` | `3V3_LDO`, `GND` | `0x23` / `0x44` / `0x62` / `0x3C (0x3D)` | **`3.3V`** (từ LDO `LM1117-3.3`); kéo `ADDR -> GND` cho `BH1750` & `SHT30`. Soi kỹ thứ tự chân `GND/VCC` trên module OLED! |
| **Micro I2S `INMP441`** | `SCK` (BCLK) | **`GPIO4`** | `I2S_NUM_0` RX (`16 kHz`, 32-bit) | **`3.3V`** (`VDD = +3.3V_LDO`) |
| **Micro I2S `INMP441`** | `WS` (LRCLK) | **`GPIO5`** | `I2S_NUM_0` RX | Kênh Left: nối cứng chân **`L/R -> GND`** |
| **Micro I2S `INMP441`** | `SD` (DOUT) | **`GPIO6`** | `I2S_NUM_0` RX | Dây tín hiệu càng ngắn càng ít nhiễu |
| **Amply Loa `MAX98357A`** | `BCLK` | **`GPIO15`** | `I2S_NUM_1` TX (`16 kHz`, 16-bit Mono) | **`5V`** (`VIN = +5V_BUS`, logic I2S tương thích 3.3V) |
| **Amply Loa `MAX98357A`** | `LRC` | **`GPIO16`** | `I2S_NUM_1` TX | Chân `OUT+` / `OUT-` nối loa `4Ω 3W` hoặc `8Ω 2W` |
| **Amply Loa `MAX98357A`** | `DIN` | **`GPIO7`** | `I2S_NUM_1` TX | Chân `SD` để hở (mặc định bật Mono Left/2) |
| **Bụi `Sharp GP2Y1014`** *(Kích LED)* | Pin 3 (`LED`) | **`GPIO10`** | GPIO Output (xung `320µs`, mẫu ở `280µs`) | Qua `R_B = 1.0kΩ` → Base `Q_DUST (SS8050)` kéo Pin 3 xuống GND; Pin 1 (`V-LED`) nối **`+5V_BUS`** qua **`R_VLED = 150Ω (1206)`** + tụ **`C_VLED = 220µF`** xuống GND |
| **Bụi `Sharp GP2Y1014`** *(Đọc Analog)* | Pin 5 (`Vo`) | **`GPIO3`** | **`ADC1_CH2`** (`12-bit`, `ADC_ATTEN_DB_12`) | **Bắt buộc qua cầu phân áp 1%**: `Vo` → `R2 = 10kΩ` → **`GPIO3`** → `R3 = 20kΩ` → `GND` + tụ lọc `Cf = 1.0nF` (hệ số chia `2/3`, code nhân `SHARP_DIVIDER_FACTOR = 1.5f`; đồng thời giữ strapping pin `GPIO3 = LOW` khi boot). Pin 6 (`VCC`) = **`+5V_BUS`** |
| **LED Xanh lá (`G_LED`)** | Anode (`+`) | **`GPIO1`** | `LEDC_CHANNEL_0` (`5 kHz`, 10-bit PWM) | **`3.3V`** qua trở `R7 = 330Ω`, Cathode xuống `GND` |
| **LED Xanh dương (`B_LED`)** | Anode (`+`) | **`GPIO2`** | `LEDC_CHANNEL_1` (`5 kHz`, 10-bit PWM) | **`3.3V`** qua trở `R8 = 100Ω`, Cathode xuống `GND` |
| **LED Đỏ (`R_LED`)** | Anode (`+`) | **`GPIO42`** | `LEDC_CHANNEL_2` (`5 kHz`, 10-bit PWM) | **`3.3V`** qua trở `R9 = 330Ω`, Cathode xuống `GND` |
| **Nút Setup AP Portal** | `BOOT` | **`GPIO0`** | GPIO Input (`PULLUP_ENABLE`) | Nhấn giữ **`5 giây`** để bật Wi-Fi Setup Portal |
| **Cảm biến UART / SPI** | — | — | **`[CHƯA CÓ TRONG REPO]`** | Không có cảm biến UART/SPI trong code `v1.3.0`; chỉ dùng cổng USB Type-C mặc định nạp flash & xem log `115200 baud`. |

### 5.3. Hướng dẫn Cấu hình, Biên dịch, Nạp Firmware & Đăng ký Node Mới

> **Lưu ý kiến trúc định danh:** Trên mạch ESP32-S3 chỉ lưu **`hardware_id`** (trong NVS gọi là `node_id`, định dạng `^[A-Za-z0-9_-]{3,63}$` — tập con hợp lệ của regex Backend `^[A-Za-z0-9_.-]{3,64}$`, mặc định tự sinh `ESP32_S3_<6_ký_tự_MAC>` nếu để trống, và tự ép `mqtt_user = node_id` để khớp ACL `%u` của Mosquitto). Việc gán `hardware_id` vào **`room_id`** và **`zone_id`** được thực hiện tập trung trên Backend/Dashboard (không cần nạp lại firmware khi di chuyển thiết bị sang phòng khác!).

#### Bước 1: Cấp tài khoản MQTT riêng & lấy chứng chỉ CA trên Server
```bash
./deploy/mqtt-device-user.sh add ESP32_TQB_301_NEW
```
Chép tệp `deploy/certs/mqtt/ca.crt` từ Server sang `C:\Users\chautm\firmware\main\certs\mqtt_ca.crt` trước khi biên dịch.

#### Bước 2: Chọn 1 trong 2 phương thức cấu hình Wi-Fi & Broker cho mạch
- **Cách A — Cấu hình lúc biên dịch (Compile-time, tiện khi nạp hàng loạt):**
  Tạo tệp `C:\Users\chautm\firmware\main\secrets.h` từ mẫu `main/secrets.example.h` (đã có trong `.gitignore`):
  ```c
  #pragma once
  #define SECRET_HARDWARE_ID       "ESP32_TQB_301_NEW"
  #define SECRET_WIFI_SSID         "TenWiFiThuVien"
  #define SECRET_WIFI_PASS         "***"
  #define SECRET_MQTT_URI          "mqtts://aiotlib.example.edu.vn:8883"
  #define SECRET_MQTT_USER         "ESP32_TQB_301_NEW"
  #define SECRET_MQTT_PASS         "***"
  #define SECRET_MQTT_TLS_ENABLED  1
  #define SECRET_NTP_SERVER        ""
  #define SECRET_OTA_ALLOWED_HOST  "aiotlib.example.edu.vn"
  ```
- **Cách B — Cấu hình tại hiện trường qua Wi-Fi Setup Portal (Runtime lưu vào NVS `node_cfg`):**
  1. Nếu mạch chưa có `wifi_ssid`, mạch tự mở AP ngay khi cấp nguồn; nếu đã cấu hình trước đó, nhấn giữ nút **`BOOT (GPIO0)` trong `5 giây`** (`AP_SETUP_HOLD_SEC = 5`).
  2. Kết nối điện thoại/laptop vào Wi-Fi **`TQB_SETUP_<MAC6>`** với mật khẩu mặc định **`TQB-<MAC6>-TQB26`** (cổng tự tắt sau `300s` theo `AP_SETUP_TIMEOUT_SEC`).
  3. Mở trình duyệt tới **`http://192.168.4.1/`**, nhập **Mã PIN quản trị** (6 ký tự cuối địa chỉ MAC in trên Serial log boot: `Setup AP active SSID=... PIN=...`), điền Wi-Fi SSID/Password, MQTT Broker URI (`mqtts://...:8883`), chọn TLS `Bật`, nhập `Hardware ID` và `MQTT Password`, chọn `Vai trò trạm` (1–4) và `Chế độ đo = Phần cứng thật (0)`, rồi bấm **Lưu Cấu Hình & Khởi Động Lại** (`POST /save`).

#### Bước 3: Biên dịch & Nạp Firmware bằng ESP-IDF v4.4
Mở ESP-IDF 4.4 Command Prompt tại `C:\Users\chautm\firmware`:
```bash
idf.py set-target esp32s3
idf.py -D SDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.defaults.prod" build
idf.py -p COM5 flash monitor
```
*(Phân vùng Flash `partitions.csv` đã chia sẵn 2 slot `ota_0`/`ota_1` mỗi slot `2 MB`, phân vùng `coredump` `64 KB` và `storage` SPIFFS `960 KB`. Sau này cập nhật từ xa qua HTTPS OTA bằng cách gửi lệnh lên `devices/<hardwareId>/admin`: `{"cmd":"ota","url":"https://<allowed-host>/firmware.bin"}`; bản mới phải kết nối MQTT và gửi tối thiểu `3` gói hợp lệ trong `90s` mới xác nhận hợp lệ, ngược lại tự rollback về bản cũ!)*

#### Bước 4: Duyệt thiết bị vào phòng đọc trên Dashboard
Sau khi mạch kết nối MQTT thành công, mở **`/admin/devices/discovery`**, tìm đúng `hardwareId` vừa xuất hiện (kèm số gói tin và `Wi-Fi RSSI`), bấm **Cấp phát**, chọn **Phòng đọc (`roomId`)**, **Phân khu (`zoneId`)**, vị trí `(posX, posY)` trên mặt bằng và lưu lại.

---

## CHƯƠNG 6 – QUY TRÌNH KIỂM TRA KẾT NỐI 2 CHIỀU (PHẦN CỨNG ↔ PHẦN MỀM)

### 6.1. Bước 1 – Kiểm tra Tầng vật lý & Serial Monitor (`115200 baud`)
1. **Đo kiểm điện áp trước/sau cấp nguồn:** `+5V_BUS` đạt `4.85V – 5.15V`; ngõ ra LDO `+3.3V_LDO` đạt `3.25V – 3.35V`; đèn LED nguồn `D1` sáng xanh; chân `GPIO3` khi không kích xung Sharp ở mức thấp `< 0.2V`.
2. **Quan sát Serial Monitor (`idf.py -p COMx monitor`, tốc độ `115200 baud`):** Xác nhận đầy đủ chuỗi log khởi động thực tế từ `main.c` và các driver:
   - `APP_MAIN: Booting AIoTLibTQB Node v1.3.0 (reset=...)`
   - `DRV_LED_PWM: LED PWM initialized (G=1, B=2, R=42)`
   - `DRV_I2C: I2C scan complete: 4 device(s)` *(phát hiện `0x23` BH1750, `0x3C` OLED, `0x44` SHT30, `0x62` SCD40)*
   - `DRV_ADC: ADC1 Sharp GP2Y1014 initialized`
   - `DRV_AUDIO_I2S: I2S0 INMP441 microphone initialized` và `I2S1 MAX98357A speaker initialized`
   - `APP_MAIN: Wi-Fi IP acquired: <IP_LAN>`
   - `APP_MAIN: MQTT connected and subscribed` *(đã subscribe cả `devices/<ID>/command` và `devices/<ID>/admin`)*
3. **Quan sát màn hình OLED 128×64 (`drv_i2c_sensors.c:510-560`):** Sau màn hình boot `TQB SMARTLIB / AIOT NODE v1.3`, màn hình phải chuyển sang 4 dòng giá trị thật không có `--`:
   ```text
   W:OK M:OK NORM
   NOISE: 43.2 dBA
   CO2:540 PM:12.4
   24.8C 53% 420L
   ```

### 6.2. Bước 2 – Kiểm tra Tầng trung gian (Mosquitto Broker & Backend API/Log)
1. **Bắt gói tin trực tiếp trên Mosquitto Broker:**
   - Chế độ Dev nội bộ (`:1883`):
     ```bash
     docker exec aiot_mosquitto mosquitto_sub -h 127.0.0.1 -p 1883 -u admin -P "$MQTT_ADMIN_PASSWORD" -t "devices/#" -v
     ```
   - Chế độ Production MQTTS TLS (`:8883`):
     ```bash
     mosquitto_sub -h <DOMAIN> -p 8883 --cafile deploy/certs/mqtt/ca.crt -u admin -P "$MQTT_ADMIN_PASSWORD" -t "devices/#" -v
     ```
   - *Kỳ vọng:* Thấy ngay bản tin `devices/<ID>/status` chứa `"status":"online","firmware_version":"1.3.0"` và cứ `5 giây` thấy bản tin `devices/<ID>/telemetry` đầy đủ wrapper `"data":{"acoustics":{"noise_avg":...,"noise_peak":...},"air_quality":{"pm2_5":...},"environment":{...}}`.
2. **Kiểm tra Backend nhận & xử lý thành công:**
   ```bash
   docker logs -f --tail 100 aiot_backend
   curl -s http://127.0.0.1:8080/actuator/health
   ```
   - Xác nhận không có dòng `WARN` như `Hardware ID missing or mismatch`, `Telemetry rejected from inactive device`, hay `Sensor out-of-bounds rejected`.
   - Gọi kiểm tra API (kèm `Authorization: Bearer <ACCESS_TOKEN>`):
     - Nếu mạch mới chưa duyệt: `GET /api/v1/devices/discovered` phải thấy `hardwareId` kèm `messageCount` tăng dần.
     - Sau khi duyệt vào phòng: `GET /api/v1/telemetry/room/<roomId>/latest` phải trả `code: 1000` kèm đủ các trường đo & `comfortScore.overall`.

### 6.3. Bước 3 – Kiểm tra Tầng Hiển thị & Phản hồi Ngược 2 Chiều
| Bài test | Cách thực hiện | Kết quả bắt buộc để ĐẠT |
| :--- | :--- | :--- |
| **1. Realtime Dashboard (`2Hz`)** | Mở `/dashboard` và `/floorplan`, tạo thay đổi ánh sáng (che tay cảm biến `BH1750`) hoặc vỗ tay gần `INMP441`. | Góc trên hiển thị trạng thái WebSocket xanh `Đang kết nối`; chỉ số Lux/Noise cập nhật sau `<= 6s` mà không cần F5 trang. |
| **2. Ngắt kết nối (`OFFLINE` & LWT) + Xả bù SPIFFS** | Ngắt Wi-Fi AP hoặc rút nguồn mạch (không nhấn reboot). Chờ `~45s` (LWT) hoặc tối đa `120s` (Watchdog). Sau đó cấp mạng lại. | Broker bắn `{"hardware_id":"<ID>","status":"offline","reason":"lwt"}`; `/admin/devices` chuyển `OFFLINE`; `/alerts` nổ `DEVICE_OFFLINE` (`HIGH`). Khi có mạng lại: tự chuyển `ONLINE`, tự đóng `DEVICE_OFFLINE`, mạch xả bù gói `is_replay: true` vào lịch sử mà không nổ cảnh báo giả. |
| **3. Vượt ngưỡng `WARNING` → `CRITICAL` & `SENSOR_MALFUNCTION`** | Tạo tiếng ồn lớn liên tục `> 65 dBA` / đỉnh `>= 85 dBA` gần micro, hoặc chạy Simulator ở môi trường test: `node src/index.js --scenario noise-spike` / `--scenario bad-payload`. | Đèn xanh dương bật khi `> 45 dBA`; vượt `85 dBA` đèn đỏ chớp `3 Hz`, loa bíp sau `3s`, `/alerts` nổ ngay `NOISE_EXCEEDED` mức `CRITICAL` kèm chuông trên Web. Với `bad-payload`, sau `30s` nổ `SENSOR_MALFUNCTION`. |
| **4. Chiều ngược Server → Phần cứng (`SET_LED_STATE`)** | (a) Khi đang có cảnh báo ồn `HIGH/MEDIUM`, bấm **Tiếp nhận / Đang xử lý (`IN_PROGRESS`)** trên `/alerts`, sau đó bấm **Hoàn tất (`RESOLVED`)**.<br>(b) Hoặc test trực tiếp bằng CLI `mosquitto_pub` bên dưới. | (a) Bấm Đang xử lý → LED trên mạch đổi ngay sang **Xanh ngọc (Cyan) nhịp thở** & loa ngừng bíp, OLED hiện `STAFF`; bấm Hoàn tất → LED chuyển Xanh lá dịu rồi tắt sau `5s` (`NORM`).<br>(b) Lệnh `mosquitto_pub` làm LED đổi màu trong `< 1s`. |

Lệnh CLI kiểm tra trực tiếp kênh điều khiển ngược (`devices/<ID>/command` — mặc định có sẵn trong `acl.conf`; kênh hiệu chuẩn từ xa `devices/<ID>/admin` thuộc firmware ngoài repo và yêu cầu bổ sung ACL riêng nếu kích hoạt):
```bash
docker exec aiot_mosquitto mosquitto_pub -h 127.0.0.1 -p 1883 -u admin -P "$MQTT_ADMIN_PASSWORD" \
  -t "devices/ESP32_TQB_411_NW/command" -q 1 \
  -m '{"command":"SET_LED_STATE","hardware_id":"ESP32_TQB_411_NW","led_state":"STAFF_DISPATCHED","reason":"MANUAL_TEST"}'
```
```bash
docker exec aiot_mosquitto mosquitto_pub -h 127.0.0.1 -p 1883 -u admin -P "$MQTT_ADMIN_PASSWORD" \
  -t "devices/ESP32_TQB_411_NW/admin" -q 1 \
  -m '{"cmd":"cal","noise_offset_db":1.5,"temp_offset_c":-0.4}'
```

### 6.4. Bảng xử lý nhanh khi 2 bên không thấy nhau (Troubleshooting Matrix)
| Triệu chứng quan sát | Nguyên nhân gốc rễ phổ biến | Cách kiểm tra & Khắc phục nhanh |
| :--- | :--- | :--- |
| ESP32 log lỗi kết nối `mqtts://...:8883` (`esp-tls` / `mbedtls` handshake fail) | Lệch tệp `main/certs/mqtt_ca.crt` so với `deploy/certs/mqtt/ca.crt`, sai SAN tên miền trong chứng chỉ, hoặc mạch chưa đồng bộ giờ NTP. | Xác nhận SAN của `server.crt` khớp domain (`deploy/generate-mqtt-certs.sh <domain>`), biên dịch lại kèm đúng `ca.crt` và đảm bảo Wi-Fi ra được UDP `123` (hoặc cấu hình `ntp_server` nội bộ). |
| Broker log `Not authorised` hoặc `Connection Refused: bad user name or password` | Chưa tạo user MQTT cho mạch, sai mật khẩu, hoặc `mqtt_user` khác `hardware_id` làm vi phạm luật ACL `%u`. | Chạy `./deploy/mqtt-device-user.sh add <hardwareId> <password>`; kiểm tra trên Setup Portal mục `5. Hardware ID` khớp chính xác tên user. |
| Broker nhận gói đều nhưng Backend log `Hardware ID missing or mismatch` | Giá trị `hardware_id` bên trong JSON khác với `{hardwareId}` trên topic (kể cả viết hoa/thường) → bị Anti-Spoofing chặn. | Đảm bảo topic `devices/<ID>/telemetry` và trường `"hardware_id":"<ID>"` trùng tuyệt đối từng ký tự theo regex `^[A-Za-z0-9_.-]{3,64}$`. |
| Mạch gửi tin liên tục nhưng Dashboard không hiện dữ liệu phòng | Mạch chưa được duyệt từ hàng đợi Auto-Discovery, chưa gán `roomId`, hoặc đang bị tắt `isActive = false`. | Vào `/admin/devices/discovery` duyệt và gán phòng; nếu đã đăng ký, mở `/admin/devices` kiểm tra công tắc `Hoạt động (Active)`. |
| Gói tin bị Backend bỏ qua im lặng (`Discarded empty telemetry record`) | Payload JSON phẳng không có đối tượng bọc `"data": {...}`, hoặc toàn bộ chỉ số đều ngoài biên (vd gửi `noise: 0 dBA < 30.0 dBA`). | Đối chiếu lại đúng schema có `"data":{"acoustics":...,"air_quality":...,"environment":...}` và không gửi `0`/`NaN`/`-999` khi cảm biến lỗi. |
| Mạch liên tục kết nối rồi ngắt kết nối mỗi vài giây | Hai thiết bị phần cứng (hoặc 1 mạch thật + Simulator) dùng chung một `hardware_id` / `client_id` (`node_<ID>`) đá phiên nhau khỏi Mosquitto. | Tắt Simulator hoặc đổi `hardware_id` duy nhất cho từng trạm vật lý; kiểm tra log `aiot_mosquitto` tìm dòng `already connected, closing old connection`. |
| Mạch không kết nối được tới VPS dù ping tên miền thông | Tường lửa VPS (UFW/iptables hoặc Oracle Cloud Security List) chưa mở cổng TCP `8883` (Prod) hoặc Docker Dev đang bind `127.0.0.1:1883`. | Mở inbound TCP `8883` trên Security List & firewall VPS; ở Dev LAN đổi `MQTT_BIND_HOST=0.0.0.0` trong `.env`. |
| Dashboard tải được trang nhưng báo `Mất kết nối` WebSocket và không cập nhật realtime | `CORS_ALLOWED_ORIGINS` thiếu origin đang mở trình duyệt, hoặc thiếu cấu hình proxy `/ws-aiot*` ở Caddy/Nginx. | Kiểm tra biến `CORS_ALLOWED_ORIGINS` (vd `https://<DOMAIN>`) và kiểm tra route `@ws_aiot` trong `deploy/Caddyfile`. |
| Giá trị cảm biến trên OLED hiện `--` liên tục | Đứt/lỏng dây bus I2C (`GPIO8/9`), cắm ngược chân `VCC/GND` OLED, thiếu trở kéo `4.7kΩ`, hoặc thiếu cầu phân áp `10k/20k` trên Sharp `GPIO3`. | Xem Serial Monitor `I2C scan complete` để biết địa chỉ nào vắng mặt (`0x23`/`0x3C`/`0x44`/`0x62`); kiểm tra điện áp `+3.3V_LDO` và kiểm tra mạch nối cảm biến. |
| Lệnh `SET_LED_STATE` từ Server không làm đổi màu đèn trên mạch | Mạch chưa subscribe `devices/<ID>/command`, sai `hardware_id` trong JSON, hoặc cảnh báo hiện tại thuộc phòng `BOOK_STORAGE` / không phải loại `NOISE_EXCEEDED`. | Xác nhận log boot có `MQTT connected and subscribed`; lưu ý `AlertRuleEngine` chỉ bật đèn LED cục bộ cho `NOISE_EXCEEDED` tại `STUDY_ROOM` và `CIRCULATION_HALL`. |
