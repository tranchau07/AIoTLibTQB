# Completed & Locked Feature Checkpoints (AIoTLibTQB)

Tài liệu này ghi nhận các phân hệ đã được sửa lỗi tận gốc, kiểm tra tác động chéo và kiểm chứng đầy đủ bằng bộ test tự động.
**Nguyên tắc cho các phiên làm việc sau:** Hạn chế tối đa việc chỉnh sửa các tệp thuộc phân hệ đã `COMPLETED / LOCKED` trừ khi có yêu cầu thay đổi nghiệp vụ mới. Nếu buộc phải sửa, phải cảnh báo rõ cho người dùng về các bất biến (invariants) và nguy cơ gây hồi quy (regression) được liệt kê dưới đây.

---

## Checkpoint 01 — MQTT Ingestion, Health Probes & Observability (Wave A)

- **Trạng thái**: `COMPLETED / LOCKED`
- **Thời điểm chốt**: `2026-12-10`
- **Bằng chứng kiểm chứng**: `./mvnw test -B` trên `eclipse-temurin:21-jdk-alpine` → **396/396 PASS** (`0 failures, 0 errors, 0 skipped`); kiểm chứng Live Docker Compose E2E (`aiot_mosquitto` → `aiot_backend` với 28 thiết bị Simulator thật) → **0 lỗi `acknowledgmentCallback`**, `11/12` phòng công khai nhận dữ liệu live, `/actuator/health/liveness` & `/readiness` `200 UP`.
- **Phạm vi đã hoàn thiện**: `[MQTT-01]`, `[MQTT-03]` (Mosquitto inflight/persistence), `[MQTT-04]` (QoS 1 dedup hash), `[MQTT-05]` (topic regex, unknown offline LWT, bỏ ACL thừa), `[OPS-05]` (tách liveness/readiness probes), `[OPS-15]` (chặn LWT đến muộn), `[OPS-17]` (`traceId` MDC), `[TEL-01]` (xóa cache telemetry khi MQTT nhận `offline`), và sửa lỗi runtime Paho `SimpleAcknowledgment` trên header `acknowledgmentCallback`.
- **Tệp đã khóa (`LOCKED`)**:
  - `src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java`
  - `src/main/java/com/example/AIoTLibTQB/configuration/MqttHealthIndicator.java`
  - `src/main/java/com/example/AIoTLibTQB/configuration/TraceIdFilter.java`
  - `src/main/resources/logback-spring.xml`
  - `mosquitto/config/mosquitto.conf`
  - `mosquitto/config/mosquitto.prod.conf`
  - `mosquitto/config/acl.conf`
- **Bất biến bắt buộc giữ nguyên (Cảnh báo rủi ro nếu sửa)**:
  1. **Giữ nguyên constructor 8 tham số** của `MqttMessageDispatcherService` và **constructor 2 tham số** của `MqttHealthIndicator` (mọi dependency mới chỉ tiêm qua `@Autowired(required = false)` setter).
  2. **Không giả `ack.acknowledge()` khi ghi DB lỗi đơn lẻ** (gây mất gói QoS 1 và làm gãy `MqttMessageDispatcherServiceTest.dispatch_telemetry_dbFailure_doesNotAcknowledgeAndAllowsRetry`); giữ cơ chế recycle adapter ở ngưỡng `UNACKED_RECONNECT_THRESHOLD = 10` kèm cooldown `15s` và giữ `mosquitto*.conf` `max_inflight_messages 100`.
  3. **Không đưa `MqttHealthIndicator` vào nhóm `liveness`** (giữ `docker-compose.yml` healthcheck tại `/actuator/health/liveness`) để tránh Mosquitto restart/blip làm container `backend` bị đánh dấu `unhealthy 503`.
  4. **Giữ `STATUS_TOPIC_PATTERN`/`TELEMETRY_TOPIC_PATTERN`** chỉ nhận `[A-Za-z0-9_.-]{3,64}` và không ghi gói `offline` của thiết bị lạ vào Discovery Queue.
  5. **Đọc header `IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK` không ép kiểu cứng sang `AcknowledgmentCallback`**: bắt buộc hỗ trợ cả `SimpleAcknowledgment` (kiểu thực tế của `MqttPahoMessageDrivenChannelAdapter$AcknowledgmentImpl`) lẫn `AcknowledgmentCallback`, và luôn `MDC.remove("traceId")` trong `finally`.

