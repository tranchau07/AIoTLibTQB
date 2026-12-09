# 00 — Context & Architectural Inventory (`AIoTLibTQB`)

- **Ngày kiểm toán**: `2026-12-09`
- **Phạm vi**: Quét chỉ đọc toàn bộ repository `c:\Users\chautm\AioT` (không chỉnh sửa mã nguồn).
- **Quy ước bằng chứng**:
  - `[XÁC NHẬN]`: Quan sát trực tiếp trong mã nguồn, tệp cấu hình hoặc tài liệu thật của repo kèm tọa độ `file:line` / `file:class:method`.
  - `[CHƯA RÕ]`: Không đủ dữ liệu trong repo hoặc phụ thuộc môi trường bên ngoài (đưa vào mục Câu hỏi mở, không suy đoán).
  - `KHÔNG TÌM THẤY TRONG REPO`: Hạng mục/tệp/tính năng không tồn tại trong repository hiện tại.
- **Nguyên tắc bảo mật**: Mọi giá trị bí mật (JWT secret, mật khẩu DB/MQTT/SMTP/Admin, API key, kể cả giá trị mẫu/test) được che hoàn toàn bằng `***`; chỉ liệt kê tên khóa và mức độ nhạy cảm.
- **Nguyên tắc đối chiếu**: Mã nguồn & tệp cấu hình là chuẩn tối cao cho **Hiện trạng (Current State)**; thư mục `docs/` là chuẩn cho **Ý định thiết kế (Design Intent)**.

---

## 1. Cấu trúc Thư mục & Vai trò Từng Module

### 1.1. Tổng quan Thư mục Gốc `[XÁC NHẬN]`

```text
.
├── src/                        # Backend Java 21 / Spring Boot 3.5.8 (134 file .java main, 35 file test)
├── frontend/                   # Frontend Next.js 15 / React 19 / TypeScript (App Router, standalone)
├── mosquitto/                  # Cấu hình MQTT Broker Eclipse Mosquitto 2.0 (mosquitto.conf, acl.conf)
├── deploy/                     # Reverse proxy Caddyfile, MongoDB init script, 8 script vận hành VPS
├── .github/workflows/          # Pipeline CI/CD GitHub Actions (ci-cd.yml)
├── tools/                      # Công cụ phụ trợ: iot-simulator, acceptance-recorder, cloudflared, furniture-layout
├── demo/scripts/               # Script QA tích hợp RBAC & STOMP zone isolation
├── docs/                       # Tài liệu kiến trúc, đặc tả kỹ thuật, hướng dẫn dev & vận hành (19 file)
├── .agents/rules/              # Quy tắc làm việc của agent (deep-codebase-analysis, no-code-comments)
├── .mvn/wrapper/               # Maven Wrapper 3.3.4 (Apache Maven 3.9.11)
├── Dockerfile                  # Multi-stage Docker build cho Backend
├── docker-compose.yml          # Stack chạy Dev/Local (4 service mặc định + profile dev/debug, simulator)
├── docker-compose.prod.yml     # Override cho Production (GHCR images, Caddy TLS, cô lập mạng DB)
├── .env.example                # Mẫu biến môi trường Dev/LAN
├── .env.production.example     # Mẫu biến môi trường Production VPS
├── pom.xml                     # Maven project descriptor & dependencies Backend
├── AIoTLibTQB_Postman_Collection.json # Bộ test Postman v2.1.0 (9 folders / 62 requests)
├── Mat bang Thu vien TQB.pdf   # Bản vẽ mặt bằng Thư viện Tạ Quang Bửu (AutoCAD 2018, 28 trang)
└── README.md                   # Tài liệu giới thiệu & bản đồ tài liệu
```

### 1.2. Firmware (Tầng Thiết bị Biên / Phần cứng Nhúng)

- **Mã nguồn Firmware thực tế**: **`KHÔNG TÌM THẤY TRONG REPO`** `[XÁC NHẬN]`.
  - Kết quả quét toàn bộ repo (loại trừ `.git`, `node_modules`, `target`, `.next`): `0` tệp `.ino`, `.c`, `.cpp`, `.h`, `.hpp`, `.bin`, `.elf`, `.hex`, `.uf2`, `.kicad_*`, `.sch`, `.brd`, `.mpy`; `0` tệp `platformio.ini`, `sdkconfig`, `CMakeLists.txt`, `Makefile`, `partitions.csv`; không tồn tại các thư mục `firmware/`, `hardware/`, `edge/`, `esp32/`, `arduino/`, `stm32/`.
- **Những gì thực tế tồn tại thay thế trong repo `[XÁC NHẬN]`**:
  1. **Đặc tả thiết kế phần cứng & giao thức (Docs only)**: `docs/03-technical-specs/iot-hardware-protocol.md:1-133` mô tả phần cứng mục tiêu (`ESP32-S3` + cụm cảm biến `INMP441`, `Sensirion SPS30`, `Sensirion SHT30/31`, `ROHM BH1750/VEML7700`, `Sensirion SCD40`) và chỉ chứa 5 dòng snippet C++ tham khảo cho `Arduino PubSubClient` (`:119-125`).
  2. **Bộ giả lập thiết bị bằng phần mềm Node.js**: `tools/iot-simulator/` (`package.json:1-29`, `src/*.js`, `config/rooms.json`, `config/profiles.json`) mô phỏng `23` cảm biến `ESP32*` thuộc `4` zones / `14` phòng theo đúng giao thức MQTT & REST provisioning của backend.

### 1.3. Broker (MQTT — `mosquitto/`) `[XÁC NHẬN]`

| Tệp | Vai trò thực tế | Trích dẫn |
|---|---|---|
| `mosquitto/config/mosquitto.conf` | Cấu hình Eclipse Mosquitto 2.0: TCP `:1883`, persistence `/mosquitto/data/`, giới hạn chống DoS (`max_packet_size 65536`, `max_connections 200`, `max_inflight_messages 20`, `max_queued_messages 1000`, `max_keepalive 300`), bắt buộc xác thực (`allow_anonymous false`, `password_file`, `acl_file`). | `mosquitto/config/mosquitto.conf:1-20` |
| `mosquitto/config/acl.conf` | Luật phân quyền topic cho backend (`aiot_backend`), admin (`admin`), và từng thiết bị theo `pattern ... devices/%u/...`. | `mosquitto/config/acl.conf:1-18` |
| `mosquitto/config/password.txt.example` | Mẫu danh sách tài khoản MQTT *(lỗi thời: tham chiếu `mosquitto/docker-entrypoint.sh` không tồn tại và chỉ liệt kê 13 ID cũ)*. | `mosquitto/config/password.txt.example:1-22` |
| `mosquitto/docker-entrypoint.sh` | **`KHÔNG TÌM THẤY TRONG REPO`** — logic khởi tạo `acl.conf` & `password.txt` thực tế nằm inline trong `docker-compose.yml:73-95`. | `docker-compose.yml:73-95` |

### 1.4. Backend (`src/main/`, `src/test/`) `[XÁC NHẬN]`

`src/main/java/com/example/AIoTLibTQB/` gồm **134 file `.java`** chia theo kiến trúc phân lớp Spring Boot:

| Package / Thư mục | Số file | Vai trò & Thành phần chính |
|---|---:|---|
| Root (`AIoTLibTQBApplication`) | 1 | Entry point bật `@SpringBootApplication`, `@EnableScheduling`, `@EnableAsync`, `@EnableMongoAuditing` (`AIoTLibTQBApplication.java:9-17`). |
| `configuration/` | 11 | `SecurityConfig`, `CustomJwtDecoder`, `JwtAuthenticationEntryPoint`, `RateLimitFilter`, `ApplicationInitConfig`, `MqttConfig`, `MqttProperties`, `WebSocketConfig`, `StompChannelInterceptor`, `ZoneProperties`, `AlertConfiguration`. |
| `controller/` | 10 | 10 REST controllers dưới `/api/v1/*`: `AuthenticationController`, `UserController`, `RoleController`, `PermissionController`, `ZoneController`, `RoomController`, `DeviceController`, `TelemetryController`, `AlertController`, `PublicController`. |
| `document/` | 19 | 9 MongoDB `@Document` collections + 10 embedded sub-documents (`AcousticMetrics`, `AirQualityMetrics`, `EnvironmentMetrics`, `ComfortScoreRecord`, `RoomThresholdConfig`, `TelemetryMetadata`, `Point2D`, `FurnitureItemDoc`, `FurnitureAuditEntry`, `AffectedNodeSnapshot`). |
| `dto/mqtt/` | 3 | `TelemetryPayload`, `StatusPayload`, `DeviceCommandPayload`. |
| `dto/request/` & `dto/response/` | 38 | 19 Request DTOs (kèm Jakarta Validation) & 19 Response DTOs (bọc bởi `ApiResponse<T>` / `PageResponse<T>`). |
| `enums/` | 8 | `AlertSeverity`, `AlertStatus`, `AlertType`, `AlertWorkflowStatus`, `ErrorCode` (53 mã lỗi), `Permission` (16 quyền), `Role` (7 vai trò), `RoomType` (3 loại phòng). |
| `exception/` & `mapper/` | 5 | `AppException`, `GlobalExceptionHandler` (`@RestControllerAdvice`); 3 MapStruct mappers (`UserMapper`, `RoleMapper`, `PermissionMapper`). |
| `repository/` | 9 | 9 `MongoRepository<T, String>` interfaces tương ứng 9 collections. |
| `service/` | 30 | Luồng IoT/Telemetry (`MqttMessageDispatcherService`, `TelemetrySanitizerService`, `ComfortScoreService`, `LatestTelemetryCacheImpl`, `TelemetryConflationService`, `TelemetryService`, `RealtimePublisherImpl`, `DeviceWatchdogService`, `DeviceCommandPublisherImpl`, `DiscoveredDeviceService`, `DeviceMetadataCacheImpl`), Cảnh báo (`AlertRuleEngine`, `AlertServiceImpl`, `AlertEmailNotificationService`), Quản trị & Không gian (`AuthenticationService`, `IntrospectService`, `UserService`, `RoleService`, `PermissionService`, `ZoneAccessService`, `RoomService`, `DeviceService`, `FurnitureGeometryValidator`, `TqbPresetColumnsRegistry`). |
| `src/main/resources/` | 3 | `application.yaml`, `application-prod.yaml`, `application.yaml.example`. |
| `src/test/` | 36 | **35 test classes** (`322` `@Test`/`@ParameterizedTest` — toàn bộ là unit test JUnit 5/Mockito; `@SpringBootTest`/`@WebMvcTest`/`@DataMongoTest`: **`KHÔNG TÌM THẤY TRONG REPO`**) + `src/test/resources/application.yaml`. |

