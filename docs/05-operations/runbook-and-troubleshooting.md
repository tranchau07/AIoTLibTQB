# Cẩm Nang Vận Hành, SOP Cảnh Báo & Xử Lý Sự Cố / Operations Runbook, Alert SOPs & Troubleshooting

> **Cơ sở kiểm chứng / Verified From:** [`AlertEmailNotificationService.java`](../../src/main/java/com/example/AIoTLibTQB/service/AlertEmailNotificationService.java), [`RateLimitFilter.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java), [`ApplicationInitConfig.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/ApplicationInitConfig.java), [`ZoneAccessService.java`](../../src/main/java/com/example/AIoTLibTQB/service/ZoneAccessService.java), [`application.yaml`](../../src/main/resources/application.yaml).

---

## 1. Giám Sát Sức Khỏe Hạ Tầng / Health & Observability Endpoints

| Endpoint | Quyền / Auth | Mục đích kiểm tra / Purpose |
| :--- | :---: | :--- |
| `GET /actuator/health/liveness` | Nội bộ container *(Docker `HEALTHCHECK` dùng probe này)* | Trạng thái sống của tiến trình Spring Boot (không phụ thuộc Mosquitto để tránh false unhealthy khi broker khởi động lại). |
| `GET /actuator/health/readiness` | Nội bộ container | Sẵn sàng tiếp nhận lưu lượng (gồm MongoDB + `MqttHealthIndicator`). |
| `GET /actuator/health` | Nội bộ container *(Caddy chặn `/actuator` & `/actuator/*` trả `404` ra Internet; chi tiết `when_authorized`)* | Trạng thái tổng hợp Backend, MongoDB, đĩa và `MqttHealthIndicator`. |
| `GET /actuator/info` | Nội bộ container *(chặn bởi Caddy ngoài Internet)* | Thông tin ứng dụng Spring Boot. |
| `GET /actuator/metrics`, `/actuator/prometheus` | `ADMIN` (`hasAuthority("ADMIN")`, *chỉ nội bộ / tunnel quản trị*) | Các bộ đếm JVM, heap, HTTP requests, Executor và metric Prometheus. |