---

## Checkpoint 02 — Auth/JWT, RBAC/User/Role, RateLimit & Alert FSM/Workflow/Email (Wave B)

- **Trạng thái**: `COMPLETED / LOCKED`
- **Thời điểm chốt**: `2026-12-10`
- **Bằng chứng kiểm chứng**: `./mvnw test -B` trên `eclipse-temurin:21-jdk-alpine` → **44 lớp / 398/398 PASS** (`0 failures, 0 errors, 0 skipped`, bao gồm `WaveCDomainAndTelemetryFixesTest.roomCaches_allowConcurrentColdCacheDbLookupsWithoutHoldingSyncLock`).
- **Phạm vi đã hoàn thiện**: `[AUTH-01..03]`, `[AUTH-05..09]`, `[ABAC-03]`, `[ABAC-07]`, `[ALT-01..06]`, `[ALERT-01]` (backend `/alerts/unassigned-count`), `[PUB-03]`, `[ROOM-09]`, `[TEL-01]` (Watchdog evict cache), và gỡ lỗi ghim Java 21 Virtual Thread trong `AlertRuleEngine.resolveRoomContext`.
- **Tệp đã khóa (`LOCKED`)**:
  - `src/main/java/com/example/AIoTLibTQB/service/AuthenticationService.java`
  - `src/main/java/com/example/AIoTLibTQB/configuration/CustomJwtDecoder.java`
  - `src/main/java/com/example/AIoTLibTQB/service/IntrospectService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/UserService.java`
  - `src/main/java/com/example/AIoTLibTQB/controller/RoleController.java`
  - `src/main/java/com/example/AIoTLibTQB/service/RoleService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/PermissionService.java`
  - `src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java`
  - `src/main/java/com/example/AIoTLibTQB/enums/ErrorCode.java`
  - `src/main/java/com/example/AIoTLibTQB/exception/GlobalExceptionHandler.java`
  - `src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java`
  - `src/main/java/com/example/AIoTLibTQB/service/AlertService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/AlertServiceImpl.java`
  - `src/main/java/com/example/AIoTLibTQB/controller/AlertController.java`
  - `src/main/java/com/example/AIoTLibTQB/service/AlertEmailNotificationService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/DeviceWatchdogService.java`
- **Bất biến bắt buộc giữ nguyên (Cảnh báo rủi ro nếu sửa)**:
  1. **Mọi phép so sánh `credentialsUpdatedAt` với `iat` đều phải dùng `.truncatedTo(ChronoUnit.SECONDS)`** — bỏ cắt giây sẽ tái phát lỗi từ chối token mới cấp trong cùng 1 giây (`[AUTH-01]`).
  2. **Giữ nguyên các constructor hiện có** của `UserService`, `RoleService`, `CustomJwtDecoder`, `AlertServiceImpl`, `DeviceWatchdogService` và chữ ký `RoleController.update(String, RoleRequest)` (sử dụng Validation Group `RoleRequest.Create`).
  3. **Khóa chung `"offline:" + hardwareId`** trên cả `triggerDeviceOfflineAlert` lẫn `resolveDeviceOfflineAlert`, tuyệt đối không đặt truy vấn MongoDB bên trong `fsmMap.compute(...)`.
  4. **Giữ nguyên hành vi phòng thủ đã được duyệt**: self-update profile bỏ qua `roles`/`assignedZones`, `resolveAlert` kẹp `snoozeMinutes` trong `[0, 240]`, `AlertEmailNotificationService` giữ `roomCooldownCache` dạng `Cache<String, Instant>` và `mail.setTo(fromAddress)` + `Bcc`.
  5. **Mã lỗi `ErrorCode` không được tái sử dụng `1015` (`TOKEN_REQUIRED`)**; các mã mới `1016..1020` cần khớp `vi.ts`/`en.ts` trên Frontend.
  6. **Không gọi `roomRepository.findById(...)` bên trong Caffeine `cache.get(key, loader)` hay `ConcurrentHashMap.compute` trên luồng Virtual Thread**: `AlertRuleEngine.resolveRoomContext` phải giữ mẫu không giữ khóa `synchronized` (`getIfPresent` → truy vấn DB → `put`) để tránh deadlock ghim carrier Java 21 khi nhiều cảm biến cùng phòng gửi gói đồng thời lúc cache lạnh.