### 1.5. Database (MongoDB 8.0) `[XÁC NHẬN]`

Cơ sở dữ liệu MongoDB (`aiot_identity_db` mặc định, khai báo qua `MONGO_URI` tại `src/main/resources/application.yaml:7`) gồm **9 collections** (`@Document`):

| Collection | Entity (`file:line`) | Vai trò | Indexes / TTL / TimeSeries |
|---|---|---|---|
| `telemetry_records` | `TelemetryRecord` (`document/TelemetryRecord.java:15-52`) | Lưu chuỗi thời gian đo môi trường & LCS | `@TimeSeries(timeField="timestamp", metaField="metadata", granularity=SECONDS, expireAfter="7776000s")` (**90 ngày**); compound indexes `telemetry_device_time_idx` (`metadata.deviceId:1, timestamp:-1`) & `telemetry_room_time_idx` (`metadata.roomId:1, timestamp:-1`) (`:16-26`). |
| `alerts` | `Alert` (`document/Alert.java:20-101`) | Lịch sử & trạng thái cảnh báo, workflow 4 bước, snooze, email flags | `@Version` optimistic locking (`:37`); single `@Indexed`: `deviceId`, `roomId`, `zoneId`, `severityRank`; TTL `@Indexed(name="idx_alert_resolved_ttl", expireAfter="31536000s")` trên `resolvedAt` (**365 ngày**, `:89-90`); 4 compound indexes (`:21-26`). |
| `devices` | `Device` (`document/Device.java:15-70`) | Hồ sơ thiết bị IoT, `apiKeyHash` (BCrypt), tọa độ `(posX, posY)`, trạng thái kết nối | `@Indexed(unique=true)` trên `hardwareId` (`:31`); `@Indexed` trên `zoneId`, `roomId`; compound `idx_active_lastseen` (`isActive:1, lastSeenAt:1`, `:16-18`). |
| `rooms` | `Room` (`document/Room.java:15-58`) | Thông tin phòng, `RoomType`, `zoneId`, `publicVisible`, đa giác `boundaryPolygon`, `structuralColumns`, `thresholds` | `@Indexed(unique=true)` trên `code` (`:26`); `@Indexed` trên `zoneId` (`:44`). |
| `room_furniture_layouts` | `RoomFurnitureLayout` (`document/RoomFurnitureLayout.java:15-42`) | Bố trí nội thất phòng & lịch sử chỉnh sửa (tối đa 50 bản ghi, `RoomService.java:490-492`) | `@Version` optimistic locking (`:29`); `@Indexed(unique=true)` trên `roomId` (`:26`). |
| `users` | `User` (`document/User.java:15-49`) | Tài khoản, BCrypt password, `isActive`, `credentialsUpdatedAt`, `roles` (nhúng), `assignedZones` | `@Indexed(unique=true)` trên `username` (`:26`). |
| `roles` | `Role` (`document/Role.java:11-26`) | 7 vai trò hệ thống + vai trò tùy chỉnh, nhúng `Set<Permission>` | Chỉ `_id` (`name`). |
| `permissions` | `Permission` (`document/Permission.java:8-20`) | 16 quyền chuẩn + quyền tùy chỉnh | Chỉ `_id` (`name`). |
| `invalidated_tokens` | `InvalidatedToken` (`document/InvalidatedToken.java:11-24`) | Blacklist JWT `jti` khi logout / refresh rotation | TTL `@Indexed(expireAfter="0s")` trên `expiryTime` (`:22-23`) + cron dọn 02:00 (`AuthenticationService.java:281-285`). |

- **Khởi tạo & phân quyền DB**: `deploy/mongo-init/01-create-app-user.js:1-20` (volume mới) và `deploy/ensure-mongo-app-user.sh:1-47` (volume đã tồn tại) tạo user ứng dụng `MONGO_APP_USERNAME` với quyền tối thiểu `readWrite` trên `MONGO_DATABASE`.
- **Database khác (PostgreSQL, MySQL, Redis, InfluxDB, TimescaleDB)**: **`KHÔNG TÌM THẤY TRONG REPO`**.

### 1.6. Frontend (`frontend/`) `[XÁC NHẬN]`

Ứng dụng Next.js App Router (`output: 'standalone'`), bảo vệ route phía client qua `AppShell.tsx` (`middleware.ts` và `frontend/.env*`: **`KHÔNG TÌM THẤY TRONG REPO`**):

| Thư mục | Vai trò chính |
|---|---|
| `frontend/public/floorplans/` | 5 bản vẽ nền CAD SVG (`tqb-floor-1.svg` .. `tqb-floor-5.svg`). |
| `frontend/src/app/` | 3 public routes (`/`, `/login`, `/kiosk`) và nhóm `(protected)/` gồm 14 trang (`/dashboard`, `/floorplan`, `/rooms/[id]`, `/alerts`, `/telemetry-explorer`, `/admin/rooms`, `/admin/rooms/[id]/polygon`, `/admin/devices`, `/admin/devices/[id]`, `/admin/devices/discovery`, `/admin/users`, `/admin/roles`, `/profile`, `/settings`) + `layout.tsx`, `providers.tsx`, `error.tsx`, `not-found.tsx`. |
| `frontend/src/components/` | `layout/AppShell.tsx` (auth hydration, sidebar RBAC, STOMP global alert listener, chuông cảnh báo) và `ui/` (10 primitives Tailwind tự xây). |
| `frontend/src/config/` | `env.ts`, `thresholds.ts`, `floorplan-hmi.config.ts`, `furniture-catalog.ts`, `tqb-floorplan-presets.ts`. |
| `frontend/src/features/` | 8 domain slices (`alerts`, `auth`, `devices`, `floorplan`, `iam`, `rooms`, `telemetry`, `zones`), mỗi slice chứa `api.ts`, `queries.ts` và UI components chuyên biệt. |
| `frontend/src/lib/` | `floorplan/` (15 module hình học, IDW, Gaussian diffusion heatmap, OBB collision, playback/time analysis), `http/` (fetch wrapper + single-flight refresh), `rbac/` (JWT scope parser -> 23 flags), `realtime/` (`AiotStompManager` + hooks), `format/`, và `__tests__/` (`24` file test tổng toàn frontend / `210` test cases Vitest). |
| `frontend/src/i18n/`, `messages/`, `styles/`, `types/` | Đa ngôn ngữ VI/EN (Zustand + `BroadcastChannel`), CSS design tokens (`tokens.css`), DTO types (`api.ts`). |

### 1.7. Infra / Deploy / CI-CD (`deploy/`, `.github/workflows/`, Compose) `[XÁC NHẬN]`

| Thành phần | Tệp | Vai trò |
|---|---|---|
| Dockerfiles | `Dockerfile`, `frontend/Dockerfile`, `tools/iot-simulator/Dockerfile` | Build image non-root cho Backend (JRE 21), Frontend (Node 20 standalone), Simulator (Node 20). |
| Docker Compose | `docker-compose.yml`, `docker-compose.prod.yml` | Định nghĩa 6 service cơ sở (`mongodb`, `mongo-express` `[dev,debug]`, `mosquitto`, `backend`, `frontend`, `simulator` `[simulator]`) + `caddy` ở prod; 2 bridge network (`aiot_db_net` `internal: true` ở prod, `aiot_app_net` IPAM `172.28.0.0/24` với IP tĩnh `172.28.0.10` cho Caddy). |
| Reverse Proxy | `deploy/Caddyfile` | TLS Let's Encrypt cho `{$DOMAIN}`, HTTP/3, nén `zstd gzip`, giới hạn body `10MB`, security headers, chặn `/actuator/*` (404), route `/api/*` & `/ws-aiot*` -> `backend:8080`, còn lại -> `frontend:3000`. |
| Deploy & Ops Scripts | `deploy/setup-oracle-ubuntu.sh`, `generate-env.sh`, `up.sh`, `ensure-mongo-app-user.sh`, `mongo-init/01-create-app-user.js`, `mqtt-device-user.sh`, `backup-mongo.sh`, `restore-mongo.sh`, `install-backup-cron.sh` | Cài đặt VPS Ubuntu/ARM64 (Docker, 2G swap, iptables 80/443), sinh `.env` secret ngẫu nhiên (`chmod 600`), nâng cấp & khởi chạy `--no-build`, quản lý tài khoản MongoDB/Mosquitto nóng (`kill -HUP 1`), sao lưu hằng ngày 02:00 & khôi phục MongoDB. |
| CI/CD | `.github/workflows/ci-cd.yml` | 5 jobs: `backend-test`, `frontend-check`, `simulator-test` (chạy trên PR & `main`); `build-and-push` (3 image lên GHCR với QEMU/Buildx theo `DOCKER_PLATFORMS`) và `deploy-vps` (SSH đồng bộ compose/deploy/mosquitto config, cập nhật `IMAGE_TAG=sha-<7>`, chờ 5 container healthy). |

### 1.8. Tools, Demo, Postman & Docs `[XÁC NHẬN]`

- `tools/iot-simulator/`: Bộ giả lập 23 node IoT (`10` kịch bản: `normal`, `noise-spike`, `pm25-high`, `heat`, `humid`, `device-dropout`, `flap`, `lwt`, `bad-payload`, `burst`, `demo`), có safety guard chặn remote host nếu không bật `FORCE_REMOTE=true`, cờ `--provision` và `--create-only` (`src/provision.js`, `src/safety.js`, `test/simulator.test.js` — 9 tests).
- `tools/acceptance-recorder/`: Script Python + Playwright + ffmpeg tự chạy Next.js với `StatefulMockApi` in-memory quay 10 clip nghiệm thu `1440×900`.
- `tools/cloudflared/`: Reverse proxy cục bộ Node.js `127.0.0.1:4000` (`gateway.js`, chỉ route `/api/` và `/ws-` về `:8080`, còn lại `:3000`) + script Windows mở Cloudflare Quick Tunnel (`start-public-web.ps1/.bat`).
- `tools/furniture-layout/`: 2 script Python + Playwright sinh & kiểm định hình học bố trí nội thất phòng đọc `TQB_101` và `TQB_301`.
- `demo/scripts/`: `verify_rbac_matrix.py` (Python stdlib) & `verify_stomp_zones.mjs` (Node ESM) kiểm thử tích hợp RBAC & cô lập zone có rào bảo vệ localhost.
- `AIoTLibTQB_Postman_Collection.json`: Collection v2.1.0 gồm `9` folders / `62` requests / `15` biến.
- `docs/`: `19` tệp chia thành 5 mục (`01-overview`..`05-operations`); thư mục `docs/audit/` trước thời điểm tạo tệp này **`KHÔNG TÌM THẤY TRONG REPO`**.

