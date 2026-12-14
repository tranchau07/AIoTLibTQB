# Bảo Mật, Xác Thực JWT & Ma Trận RBAC / Security, Auth & RBAC Specification

> **Cơ sở kiểm chứng / Verified From:** [`SecurityConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/SecurityConfig.java), [`CustomJwtDecoder`](../../src/main/java/com/example/AIoTLibTQB/configuration/CustomJwtDecoder.java), [`RateLimitFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java), [`ApplicationInitConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/ApplicationInitConfig.java), [`AuthenticationService`](../../src/main/java/com/example/AIoTLibTQB/service/AuthenticationService.java), [`AlertServiceImpl`](../../src/main/java/com/example/AIoTLibTQB/service/AlertServiceImpl.java), [`StompChannelInterceptor`](../../src/main/java/com/example/AIoTLibTQB/configuration/StompChannelInterceptor.java), [`mosquitto/config/acl.conf`](../../mosquitto/config/acl.conf).

---

## 1. Kiến Trúc An Ninh 3 Mặt Phẳng / 3-Plane Security Architecture

1. **Mặt phẳng API Biên & HTTP ([`SecurityConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/SecurityConfig.java), [`TraceIdFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/TraceIdFilter.java), [`RequestBodySizeLimitFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/RequestBodySizeLimitFilter.java) & [`RateLimitFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java))**:
   - Thứ tự Filter Chain: `TraceIdFilter` (`X-Request-Id` -> MDC `traceId`) → `RequestBodySizeLimitFilter` (giới hạn `1 MiB` cả chunked stream, vượt trả HTTP `413` / mã `4130`) → `RateLimitFilter` → Spring Security JWT Resource Server.
   - CORS khóa chặt theo `${cors.allowed-origins}` (`allowCredentials = true`, allowed headers `Authorization`, `Content-Type`, `X-Request-Id`; exposed headers `Retry-After`, `X-Request-Id`, `X-Data-Truncated`, `X-Data-Limit`).
   - Giới hạn tần suất Bucket4j + Caffeine (`maximumSize = 10,000`, hết hạn sau `10 phút` không hoạt động):
      - **`10 req/phút/IP`**: `POST /api/v1/auth/{login,refresh,introspect,logout}`, `POST /api/v1/devices/authenticate`, `POST /api/v1/users`, `POST /api/v1/users/change-password`.
      - **`30 req/phút/IP`**: `POST /api/v1/devices/{id}/heartbeat`.
      - **`60 req/phút/IP`**: `/api/v1/public/**`, `/ws-aiot/**`, và `GET /api/v1/telemetry/room/{id}/buckets`.
      - Khi vượt giới hạn trả HTTP `429` (mã `4029 TOO_MANY_REQUESTS`) kèm header `Retry-After`. Header `X-Forwarded-For` được duyệt từ phải sang trái và chỉ tin cậy khi `remoteAddr` khớp loopback hoặc CIDR trong `${security.rate-limit.trusted-proxies}` (`172.28.0.10/32` trên Prod/Tunnel; `application-prod.yaml` đặt `server.forward-headers-strategy: none`).
    - **Tuyến đường công khai**: `OPTIONS /**`, `/actuator/health`, `/actuator/health/liveness`, `/actuator/health/readiness`, `/actuator/info` *(chặn bởi Caddy ở Prod/Tunnel; các `/actuator/**` khác gồm `metrics`/`prometheus` yêu cầu `hasAuthority("ADMIN")`)*, 5 `POST` auth/device endpoints (`/login`, `/introspect`, `/logout`, `/refresh`, `/devices/authenticate`), `GET /api/v1/public/**`, và `/ws-aiot/**`.

2. **Mặt phẳng Danh tính & Phiên JWT (`HS512` & Refresh Token Rotation)**:
   - Thuật toán ký: `HMAC-SHA512` (yêu cầu `${JWT_SECRET}` tối thiểu **64 UTF-8 bytes** và từ chối chuỗi chứa `CHANGE_ME`).
   - **Ba loại token (`tokenType` claim)**:
     - `ACCESS`: thời hạn `${JWT_EXPIRATION_HOURS:1}` giờ (`scope` chứa tên role + tên permission cách nhau dấu cách).
     - `REFRESH`: thời hạn `${JWT_REFRESHABLE_HOURS:24}` giờ (chặn dùng `REFRESH` để gọi API qua `CustomJwtDecoder`).
     - `DEVICE`: thời hạn cố định **`8` giờ** (`scope = "DEVICE WRITE_SENSOR_DATA"`, kèm claims `deviceId`, `zoneId`, `deviceType`).
   - **Thu hồi tức thời & Đổi mật khẩu**:
     - `POST /api/v1/auth/refresh` dùng `invalidatedTokenRepository.insert(...)` nguyên tử (chống TOCTOU/replay qua `DuplicateKeyException`) và TTL index `expireAfter="0s"` + dọn định kỳ `02:00` sáng.
     - Mọi thao tác đổi mật khẩu, cập nhật/xóa role hoặc khóa tài khoản đều cập nhật `credentialsUpdatedAt.truncatedTo(ChronoUnit.SECONDS)` và gọi `evictUser`/`evictAllUsers` trên Caffeine cache `5s` của `CustomJwtDecoder` — so sánh `.truncatedTo(SECONDS)` với `iat` để thu hồi tức thời token cũ mà không từ chối nhầm token vừa cấp trong cùng 1 giây.
   - Mật khẩu user (tối đa `72` UTF-8 bytes, mã `1016`) và `apiKeyHash` của thiết bị băm bằng `BCryptPasswordEncoder(10)` kèm đối chiếu dummy hash chống timing enumeration.

3. **Mặt phẳng IoT & WebSocket STOMP**:
   - **Mosquitto Broker TLS & ACL ([`mosquitto.prod.conf`](../../mosquitto/config/mosquitto.prod.conf), [`acl.conf`](../../mosquitto/config/acl.conf))**: `allow_anonymous false`; Production chạy **MQTTS TLS 1.2/1.3 `:8883`** và khóa `:1883` về `127.0.0.1` nội bộ container. Tài khoản thiết bị đăng nhập với `username = hardwareId` bị khóa bởi `pattern write devices/%u/telemetry`, `pattern write devices/%u/status`, `pattern read devices/%u/command`.
    - **STOMP (`StompChannelInterceptor` + [`StompSessionRegistry`](../../src/main/java/com/example/AIoTLibTQB/configuration/StompSessionRegistry.java))**: `CONNECT` đòi JWT hợp lệ trừ khi client gửi `X-Public-Kiosk: true` *(chỉ được subscribe `/topic/public/rooms/*` với phòng công khai, không phải `BOOK_STORAGE` hoặc `publicVisible=false`)*. Kênh `/topic/alerts` yêu cầu đồng thời `VIEW_ALERTS` + `VIEW_ALL_ZONES`; kênh `/topic/zones/{zoneId}/alerts` yêu cầu `VIEW_ALERTS` + `ZoneAccessService`; kênh `/topic/rooms/{roomId}/telemetry` yêu cầu `READ_SENSOR_DATA`, không phải `DEVICE` và kiểm tra `ZoneAccessService#canAccessRoom`; tái kiểm tra JWT trên mỗi `SUBSCRIBE`, quét đóng cưỡng bức phiên hết hạn/thu hồi mỗi **`30s`** (`POLICY_VIOLATION`), từ chối mặc định ngoài whitelist và chặn mọi frame `SEND` tới `/topic/*`.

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

> **Lưu ý kiểm chứng / Code Note:** Việc kiểm tra quyền tại Backend `@PreAuthorize`, `ZoneAccessService`, `StompChannelInterceptor` và Frontend `capabilities.ts` dựa hoàn toàn vào **Permission** (không fallback theo tên Role ngoại trừ thao tác phá hủy `DELETE /rooms/{id}` và `DELETE /devices/{id}` vẫn yêu cầu `ADMIN`, và `ADMIN` được khóa giữ `MANAGE_ROLES` + `MANAGE_USERS` — mã lỗi `2009`). Trên profile `prod` (`app.seed.sync-existing-roles=false`), không ghi đè role/permission đã tồn tại trong DB khi khởi động lại. Mọi profile ngoài `dev`/`local`/`test` (bao gồm cả profile rỗng — fail-closed) sẽ dừng ứng dụng với `IllegalStateException` nếu thiếu `INITIAL_ADMIN_PASSWORD`.

---

## 3. Phân Quyền Theo Phân Khu (ABAC `assignedZones`) & Phân Khu Chuẩn / Zone Isolation & Canonical Zones

**[VI]** Danh sách phân khu chuẩn (`ZONE_A`, `ZONE_B`, `ZONE_C`, `ZONE_HALL`) được cấu hình tập trung qua `app.zone.definitions` trong `application.yaml`, phục vụ qua `GET /api/v1/zones` và kiểm tra đầu vào bởi [`ZoneAccessService#assertKnownZone`](../../src/main/java/com/example/AIoTLibTQB/service/ZoneAccessService.java) (trả mã `3009 ZONE_ID_INVALID` nếu không hợp lệ). Cô lập `User.assignedZones` dùng chung [`ZoneAccessService`](../../src/main/java/com/example/AIoTLibTQB/service/ZoneAccessService.java) (mã lỗi `4031 ZONE_ACCESS_DENIED`, HTTP `403`):  
**[EN]** Canonical zones (`ZONE_A`, `ZONE_B`, `ZONE_C`, `ZONE_HALL`) are configured via `app.zone.definitions`, exposed at `GET /api/v1/zones`, and validated via `ZoneAccessService#assertKnownZone` (`3009`). Zone isolation via `User.assignedZones` is unified in [`ZoneAccessService`](../../src/main/java/com/example/AIoTLibTQB/service/ZoneAccessService.java):

| Service | Điều kiện toàn quyền (`VIEW_ALL_ZONES`) | Đối tượng bị cô lập theo `assignedZones` | Hành vi khi không khớp hoặc trống `assignedZones` |
| :--- | :--- | :--- | :--- |
| [`AlertServiceImpl`](../../src/main/java/com/example/AIoTLibTQB/service/AlertServiceImpl.java) | Có quyền **`VIEW_ALL_ZONES`** *(mặc định `ADMIN`, `LIBRARIAN`)* | Mọi tài khoản thiếu `VIEW_ALL_ZONES` (`ZONE_MANAGER`, `MAINTENANCE`, `VIEWER`...) | Đọc `/alerts`, `/unread-count` & `/unassigned-count` trả rỗng (`__none__`); gọi `acknowledge` / `resolve` / `workflow` ngoài zone bị chặn `4031`. |
| [`DeviceService`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceService.java) | Có quyền **`VIEW_ALL_ZONES`** *(ở `getAll`, `getById`, `getByZone`)* | Mọi tài khoản đọc thiết bị thiếu `VIEW_ALL_ZONES` (`ZONE_MANAGER`, `MAINTENANCE`...) | Chỉ trả các thiết bị thuộc `assignedZones` hoặc ném `4031 ZONE_ACCESS_DENIED`. |
| [`TelemetryService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetryService.java) & [`TelemetryController`](../../src/main/java/com/example/AIoTLibTQB/controller/TelemetryController.java) | Có **`READ_SENSOR_DATA`** + **`VIEW_ALL_ZONES`** (và `READ_SENSOR_DETAIL` cho raw history `<= 24h`) | Mọi endpoint `latest`, `buckets`, `overview/summary`, và raw history thiếu `VIEW_ALL_ZONES` | Kiểm tra `ZoneAccessService#assertDevice` / `assertRoom` và lọc `/overview/summary` theo `ZoneScope` (chặn `4031`). |
| [`AlertEmailNotificationService`](../../src/main/java/com/example/AIoTLibTQB/service/AlertEmailNotificationService.java) | User active có email + quyền **`VIEW_ALL_ZONES`** | User active thiếu `VIEW_ALL_ZONES` | Chỉ gửi email cảnh báo khi `assignedZones` chứa `alert.zoneId`. |