---

## Checkpoint 03 — Backend Rooms, Devices, Telemetry, Rollups & Public Kiosk (Wave C + 10-Floor Columns)

- **Trạng thái**: `COMPLETED / LOCKED`
- **Thời điểm chốt**: `2026-12-10`
- **Bằng chứng kiểm chứng**: `./mvnw test -B` trên `eclipse-temurin:21-jdk-alpine` → **44 lớp / 398/398 PASS** (`0 failures, 0 errors, 0 skipped`, bao gồm bài test `WaveCDomainAndTelemetryFixesTest.tqb411ColumnsAndLibraryFurnitureLayoutPassGeometryValidator` xác thực 61 món nội thất và `roomCaches_allowConcurrentColdCacheDbLookupsWithoutHoldingSyncLock` xác minh không ghim carrier trên Virtual Threads); Live Dev E2E cold-start 8 cảm biến cùng phòng `TQB_411` đạt `8/8 ONLINE`, `88` bản ghi đầu tiên lưu sạch vào MongoDB.
- **Phạm vi đã hoàn thiện**: `[ABAC-01]`, `[ABAC-04..06]`, `[ABAC-08]`, `[MAP-02]` (phòng thủ backend bảo toàn `IOT_NODE`), `[ROOM-01..08]`, `[SIM-01]` (preset cột kết cấu mở rộng cho `TQB_411`, `TQB_403..404`, `TQB_601..906`), `[TEL-01..05]`, `[TEL-07]`, `[OPS-13]`, `[PUB-01..02]`, anti-enumeration trên `DeviceService.authenticateDevice`, và gỡ deadlock Java 21 Virtual Thread pinning trên `ComfortScoreService.resolveRoomType` & `RealtimePublisherImpl.isPublicRoomVisible`.
- **Tệp đã khóa (`LOCKED`)**:
  - `src/main/java/com/example/AIoTLibTQB/controller/RoomController.java`
  - `src/main/java/com/example/AIoTLibTQB/service/RoomService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/FurnitureGeometryValidator.java`
  - `src/main/java/com/example/AIoTLibTQB/service/ComfortScoreService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/RealtimePublisherImpl.java`
  - `src/main/java/com/example/AIoTLibTQB/service/TqbPresetColumnsRegistry.java`
  - `src/main/java/com/example/AIoTLibTQB/service/DeviceService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java`
  - `src/main/java/com/example/AIoTLibTQB/service/TelemetryService.java`
  - `src/main/java/com/example/AIoTLibTQB/service/TelemetryRollupService.java`
  - `src/main/java/com/example/AIoTLibTQB/controller/TelemetryController.java`
  - `src/main/java/com/example/AIoTLibTQB/controller/PublicController.java`