---

## 2. Tech Stack Thực Tế (Ngôn ngữ, Framework & Phiên bản Thư viện Chính)

### 2.1. Backend (`pom.xml`, `Dockerfile`, `.mvn/wrapper/maven-wrapper.properties`) `[XÁC NHẬN]`

| Nhóm | Công nghệ / Thư viện | Phiên bản chính xác | Trích dẫn |
|---|---|---|---|
| Ngôn ngữ & Runtime | Java (Eclipse Temurin Alpine JDK/JRE, Virtual Threads cho MQTT inbound) | `21` (`eclipse-temurin:21-jdk-alpine` / `21-jre-alpine`) | `pom.xml:22`, `Dockerfile:2,13`, `MqttConfig.java:51` |
| Build Tool | Apache Maven / Maven Wrapper | Maven `3.9.11`, Wrapper `3.3.4`, `maven-compiler-plugin:3.11.0` | `.mvn/wrapper/maven-wrapper.properties:1-3`, `pom.xml:26,140` |
| Framework cốt lõi | Spring Boot (`spring-boot-starter-parent`) | `3.5.8` | `pom.xml:8-13` |
| Web / Validation / Actuator | `spring-boot-starter-web`, `spring-boot-starter-validation`, `spring-boot-starter-actuator` | Spring Boot `3.5.8` managed | `pom.xml:31-39,62-65` |
| Security & Auth | `spring-boot-starter-oauth2-resource-server`, `spring-security-crypto` (BCrypt strength 10), `com.nimbusds:nimbus-jose-jwt` (HS512) | Managed / `10.0.2` | `pom.xml:41-50,57-60`, `SecurityConfig.java:88` |
| Database Driver | `spring-boot-starter-data-mongodb` | Spring Boot `3.5.8` managed | `pom.xml:52-55` |
| MQTT Client | `spring-boot-starter-integration`, `spring-integration-mqtt`, `org.eclipse.paho:org.eclipse.paho.client.mqttv3` | Managed / `1.2.5` | `pom.xml:91-105` |
| Realtime WebSocket | `spring-boot-starter-websocket` (Spring STOMP + SockJS) | Spring Boot `3.5.8` managed | `pom.xml:107-110` |
| Rate Limit & Cache | `com.bucket4j:bucket4j-core`, `com.github.ben-manes.caffeine:caffeine` | `8.10.1` / Managed | `pom.xml:80-89` |
| Email | `spring-boot-starter-mail` | Spring Boot `3.5.8` managed | `pom.xml:112-115` |
| Boilerplate / Mapping | `lombok` (`provided`), `mapstruct` + `mapstruct-processor`, `lombok-mapstruct-binding` | `1.18.38`, `1.5.5.Final`, `0.2.0` | `pom.xml:23-25,67-78,147-168` |
| Testing | `spring-boot-starter-test` (JUnit 5 + Mockito) | Spring Boot `3.5.8` managed | `pom.xml:117-121` |
| OpenAPI / Swagger | `springdoc-openapi` | **`KHÔNG TÌM THẤY TRONG REPO`** | `pom.xml:29-122` |

### 2.2. Database, Broker & Reverse Proxy (`docker-compose*.yml`) `[XÁC NHẬN]`

| Thành phần | Image & Tag chính xác | Trích dẫn |
|---|---|---|
| Database | `mongo:8.0` | `docker-compose.yml:4` |
| DB Admin UI (profile `dev`/`debug`) | `mongo-express:1.0.2` | `docker-compose.yml:32` |
| MQTT Broker | `eclipse-mosquitto:2.0` | `docker-compose.yml:70` |
| Reverse Proxy (chỉ Prod) | `caddy:2-alpine` | `docker-compose.prod.yml:55` |

### 2.3. Frontend (`frontend/package.json`, `frontend/Dockerfile`) `[XÁC NHẬN]`