- **Tương quan log theo vết (`traceId` / `X-Request-Id`)**: Mọi HTTP request qua [`TraceIdFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/TraceIdFilter.java) được gắn/trả header `X-Request-Id` và ghi vào MDC `traceId`; mọi gói MQTT được gắn `traceId = mqtt-<8hex>` (định dạng JSON Logstash ở profile `prod` qua [`logback-spring.xml`](../../src/main/resources/logback-spring.xml)).
- **Kiểm chứng tự động Production**: Chạy `./deploy/verify-prod.sh <DOMAIN>` (hoặc `--remote-only` từ máy ngoài) để kiểm tra đồng loạt DNS, HTTPS/headers, chặn `/actuator/*` `404`, MQTTS `:8883` SAN/CA và tình trạng `healthy` của các container.

```bash
# Kiểm tra nhanh toàn cụm Docker / Quick container health inspection
docker compose ps
docker compose logs --tail=100 backend mosquitto
```

---

## 2. Quy Trình Xử Lý Chuẩn (SOP) Cho Cảnh Báo *(Chưa triển khai tự động trên backend `AlertSopCatalog` / `recommendedAction`)*

**[VI]** `AlertSopCatalog` và trường `recommendedAction` tự động gắn vào mỗi cảnh báo **hiện chưa triển khai trên backend**; tuy nhiên Frontend đã hiển thị gợi ý hành động 1 dòng cho quản trị viên qua [`actionHints.ts`](../../frontend/src/features/alerts/actionHints.ts) trên chuông cảnh báo, drawer và trang `/alerts` *(bảng dưới đây là tài liệu vận hành tham khảo cho đội trực thư viện; email SMTP dùng thông điệp đo thực tế + ngưỡng)*.  
**[EN]** Automated `AlertSopCatalog` injection into `Alert.recommendedAction` is **not yet implemented** in backend, while Frontend renders 1-line admin action hints via [`actionHints.ts`](../../frontend/src/features/alerts/actionHints.ts) across the alert bell, drawer, and `/alerts` page; the table below serves as the operational handbook for library staff:

| `metricType` / `AlertType` | Phạm vi / Scope | Hướng dẫn xử lý tham khảo / Reference SOP Action |
| :--- | :--- | :--- |
| `HUMIDITY_HIGH` | `BOOK_STORAGE` | Kích hoạt ngay máy hút ẩm công nghiệp về `45–55%RH`; đóng kín cửa thông gió tự nhiên chống nấm mốc giấy. |
| `HUMIDITY_LOW` | `BOOK_STORAGE` | Kiểm tra hệ thống bù ẩm, giảm lưu lượng gió khô HVAC để tránh giòn gãy sợi giấy cổ (`< 45%RH`). |
| `NOISE_PEAK` | `STUDY_ROOM` / `BOOK_STORAGE` / `CIRCULATION_HALL` | Tuần tra nhắc nhở trật tự (phòng đọc); kiểm tra bốc xếp/kệ sắt (kho); điều tiết luồng quầy thủ tục (sảnh). |
| `NOISE_AVG` | `STUDY_ROOM` / `BOOK_STORAGE` / `CIRCULATION_HALL` | Đề nghị bạn đọc chuyển phòng học nhóm Tầng 5 (phòng đọc); kiểm tra quạt cơ khí (kho); mở thêm quầy hỗ trợ (sảnh). |
| `TEMPERATURE` / `TEMPERATURE_LOW` | `BOOK_STORAGE` / `STUDY_ROOM` / `CIRCULATION_HALL` | Kiểm tra Precision AC (kho); hạ hoặc tăng setpoint FCU/AHU; kiểm tra rèm chắn gió air curtain (sảnh). |
| `CO2` | Mọi phòng / All rooms | Mở thông gió cấp khí tươi hoặc giảm mật độ ngồi để hạ nồng độ CO₂ (`actionHints.ts`; backend chưa kích hoạt cảnh báo ngưỡng tự động cho CO₂). |
| `PM2_5` (`AIR_UNHEALTHY`) | Mọi phòng / All rooms | Tăng quạt cấp khí tươi lọc HEPA (AHU), hạn chế mở cửa sổ trực tiếp ra mặt đường Giải Phóng – Trần Đại Nghĩa. |
| `DEVICE_OFFLINE` | Mọi thiết bị / All devices | Kiểm tra nguồn 5V DC của ESP32, cường độ sóng Wi-Fi RSSI và kết nối MQTT Broker. |
| `SENSOR_MALFUNCTION` | Mọi thiết bị / All devices | Kiểm tra dây tín hiệu I2C/UART và hiệu chuẩn/thay thế module cảm biến gửi giá trị lỗi ngoài dải liên tục. |

### Quy tắc gửi Email Cảnh báo SMTP (`AlertEmailNotificationService`)
- Bật qua `ALERT_EMAIL_ENABLED=true` (kèm cấu hình `spring.mail.*`).
- Gửi ngay `[KHẨN CẤP - CRITICAL]` khi phát sinh `CRITICAL`; nhắc `[LEO THANG - HIGH]` nếu cảnh báo `HIGH` vẫn `FIRING` quá `10 phút` chưa ACK (quét mỗi `60s`); gửi `[ĐÃ KHẮC PHỤC - RESOLVED]` khi đóng sự cố.
- Áp dụng **cooldown mở sự cố `30 phút`/phòng** để chống spam (sự cố `CRITICAL` luôn được gửi vượt qua cooldown của cảnh báo `HIGH`); người nhận gồm mọi tài khoản active có email và quyền **`VIEW_ALL_ZONES`** (`ADMIN`, `LIBRARIAN`...) hoặc có quyền `VIEW_ALERTS`/`ACKNOWLEDGE_ALERT` kèm `assignedZones` khớp `alert.zoneId`.

---

## 3. Cẩm Nang Xử Lý 9 Sự Cố Thường Gặp / Troubleshooting Guide

| # | Triệu chứng / Symptom | Nguyên nhân gốc / Root Cause | Cách khắc phục / Resolution |
| :---: | :--- | :--- | :--- |
| **1** | **Backend lỗi kết nối MongoDB khi khởi động** | Service `aiot_mongodb` chưa healthy hoặc sai `MONGO_ROOT_*` / trùng cổng `27017` trên host. | Kiểm tra `docker compose ps`, đối chiếu `.env` và tắt dịch vụ `mongod` local chiếm cổng `27017`. |
| **2** | **Backend hoặc ESP32 bị Mosquitto từ chối (`rc = 5`)** | Sai `MQTT_USERNAME`/`PASSWORD`, thiết bị chưa có trong `password.txt` (khi `SEED_DEMO_MQTT_DEVICES=false`), hoặc thiết bị đã bị thu hồi quyền. | Đảm bảo `username == hardwareId` và kết nối đúng cổng **MQTTS `:8883`** ở prod; dùng `./deploy/mqtt-device-user.sh add <hardwareId>` (hoặc truyền `MQTT_DEVICE_PASSWORD_INPUT` qua env để tránh lộ trên `ps`, dùng `revoke <hardwareId> --kick` để thu hồi và ngắt phiên ngay). |
| **3** | **Backend từ chối khởi động ở profile `prod`** | Thiếu `INITIAL_ADMIN_PASSWORD`, `JWT_SECRET < 64` ký tự hoặc còn giá trị placeholder `CHANGE_ME` (`ApplicationInitConfig`). | Bổ sung đủ `JWT_SECRET` ($\ge 64$ chars), `INITIAL_ADMIN_PASSWORD` và thay toàn bộ placeholder `CHANGE_ME` bằng `./deploy/generate-env.sh`. |
| **4** | **Quản lý phân khu / KTV không thấy cảnh báo hoặc bị `4031` trên thiết bị** | Tài khoản thiếu quyền `VIEW_ALL_ZONES` và chưa được gán `assignedZones` trong MongoDB (`ZoneAccessService` lọc theo `assignedZones`, trống sẽ trả rỗng/`4031`). | Đăng nhập bằng tài khoản có `MANAGE_USERS` (`ADMIN`) → `/admin/users` → gán `assignedZones` chuẩn (`ZONE_A`, `ZONE_B`, `ZONE_C`, `ZONE_HALL`) hoặc gán `VIEW_ALL_ZONES`. |
| **5** | **UI mất Realtime WebSocket & hiện badge polling 15s** | Token hết hạn, sai `NEXT_PUBLIC_WS_URL` hoặc thiếu origin trong `CORS_ALLOWED_ORIGINS`. | Cập nhật `CORS_ALLOWED_ORIGINS` khớp URL trình duyệt, kiểm tra `/ws-aiot` qua reverse proxy hỗ trợ HTTP `Upgrade: websocket`. |
| **6** | **HTTP `429` (`4029: TOO_MANY_REQUESTS`)** | Vượt ngưỡng Bucket4j (`10 req/phút` ở Auth hoặc `60 req/phút` ở `/api/v1/public/**`, `/ws-aiot/**`), hoặc qua proxy nhưng chưa khai báo `security.rate-limit.trusted-proxies` (hỗ trợ CIDR như `172.28.0.10/32`). | Đợi hết `Retry-After` (UI `/login` tự đếm ngược); thêm IP/CIDR của proxy vào `security.rate-limit.trusted-proxies`. |
| **7** | **Lưu bố trí nội thất báo lỗi `5007` hoặc `5008`** | `5007` (`409`): người khác đã lưu phiên bản mới hơn (`@Version` mismatch); `5008` (`400`): vật thể nằm ngoài `boundaryPolygon` hoặc 2 vật cản (`DESK`, `BOOKSHELF`...) chồng lấn SAT. | `5007`: tải lại layout mới nhất của phòng; `5008`: di chuyển/thu nhỏ vật thể vào trong đường bao và tách rời nhau. |
| **8** | **Bản đồ hiển thị "Dữ liệu cũ (STALE)" (> 2 phút) nhưng mạch vẫn đang bật** | Mạch gửi giá trị ngoài dải vật lý (VD `noise = 0` hoặc `noise_avg = 0`) bị Sanitizer hủy toàn bộ, đồng hồ NTP lệch, hoặc sai tên topic/anti-spoofing `hardware_id`. | Theo dõi log `MqttMessageDispatcherService` & kiểm tra checklist 6 lỗi trong [IoT Protocol Spec](../03-technical-specs/iot-hardware-protocol.md). |
| **9** | **Simulator báo `Safety Guard Rejection`** | Kết nối MQTT broker ngoài loopback mà chưa cho phép. | Thêm `--force-remote` hoặc đặt `FORCE_REMOTE=true`. |

---

## 4. Làm Rỗng Cơ Sở Dữ Liệu Production Về Trạng Thái Lõi Sạch / Reset Production DB to Clean Core

Khi cần đưa MongoDB Production về trạng thái trống hoàn toàn dữ liệu tùy chỉnh/demo (chỉ giữ lõi bắt buộc: `16` permissions chuẩn, `7` roles chuẩn, `1` tài khoản `admin` theo `INITIAL_ADMIN_PASSWORD`, app user `aiot_app` và schema/index TimeSeries; toàn bộ `rooms`, `room_furniture_layouts`, `devices`, `alerts`, `telemetry_*`, `invalidated_tokens` = `0` và tắt simulator):

- **Cách 1 — Chạy trực tiếp trên GitHub Actions (không cần SSH tay):**
  1. Vào tab **Actions → CI/CD Pipeline → Run workflow**.
  2. Chọn nhánh **`main`**, tick **`reset_prod_db = true`**, giữ **`enable_simulator = false`** và **`skip_deploy = false`**.
  3. Pipeline sẽ tự sao lưu MongoDB + DR bundle trước khi xóa, làm rỗng toàn bộ collection tùy chỉnh, dọn user thiết bị demo/cũ trong Mosquitto, khởi động lại backend để seed lại lõi hệ thống và in bảng kiểm đếm xác nhận ngay trong log.
  4. *(Khuyến nghị)* Đảm bảo biến repository `VPS_ENABLE_SIMULATOR` được đặt là `false` để các lần deploy sau không bơm lại dữ liệu mô phỏng.
- **Cách 2 — Chạy trực tiếp trên VPS qua SSH:**
  ```bash
  cd ~/aiotlibtqb
  ./deploy/reset-prod-db.sh --yes-reset-prod-db
  ```
  *(Kiểm tra lại số lượng bản ghi bất kỳ lúc nào bằng `./deploy/reset-prod-db.sh --verify-only`.)*

---

## 5. Tổng Hợp Các Thông Tin Cần Bổ Sung Ngoài Mã Nguồn / Missing Organizational Knowledge

- `[CẦN BỔ SUNG / TO BE ADDED: Quy trình phân công trực ca (On-call Roster), kênh liên hệ leo thang khẩn cấp ngoài phần mềm (Hotline Bảo vệ / Ban quản lý tòa nhà Tạ Quang Bửu).]`
- `[CẦN BỔ SUNG / TO BE ADDED: Lịch bảo trì & hiệu chuẩn (Calibration SOP) định kỳ cho các module phần cứng Sharp GP2Y1014 / SPS30, SHT31, SCD40 (CO₂), INMP441, BH1750 ngoài thực địa.]`
- `[CẦN BỔ SUNG / TO BE ADDED: Quy trình kiểm tra & thay mới nguồn pin/adapter và quy trình vận hành cập nhật firmware HTTPS OTA định kỳ (kênh devices/{id}/command hiện đã hoạt động cho lệnh SET_LED_STATE; OTA thực hiện ở tầng firmware độc lập).]`