- **Bất biến bắt buộc giữ nguyên (Cảnh báo rủi ro nếu sửa)**:
  1. **`RoomService.updateFurnitureLayout(roomId, req, username, includeSensitive)`** phải bảo toàn toàn bộ item `IOT_NODE` hiện có khi `!includeSensitive` (để người dùng không có quyền xem thiết bị không bao giờ ghi đè mất cảm biến trong DB) và ẩn `version`/`updatedAt` ở response khi `!includeSensitive`.
  2. **`STUDY_ROOM` cập nhật ngưỡng từng phần**: `buildAndValidateThresholds` kiểm tra chéo `humidityMin`/`humidityMax` với default khi chỉ truyền một đầu, nhưng **không ghi đè default độ ẩm lên DB** khi chỉ sửa ngưỡng ồn/bụi (`Phase3BackendFixesTest:137-172`).
  3. **`ComfortScoreService`** giữ nguyên công thức `overall`/`grade` cho dữ liệu thiếu metric (`ComfortScoreServiceTest:74-155`), chỉ chặn `NaN`/`Infinity` và bổ sung trường tùy chọn `metricCoverageCount`/`metricCoverageRatio`.
  4. **`TelemetrySanitizerService`**: khi `incomingValue != null` mà vượt biên OOB thì trả `null` (không forward-fill cache), nhưng giữ nguyên fallback 30s cho `acoustics.noise` và `trackOutOfBounds = false` cho `co2` (`TelemetrySanitizerServiceTest:184,308-319`).
  5. **`TelemetryService.queryBucketsHybrid`** chỉ backfill khoảng hở rollup trong cửa sổ lưu trữ thô 90 ngày (`RAW_RETENTION_WINDOW`) để không gây truy vấn thừa trên dữ liệu cũ (`TelemetryServiceTest:434`); header `X-Data-Truncated`/`X-Data-Limit` giữ nguyên JSON array schema của lịch sử raw.
  6. **`PublicController`** tiêm `Clock` tùy chọn và gắn cờ `stale` (>10 phút) thay vì xóa trống dữ liệu nhằm giữ tương thích `PublicControllerTest`, đồng thời giới hạn DB fallback 24 giờ và trả `structuralColumns` từ `TqbPresetColumnsRegistry`.
  7. **`TqbPresetColumnsRegistry`** phải giữ đồng thời khóa `TQB_411` và alias ngược `TQB_401` cùng các khóa đại sảnh Tầng 6–9 (`TQB_601..603`, `TQB_701..703`, `TQB_801..803`, `TQB_901..903`, `TQB_906`).
  8. **Chống ghim carrier Java 21 Virtual Thread**: `ComfortScoreService.resolveRoomType` và `RealtimePublisherImpl.isPublicRoomVisible` tuyệt đối không gọi `roomRepository.findById(...)` bên trong Caffeine `cache.get(key, loader)` (phải dùng `getIfPresent` → truy vấn DB → `put`).

---

## Checkpoint 04 — Frontend Auth/STOMP, Dashboard, 10-Floor Floorplan, Kiosk, Alerts, Telemetry & Admin (Wave D + 10-Floor CAD)