| Nhóm | Công nghệ / Thư viện | Phiên bản chính xác | Trích dẫn |
|---|---|---|---|
| Runtime & Container | Node.js Alpine | `node:20-alpine` (`output: 'standalone'`) | `frontend/Dockerfile:2,9,23`, `frontend/next.config.ts:6` |
| Framework & UI | `next`, `react`, `react-dom` | `^15.5.28`, `^19.0.0`, `^19.0.0` | `frontend/package.json:18-20` |
| Ngôn ngữ | `typescript` (`strict: true`, `allowJs: false`) | `^5.6.3` (`@types/node ^22.9.0`) | `frontend/package.json:27,36`, `frontend/tsconfig.json:7-14` |
| Styling & Icons | `tailwindcss`, `postcss`, `autoprefixer`, `clsx`, `tailwind-merge`, `lucide-react` | `^3.4.14`, `^8.4.47`, `^10.4.20`, `^2.1.1`, `^2.5.4`, `^0.454.0` | `frontend/package.json:16-17,21,31,34-35` |
| State & Data Fetching | `@tanstack/react-query`, `zustand` | `^5.59.0`, `^5.0.1` | `frontend/package.json:14,23` |
| Realtime Client | `@stomp/stompjs` (native WebSocket, không dùng SockJS) | `^7.0.0` | `frontend/package.json:15`, `stomp-client.ts:149-150` |
| Validation | `zod` *(Dead Dependency — `0` lượt import trong `frontend/src/`)* | `^3.23.8` | `frontend/package.json:22` |
| Testing & A11y | `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `axe-core` | `^2.1.4`, `^25.0.1`, `^16.0.1`, `^6.6.3`, `^4.14.1` | `frontend/package.json:26,29-30,32-33,37` |
| Không sử dụng | `sockjs-client`, `eslint`, thư viện chart (`recharts`/`chart.js`/`d3`), UI kit (`@radix-ui`/MUI) | **`KHÔNG TÌM THẤY TRONG REPO`** (vẽ chart bằng inline SVG & HTML5 Canvas 2D) | `frontend/package.json:13-38` |

### 2.4. Simulator & Công cụ Phụ trợ `[XÁC NHẬN]`

- **`tools/iot-simulator`**: Node.js `20-alpine` (ESM), `mqtt ^5.10.3` (lock `5.16.1`), `dotenv ^16.4.7` (lock `16.6.1`), test bằng `node --test` (`tools/iot-simulator/package.json:1-29`, `Dockerfile:1`).
- **`tools/cloudflared`**: Node.js stdlib (`http`, `net`), PowerShell 5.1/7, Batch, `cloudflared` CLI (`tools/cloudflared/gateway.js`, `start-public-web.ps1`).
- **`tools/acceptance-recorder` & `tools/furniture-layout`**: Python 3, Playwright (`sync_playwright`), `ffmpeg` tùy chọn.
- **`demo/scripts`**: Python 3 stdlib (`urllib`) và Node.js ESM (mượn `@stomp/stompjs` & `ws` từ `frontend/node_modules`).

---

## 3. Danh sách Chỉ số Môi trường Đang Đo & Cơ chế Xử lý

### 3.1. Ma trận Đầy đủ Chỉ số Cảm biến & Thiết bị `[XÁC NHẬN]`

Bộ lọc làm sạch `TelemetrySanitizerService.java:31-58,94-325` áp dụng kiểm tra biên vật lý, bù mẫu cũ trong cửa sổ `30s` (forward-fill, tắt với gói cũ hơn `60s`), và phát hiện lỗi cảm biến (`SENSOR_MALFUNCTION`).

| Nhóm | Trường MQTT JSON (`TelemetryPayload` / `StatusPayload`) | Trường Java / MongoDB (`TelemetryRecord` / `Device`) | Kiểu & Đơn vị | Biên vật lý (Sanitizer) | Tính năng Backend sử dụng | Hiển thị & Xử lý trên Frontend |
|---|---|---|---|---|---|---|
| Âm học (đơn trị) | `data.acoustics.noise` (aliases: `sound`, `db`, `dBA`) | Quy đổi vào `acoustics.noiseAvg` & `noisePeak` qua cửa sổ trượt `30s` (`NoiseSlidingWindow`, max 1000 mẫu) | `Double`, `dBA` | `[30.0, 130.0]` (`TelemetrySanitizerService.java:31-33,127-161`) | Cấp đầu vào cho `noiseAvg` & `noisePeak`; vượt biên gây `SENSOR_MALFUNCTION` | Qua `noiseAvg` & `noisePeak` |
| Âm học | `data.acoustics.noise_avg` (`noiseAvg`) | `acoustics.noiseAvg` | `Double`, `dBA` | `[30.0, 110.0]`, forward-fill `30s` (`:31-32,164`) | ComfortScore (`acousticScore`), Alert (`NOISE_AVG` -> `NOISE_EXCEEDED`), Buckets (`noiseAvg/Min/Max`), Cache (`avg`), Summary | Dashboard, Room Detail, MinMaxAvgChart, Floorplan (layer `noiseAvg`), Kiosk, Explorer + CSV |
| Âm học | `data.acoustics.noise_peak` (`noisePeak`) | `acoustics.noisePeak` | `Double`, `dBA` | `[30.0, 130.0]`, **KHÔNG forward-fill** (`:31,33,165,208-229`) | ComfortScore (peak penalty), Alert (`NOISE_PEAK` -> `NOISE_EXCEEDED`), Cache (`max`); không nằm trong Buckets/Summary | Telemetry Explorer + CSV, form ngưỡng Admin Rooms (`noisePeakMax/Immediate`); không có heatmap layer riêng |
| Bụi mịn | `data.air_quality.pm2_5` (`pm25`) | `airQuality.pm2_5` | `Double`, `µg/m³` | `[0.0, 1000.0]`, forward-fill `30s` (`:34-35,239`) | ComfortScore (`airScore`), Alert (`PM2_5` -> `AIR_UNHEALTHY`), Buckets (`pm25Avg/Min/Max`), Cache (`avg`), Summary | Dashboard, Room Detail, MinMaxAvgChart, Floorplan (layer `pm2_5`), Kiosk, Explorer + CSV |
| Bụi mịn | `data.air_quality.pm1_0` (`pm1`) | `airQuality.pm1_0` | `Double`, `µg/m³` | `[0.0, 1000.0]`, forward-fill `30s` (`:238`) | Lưu DB & Cache (`avg`); **không** dùng trong ComfortScore, Alert, Buckets, Summary | Chỉ hiển thị ở mục phụ thu gọn `rooms/[id]/page.tsx:515-520` |
| Bụi mịn | `data.air_quality.pm4_0` (`pm4`) | `airQuality.pm4_0` | `Double`, `µg/m³` | `[0.0, 1000.0]`, forward-fill `30s` (`:240`) | Lưu DB & Cache (`avg`); **không** dùng trong ComfortScore, Alert, Buckets, Summary | Có trong `types/api.ts:338` nhưng **KHÔNG hiển thị trên bất kỳ màn hình UI nào** |
| Bụi mịn | `data.air_quality.pm10` | `airQuality.pm10` | `Double`, `µg/m³` | `[0.0, 1000.0]`, forward-fill `30s` (`:241`) | Lưu DB & Cache (`avg`); **không** dùng trong ComfortScore, Alert, Buckets, Summary | Chỉ hiển thị ở mục phụ thu gọn `rooms/[id]/page.tsx:521-526` |
| Môi trường | `data.environment.temperature` | `environment.temperature` | `Double`, `°C` | `[0.0, 60.0]`, forward-fill `30s` (`:36-37,262`) | ComfortScore (`thermalScore`), Alert (`TEMPERATURE`, `TEMPERATURE_LOW` -> `AIR_UNHEALTHY`), Buckets (`tempAvg/Min/Max`), Cache (`avg`), Summary | Dashboard, Room Detail, MinMaxAvgChart, Floorplan (layer `temperature`), Kiosk, Explorer + CSV |
| Môi trường | `data.environment.humidity` | `environment.humidity` | `Double`, `%RH` | `[0.0, 100.0]`, forward-fill `30s` (`:38-39,263`) | ComfortScore (`thermalScore`), Alert (`HUMIDITY_HIGH`/`LOW` cho `BOOK_STORAGE` hoặc phòng có ngưỡng độ ẩm tường minh), Buckets (`humidityAvg/Min/Max`), Cache (`avg`), Summary | Dashboard, Room Detail, MinMaxAvgChart, Floorplan (layer `humidity`), Kiosk, Explorer + CSV |
| Môi trường | `data.environment.lux` | `environment.lux` | `Double`, `Lux` | `[0.0, 65535.0]`, forward-fill `30s` (`:40-41,264`) | ComfortScore (`lightScore`), Buckets (`luxAvg/Min/Max`), Cache (`avg`); **không** có luật Alert/ngưỡng DB | Room Detail, MinMaxAvgChart, Floorplan (layer `lux`), Kiosk, Explorer + CSV (ngưỡng màu hardcode phía FE) |
| Môi trường | `data.environment.co2` (aliases: `CO2`, `co2_ppm`) | `environment.co2` | `Double`, `ppm` | `[300.0, 5000.0]`, forward-fill `30s`, **`trackOutOfBounds=false`** (vượt biên bỏ qua, không báo `SENSOR_MALFUNCTION`, `:42-43,265,304-311`) | Lưu DB, Buckets (`co2Avg/Min/Max`), Cache (`avg`); **không** dùng trong ComfortScore, AlertRuleEngine, RoomThresholdConfig, Summary | Room Detail, MinMaxAvgChart, Floorplan (layer `co2`), Kiosk, Explorer + CSV (ngưỡng màu `<800 / 800-1199 / >=1200` hardcode phía FE) |
| Thiết bị | `wifi_rssi` (`wifiRssi`) | `TelemetryRecord.wifiRssi`, `Device.lastWifiRssi`, `DiscoveredDeviceResponse.lastWifiRssi` | `Integer`, `dBm` | Không lọc biên ở sanitizer; throttle cập nhật `Device` mỗi `30s` (`MqttMessageDispatcherService.java:230-232,288`) | Lưu DB, trạng thái thiết bị, danh sách discovery; **không** tổng hợp trong `BucketDataPoint` | Floorplan (layer `wifiRssi`, không có ở Kiosk), Explorer + CSV, Discovery. *(Lệch contract: `timeAnalysis.ts:55,82-84` đọc `wifiRssiAvg` từ buckets nhưng backend không trả về -> luôn `null`)* |
| Trạng thái | `status`, `reason`, `firmware_version`, `uptime_seconds`, `timestamp` | `Device.{connectionState, firmwareVersion, lastSeenAt, lastOfflineAt}` *(riêng `uptime_seconds` parse nhưng **không** lưu DB)* | `String`, `Long` (giây) | Timestamp telemetry kẹp về `now` nếu `< 2020-01-01` hoặc `> now+60s`; `> 60s` coi là stale (`MqttMessageDispatcherService.java:329-354`) | Watchdog (`DeviceWatchdogService`, quét `15s`, ngưỡng offline `2 phút`) & `DEVICE_OFFLINE` | Trạng thái online/offline thiết bị, cảnh báo `DEVICE_OFFLINE` |

### 3.2. Chỉ số Suy diễn & Tổng hợp Không gian `[XÁC NHẬN]`

- **Library Comfort Score (`ComfortScoreRecord`, `ComfortScoreService.java:59-422`)**:
  - Các trường: `overall`, `grade`, `acousticScore`, `airScore`, `thermalScore`, `lightScore` (làm tròn 1 chữ số thập phân `HALF_UP`).
  - Trọng số nền `(acoustic, air, thermal, light)` (tự chuẩn hóa lại nếu thiếu cảm biến):
    - `STUDY_ROOM`: `(0.35, 0.30, 0.20, 0.15)`
    - `BOOK_STORAGE`: `(0.05, 0.30, 0.50, 0.15)`
    - `CIRCULATION_HALL`: `(0.20, 0.30, 0.25, 0.25)`
  - Công thức phạt nút thắt Liebig (`:115-118`): `bottleneckRatio = clamp(minScore / weightedSum, 0, 1)`; `overall = clamp(weightedSum * (0.30 + 0.70 * bottleneckRatio), 0, 100)`.
  - 5 hạng (`:390-405`): `Platinum` (`>= 90`), `Gold` (`>= 75`), `Silver` (`>= 60`), `Bronze` (`>= 45`), `Poor` (`< 45`).
- **Tổng hợp đa node theo phòng (`LatestTelemetryCacheImpl.java:37,180-267`)**: Khi phòng có `>= 2` thiết bị đang hoạt động trong cửa sổ `5 phút` (`ACTIVE_NODE_WINDOW`), lấy trung bình cộng cho `noiseAvg`, `temperature`, `humidity`, `lux`, `co2`, `pm1_0`, `pm2_5`, `pm4_0`, `pm10`, lấy `max` cho `noisePeak`, rồi tính lại `ComfortScore`.
- **Nội suy không gian phía Frontend**: IDW bình phương khoảng cách (`frontend/src/lib/floorplan/idw.ts:8-47`) và Gaussian Diffusion Heatmap (`weatherPalette.ts:714-965`, `8` layers ở Floorplan / `7` layers ở Kiosk bỏ `wifiRssi`, đánh dấu vùng mù `fieldPresence < 0.25` và dữ liệu cũ `> 5 phút` tại `floorplan-hmi.config.ts:23`).

### 3.3. Ngưỡng Cảnh báo Mặc định (`RoomThresholdConfig.java:12-72`) & Luật FSM (`AlertRuleEngine.java`) `[XÁC NHẬN]`

| `RoomType` | `noiseAvgMax` (dBA) | `noisePeakMax` (dBA) | `noisePeakImmediate` (dBA) | `tempMin` (°C) | `tempMax` (°C) | `humidityMin` (%RH) | `humidityMax` (%RH) | `pm25Max` (µg/m³) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `STUDY_ROOM` | `65.0` | `75.0` | `85.0` | `18.0` | `32.0` | `35.0`* | `70.0`* | `50.0` |
| `BOOK_STORAGE` | `70.0` | `80.0` | `85.0` | `18.0` | `24.0` | `45.0` | `60.0` | `35.0` |
| `CIRCULATION_HALL` | `70.0` | `80.0` | `85.0` | `20.0` | `32.0` | `35.0`* | `70.0`* | `50.0` |

*\*Cảnh báo độ ẩm (`HUMIDITY_HIGH`/`HUMIDITY_LOW`) chỉ đánh giá khi `roomType == BOOK_STORAGE` hoặc phòng có lưu tường minh `humidityMin`/`humidityMax` (`AlertRuleEngine.java:178-181,599-628`).*

- **Động cơ cảnh báo (`AlertRuleEngine.java:65-88,478-704,1317-1615`)**:
  - `NOISE_AVG` (`MEDIUM`, deadband `2.0 dBA`, pending `60s` kèm LED bậc 1 `WARN_PULSE` cho `STUDY_ROOM`/`CIRCULATION_HALL`, ngược lại `30s`); `NOISE_PEAK` (`>= noisePeakImmediate` bắn `CRITICAL` + LED `CRITICAL_BLINK` ngay lập tức; `> noisePeakMax` cần `3` xung trong `60s` -> `HIGH`).
  - `TEMPERATURE` (`> tempMax`) & `TEMPERATURE_LOW` (`< tempMin`) -> `AIR_UNHEALTHY`/`MEDIUM`, pending `30s`, deadband `0.8 °C`.
  - `HUMIDITY_HIGH` (`HIGH`) & `HUMIDITY_LOW` (`MEDIUM`) -> `AIR_UNHEALTHY`, pending `30s`, deadband `2.0 %RH`.
  - `PM2_5` (`HIGH`) -> `AIR_UNHEALTHY`, pending `30s`, deadband `5.0 µg/m³`.
  - `SENSOR_MALFUNCTION` (`MEDIUM`, pending `30s`); `DEVICE_OFFLINE` (`HIGH`, bắn tức thì qua LWT hoặc Watchdog `2 phút`, chống nhấp nháy `30s`).
  - Phục hồi hysteresis `60s`; gom sự cố cấp phòng (`room:{roomId}:NOISE` / `room:{roomId}:{metricType}`); snooze mặc định khi đóng `15 phút` (`0..240`, bị `CRITICAL` ghi đè); auto-close sau phục hồi `15 phút` đối với cảnh báo đã nhận xử lý (`@Scheduled` mỗi `60s`).

### 3.4. Chỉ số / Cảm biến KHÔNG Tồn Tại trong Mã nguồn `[XÁC NHẬN]`

- **Chỉ số không có trong repo**: `VTT Mould Index` (chỉ xuất hiện trong chuỗi mô tả quyền `VIEW_ANALYTICS` tại `ApplicationInitConfig.java:111`, không có công thức/trường dữ liệu), `Heat Index`, `TVOC` / `VOC`, áp suất khí quyển (`pressure`), mức pin / điện áp (`battery` / `voltage`), cảm biến hiện diện / đếm người (`occupancy` / `PIR`) -> **`KHÔNG TÌM THẤY TRONG REPO`**.
- **Phần cứng cảm biến không có trong repo**: `DHT22`, `DHT11`, `PMS5003`, `MAX9814` -> **`KHÔNG TÌM THẤY TRONG REPO`**.

---

## 4. Danh sách Giao thức, Topic & API Đang Dùng

### 4.1. Giao thức MQTT (Paho MQTT v3.1.1 / Eclipse Mosquitto 2.0) `[XÁC NHẬN]`

- **Kết nối**: Plaintext TCP `:1883` (`mqtt.broker-url`, mặc định `tcp://localhost:1883`, `MqttConfig.java:30-90`, `mosquitto.conf:1`).
  - **MQTTS TLS (`:8883`)** và **MQTT over WebSocket**: **`KHÔNG TÌM THẤY TRONG REPO`**.
