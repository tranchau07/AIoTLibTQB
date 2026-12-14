# Đặc Tả REST API, STOMP Realtime & Mã Lỗi / API, STOMP & Error Specification

> **Cơ sở kiểm chứng / Verified From:** `10` REST Controllers (`56` handler methods — [`controller/`](../../src/main/java/com/example/AIoTLibTQB/controller)), `19` Request DTOs, `19` Response DTOs, **`60`** mã lỗi trong [`ErrorCode.java`](../../src/main/java/com/example/AIoTLibTQB/enums/ErrorCode.java), [`StompChannelInterceptor.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/StompChannelInterceptor.java), [`StompSessionRegistry.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/StompSessionRegistry.java), [`RealtimePublisherImpl.java`](../../src/main/java/com/example/AIoTLibTQB/service/RealtimePublisherImpl.java).  
> **Lưu ý:** Backend không cài `springdoc-openapi` (`/swagger-ui.html` không tồn tại ở runtime); tài liệu này là nguồn đặc tả chuẩn của hợp đồng API. Mọi HTTP request đều đi qua [`TraceIdFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/TraceIdFilter.java) (`X-Request-Id`), [`RequestBodySizeLimitFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/RequestBodySizeLimitFilter.java) (tối đa `1 MiB`, vượt trả HTTP `413` / mã `4130`) và [`RateLimitFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java).

---

## 1. Cấu Trúc Envelope & Phân Trang Chuẩn / Standard Envelopes & Pagination

### 1.1. `ApiResponse<T>` ([`ApiResponse.java`](../../src/main/java/com/example/AIoTLibTQB/dto/response/ApiResponse.java))
- Thành công mặc định: `code = 1000` kèm `result` (bỏ qua field `null` nhờ `@JsonInclude(NON_NULL)`).
- Lỗi nghiệp vụ / validation / rate limit: `code != 1000` (xem mục 4 — **60 mã lỗi**) kèm `message`.

### 1.2. `PageResponse<T>` ([`PageResponse.java`](../../src/main/java/com/example/AIoTLibTQB/dto/response/PageResponse.java))
- Phân trang **0-based**: `{ content, page, size, totalElements, totalPages, last }`.
- Backend kẹp an toàn `page = Math.max(0, page)` và `size = Math.max(1, Math.min(100, size))`.

---

## 2. Danh Mục 10 REST Controllers (`/api/v1/**` & `/actuator/**`)

### 2.1. Xác thực — [`AuthenticationController`](../../src/main/java/com/example/AIoTLibTQB/controller/AuthenticationController.java) (`/api/v1/auth`)
| Method & Path | Quyền / Auth | Body / Params | Kết quả (`result`) |
| :--- | :---: | :--- | :--- |
| `POST /api/v1/auth/login` | Public *(Rate limit 10/phút)* | `AuthenticationRequest` (`username`, `password` `@NotBlank`) | `AuthenticationResponse` (`token`, `refreshToken`) |
| `POST /api/v1/auth/introspect` | Public *(Rate limit 10/phút)* | `IntrospectRequest` (`token` `@NotBlank`) | `IntrospectResponse` (`valid`) |
| `POST /api/v1/auth/logout` | Public *(Rate limit 10/phút)* | `LogoutRequest` (`token` `@NotBlank`, `refreshToken`) | `Void` *(đưa vào `invalidated_tokens`)* |
| `POST /api/v1/auth/refresh` | Public *(Rate limit 10/phút)* | `RefreshRequest` (`token` `@NotBlank`) | `AuthenticationResponse` *(xoay vòng RTR)* |

### 2.2. Người dùng — [`UserController`](../../src/main/java/com/example/AIoTLibTQB/controller/UserController.java) (`/api/v1/users`)
| Method & Path | Quyền / Auth (`UserService`) | Chi tiết / Notes |
| :--- | :--- | :--- |
| `POST /api/v1/users` | `MANAGE_USERS` *(Rate limit 10/phút)* | `UserCreationRequest`: `username` `>= 6`, `password` `8..72` UTF-8 bytes (`1016`), `phone`, `@Email email` (`1017`), `roles`, `assignedZones` (`3009`). |
| `GET /api/v1/users` | `MANAGE_USERS` | `page`, `size`, `sortBy` *(whitelist: `username`, `createdAt`, `email`)*, `sortDir`. Trả `PageResponse<UserResponse>`. |
| `GET /api/v1/users/myInfo` | Authenticated | Trả thông tin tài khoản hiện tại. |
| `POST /api/v1/users/change-password` | Authenticated *(Rate limit 10/phút)* | `PasswordChangeRequest`: `oldPassword` (`1018`), `newPassword` (`8..72` UTF-8 bytes, `1019`). Thu hồi token cũ qua `credentialsUpdatedAt.truncatedTo(SECONDS)`. |
| `GET /api/v1/users/{userId}` | `MANAGE_USERS` hoặc chính user đó (`@PostAuthorize`) | Trả `UserResponse`. |
| `PUT /api/v1/users/{userId}` | `MANAGE_USERS` hoặc chính user đó | Chỉ caller có `MANAGE_USERS` mới đổi được `roles`, `assignedZones` (`3009`) và reset `password` người khác (non-ADMIN không sửa được `ADMIN` và chặn hạ cấp `ADMIN` cuối cùng — `1020`). |
| `PATCH /api/v1/users/{userId}/status` | `MANAGE_USERS` | `UserStatusRequest` (`active`). Chặn tự khóa chính mình (`1013`) và khóa `ADMIN` cuối cùng (`1020`). |
| `DELETE /api/v1/users/{userId}` | `MANAGE_USERS` | Trả `ApiResponse<String>`. Chặn tự xóa chính mình (`1014`) và xóa `ADMIN` cuối cùng (`1020`). |

### 2.3. Vai trò & Quyền — [`RoleController`](../../src/main/java/com/example/AIoTLibTQB/controller/RoleController.java) & [`PermissionController`](../../src/main/java/com/example/AIoTLibTQB/controller/PermissionController.java)
- **Roles (`/api/v1/roles`)**: `GET /` cho phép **`MANAGE_ROLES` hoặc `MANAGE_USERS`**; các thao tác ghi (`POST /` dùng Validation Group `RoleRequest.Create`, `PUT /{name}` khóa không cho gỡ `MANAGE_ROLES`/`MANAGE_USERS` khỏi `ADMIN` — `2009`, `DELETE /{name}` chặn xóa 7 role hệ thống — `2006`) yêu cầu **`MANAGE_ROLES`**.
- **Permissions (`/api/v1/permissions` — toàn bộ `MANAGE_ROLES`)**: `POST /`, `GET /`, `DELETE /{name}` (chặn xóa nếu đang gắn role `2005`).

### 2.4. Phòng đọc, Phân khu & Nội thất 1:100 — [`RoomController`](../../src/main/java/com/example/AIoTLibTQB/controller/RoomController.java) & [`ZoneController`](../../src/main/java/com/example/AIoTLibTQB/controller/ZoneController.java)
| Method & Path | Quyền / Auth | Chi tiết / Body / Params |
| :--- | :--- | :--- |
| `GET /api/v1/zones` | 1 trong 6 quyền: `READ_SENSOR_DATA`, `VIEW_DEVICE_STATUS`, `MANAGE_DEVICES`, `MANAGE_ZONES`, `MANAGE_USERS`, `VIEW_ALERTS` | Danh sách `ZoneResponse` (`id`, `name`) đọc từ `app.zone.definitions` (`ZONE_A`, `ZONE_B`, `ZONE_C`, `ZONE_HALL`), lọc theo phạm vi zone của user (chặn `DEVICE`). |
| `POST /api/v1/rooms` | `MANAGE_ZONES` | `RoomCreationRequest` (`code`, `name`, `floor`, `zoneId`, `capacity`, `targetComfortScore`, `boundaryPolygon`, `structuralColumns`, `type`, `publicVisible`). |
| `GET /api/v1/rooms` | `VIEW_ZONE_SUMMARY` | `page=0`, `size=10`, `floor` *(optional filter)*. Trả `PageResponse<RoomResponse>`. |
| `GET /api/v1/rooms/{id}` · `GET /code/{code}` | `VIEW_ZONE_SUMMARY` | Trả `RoomResponse` kèm `thresholds` hợp nhất mặc định theo `RoomType` và `structuralColumns`. |
| `PUT /api/v1/rooms/{id}` | `MANAGE_ZONES` | Cập nhật thông tin phòng, `zoneId` (tự đồng bộ xuống thiết bị thuộc phòng), `boundaryPolygon`, `type`. |
| `PUT /api/v1/rooms/{id}/thresholds` | `MANAGE_ALERT_CONFIG` | `RoomThresholdUpdateRequest` (`noiseAvgMax`, `noisePeakMax`, `noisePeakImmediate`, `tempMin/Max`, `humidityMin/Max`, `pm25Max`). |
| `DELETE /api/v1/rooms/{id}` | `ADMIN` | Chặn xóa nếu phòng còn thiết bị (`5006`); xóa kèm layout nội thất nếu có. |
| `GET /api/v1/rooms/{id}/furniture` | `VIEW_ZONE_SUMMARY` | Trả `RoomFurnitureResponse` *(truyền `includeSensitive = hasOperatorAuthority()` gồm `VIEW_DEVICE_STATUS`, `MANAGE_DEVICES`, `EDIT_FURNITURE`, `MANAGE_ZONES`; `VIEWER`/`USER` nhận `includeSensitive = false` — ẩn `IOT_NODE`, `version`, `updatedAt`, `updatedBy` và `auditHistory`)*. |
| `PUT /api/v1/rooms/{id}/furniture` | `EDIT_FURNITURE` hoặc `MANAGE_ZONES` | `RoomFurnitureUpdateRequest` (`expectedVersion`, `items`, `changeNote`). Kiểm tra hình học trong biên phòng, cột kết cấu & SAT chồng lấn (`5008`), xung đột version (`5007`); tự động bảo toàn mọi `IOT_NODE` nếu caller thiếu quyền thiết bị (`ADMIN`, `VIEW_DEVICE_STATUS`, `MANAGE_DEVICES`). |

### 2.5. Thiết bị IoT & Auto-Discovery — [`DeviceController`](../../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java) (`/api/v1/devices`)
| Method & Path | Quyền / Auth *(Controller & Service)* | Chi tiết / Notes |
| :--- | :--- | :--- |
| `GET /api/v1/devices/discovered` | `MANAGE_DEVICES` | Hàng đợi Auto-Discovery (10 phút): `hardwareId`, `firstSeenAt`, `lastSeenAt`, `messageCount`, `lastWifiRssi`. |
| `POST /api/v1/devices` · `/register` | `MANAGE_DEVICES` | Trả `DeviceRegistrationResponse` kèm `rawApiKey` **chỉ 1 lần** (`alreadyExisted` nếu đã có). Kiểm tra `hardwareId` (`3010`) và `zoneId` (`3009`). |
| `PUT /api/v1/devices/{id}` | `MANAGE_DEVICES` | Cập nhật phòng/zone (`3009`)/tọa độ `posX`, `posY` + kiểm tra `ZoneAccessService`. |
| `POST /api/v1/devices/{id}/regenerate-key` | `MANAGE_DEVICES` | Cấp lại `rawApiKey` mới, thu hồi Device JWT cũ qua `credentialsUpdatedAt`. |
| `PATCH /api/v1/devices/{id}/status` | `MANAGE_DEVICES` | Query `?active=true|false` (tự dọn cache & đóng cảnh báo khi tắt). |
| `DELETE /api/v1/devices/{id}` | `ADMIN` | Xóa cứng thiết bị (in `log.warn` nhắc thu hồi user Mosquitto bằng `deploy/mqtt-device-user.sh`). |
| `GET /api/v1/devices` | `VIEW_DEVICE_STATUS` | `page`, `size`, optional `zoneId`, `roomId`, `search`, `status` (`online\|offline\|weak-wifi`). `DeviceResponse` trả kèm `lastWifiRssi`, `connectionState`, `lastSeenAt`, `online` (ngưỡng `2 phút`). Tài khoản thiếu `VIEW_ALL_ZONES` bị lọc theo `assignedZones` (`4031`). |
| `GET /api/v1/devices/{id}` | `VIEW_DEVICE_STATUS` | Chi tiết trạm đo (`DeviceResponse`; chặn `4031` ngoài `assignedZones` nếu thiếu `VIEW_ALL_ZONES`). |
| `GET /api/v1/devices/zone/{zoneId}` | `VIEW_DEVICE_STATUS` | Danh sách thiết bị theo zone (chặn `4031` ngoài `assignedZones` nếu thiếu `VIEW_ALL_ZONES`). |
| `POST /api/v1/devices/authenticate` | Public *(Rate limit 10/phút)* | `DeviceAuthRequest` (`hardwareId`, `apiKey`) → trả Device JWT `8h` (chống enumeration/timing attack). |
| `POST /api/v1/devices/{id}/heartbeat` | `WRITE_SENSOR_DATA` *(Rate limit 30/phút; khớp `deviceId` nếu là `DEVICE` JWT)* | Cập nhật `lastSeenAt` qua HTTP (yêu cầu `device.isActive=true`). |

### 2.6. Cảnh báo & Workflow — [`AlertController`](../../src/main/java/com/example/AIoTLibTQB/controller/AlertController.java) (`/api/v1/alerts`)
| Method & Path | Quyền / Auth | Chi tiết / Notes |
| :--- | :--- | :--- |
| `GET /api/v1/alerts` | `VIEW_ALERTS` *(lọc ABAC theo `assignedZones` trừ khi có `VIEW_ALL_ZONES`)* | `roomId`, `type`, `status`, `page=0`, `size=10`, `sortBy` *(whitelist: `startedAt`, `severity`→`severityRank`, `severityRank`, `status`, `type`, `currentValue`)*, `direction`. |
| `GET /api/v1/alerts/unread-count` | `VIEW_ALERTS` | Số lượng cảnh báo `FIRING` (đã lọc theo `assignedZones` trừ khi có `VIEW_ALL_ZONES`). |
| `GET /api/v1/alerts/unassigned-count` | `VIEW_ALERTS` | Số lượng cảnh báo chưa đóng (`status != RESOLVED`) và chưa có người phụ trách (`assignedTo` rỗng), lọc theo zone. |
| `POST` / `PATCH /api/v1/alerts/{id}/acknowledge` | `ACKNOWLEDGE_ALERT` *(+ check `assertAlertZoneAccess`)* | Chuyển `FIRING → ACKNOWLEDGED`. |
| `POST` / `PATCH /api/v1/alerts/{id}/resolve` | `ACKNOWLEDGE_ALERT` hoặc `MANAGE_ALERT_CONFIG` *(+ check `assertAlertZoneAccess`)* | Optional `?snoozeMinutes` (`0..240`, mặc định `15`); đóng cảnh báo, trả LED `NORMAL` & kích hoạt email `RESOLVED`. |
| `PATCH /api/v1/alerts/{id}/workflow` | `ACKNOWLEDGE_ALERT` hoặc `MANAGE_ALERT_CONFIG` | `AlertWorkflowUpdateRequest` (`workflowStatus`: `NEW/ACKNOWLEDGED/IN_PROGRESS/RESOLVED`, `assignedTo`, `handlingNote`, `resolutionTag`, `snoozeMinutes`). |

### 2.7. Chuỗi thời gian & Tổng hợp — [`TelemetryController`](../../src/main/java/com/example/AIoTLibTQB/controller/TelemetryController.java) (`/api/v1/telemetry`)
- **Dữ liệu tổng hợp / thời gian thực — yêu cầu `READ_SENSOR_DATA` + kiểm tra `ZoneAccessService`**:
  - `GET /api/v1/telemetry/device/{deviceId}/latest` & `GET /api/v1/telemetry/room/{roomId}/latest`
  - `GET /api/v1/telemetry/rooms/latest?roomIds=...` → `Map<String, TelemetryResponse>` (truy vấn hàng loạt nhiều phòng từ RAM cache + fallback MongoDB).
  - `GET /api/v1/telemetry/room/{roomId}/buckets` *(Rate limit `60 req/phút/IP`)*: `interval` (`15m` | `1h` | `1d`, mặc định `1h`); **bắt buộc** truyền `start` và `end` với `start < end` (`7001`), tối đa `1000` buckets (`7002`); tự định tuyến hybrid giữa bảng raw `telemetry_records` và bảng rollup `telemetry_hourly`/`telemetry_daily`.
  - `GET /api/v1/telemetry/overview/summary` → `TelemetrySummaryResponse` (lọc theo `ZoneScope` và ngưỡng `Room.targetComfortScore`).
- **Dữ liệu chi tiết raw — yêu cầu `READ_SENSOR_DETAIL` + `ZoneAccessService`**:
  - `GET /api/v1/telemetry/device/{deviceId}` & `GET /api/v1/telemetry/room/{roomId}` (`start`, `end` ISO-8601 UTC; cửa sổ tối đa `24h` và `2000` bản ghi/truy vấn; trả kèm HTTP headers **`X-Data-Truncated`** (`true`/`false`) và **`X-Data-Limit`** (`2000`)).

### 2.8. Cổng Công Khai Kiosk & Actuator — [`PublicController`](../../src/main/java/com/example/AIoTLibTQB/controller/PublicController.java) (`/api/v1/public`, `/actuator`)
- Public GET *(Rate limit `60 req/phút/IP`, ẩn hoàn toàn phòng `BOOK_STORAGE` hoặc `publicVisible=false`, gắn `stale = true` nếu dữ liệu cũ > 10 phút, fallback DB giới hạn 24h)*:
  - `GET /api/v1/public/rooms?floor=` → `List<PublicRoomStatusResponse>` (kèm `structuralColumns` từ `TqbPresetColumnsRegistry`)
  - `GET /api/v1/public/rooms/{id}/latest` → `PublicRoomStatusResponse`
  - `GET /api/v1/public/rooms/{id}/furniture` → `RoomFurnitureResponse` *(lọc bỏ `IOT_NODE`, đặt `version = null`, `updatedAt = null`, `auditHistory = []` và ẩn `updatedBy`)*
- Actuator *(Caddy ở Prod/Tunnel chặn `/actuator` & `/actuator/*` trả `404` ra Internet)*:
  - `permitAll()` nội bộ: `GET /actuator/health`, `GET /actuator/health/liveness` (`ping`, `livenessState`), `GET /actuator/health/readiness` (`readinessState`, `mongo`, `mqtt`), `GET /actuator/info`.
  - Yêu cầu **`hasAuthority("ADMIN")`**: `GET /actuator/metrics`, `GET /actuator/prometheus` và mọi `/actuator/**` khác.

---

## 3. Giao Tiếp WebSocket STOMP (`/ws-aiot`) / Realtime STOMP Topics

Endpoint hỗ trợ cả SockJS và Raw WebSocket tại **`/ws-aiot`** *(Rate limit handshake `60 req/phút/IP`)*, kiểm tra CORS từ `cors.allowed-origins` ([`WebSocketConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/WebSocketConfig.java)), xác thực frame qua [`StompChannelInterceptor`](../../src/main/java/com/example/AIoTLibTQB/configuration/StompChannelInterceptor.java) *(tái kiểm tra JWT mỗi lần `SUBSCRIBE`, chặn mọi `SEND` tới `/topic/*`)* và được [`StompSessionRegistry`](../../src/main/java/com/example/AIoTLibTQB/configuration/StompSessionRegistry.java) quét mỗi **`30s`** để đóng cưỡng bức (`CloseStatus.POLICY_VIOLATION`) các phiên có JWT hết hạn hoặc bị thu hồi:

| Topic Destination | Điều kiện `CONNECT` / `SUBSCRIBE` | Payload & Tần suất phát |
| :--- | :--- | :--- |
| `/topic/rooms/{roomId}/telemetry` | User JWT hợp lệ có `READ_SENSOR_DATA`, không phải `DEVICE`, và khớp `ZoneAccessService` | `TelemetryResponse` — nhịp conflation **`500ms` (`2Hz`)** |
| `/topic/public/rooms/{roomId}/telemetry` | Cho phép kết nối ẩn danh với header `X-Public-Kiosk: true` (chỉ phòng công khai, không phải `BOOK_STORAGE`) | `PublicRoomStatusResponse` (ẩn dữ liệu phần cứng) — nhịp **`500ms` (`2Hz`)** |
| `/topic/alerts` | Yêu cầu đồng thời `VIEW_ALERTS` + `VIEW_ALL_ZONES` | `AlertResponse` — tức thời theo sự kiện FSM / workflow |
| `/topic/zones/{zoneId}/alerts` | Yêu cầu `VIEW_ALERTS` + `ZoneAccessService` khớp `assignedZones` (`VIEW_ALL_ZONES` được qua mọi zone) | `AlertResponse` — phục vụ tách kênh theo phân khu |

---

## 4. Từ Điển Toàn Bộ 60 Mã Lỗi / Complete 60-Entry Error Dictionary ([`ErrorCode.java`](../../src/main/java/com/example/AIoTLibTQB/enums/ErrorCode.java))

| Code | Enum Name | HTTP | Code | Enum Name | HTTP |
| :---: | :--- | :---: | :---: | :--- | :---: |
| `1001` | `USER_EXISTED` | 400 | `3001` | `DEVICE_NOT_EXISTED` | 404 |
| `1002` | `USERNAME_INVALID` | 400 | `3002` | `DEVICE_INACTIVE` | 403 |
| `1003` | `PASSWORD_INVALID` | 400 | `3003` | `INVALID_API_KEY` | 401 |
| `1004` | `INVALID_MESSAGE_KEY` | 400 | `3004` | `DEVICE_NAME_REQUIRED` | 400 |
| `1005` | `USER_DID_NOT_EXIST` | 404 | `3005` | `HARDWARE_ID_REQUIRED` | 400 |
| `1006` | `UNAUTHENTICATED` | 401 | `3006` | `ZONE_ID_REQUIRED` | 400 |
| `1007` | `UNAUTHORIZED` | 403 | `3007` | `DEVICE_TYPE_REQUIRED` | 400 |
| `1008` | `USER_INACTIVE` | 403 | `3008` | `API_KEY_REQUIRED` | 400 |
| `1009` | `USERNAME_REQUIRED` | 400 | `3009` | `ZONE_ID_INVALID` | 400 |
| `1010` | `PASSWORD_REQUIRED` | 400 | `3010` | `INVALID_HARDWARE_ID` | 400 |
| `1011` | `OLD_PASSWORD_INCORRECT` | 400 | `4029` | `TOO_MANY_REQUESTS` | 429 |
| `1012` | `PASSWORD_SAME_AS_OLD` | 400 | `4031` | `ZONE_ACCESS_DENIED` | 403 |
| `1013` | `CANNOT_DEACTIVATE_SELF` | 400 | `4040` | `RESOURCE_NOT_FOUND` | 404 |
| `1014` | `CANNOT_DELETE_SELF` | 400 | `4050` | `METHOD_NOT_ALLOWED` | 405 |
| `1015` | `TOKEN_REQUIRED` | 400 | `4090` | `RESOURCE_CONFLICT` | 409 |
| `1016` | `PASSWORD_TOO_LONG` | 400 | `4130` | `PAYLOAD_TOO_LARGE` | 413 |
| `1017` | `INVALID_EMAIL` | 400 | `5001` | `ROOM_EXISTED` | 400 |
| `1018` | `OLD_PASSWORD_REQUIRED` | 400 | `5002` | `ROOM_NOT_EXISTED` | 404 |
| `1019` | `NEW_PASSWORD_REQUIRED` | 400 | `5003` | `ROOM_CODE_REQUIRED` | 400 |
| `1020` | `LAST_ACTIVE_ADMIN` | 409 | `5004` | `ROOM_NAME_REQUIRED` | 400 |
| `2001` | `ROLE_EXISTED` | 400 | `5005` | `FLOOR_REQUIRED` | 400 |
| `2002` | `ROLE_NOT_EXISTED` | 404 | `5006` | `ROOM_HAS_DEVICES` | 400 |
| `2003` | `PERMISSION_EXISTED` | 400 | `5007` | `FURNITURE_VERSION_CONFLICT` | 409 |
| `2004` | `PERMISSION_NOT_EXISTED` | 404 | `5008` | `FURNITURE_OUT_OF_BOUNDS` | 400 |
| `2005` | `PERMISSION_IN_USE` | 400 | `6001` | `ALERT_NOT_EXISTED` | 404 |
| `2006` | `CANNOT_DELETE_SYSTEM_ROLE` | 400 | `7001` | `INVALID_TIME_RANGE` | 400 |
| `2007` | `ROLE_NAME_REQUIRED` | 400 | `7002` | `TOO_MANY_BUCKETS` | 400 |
| `2008` | `PERMISSION_NAME_REQUIRED` | 400 | `7003` | `INVALID_INTERVAL` | 400 |
| `2009` | `ADMIN_CORE_PERMISSION_LOCKED` | 400 | `9001` | `INVALID_REQUEST_PAYLOAD` | 400 |
| `9999` | `UNCATEGORIZED_EXCEPTION` | 500 | `9002` | `INVALID_PARAMETER` | 400 |