- **Trạng thái**: `COMPLETED / LOCKED`
- **Thời điểm chốt**: `2026-12-10`
- **Bằng chứng kiểm chứng**: Chạy trên `node:22-alpine` (`npm run lint && npm run typecheck && npx vitest run --minWorkers=1 --maxWorkers=4 && npm run build`) → **ESLint 0 lỗi / 0 cảnh báo**, **TypeScript 0 lỗi**, **Vitest 29/29 file (247/247 test PASS)**, **Next.js 15.5.29 production build PASS (17/17 route)**. Xác minh trực tiếp `GET /floorplans/tqb-floor-1.svg` → `tqb-floor-10.svg` trả `HTTP 200`.
- **Phạm vi đã hoàn thiện**: `[AUTH-02]`, `[AUTH-04]`, `[AUTH-06]`, `[AUTH-10]`, `[STOMP-01..03]`, `[DASH-01..02]`, `[MAP-02..09]` (giữ nguyên loại trừ `[MAP-01]` theo chỉ đạo người dùng), bổ sung hoàn chỉnh **10 tầng kiến trúc TQB (`T1..T10`) / `96` room preset / `10` tệp CAD SVG** (gồm tầng 6–10 trích xuất vector từ `Mat bang Thu vien TQB.pdf` và đổi tên đại sảnh Bắc Tầng 4 thành `TQB_411`), thanh công cụ bản đồ 2D giữ đúng 1 hàng (`flex-nowrap` thích ứng `canvasSize.width`) & hộp chú giải nổi đóng/mở tùy ý (`canvas-toolbar-toggle`, `floorplan-legend-toggle`), xóa bỏ hoàn toàn `FloorplanMinimap`, nâng cấp toàn diện trình chỉnh sửa Polygon & Cảm biến `/admin/rooms/[id]/polygon` (đệm 4 phía, nhãn cảm biến chỉ hiện khi hover, zoom/pan/fit/toàn màn hình, tọa độ mét gắn hướng thay `0–1`, đường căn lề ngang/dọc theo mét khi kéo, nút `Thoát` kèm hộp thoại `Thoát`/`Hủy`), tối giản bảng thiết bị `/admin/devices` xuống 5 cột gọn không tràn ngang (`Thiết bị` kèm `hardwareId`, `Phòng` 1 dòng, `Kết nối`, `Wi-Fi (dBm)` gọn, `Thao tác` — chi tiết đầy đủ xem tại `/admin/devices/[id]`), sửa triệt để lỗi mất focus mỗi ký tự trong `ModalDialog` & `Drawer` và rà soát ổn định toàn bộ input/form (nhập tầng không nhảy `0`, ngưỡng thập phân `step="any"`, giữ nháp số thập phân `5.0→5.05`, chống refetch đè nháp ở `/profile`, `/admin/devices/[id]`, `/admin/rooms/[id]/polygon`, `autoComplete="new-password"` ở `/admin/users`, reset nháp modal `/admin/roles`, nhập `0→0.8` ở `FurnitureLayerEditor`), `[KIOSK-01..04]`, `[ALERT-01..04]`, `[TEL-06]`, `[ADMIN-01..07]`, `[ABAC-02]`, `[OPS-14]` (HSTS có điều kiện `ENABLE_HSTS === 'true'`).
- **Tệp đã khóa (`LOCKED`)**:
  - `frontend/next.config.ts`
  - `frontend/public/floorplans/tqb-floor-1.svg` .. `frontend/public/floorplans/tqb-floor-10.svg`
  - `frontend/src/config/tqb-floorplan-presets.ts`, `frontend/src/config/tqb-floorplan-presets-upper.ts`, `frontend/src/lib/floorplan/deepLink.ts`
  - `frontend/src/types/api.ts`
  - `frontend/src/lib/http/pagination.ts`
  - `frontend/src/lib/http/client.ts`
  - `frontend/src/features/auth/store.ts`
  - `frontend/src/lib/realtime/stomp-client.ts`
  - `frontend/src/lib/realtime/use-room-stream.ts`
  - `frontend/src/components/ui/primitives.tsx`, `frontend/src/components/ui/Drawer.tsx`
  - `frontend/src/components/layout/AppShell.tsx`
  - `frontend/src/i18n/types.ts`, `frontend/src/i18n/vi.ts`, `frontend/src/i18n/en.ts`, `frontend/src/i18n/floorplanMessages.ts`
  - `frontend/src/config/thresholds.ts`, `frontend/src/lib/floorplan/weatherPalette.ts`, `frontend/src/lib/format/datetime.ts`
  - `frontend/src/features/rooms/queries.ts`, `frontend/src/features/devices/queries.ts`, `frontend/src/features/iam/queries.ts`
  - `frontend/src/features/alerts/api.ts`, `frontend/src/features/alerts/queries.ts`, `frontend/src/features/alerts/components/AlertDetailDrawer.tsx`, `frontend/src/features/alerts/components/AlertBellPopover.tsx`
  - `frontend/src/features/telemetry/api.ts`, `frontend/src/features/telemetry/components/DashboardRoomsTable.tsx`
  - `frontend/src/features/devices/components/OneTimeKeyDialog.tsx`, `frontend/src/features/devices/components/RoomSensorPositionPicker.tsx`
  - `frontend/src/features/floorplan/components/FloorplanCanvas.tsx`, `frontend/src/features/floorplan/components/FloorplanLegend.tsx`, `frontend/src/features/floorplan/components/FurnitureLayerEditor.tsx`, `frontend/src/features/floorplan/components/AlertInspectorDrawer.tsx`
  - `frontend/src/app/login/page.tsx`, `frontend/src/app/kiosk/page.tsx`
  - `frontend/src/app/(protected)/profile/page.tsx`, `frontend/src/app/(protected)/dashboard/page.tsx`, `frontend/src/app/(protected)/floorplan/page.tsx`, `frontend/src/app/(protected)/alerts/page.tsx`, `frontend/src/app/(protected)/telemetry-explorer/page.tsx`, `frontend/src/app/(protected)/rooms/[id]/page.tsx`
  - `frontend/src/app/(protected)/admin/devices/page.tsx`, `frontend/src/app/(protected)/admin/devices/[id]/page.tsx`, `frontend/src/app/(protected)/admin/devices/discovery/page.tsx`
  - `frontend/src/app/(protected)/admin/rooms/page.tsx`, `frontend/src/app/(protected)/admin/rooms/[id]/polygon/page.tsx`, `frontend/src/app/(protected)/admin/roles/page.tsx`, `frontend/src/app/(protected)/admin/users/page.tsx`