- **Cấu hình phiên**: `cleanSession=true`, `automaticReconnect=true`, `keepAliveInterval=30s`, `connectionTimeout=10s`, `QoS=1`, `retained=false`; Backend dùng 2 client ID (`${MQTT_CLIENT_ID}` inbound trên Virtual Threads và `${MQTT_CLIENT_ID}_publisher` outbound).
- **Xác thực & ACL (`mosquitto/config/acl.conf:4-18`)**: `allow_anonymous false`, `password_file /mosquitto/data/password.txt`.
  - Backend (`${MQTT_USERNAME}`): `read devices/+/telemetry`, `read devices/+/status`, `write devices/+/command`, `read $SYS/#`.
  - Admin (`${MQTT_ADMIN_USERNAME}`): `readwrite #`, `read $SYS/#`.
  - Thiết bị (`%u = hardwareId`): `write devices/%u/telemetry`, `write devices/%u/status`, `read devices/%u/command`.
- **Topics & Hợp đồng dữ liệu**:

| Chiều (theo Backend) | Topic Pattern | QoS / Retain | Payload JSON & Xử lý (`file:line`) |
|---|---|---|---|
| **Subscribe (Inbound)** | `devices/+/telemetry` | `1` / `false` | `TelemetryPayload`: `{ hardware_id, timestamp, wifi_rssi, data: { acoustics, air_quality, environment } }` (`TelemetryPayload.java:15-102`). Chống giả mạo: `hardware_id` trong payload (nếu có) phải khớp với `{hardwareId}` trên topic (`MqttMessageDispatcherService.java:103-112`); giới hạn `30` luồng ghi DB đồng thời qua `Semaphore(30)`. Thiết bị chưa đăng ký được đẩy vào hàng đợi discovery 10 phút (`DiscoveredDeviceService`). |
| **Subscribe (Inbound)** | `devices/+/status` | `1` / `false` | `StatusPayload`: `{ hardware_id, status ("online"\|"offline"), reason, firmware_version, uptime_seconds, timestamp }` (`StatusPayload.java:13-34`, có `@JsonIgnoreProperties(ignoreUnknown = true)`). Cập nhật trạng thái kết nối, xóa cờ offline watchdog hoặc kích hoạt `DEVICE_OFFLINE`. |
| **Publish (Outbound)** | `devices/{hardwareId}/command` | `1` / `false` | `DeviceCommandPayload`: `{ command: "SET_LED_STATE", hardware_id, led_state, reason, measured_value, threshold_value, timestamp }` (`DeviceCommandPayload.java:14-33`, `DeviceCommandPublisherImpl.java:73-98`), với `led_state` ∈ `{ NORMAL, WARN_PULSE, CRITICAL_BLINK, STAFF_DISPATCHED }`. |

### 4.2. Giao thức WebSocket / STOMP `[XÁC NHẬN]`

- **Endpoint**: `/ws-aiot` — Backend đăng ký cả SockJS lẫn raw WebSocket (`WebSocketConfig.java:33-38`); Frontend (`@stomp/stompjs ^7.0.0`) chỉ kết nối bằng **native WebSocket** (`stomp-client.ts:149-150`), không dùng SockJS.
- **Broker**: Simple in-memory broker với prefix `/topic` và application prefix `/app` (`WebSocketConfig.java:42-46`; `@MessageMapping` phía backend: **`KHÔNG TÌM THẤY TRONG REPO`**).
- **Xác thực & Chặn ghi (`StompChannelInterceptor.java:35-250`)**:
  - `CONNECT`: Đọc JWT từ native header `Authorization` / `authorization` / `token`; nếu không có token chỉ cho phép ẩn danh khi có header `X-Public-Kiosk: true`.
  - `SEND`: Chặn toàn bộ client gửi vào `/topic/*` (`:77-82`).
  - `SUBSCRIBE`: Từ chối mọi destination không nằm trong 4 topic chuẩn (`:223-224`).

| STOMP Topic | Publisher (`file:line`) | Tần suất / Payload | Điều kiện Subscribe (`StompChannelInterceptor.java`) | Nơi tiêu thụ Frontend |
|---|---|---|---|---|
| `/topic/rooms/{roomId}/telemetry` | `RealtimePublisherImpl.java:59` qua `TelemetryConflationService` | Gộp mỗi `500ms` (`app.telemetry.conflation-ms`), `TelemetryResponse` | JWT có `READ_SENSOR_DATA`, không phải `DEVICE`, thỏa `zoneAccessService.canAccessRoom` (`:195-211`) | `DashboardRoomsTable`, `rooms/[id]`, `floorplan`, `kiosk` (khi đã đăng nhập) |
| `/topic/public/rooms/{roomId}/telemetry` | `RealtimePublisherImpl.java:60-70` | Gộp mỗi `500ms`, `PublicRoomStatusResponse` (chỉ phát khi không phải `BOOK_STORAGE` và `publicVisible != false`) | Ẩn danh (`X-Public-Kiosk: true`) hoặc đã xác thực, phòng công khai (`:143-154,213-221`) | `kiosk/page.tsx` (khi chưa đăng nhập) |
| `/topic/alerts` | `RealtimePublisherImpl.java:87` | Event-driven, `AlertResponse` | JWT có `VIEW_ALERTS` + `VIEW_ALL_ZONES` (`:163-173`) | `AppShell.tsx`, `floorplan/page.tsx` (user toàn khu) |
| `/topic/zones/{zoneId}/alerts` | `RealtimePublisherImpl.java:90-94` | Event-driven khi có `zoneId`, `AlertResponse` | JWT có `VIEW_ALERTS` + `assignedZones` chứa `zoneId` (`:175-193`) | `AppShell.tsx`, `floorplan/page.tsx` (user giới hạn zone) |

### 4.3. HTTP REST APIs & Bảo mật (`SecurityConfig`, `RateLimitFilter`, 10 Controllers + Actuator) `[XÁC NHẬN]`

- **Cơ chế xác thực**: OAuth2 Resource Server JWT HS512 (khóa tối thiểu `64` bytes UTF-8, `CustomJwtDecoder.java`), kiểm tra blacklist `invalidated_tokens`, chặn `REFRESH` token truy cập API tài nguyên, kiểm tra thu hồi `User`/`Device` (`isActive`, `credentialsUpdatedAt`) qua Caffeine cache `5s`. Frontend lưu `accessToken` trong RAM (Zustand) và `refreshToken` trong `sessionStorage` / `localStorage` (kiosk), không dùng HttpOnly cookie (`frontend/src/features/auth/store.ts:11-61`).
- **Rate Limit (`RateLimitFilter.java:36-97`)**:
  - `10 req/phút/IP/path`: `POST` `/api/v1/auth/{login,refresh,introspect,logout}`, `/api/v1/devices/authenticate`, `/api/v1/users`.
  - `60 req/phút/IP` (dùng chung): `/api/v1/public`, `/api/v1/public/*`, `/ws-aiot`, `/ws-aiot/*`.
  - Vượt ngưỡng trả HTTP `429`, header `Retry-After`, `ApiResponse.code = 4029`.
- **Danh mục đầy đủ 54 Handler REST + 3 Actuator Endpoints**:

| Nhóm | Method & Path | Quyền / Bảo mật thực tế trong Code (`file:line`) | Tiêu thụ từ Frontend |
|---|---|---|---|
| **Auth** (`AuthenticationController.java:30-58`) | `POST /api/v1/auth/login` | Public (`SecurityConfig:29`), RL 10/m | `login/page.tsx` |
| | `POST /api/v1/auth/refresh` | Public (`SecurityConfig:32`), RL 10/m | `lib/http/client.ts:71` *(và lỗi gọi `authApi.refresh` tại `AppShell.tsx:130`)* |
| | `POST /api/v1/auth/introspect` | Public (`SecurityConfig:30`), RL 10/m | Chưa gọi từ FE |
| | `POST /api/v1/auth/logout` | Public (`SecurityConfig:31`), RL 10/m | `profile/page.tsx` |
| **Public Kiosk** (`PublicController.java:65-132`) | `GET /api/v1/public/rooms` (`?floor`) | Public (`SecurityConfig:60`), RL 60/m; ẩn `BOOK_STORAGE` & `publicVisible=false` | `kiosk/page.tsx` |
| | `GET /api/v1/public/rooms/{id}/latest` | Public, RL 60/m | Chưa gọi từ FE |
| | `GET /api/v1/public/rooms/{id}/furniture` | Public, RL 60/m; ẩn `IOT_NODE` & `auditHistory` | `kiosk/page.tsx` |
| **Users** (`UserController.java:28-103`) | `POST /api/v1/users` | JWT + `MANAGE_USERS` (`UserService:92`), RL 10/m | `admin/users` *(chú ý `authApi.register` còn định nghĩa với `skipAuth: true` nhưng không dùng)* |
| | `GET /api/v1/users` (`?page,size,sortBy,sortDir`) | JWT + `MANAGE_USERS` (`UserService:128`) | `admin/users` |
| | `GET /api/v1/users/myInfo` | JWT (mọi user đăng nhập) | `AppShell`, `profile` |
| | `POST /api/v1/users/change-password` | JWT (chính chủ) | `profile` |
| | `GET /api/v1/users/{userId}` | JWT + `MANAGE_USERS` hoặc chính chủ (`@PostAuthorize`, `UserService:142`) | Định nghĩa ở `iam/api.ts`, chưa gọi |
| | `PUT /api/v1/users/{userId}` | JWT + chính chủ hoặc `MANAGE_USERS` (`UserService:154-159`) | `admin/users`, `profile` |
| | `PATCH /api/v1/users/{userId}/status` | JWT + `MANAGE_USERS` (`UserService:205`) | `admin/users` |
| | `DELETE /api/v1/users/{userId}` | JWT + `MANAGE_USERS` (`UserService:220`) | `admin/users` |
| **Roles & Permissions** (`RoleController.java:20-50`, `PermissionController.java:20-43`) | `POST/GET /api/v1/roles`, `PUT/DELETE /api/v1/roles/{name}` | JWT + `MANAGE_ROLES` | `admin/roles`, `admin/users` (`GET`) |
| | `POST/GET /api/v1/permissions`, `DELETE /api/v1/permissions/{name}` | JWT + `MANAGE_ROLES` | `admin/roles` |
| **Zones** (`ZoneController.java:23-28`) | `GET /api/v1/zones` | JWT (mọi user đăng nhập) | `admin/{users,devices,discovery,rooms}` |
| **Rooms** (`RoomController.java:39-122`) | `POST /api/v1/rooms` | JWT + `MANAGE_ZONES` + zone ABAC | `admin/rooms` |
| | `GET /api/v1/rooms` (`?page,size,floor`) | JWT + `VIEW_ZONE_SUMMARY` + zone filter | Nhiều trang (`dashboard`, `floorplan`, `admin/*`...) |
| | `GET /api/v1/rooms/{id}` | JWT + `VIEW_ZONE_SUMMARY` + room zone ABAC | `rooms/[id]`, `admin/rooms/[id]/polygon` |
| | `GET /api/v1/rooms/code/{code}` | JWT + `VIEW_ZONE_SUMMARY` + room zone ABAC | Định nghĩa ở `rooms/api.ts`, chưa gọi |
| | `GET /api/v1/rooms/{id}/furniture` | JWT + `VIEW_ZONE_SUMMARY` + room zone ABAC | `floorplan` |
| | `PUT /api/v1/rooms/{id}/furniture` | JWT + `EDIT_FURNITURE` hoặc `MANAGE_ZONES` + room zone ABAC | `floorplan` |
| | `PUT /api/v1/rooms/{id}` | JWT + `MANAGE_ZONES` + room/zone ABAC | `admin/rooms`, `polygon` |
| | `PUT /api/v1/rooms/{id}/thresholds` | JWT + `MANAGE_ALERT_CONFIG` + room zone ABAC | `admin/rooms` |
| | `DELETE /api/v1/rooms/{id}` | JWT + `ADMIN` + room zone ABAC | `admin/rooms` |
| **Devices** (`DeviceController.java:39-143`) | `GET /api/v1/devices/discovered` | JWT + `MANAGE_DEVICES` | `admin/devices/discovery` |
| | `POST /api/v1/devices` & `/api/v1/devices/register` | JWT + `MANAGE_DEVICES` | `admin/devices`, `discovery` (`/register`) |
| | `PUT /api/v1/devices/{id}` | JWT + `MANAGE_DEVICES` | `admin/devices`, `devices/[id]`, `polygon` |
| | `POST /api/v1/devices/{id}/heartbeat` | JWT + `WRITE_SENSOR_DATA` (nếu token `DEVICE` phải khớp `deviceId`) | Dành cho thiết bị (FE không gọi) |
| | `POST /api/v1/devices/authenticate` | Public (`SecurityConfig:33`), RL 10/m (trả `DEVICE` JWT 8h) | Dành cho thiết bị (FE không gọi) |
| | `GET /api/v1/devices` (`?page,size,zoneId,roomId`) | JWT + `VIEW_DEVICE_STATUS` + zone filter | `admin/devices`, `floorplan`, `alerts`, `AppShell`... |
| | `GET /api/v1/devices/{id}` | JWT + `VIEW_DEVICE_STATUS` + device zone ABAC | `admin/devices/[id]` |
| | `GET /api/v1/devices/zone/{zoneId}` | JWT + `VIEW_DEVICE_STATUS` + zone ABAC | Định nghĩa ở `devices/api.ts`, chưa gọi |
| | `POST /api/v1/devices/{id}/regenerate-key` | JWT + `MANAGE_DEVICES` | `admin/devices`, `devices/[id]` |
| | `PATCH /api/v1/devices/{id}/status` (`?active`) | JWT + `MANAGE_DEVICES` | `admin/devices`, `devices/[id]` |
| | `DELETE /api/v1/devices/{id}` | JWT + `ADMIN` | `admin/devices`, `devices/[id]` |
| **Telemetry** (`TelemetryController.java:61-233`) | `GET /api/v1/telemetry/device/{deviceId}/latest` | JWT + `READ_SENSOR_DATA` + device zone ABAC | `floorplan`, `admin/devices/[id]` |
| | `GET /api/v1/telemetry/room/{roomId}/latest` | JWT + `READ_SENSOR_DATA` + room zone ABAC | `DashboardRoomsTable`, `rooms/[id]`, `floorplan`, `kiosk` auth |
| | `GET /api/v1/telemetry/device/{deviceId}` (`?start,end`) | JWT + `READ_SENSOR_DETAIL` + zone ABAC (max 24h, 2000 bản ghi) | `telemetry-explorer` |
| | `GET /api/v1/telemetry/room/{roomId}` (`?start,end`) | JWT + `READ_SENSOR_DETAIL` + zone ABAC (max 24h, 2000 bản ghi) | `telemetry-explorer` |
| | `GET /api/v1/telemetry/room/{roomId}/buckets` (`?interval=15m\|1h\|1d&start&end`) | JWT + `READ_SENSOR_DATA` + zone ABAC (max 1000 buckets) | `rooms/[id]`, `floorplan` |
| | `GET /api/v1/telemetry/overview/summary` | JWT + `READ_SENSOR_DATA` + zone filter | `dashboard`, `kiosk` auth |
| **Alerts** (`AlertController.java:30-101`) | `GET /api/v1/alerts` (`?roomId,type,status,page,size,sortBy,direction`) | JWT + `VIEW_ALERTS` + zone filter | `dashboard`, `alerts`, `floorplan`, `rooms/[id]`, `AlertBellPopover` |
| | `GET /api/v1/alerts/unread-count` | JWT + `VIEW_ALERTS` + zone filter | `AppShell`, `dashboard`, `alerts` |
| | `POST`/`PATCH /api/v1/alerts/{id}/acknowledge` | JWT + `ACKNOWLEDGE_ALERT` + zone ABAC | Định nghĩa ở `alerts/api.ts`, chưa gọi trực tiếp |
| | `POST`/`PATCH /api/v1/alerts/{id}/resolve` (`?snoozeMinutes`) | JWT + `ACKNOWLEDGE_ALERT` hoặc `MANAGE_ALERT_CONFIG` + zone ABAC | Định nghĩa ở `alerts/api.ts`, chưa gọi trực tiếp |
| | `PATCH /api/v1/alerts/{id}/workflow` | JWT + `ACKNOWLEDGE_ALERT` hoặc `MANAGE_ALERT_CONFIG` + zone ABAC | `alerts`, `floorplan`, `AlertBellPopover` |
| **Actuator** (`application.yaml:14-21`) | `GET /actuator/health`, `/actuator/info` | Public nội bộ (`SecurityConfig:56`); **bị Caddy chặn 404 ở Prod** (`deploy/Caddyfile:16-18`) | Docker healthcheck (`docker-compose.yml:154`) |
| | `GET /actuator/metrics` | JWT (`SecurityConfig:64`); **bị Caddy chặn 404 ở Prod** | Không gọi từ FE |

### 4.4. Giao thức SMTP (Email Cảnh báo) & Định tuyến Reverse Proxy `[XÁC NHẬN]`

- **SMTP (`AlertEmailNotificationService.java:50-241`, `application-prod.yaml:7-20`)**: Gửi bất đồng bộ (`@Async`) qua `JavaMailSender` (STARTTLS, timeout `5000ms`), tắt mặc định (`ALERT_EMAIL_ENABLED=false`). Kích hoạt khi: (1) cảnh báo `CRITICAL` mới/leo thang, (2) cảnh báo `HIGH` ở trạng thái `FIRING` quá `high-escalation-minutes` (`10m`) qua `@Scheduled(fixedRate=60000)`, (3) cảnh báo đã gửi mở đầu chuyển sang `RESOLVED`. Có cooldown theo phòng (`30m`) và ghi log `ERROR` lúc khởi động nếu `enabled=true` nhưng thiếu `JavaMailSender` (`:130-135`).
- **Reverse Proxy Routing**:
  - **Prod (`deploy/Caddyfile:16-30`)**: `/actuator/*` -> `404`; `/api/*` -> `backend:8080`; `/ws-aiot*` -> `backend:8080`; mặc định -> `frontend:3000`.
  - **Next.js Server (`frontend/next.config.ts:7-16`)**: chỉ rewrite `/api/v1/:path*` -> `${INTERNAL_BACKEND_URL || 'http://127.0.0.1:8080'}/api/v1/:path*` (không rewrite `/ws-aiot`).
  - **Local Tunnel (`tools/cloudflared/gateway.js:8-13`)**: bind `127.0.0.1:4000`, route `/api/` và `/ws-` (kể cả TCP upgrade) -> `127.0.0.1:8080`, còn lại -> `127.0.0.1:3000` (không route `/actuator/`).

---

## 5. Cơ chế Cấu hình Môi trường (Dev vs Prod)

### 5.1. Ma trận So sánh Dev vs Prod vs Test `[XÁC NHẬN]`

