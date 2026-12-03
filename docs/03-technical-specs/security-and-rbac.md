# Bảo Mật, Xác Thực JWT & Ma Trận RBAC / Security, Auth & RBAC Specification

> **Cơ sở kiểm chứng / Verified From:** [`SecurityConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/SecurityConfig.java), [`CustomJwtDecoder`](../../src/main/java/com/example/AIoTLibTQB/configuration/CustomJwtDecoder.java), [`RateLimitFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java), [`ApplicationInitConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/ApplicationInitConfig.java), [`AuthenticationService`](../../src/main/java/com/example/AIoTLibTQB/service/AuthenticationService.java), [`AlertServiceImpl`](../../src/main/java/com/example/AIoTLibTQB/service/AlertServiceImpl.java), [`StompChannelInterceptor`](../../src/main/java/com/example/AIoTLibTQB/configuration/StompChannelInterceptor.java), [`mosquitto/config/acl.conf`](../../mosquitto/config/acl.conf).

---

## 1. Kiến Trúc An Ninh 3 Mặt Phẳng / 3-Plane Security Architecture

1. **Mặt phẳng API Biên & HTTP ([`SecurityConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/SecurityConfig.java) & [`RateLimitFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java))**:
   - Stateless JWT Resource Server, CORS khóa chặt theo `${cors.allowed-origins}` (`allowCredentials = true`, header `Authorization`, `Content-Type`).
   - Giới hạn tần suất Bucket4j + Caffeine (`maximumSize = 10,000`, hết hạn sau `10 phút` không hoạt động):
     - **`10 req/phút/IP`**: `POST /api/v1/auth/login`, `/refresh`, `/introspect`, `POST /api/v1/devices/authenticate`, `POST /api/v1/users`.
     - **`60 req/phút/IP`**: Toàn bộ `/api/v1/public/**`.
     - Khi vượt giới hạn trả HTTP `429` (mã `4029 TOO_MANY_REQUESTS`) kèm header `Retry-After`. Header `X-Forwarded-For` chỉ được tin cậy khi `remoteAddr` là loopback hoặc nằm trong `${security.rate-limit.trusted-proxies}` *(chống giả mạo IP)*.
   - **Tuyến đường công khai**: `OPTIONS /**`, `/actuator/health`, `/actuator/info`, 6 `POST` public endpoints trên, `GET /api/v1/public/**`, và `/ws-aiot/**` *(kiểm soát tiếp ở STOMP interceptor)*.

2. **Mặt phẳng Danh tính & Phiên JWT (`HS512` & Refresh Token Rotation)**:
   - Thuật toán ký: `HMAC-SHA512` (yêu cầu `${JWT_SECRET}` tối thiểu **64 ký tự**).
   - **Ba loại token (`tokenType` claim)**:
     - `ACCESS`: thời hạn `${JWT_EXPIRATION_HOURS:1}` giờ (`scope` chứa tên role + tên permission cách nhau dấu cách).
     - `REFRESH`: thời hạn `${JWT_REFRESHABLE_HOURS:24}` giờ (chặn dùng `REFRESH` để gọi API qua `CustomJwtDecoder`).
     - `DEVICE`: thời hạn cố định **`8` giờ** (`scope = "DEVICE WRITE_SENSOR_DATA"`, kèm claims `deviceId`, `zoneId`, `deviceType`).
   - **Thu hồi & Đổi mật khẩu**:
     - `POST /api/v1/auth/refresh` đưa `jti` của refresh token cũ vào `invalidated_tokens` (TTL index `expireAfter="0s"` + dọn định kỳ `02:00` sáng).
     - Khi user đổi mật khẩu (`changePassword`) hoặc `ADMIN` cập nhật mật khẩu user, `credentialsUpdatedAt` được cập nhật — `CustomJwtDecoder` & `AuthenticationService` tự động từ chối mọi Access/Refresh token phát hành trước mốc này.
   - Mật khẩu user và `apiKeyHash` của thiết bị băm bằng `BCryptPasswordEncoder(10)`.

3. **Mặt phẳng IoT & WebSocket STOMP**:
   - **Mosquitto Broker ACL ([`acl.conf`](../../mosquitto/config/acl.conf))**: `allow_anonymous false`. Tài khoản thiết bị đăng nhập với `username = hardwareId` bị khóa bởi `pattern write devices/%u/telemetry`, `pattern write devices/%u/status`, `pattern read devices/%u/command`.
    - **STOMP (`StompChannelInterceptor`)**: `CONNECT` đòi JWT hợp lệ trừ khi client gửi `X-Public-Kiosk: true` *(khi đó chỉ được subscribe `/topic/public/rooms/*`)*. Kênh `/topic/alerts` yêu cầu đồng thời `VIEW_ALERTS` + `VIEW_ALL_ZONES`; kênh `/topic/zones/{zoneId}/alerts` (`^/topic/zones/[^/]+/alerts$`) yêu cầu `VIEW_ALERTS` kèm kiểm tra `ZoneAccessService` theo `assignedZones` (trừ khi có `VIEW_ALL_ZONES`). Kênh `/topic/rooms/*` yêu cầu quyền `READ_SENSOR_DATA` và không phải `DEVICE`; mọi frame **`SEND` tới `/topic/*` từ client đều bị từ chối**.

---

## 2. Ma Trận Phân Quyền `7 Roles × 16 Permissions` / Seeded RBAC Matrix

Được đồng bộ tự động mỗi lần khởi động tại [`ApplicationInitConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/ApplicationInitConfig.java) *(hợp nhất quyền mặc định với quyền gán thêm trong DB và gọi [`RoleService#syncRoleInUsers`](../../src/main/java/com/example/AIoTLibTQB/service/RoleService.java) đồng bộ vào tài khoản hiện có)*:

| Permission | `ADMIN` | `LIBRARIAN` | `ZONE_MANAGER` | `MAINTENANCE` | `VIEWER` | `USER` | `DEVICE` | Ghi chú triển khai |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `READ_SENSOR_DATA` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — | Đọc latest/summary/buckets |
| `READ_SENSOR_DETAIL` | ✅ | ✅ | ✅ | — | — | — | — | Đọc raw telemetry explorer (lọc zone) |
| `WRITE_SENSOR_DATA` | ✅ | — | — | — | — | — | ✅ | Ghi telemetry / heartbeat thiết bị |
| `VIEW_ALERTS` | ✅ | ✅ | ✅ | ✅ | ✅ | — | — | Xem cảnh báo + subscribe STOMP alert |
| `ACKNOWLEDGE_ALERT` | ✅ | ✅ | ✅ | ✅ | — | — | — | Xác nhận & cập nhật workflow |
| `MANAGE_ALERT_CONFIG` | ✅ | ✅ | — | — | — | — | — | Cấu hình ngưỡng phòng & đóng/snooze |
| `MANAGE_DEVICES` | ✅ | ✅ | — | — | — | — | — | Đăng ký / sửa / xoay key thiết bị |
| `VIEW_DEVICE_STATUS` | ✅ | ✅ | ✅ | ✅ | — | — | — | Xem trạng thái thiết bị (lọc zone trừ `VIEW_ALL_ZONES`) |
| `MANAGE_ZONES` | ✅ | ✅ | — | — | — | — | — | Tạo / sửa phòng & đa giác phòng |
| `VIEW_ZONE_SUMMARY` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — | Xem danh sách phòng, sơ đồ 2D, chi tiết phòng |
| `GENERATE_REPORT` | ✅ | ✅ | ✅ | — | — | — | — | *(Chưa triển khai PDF/CSV TCVN 8681 backend; UI chỉ xuất PNG/Print)* |
| `VIEW_ANALYTICS` | ✅ | ✅ | ✅ | ✅ | — | — | — | *(Lịch sử VTT Mould Index: Chưa triển khai)* |
| `MANAGE_USERS` | ✅ | — | — | — | — | — | — | Tạo / sửa / khóa / xóa user (`ADMIN` khóa giữ quyền này) |
| `MANAGE_ROLES` | ✅ | — | — | — | — | — | — | Tạo / sửa / xóa role & permission (`ADMIN` khóa giữ quyền này) |
| `VIEW_ALL_ZONES` | ✅ | ✅ | — | — | — | — | — | Truy cập toàn bộ phân khu không phụ thuộc `assignedZones` |
| `EDIT_FURNITURE` | ✅ | ✅ | — | ✅ | — | — | — | Chỉnh sửa bố trí nội thất 1:100 |

> **Lưu ý kiểm chứng / Code Note:** Việc kiểm tra quyền tại Backend `@PreAuthorize`, `ZoneAccessService`, `StompChannelInterceptor` và Frontend `capabilities.ts` dựa hoàn toàn vào **Permission** (không fallback theo tên Role `ADMIN`/`LIBRARIAN`/`ZONE_MANAGER`/`MAINTENANCE`/`USER` ngoại trừ thao tác phá hủy `DELETE /rooms/{id}` và `DELETE /devices/{id}` vẫn yêu cầu `ADMIN`, và `ADMIN` được khóa bắt buộc giữ `MANAGE_ROLES` + `MANAGE_USERS` — mã lỗi `2009`). Khi khởi động ở profile `prod` / `production`, nếu thiếu `INITIAL_ADMIN_PASSWORD`, `ApplicationInitConfig` sẽ ném `IllegalStateException` và dừng ứng dụng ngay; ở môi trường non-prod, nếu bỏ trống biến này sẽ tự sinh mật khẩu ngẫu nhiên 16 ký tự và in 1 lần ra log console.

---

## 3. Phân Quyền Theo Phân Khu (ABAC `assignedZones`) & Phân Khu Chuẩn / Zone Isolation & Canonical Zones

**[VI]** Danh sách phân khu chuẩn (`ZONE_A`, `ZONE_B`, `ZONE_C`, `ZONE_HALL`) được cấu hình tập trung qua `app.zone.definitions` trong `application.yaml`, phục vụ qua `GET /api/v1/zones` và kiểm tra đầu vào bởi [`ZoneAccessService#assertKnownZone`](../../src/main/java/com/example/AIoTLibTQB/service/ZoneAccessService.java) (trả mã `3009 ZONE_ID_INVALID` nếu không hợp lệ). Cô lập `User.assignedZones` dùng chung [`ZoneAccessService`](../../src/main/java/com/example/AIoTLibTQB/service/ZoneAccessService.java) (mã lỗi `4031 ZONE_ACCESS_DENIED`, HTTP `403`):  
**[EN]** Canonical zones (`ZONE_A`, `ZONE_B`, `ZONE_C`, `ZONE_HALL`) are configured via `app.zone.definitions`, exposed at `GET /api/v1/zones`, and validated via `ZoneAccessService#assertKnownZone` (`3009`). Zone isolation via `User.assignedZones` is unified in [`ZoneAccessService`](../../src/main/java/com/example/AIoTLibTQB/service/ZoneAccessService.java):

| Service | Điều kiện toàn quyền (`VIEW_ALL_ZONES`) | Đối tượng bị cô lập theo `assignedZones` | Hành vi khi không khớp hoặc trống `assignedZones` |
| :--- | :--- | :--- | :--- |
| [`AlertServiceImpl`](../../src/main/java/com/example/AIoTLibTQB/service/AlertServiceImpl.java) | Có quyền **`VIEW_ALL_ZONES`** *(mặc định `ADMIN`, `LIBRARIAN`)* | Mọi tài khoản thiếu `VIEW_ALL_ZONES` (`ZONE_MANAGER`, `MAINTENANCE`, `VIEWER`...) | Đọc `/alerts` & `/unread-count` trả rỗng (`__none__`); gọi `acknowledge` / `resolve` / `workflow` ngoài zone bị chặn `4031`. |
| [`DeviceService`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceService.java) | Có quyền **`VIEW_ALL_ZONES`** *(ở `getAll`, `getById`, `getByZone`)* | Mọi tài khoản đọc thiết bị thiếu `VIEW_ALL_ZONES` (`ZONE_MANAGER`, `MAINTENANCE`...) | Chỉ trả các thiết bị thuộc `assignedZones` hoặc ném `4031 ZONE_ACCESS_DENIED`. |
| [`TelemetryService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetryService.java) | `latest`, `buckets`, `summary`: chỉ kiểm tra `READ_SENSOR_DATA` *(không lọc zone)*<br>Raw history (`/device/{id}`, `/room/{id}`): kiểm tra `READ_SENSOR_DETAIL` + **`VIEW_ALL_ZONES`** | Mọi tài khoản đọc raw history thiếu `VIEW_ALL_ZONES` (`ZONE_MANAGER`...) | Kiểm tra `device.getZoneId()` trong `assignedZones` trên endpoint raw (chặn `4031` nếu ngoài quyền). |
| [`AlertEmailNotificationService`](../../src/main/java/com/example/AIoTLibTQB/service/AlertEmailNotificationService.java) | User active có email + quyền **`VIEW_ALL_ZONES`** | User active thiếu `VIEW_ALL_ZONES` | Chỉ gửi email cảnh báo khi `assignedZones` chứa `alert.zoneId`. |