- **Bất biến bắt buộc giữ nguyên (Cảnh báo rủi ro nếu sửa)**:
  1. **`[MAP-01]` giữ nguyên loại trừ**: tuyệt đối không gắn lại `TimeComparisonBar`, `FloorRoomTree`, `ManagerSummaryStrip`, `MapAlertQueuePanel` lên `/floorplan` (bảo toàn `layout-streamline.test.tsx`).
  2. **`useAllRoomsQuery({}, enabled)` & `useAllDevicesQuery(params, enabled)`** luôn nhận `params` làm tham số thứ nhất, `enabled` làm tham số thứ hai và trả về `PageResponse<T>` (truy cập qua `.data?.content`). Không truyền boolean vào tham số thứ nhất (sẽ vô tình gọi API khi chưa đủ quyền và phá `phase7-auxiliary-pages.test.tsx` QA-05).
  3. **`useFloorplanI18n()` chỉ trả `{ locale, setLocale, fp }`** — mọi component cần dictionary chung `t` bắt buộc gọi `useI18n()`.
  4. **`telemetryApi.getRoomRawHistory` giữ nguyên kiểu trả về `Promise<TelemetryResponse[]>`** (metadata `X-Data-Truncated`/`X-Data-Limit` lưu qua `WeakMap` để không phá Vitest spies tại `phase2c-wave-fixes.test.tsx` và `phase7-auxiliary-pages.test.tsx`).
  5. **`AlertDetailDrawer` và `AlertInspectorDrawer` mặc định `snoozeMinutes = undefined`** (chỉ gửi `snoozeMinutes` khi người dùng chủ động chọn, để Backend áp dụng mặc định `15` phút và giữ tương thích `streamlined-alert-workflow.test.tsx`).
  6. **Phân tách `BroadcastChannel` + storage giữa phiên nhân viên (`sessionStorage`) và phiên Kiosk (`localStorage`)**; tuyệt đối không gộp chung khóa lưu token hoặc xóa chéo khi logout.
  7. **`vi.ts` và `en.ts` phải giữ đối xứng khóa 1:1** (được kiểm tra tự động bởi `i18n.test.ts`).
  8. **Bản đồ 10 tầng (`96` preset) & Thông tầng `ATRIUM_VOID`**: `FloorplanCanvas.tsx` và `TQB_LANDMARKS` chỉ vẽ `GIẾNG TRỜI` cho tầng `2..5` (tuyệt đối không vẽ lên tầng 1 và tầng `6..10`); `TQB_411` giữ `legacyCodes: ['TQB_401']`; `getFloorCadSvgPath` kẹp trong `[1..10]`.

---

## Checkpoint 05 — IoT Simulator (Single-Room Demo TQB_411), CAD Extractor, Gateway, DevOps/CI-CD, Backup/DR, QA & Docs (Wave E + TQB_411 Demo)