| Khía cạnh | Dev / Local (`docker-compose.yml` + `.env.example` + `application.yaml`) | Production (`docker-compose.prod.yml` + `.env.production.example` + `application-prod.yaml`) | Test (`src/test/resources/application.yaml`) |
|---|---|---|---|
| **Spring Profile** | `SPRING_PROFILES_ACTIVE=dev` (mặc định trong `docker-compose.yml:137`) | `SPRING_PROFILES_ACTIVE=prod` (`docker-compose.prod.yml:29`) | `spring.profiles.active: test` (`:4-5`) |
| **Image / Build** | Build local từ 3 `Dockerfile` (`docker-compose.yml:133,167,199`) | Kéo prebuilt image GHCR (`--no-build` trong `deploy/up.sh:23` & CI/CD) | Maven Surefire (`./mvnw test`) |
| **MongoDB Access & Index** | Backend dùng `MONGO_ROOT_USERNAME` (`authSource=admin`, `docker-compose.yml:138`); `auto-index-creation: true` (`application.yaml:8`); publish `127.0.0.1:27017` | Backend dùng user ít đặc quyền `MONGO_APP_USERNAME` (`readWrite` trên `MONGO_DATABASE`, tạo bởi `01-create-app-user.js` & `ensure-mongo-app-user.sh`); `auto-index-creation: false` (`application-prod.yaml:4`); `ports: !reset []`; mạng `aiot_db_net` **`internal: true`** (`docker-compose.prod.yml:14,99-100`) | `mongodb://localhost:27017/aiot_identity_test_db`; `auto-index-creation: false` |
| **Admin Seed & Role Sync** | Thiếu `INITIAL_ADMIN_PASSWORD` ở profile `dev`/`local`/`test` -> sinh mật khẩu 16 ký tự in log (`ApplicationInitConfig.java:271-296`); `app.seed.sync-existing-roles=true` | Bắt buộc có `INITIAL_ADMIN_PASSWORD` (`docker-compose.prod.yml:34`, fail-closed `IllegalStateException` ở `ApplicationInitConfig.java:274-280` với mọi profile khác `dev`/`local`/`test`, kể cả profile rỗng); `app.seed.sync-existing-roles: false` (`application-prod.yaml:38`) | `initial-admin-password: ""` |
| **Mosquitto MQTT** | Bind `${MQTT_BIND_HOST:-0.0.0.0}:1883` (`.env.example:26` đặt `127.0.0.1`); `.env.example:33` bật `SEED_DEMO_MQTT_DEVICES=true` (seed 23 device) | `!override` bind `${MQTT_BIND_HOST:-127.0.0.1}:1883`; ép cứng `SEED_DEMO_MQTT_DEVICES: "false"` (`docker-compose.prod.yml:19-21`); cấp thiết bị thật qua `deploy/mqtt-device-user.sh` | `tcp://localhost:1883`, `password: ""` |
| **Backend Server & Error** | `8080:8080` mở ra host; CORS mặc định `http://localhost:3000`; `forward-headers-strategy` mặc định | `ports: !reset []`; `CORS_ALLOWED_ORIGINS=https://${DOMAIN}`; `SECURITY_RATELIMIT_TRUSTEDPROXIES=172.28.0.10/32`; `forward-headers-strategy: framework`; `shutdown: graceful` (`30s`); ẩn stacktrace/message/whitelabel; `management.health.mail.enabled: false` (`application-prod.yaml:5-34`) | `cors: http://localhost:3000` |
| **Frontend Routing & Ports** | `3000:3000` mở ra host; `.env.example:36-37` đặt `NEXT_PUBLIC_API_BASE_URL=http://localhost:8080/api/v1` & `NEXT_PUBLIC_WS_URL=ws://localhost:8080/ws-aiot`; SSR dùng `INTERNAL_BACKEND_URL=http://backend:8080` | `ports: !reset []`; `NEXT_PUBLIC_*` để rỗng lúc build (hoặc truyền qua GitHub `vars.*`) để trình duyệt gọi same-origin `https://${DOMAIN}` qua Caddy; SSR dùng `INTERNAL_BACKEND_URL=http://backend:8080` | Vitest (`jsdom`) |
| **Reverse Proxy & TLS** | Không có Caddy; tùy chọn `tools/cloudflared/gateway.js` (`:4000`) + Quick Tunnel | `caddy:2-alpine` (`80`, `443/tcp`, `443/udp`, IP tĩnh `172.28.0.10`), Automatic HTTPS, chặn `/actuator/*` (404), giới hạn body `10MB` | Không áp dụng |
| **Simulator** | Tắt mặc định (`profiles: ["simulator"]`); bật bằng `--profile simulator`; `FORCE_REMOTE=false`, `SIM_INTERVAL_MS=2000`, lệnh `--provision --create-only` | Tắt mặc định (`profiles: ["simulator"]`); CI/CD bật qua `enable_simulator`/`VPS_ENABLE_SIMULATOR` *(nhưng `SEED_DEMO_MQTT_DEVICES` bị ép `"false"`)* | `node --test` (9 tests) |

### 5.2. Kiểm kê Biến Môi trường & Mức độ Nhạy cảm `[XÁC NHẬN]`

*(Tệp `.env` thật không tồn tại trong repo và bị `.gitignore:39-43` loại trừ; bảng dưới tổng hợp từ `.env.example`, `.env.production.example`, `tools/iot-simulator/.env.example`, `application*.yaml`, `docker-compose*.yml`, và `frontend/src/config/env.ts`.)*

| Nhóm | Tên biến (Key) | Nhạy cảm | Giá trị mẫu / Mặc định | Nguồn khai báo |
|---|---|---|---|---|
| **Domain & Release** | `DOMAIN`, `GHCR_OWNER`, `IMAGE_TAG`, `COMPOSE_PROFILES`, `BACKUP_RETENTION_DAYS` | Thấp | `aiotlib-example.duckdns.org`, `tranchau07`, `latest`, `""`, `7` | `.env.production.example:4-11,39`, `docker-compose.prod.yml` |
| **MongoDB** | `MONGO_URI`, `MONGO_DATABASE`, `MONGO_ROOT_USERNAME`, `MONGO_APP_USERNAME`, `MONGO_APP_AUTH_SOURCE`, `ME_BASICAUTH_USERNAME` | Thấp–Trung bình | `mongodb://localhost:27017/aiot_identity_db`, `aiot_identity_db`, `root`, `aiot_app`, `aiot_identity_db`, `admin` | `application.yaml:7`, `.env.example:5-11`, `.env.production.example:13-17` |
| **MongoDB Secrets** | `MONGO_ROOT_PASSWORD`, `MONGO_APP_PASSWORD`, `ME_BASICAUTH_PASSWORD` | **CAO (Secret)** | `***` (bắt buộc ở Prod) | `.env.example:6,9,13`, `.env.production.example:14,16,38`, `docker-compose.prod.yml:30` |
| **Auth & JWT** | `JWT_SECRET`, `INITIAL_ADMIN_PASSWORD` | **CAO (Secret)** | `***` (`JWT_SECRET` bắt buộc >=64 bytes UTF-8; `INITIAL_ADMIN_PASSWORD` bắt buộc ngoài `dev`/`local`/`test`) | `application.yaml:24,42`, `docker-compose.yml:139`, `docker-compose.prod.yml:33-34` |
| **Auth Config** | `JWT_EXPIRATION_HOURS`, `JWT_REFRESHABLE_HOURS`, `JWT_ISSUER`, `CORS_ALLOWED_ORIGINS`, `SECURITY_RATELIMIT_TRUSTEDPROXIES`, `app.seed.sync-existing-roles` | Thấp–Trung bình | `1`, `24`, `AIoTLibTQB.com`, `http://localhost:3000` (Prod: `https://${DOMAIN}`), `172.28.0.10/32` (Prod), `true` (Prod: `false`) | `application.yaml:25-30`, `application-prod.yaml:38`, `docker-compose.prod.yml:40-41` |
| **MQTT** | `MQTT_BROKER_URL`, `MQTT_BIND_HOST`, `MQTT_CLIENT_ID`, `MQTT_USERNAME`, `MQTT_ADMIN_USERNAME`, `MQTT_TELEMETRY_TOPIC`, `MQTT_STATUS_TOPIC`, `MQTT_PER_DEVICE_AUTH`, `SEED_DEMO_MQTT_DEVICES` | Thấp–Trung bình | `tcp://localhost:1883`, `127.0.0.1`, `aiot_backend_consumer`, `aiot_backend`, `admin`, `devices/+/telemetry`, `devices/+/status`, `true`, Dev `true` / Prod `"false"` | `application.yaml:33-38`, `.env.example:25-33`, `docker-compose.prod.yml:19-21` |
| **MQTT Secrets** | `MQTT_PASSWORD`, `MQTT_ADMIN_PASSWORD`, `MQTT_DEVICE_PASSWORD` | **CAO (Secret)** | `***` (`MQTT_PASSWORD` bắt buộc ở Prod) | `.env.example:28,30,32`, `docker-compose.prod.yml:32` |
| **Email / SMTP** | `ALERT_EMAIL_ENABLED`, `ALERT_EMAIL_FROM`, `ALERT_EMAIL_COOLDOWN_MINUTES`, `ALERT_EMAIL_HIGH_ESCALATION_MINUTES`, `SPRING_MAIL_HOST`, `SPRING_MAIL_PORT`, `SPRING_MAIL_USERNAME` | Thấp–Trung bình | `false`, `noreply@aiotlibtqb.edu.vn`, `30`, `10`, `""`, `587`, `""` | `application.yaml:55-58`, `application-prod.yaml:8-10`, `.env.production.example:31-36` |
| **Email Secret** | `SPRING_MAIL_PASSWORD` | **CAO (Secret)** | `***` | `application-prod.yaml:11`, `.env.production.example:35` |
| **Frontend** | `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_WS_URL`, `INTERNAL_BACKEND_URL`, `PORT`, `HOSTNAME`, `NODE_ENV`, `NEXT_TELEMETRY_DISABLED` | Thấp | Build args mặc định `""` (`.env.example` đặt `localhost:8080`); `http://backend:8080` (Docker); `3000`; `0.0.0.0`; `production`; `1` | `frontend/Dockerfile:14-29`, `frontend/next.config.ts:8`, `frontend/src/config/env.ts:2-15` |
| **Simulator** | `API_BASE_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` (`***`), `DEFAULT_SCENARIO`, `SIM_INTERVAL_MS`, `SIM_SPEED`, `FORCE_REMOTE`, `PROVISION_CREATE_ONLY`, `MQTT_CLIENT_PREFIX`, `MQTT_KEEPALIVE` | `ADMIN_PASSWORD`: **CAO (Secret)** | `http://backend:8080`, `admin`, `***`, `demo`, `2000`, `1`, `false`, `true` (Compose), `sim_node_`, `30` | `docker-compose.yml:204-220`, `tools/iot-simulator/.env.example`, `src/config.js` |
| **CI/CD (GitHub)** | Secrets: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_SSH_KNOWN_HOSTS`, `GHCR_READ_TOKEN`; Vars: `VPS_PORT`, `VPS_DEPLOY_PATH`, `VPS_ENABLE_SIMULATOR`, `DOCKER_PLATFORMS`, `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_WS_URL` | Secrets: **CAO** | Quản lý trên GitHub Actions (`***`) | `.github/workflows/ci-cd.yml:126-127,163,190-232` |

---

## 6. Xung đột Code vs Docs (Architectural Drift), Phân loại Tính năng & Câu hỏi Mở

### 6.1. Phân loại Trạng thái Thực tế `[XÁC NHẬN]`

| Phân loại | Hạng mục cụ thể | Trích dẫn |
|---|---|---|
| **Hoạt động trong mã nguồn (Core Implemented)** | MQTT ingest + sanitizer + ComfortScore LCS + Watchdog + AlertRuleEngine FSM + LED command + REST 10 controllers + STOMP 4 topics + RBAC/Zone ABAC + Next.js 17 routes + Docker/Caddy/CI-CD + MongoDB backup/restore scripts. | `src/main/java/**`, `frontend/src/**`, `deploy/**`, `.github/workflows/ci-cd.yml` |
| **Lỗi hiện hữu trên working tree (Defect)** | `frontend/src/components/layout/AppShell.tsx:130` gọi `authApi.refresh({ token: storedRefresh })`, nhưng `frontend/src/features/auth/api.ts:10-25` **không định nghĩa** hàm `refresh` (endpoint `/auth/refresh` chỉ tồn tại nội bộ trong `lib/http/client.ts:71`). | `AppShell.tsx:130`, `features/auth/api.ts:10-25` |
| **Lỗi nhỏ / Edge case** | `admin/users/page.tsx:69` gọi `useUsersQuery` trước guard `if (!capabilities.canManageUsers)` (`:101`); `deploy/ensure-mongo-app-user.sh:30` truyền `--password "$ROOT_PASS"` trên argv `mongosh`. | `admin/users/page.tsx:69,101`, `deploy/ensure-mongo-app-user.sh:30` |
| **Dead Dependency / Unused Code** | `zod` (`^3.23.8`) khai báo trong `frontend/package.json:22` nhưng `0` import; `authApi.register` (`skipAuth: true` gọi `POST /users` vốn đòi `MANAGE_USERS`), `alertsApi.acknowledge/resolve`, `roomsApi.getByCode`, `devicesApi.getByZone`, `iamApi.getUserById` không được UI gọi; `pm4_0` không hiển thị trên UI; `StatusPayload.uptimeSeconds` parse nhưng không lưu DB. | `frontend/package.json:22`, `frontend/src/features/*/api.ts`, `StatusPayload.java:29-31` |
| **Stub / Chỉ có thiết kế / Chưa triển khai** | Mã nguồn **Firmware ESP32-S3** (`KHÔNG TÌM THẤY TRONG REPO`); **MQTTS TLS `:8883`**; báo cáo PDF/CSV `GENERATE_REPORT`; phân tích `VIEW_ANALYTICS` / VTT Mould Index; `AlertSopCatalog` / `recommendedAction` backend; Redis externalization cho state in-memory; Integration tests (`@SpringBootTest`/`@WebMvcTest`/`@DataMongoTest`); ESLint phía Frontend; OpenAPI/Swagger. | `docs/02-architecture/decisions-and-tradeoffs.md:25-27`, `pom.xml`, `frontend/package.json`, `mosquitto.conf` |

### 6.2. Các Điểm Lệch Giữa Code và Docs (Architectural Drift) `[XÁC NHẬN]`

| Mức độ | Hạng mục | Docs nói (`file:line`) | Thực tế trong Code / Config (`file:line`) |
|---|---|---|---|
| **HIGH** | **Quyền `@PreAuthorize` trên 9 REST endpoints** | `api-and-realtime-spec.md:51-56,68-70,80`: `resolve` chỉ `MANAGE_ALERT_CONFIG`; `GET /rooms*` cho thêm `MANAGE_ZONES`; `PUT /thresholds` cho thêm `MANAGE_ZONES`; `GET /devices*` cho thêm `MANAGE_DEVICES`. | `AlertController.java:74` cho `hasAnyAuthority('ACKNOWLEDGE_ALERT', 'MANAGE_ALERT_CONFIG')`; `RoomController.java:47,61,69,77` chỉ `VIEW_ZONE_SUMMARY`; `RoomController.java:107` chỉ `MANAGE_ALERT_CONFIG`; `DeviceController.java:89,104,112` chỉ `VIEW_DEVICE_STATUS`. |
| **HIGH** | **`StatusPayload` xử lý trường lạ** | `iot-hardware-protocol.md:87,133` khẳng định `StatusPayload` không có `@JsonIgnoreProperties(ignoreUnknown = true)`. | `StatusPayload.java:13` **có** `@JsonIgnoreProperties(ignoreUnknown = true)`. |
| **HIGH** | **Luật cảnh báo nhiệt độ thấp & độ ẩm** | `business-overview.md:64-68` nói chỉ bắn vượt trần `tempMax` và chỉ bắn độ ẩm ở `BOOK_STORAGE`. | `AlertRuleEngine.java:584-590` có `TEMPERATURE_LOW`; `:179-181,599` đánh giá độ ẩm cho mọi phòng có `humidityMin`/`humidityMax` tường minh. |
| **HIGH** | **Build ARM64 trong `deploy/up.sh`** | `oracle-cloud-free-deploy.md:88-93,144` nói `deploy/up.sh` build trực tiếp trên máy chủ ARM64. | `deploy/up.sh:11-23` chỉ `pull` và `up -d --no-build`; CI/CD (`.github/workflows/ci-cd.yml:163`) mặc định chỉ build `linux/amd64` nếu không set `DOCKER_PLATFORMS`. |
| **HIGH** | **Simulator trên Prod & Profile mặc định** | `README.md:52-54`, `deployment.md:9` nói `docker compose up` chạy 5 service gồm simulator; `iot-simulator-guide.md:29` ghi `FORCE_REMOTE=true`; `oracle-cloud-free-deploy.md:72` hướng dẫn bật simulator với `docker-compose.prod.yml`. | `docker-compose.yml:196-197` gắn `profiles: ["simulator"]` (mặc định 4 service); `FORCE_REMOTE=false`; `docker-compose.prod.yml:21` ép cứng `SEED_DEMO_MQTT_DEVICES: "false"` nên simulator (mặc định `MQTT_PER_DEVICE_AUTH=true`) sẽ bị Mosquitto từ chối nếu chưa cấp tay 23 user. |
| **MEDIUM** | **Contract Metric Frontend <-> Backend** | FE đọc `BucketDataPoint.wifiRssiAvg` (`timeAnalysis.ts:55,82-84`), khai báo `pm4_0`, `PublicRoomStatusResponse.{zoneId,publicVisible,structuralColumns}`, `TelemetryResponse.isSynthetic` (`types/api.ts`). | Backend `BucketDataPoint.java` không có `wifiRssiAvg`; `PublicRoomStatusResponse.java` không trả 3 field trên; `RoomThresholdConfig` không có ngưỡng `co2`/`lux` (FE hardcode nhiều bộ ngưỡng khác nhau ở `thresholds.ts`, `weatherPalette.ts`, `DashboardRoomsTable.tsx`, `discovery/page.tsx`). |
| **MEDIUM** | **Tài liệu chưa cập nhật sau hardening** | `decisions-and-tradeoffs.md:29`, `iot-hardware-protocol.md:36`, `oracle-cloud-free-deploy.md:14-15,80`, `system-architecture.md:44,61`, `mosquitto/config/password.txt.example:2`: vẫn ghi `26` DEV_ID, `ONLINE_THRESHOLD_MINUTES=5L`, `SIM_INTERVAL_MS=5000`, `next.config.ts` hardcode `127.0.0.1:8080`, `gateway.js` route `/actuator/*`, `mongodb` mở `:27017` ở prod, và file cũ `mosquitto/docker-entrypoint.sh`. | Thực tế: `23` DEV_ID (`docker-compose.yml:87-91`), `ONLINE_THRESHOLD_MINUTES=2L` (`DeviceService.java:116`), `SIM_INTERVAL_MS=2000`, `next.config.ts` dùng `INTERNAL_BACKEND_URL`, `gateway.js` không route `/actuator/`, `docker-compose.prod.yml` reset cổng MongoDB + đặt `aiot_db_net` internal + Caddy chặn `/actuator/*` (404). |
| **LOW** | **Mô tả cũ & số liệu thống kê** | `pom.xml:19` ghi "Identity Service"; `README.md:37` / `testing-guide.md:4-8` ghi 312 BE / 209 FE / 8 Sim tests; `tools/acceptance-recorder/README.md:3` ghi "EMQX"; `README.md` chưa nhắc `AIoTLibTQB_Postman_Collection.json` và `acceptance-recording-playbook.md`. | Thực tế: 322 BE / 210 FE / 9 Sim unit tests; broker là Eclipse Mosquitto 2.0 (không phải EMQX). |

### 6.3. Câu hỏi Mở (`[CHƯA RÕ]` — Không thể xác minh chỉ từ Repo)

1. **`[CHƯA RÕ]` Vị trí mã nguồn Firmware thật**: Firmware cho ESP32-S3 (nếu đã phát triển) nằm ở repository tách biệt hay chưa được triển khai? Phần cứng thực tế sẽ dùng bộ cảm biến đúng như `iot-hardware-protocol.md` (`INMP441`, `SPS30`, `SHT30/31`, `BH1750/VEML7700`, `SCD40`) hay khác?
2. **`[CHƯA RÕ]` Trạng thái biến/secret trên GitHub Actions & VPS thật**: Không thể đọc giá trị cấu hình thực tế của `vars.DOCKER_PLATFORMS`, `vars.NEXT_PUBLIC_API_BASE_URL`, `vars.NEXT_PUBLIC_WS_URL`, `vars.VPS_ENABLE_SIMULATOR`, cũng như tệp `.env` thật trên VPS từ repo.
3. **`[CHƯA RÕ]` Lộ trình bảo mật tầng MQTT khi triển khai phần cứng thật**: Mosquitto hiện chỉ mở plaintext TCP `:1883` và mặc định bind `127.0.0.1` ở prod (`docker-compose.prod.yml:19`). Khi kết nối node ESP32 thật ngoài host/LAN, kiến trúc đích sẽ dùng MQTTS TLS (`:8883`), VPN/WireGuard, hay mạng nội bộ riêng?
4. **`[CHƯA RÕ]` Quyết định xử lý `AppShell.tsx:130`**: Lời gọi `authApi.refresh({ token: storedRefresh })` đang thiếu định nghĩa trên `authApi` (`features/auth/api.ts`) — cần xác nhận bổ sung `authApi.refresh` vào `features/auth/api.ts` ở pha sửa code tiếp theo.
5. **`[CHƯA RÕ]` Chính sách xác thực công cụ/seed khi bật Simulator ở Staging/Prod**: Khi chạy `docker-compose.prod.yml` kèm `--profile simulator` (hoặc CI/CD `enable_simulator=true`), có cần script cấp 23 tài khoản MQTT hay chỉ chạy simulator trên môi trường Dev?