- **Trạng thái**: `COMPLETED / LOCKED`
- **Thời điểm chốt / tái kiểm chứng**: `2026-12-14` *(tái kiểm chứng sau đồng bộ tài liệu toàn dự án & các bản vá bảo mật/tên miền `aiottqb.cv`)*
- **Bằng chứng kiểm chứng**:
  - `node --test test/simulator.test.js` trên `node:22-alpine` → **12/12 PASS**.
  - Kiểm tra chéo Backend (`./mvnw test -B` trên `eclipse-temurin:21-jdk-alpine`, Spring Boot `3.5.16`) → **44 lớp / 398/398 PASS**; Frontend (`npm run lint && npm run typecheck && npx vitest run` trên `node:22-alpine`) → **ESLint 0 lỗi / TypeScript 0 lỗi / 29/29 file (247/247 PASS)**, **Next.js 17/17 route PASS**.
  - `bash -n deploy/*.sh` trên `bash:5.2` → **ALL_BASH_OK** *(toàn bộ `15` script gồm `switch-domain.sh`, `verify-prod.sh`, `reset-prod-db.sh`)*; `node --check` trên `gateway.js` và `verify_stomp_zones.mjs` → **PASS**; `python3 -m py_compile` trên `tools/floorplan/extract_tqb_svgs.py`, `mock_state.py`, `record_acceptance.py`, `verify_rbac_matrix.py` → **PASS**.
  - `docker compose --env-file .env.example --profile simulator config`, `docker compose --env-file .env.dev.example -f docker-compose.yml -f docker-compose.dev.yml --profile dev --profile simulator config` & `docker compose --env-file .env.production.example -f docker-compose.yml -f docker-compose.prod.yml config` → **PASS**.
  - `AIoTLibTQB_Postman_Collection.json` valid JSON (**10 folder / 70 requests**); kiểm tra tự động toàn bộ **26 tệp tài liệu Markdown** (`README.md` + `docs/`) → **0 liên kết lỗi, 0 lộ secret, 0 sai lệch phiên bản**.
  - **Live Docker Compose E2E (volume sạch `aiot_e2e_*`, chốt `2026-12-10`)**: cả 5 container (`aiot_mosquitto`, `aiot_mongodb`, `aiot_backend`, `aiot_frontend`, `aiot_simulator`) đạt `Up (healthy)`; `GET /api/v1/public/rooms` trả đúng **1 phòng demo `TQB_411`** (`6` cột kết cấu, `stale: false`, dữ liệu telemetry live); `GET /api/v1/public/rooms/{id}/furniture` trả **53 món public (`0` `IOT_NODE`)** và endpoint có xác thực trả đủ **61 món (`8` `IOT_NODE`)**; `8/8` thiết bị `ESP32_TQB_411_*` ở trạng thái `ONLINE`; `10/10` CAD SVG tầng 1–10 trả `HTTP 200`; `0` lỗi backend; `verify_rbac_matrix.py` đạt **36/36 PASS** và `verify_stomp_zones.mjs` đạt **12/12 PASS** (tự tạo/dọn sạch fixture tạm sau khi chạy).
- **Phạm vi đã hoàn thiện**: `[SIM-01..08]`, `[OPS-01..04]`, `[OPS-06..12]`, `[OPS-14]`, `[OPS-16]`, `[DOC-01..04]`, `[QA-01..03]`, cấu hình demo chuẩn 1 phòng **`TQB_411` (`8` cảm biến tối ưu 0% điểm mù + `61` món nội thất thư viện)**, bộ trích xuất CAD `tools/floorplan/extract_tqb_svgs.py`, cụm Dev chạy song song (`docker-compose.dev.yml`), cấu hình tên miền Production `aiottqb.cv` & Cloudflare Named Tunnel (`deploy/switch-domain.sh`, `deploy/verify-prod.sh`, `deploy/Caddyfile.tunnel`, `docker-compose.tunnel.yml`, `.trivyignore`), cơ chế làm rỗng DB Production về trạng thái lõi sạch (`deploy/reset-prod-db.sh` + `workflow_dispatch.inputs.reset_prod_db`), và đồng bộ toàn diện bộ tài liệu `README.md` + `docs/` (kèm `discovered-device-mechanism.md`, `SOFTWARE-ANALYSIS-REPORT.md`, `custom-domain-aiottqb-cv.md`).
- **Tệp đã khóa (`LOCKED`)**:
  - `tools/iot-simulator/config/rooms.json`, `tools/iot-simulator/config/tqb-411-furniture.json`, `tools/iot-simulator/Dockerfile`
  - `tools/floorplan/extract_tqb_svgs.py`
  - `tools/iot-simulator/src/index.js`, `tools/iot-simulator/src/provision.js`, `tools/iot-simulator/src/scenarios.js`, `tools/iot-simulator/src/signalModel.js`
  - `tools/iot-simulator/test/simulator.test.js`
  - `tools/cloudflared/gateway.js`, `tools/cloudflared/start-public-web.ps1`
  - `deploy/mqtt-device-user.sh`, `deploy/up.sh`, `deploy/install-backup-cron.sh`, `deploy/backup-mongo.sh`, `deploy/restore-mongo.sh`, `deploy/migrate-telemetry-timeseries.sh`, `deploy/restore-dr-bundle.sh`, `deploy/reset-prod-db.sh`, `deploy/switch-domain.sh`, `deploy/verify-prod.sh`, `deploy/Caddyfile.tunnel`, `deploy/mongo-init/02-create-timeseries-and-indexes.js`
  - `.github/workflows/ci-cd.yml`, `.trivyignore`, `docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.tunnel.yml`, `.env.example`, `.env.dev.example`, `.env.production.example`
  - `tools/acceptance-recorder/mock_state.py`, `tools/acceptance-recorder/record_acceptance.py`
  - `demo/scripts/verify_rbac_matrix.py`, `demo/scripts/verify_stomp_zones.mjs`, `AIoTLibTQB_Postman_Collection.json`
  - `README.md`, `docs/PROJECT-HANDBOOK.md`, `docs/SOFTWARE-ANALYSIS-REPORT.md`, `docs/03-technical-specs/discovered-device-mechanism.md`, `docs/04-development/local-setup.md`, `docs/04-development/testing-guide.md`, `docs/04-development/iot-simulator-guide.md`, `docs/05-operations/deployment.md`, `docs/05-operations/oracle-cloud-free-deploy.md`, `docs/05-operations/custom-domain-aiottqb-cv.md`, `docs/05-operations/runbook-and-troubleshooting.md`, `docs/audit/FINAL-GO-LIVE-REPORT.md`
- **Bất biến bắt buộc giữ nguyên (Cảnh báo rủi ro nếu sửa)**:
  1. **Tương thích chéo `tools/iot-simulator/src/scenarios.js` ↔ Frontend `step4-acceptance.test.tsx`**: bắt buộc giữ tương thích ngược cho `SCENARIOS.DEMO` (`step4-acceptance.test.tsx:1542`, kích hoạt surge cho `ZONE_B`, `ZONE_HALL` hoặc `device?.demoSurge === true`) và 4 case đầu `0..3` của `generateBadPayloadSample` (`step4-acceptance.test.tsx:1443`).
  2. **Đồng bộ 8 thiết bị `ESP32_TQB_411_*` giữa `tools/iot-simulator/config/rooms.json`, `tqb-411-furniture.json` và `docker-compose.yml`** (`DEMO_DEVICES`, kèm tự dọn `LEGACY_DEMO_DEVICES`); mọi thiết bị phải có `zoneId` khớp 100% với `zoneId` phòng của nó (`ZONE_A`) và 61 món nội thất phải qua `FurnitureGeometryValidator`.
  3. **Kịch bản QA độc lập fixture**: `verify_rbac_matrix.py` và `verify_stomp_zones.mjs` phải tự tạo phòng/thiết bị fixture tạm (`ZONE_B`, `BOOK_STORAGE`) khi DB chỉ seed 1 phòng `TQB_411` và luôn dọn sạch trong `finally`.
  4. **`deploy/*.sh` bắt buộc dùng line ending LF (`\n`)** và giữ quyền thực thi `+x` trong Git index (`git update-index --chmod=+x`); trong `deploy/mqtt-device-user.sh` giữ nguyên escape `\$1 != target` bên trong chuỗi double-quote để `awk` không lọc nhầm cột.
  5. **`.github/workflows/ci-cd.yml` phải luôn quét Trivy trên ảnh `:sha-...` TRƯỚC bước `docker buildx imagetools create` gắn tag `:latest`**, `rollback_release` không được rollback về tag mutable `latest`, và `build-and-push` + `deploy-vps` bắt buộc khóa cứng `github.ref == 'refs/heads/main'` để nhánh `dev` chỉ chạy CI test và không bao giờ deploy nhầm lên VPS Production.
  6. **`docker-compose.yml` giữ healthcheck Backend ở `/actuator/health/liveness`** và `mosquitto` khởi động kèm `SEED_DEMO_MQTT_DEVICES=false` phải tự dọn tài khoản demo khỏi `password.txt`; mọi thao tác ghi `acl.conf`/`password.txt`/certs phải ghi atomic qua file tạm + `chmod` **TRƯỚC** `chown` (không cần cấp `CAP_FOWNER`), và reload Mosquitto dùng `docker kill --signal=HUP aiot_mosquitto` từ host (không cần cấp `CAP_KILL`).
  7. **`deploy/mongo-init/02-create-timeseries-and-indexes.js`** bắt buộc tạo `idx_user_roles_name` trên `'roles._id'` (khớp với `@Id String name` của `Role.java` và Spring Data MongoDB) để không gây lỗi 86 `IndexKeySpecsConflict` khi khởi tạo DB mới.
  8. **Cập nhật tài liệu (`docs/`, `README.md`)** không được sửa thủ công số liệu test/index/route sai lệch với thực tế đo được từ CI.
