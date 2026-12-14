# Hướng Dẫn Kiểm Thử & Nghiệm Thu / Testing & Verification Guide

> **Tình trạng kiểm chứng / Verified Test Totals:**
> - **Backend Maven Tests:** `44` lớp kiểm thử / `398` test cases — **PASSED** (`./mvnw test -B`)
> - **Frontend ESLint & Typecheck:** `npm run lint` & `npx tsc --noEmit` — **PASSED (0 errors)**
> - **Frontend Vitest + A11y (`axe-core`):** `29` test files / `247` test cases — **PASSED** (`npm test`)
> - **Frontend Production Build:** `next build` (`output: 'standalone'`) — **PASSED**
> - **IoT Simulator Tests:** `12` unit tests — **PASSED** (`cd tools/iot-simulator && npm test`)
> - **CI/CD Status:** Đã thiết lập pipeline GitHub Actions tại [`.github/workflows/ci-cd.yml`](../../.github/workflows/ci-cd.yml) — tự động chạy quét bí mật `Gitleaks`, kiểm thử Backend (`./mvnw test -B`), Frontend (`npm audit`, `lint`, `typecheck`, `vitest`, `next build`) và Simulator (`npm audit`, `npm test`) trên mọi Pull Request & push `main`/`dev`; khi push `main` tự build đa kiến trúc, quét `Trivy` (kèm [`.trivyignore`](../../.trivyignore)) trước khi gắn `:latest` và deploy VPS. Kịch bản nghiệm thu E2E live có thêm [`demo/scripts/verify_rbac_matrix.py`](../../demo/scripts/verify_rbac_matrix.py) (`36` checks) và [`demo/scripts/verify_stomp_zones.mjs`](../../demo/scripts/verify_stomp_zones.mjs) (`12` checks).

---

## 1. Kiểm Thử Backend (`JUnit 5` & `Mockito`) / Backend Test Suite

### Lệnh chạy / Commands
```bash
# Chạy toàn bộ 44 test classes (398 tests)
./mvnw test -B

# Chạy một class cụ thể (ví dụ kiểm tra Alert hoặc Telemetry)
./mvnw test -Dtest=AlertServiceTest
./mvnw test -Dtest=ZoneAccessServiceTest
```

### Phân bổ 44 Lớp Kiểm Thử trong [`src/test/java/`](../../src/test/java/com/example/AIoTLibTQB)
- **`configuration/`**: `ApplicationInitConfigTest`, `CustomJwtDecoderTest`, `JwtAuthenticationEntryPointTest`, `MqttHealthIndicatorTest`, `RateLimitFilterTest`, `StompChannelInterceptorTest`, `TraceIdFilterTest`...
- **`controller/`, `exception/` & `mapper/`**: `AlertControllerTest`, `PermissionControllerTest`, `PublicControllerTest`, `RoleControllerTest`, `TelemetryControllerTest`, `TelemetryOverviewTest`, `GlobalExceptionHandlerTest`, `UserMapperTest`.
- **`service/`**: `AlertServiceTest`, `AlertEmailNotificationServiceTest`, `AlertRuleEngineConsistencyTest`, `AuthenticationServiceTest`, `ComfortScoreServiceTest`, `DeviceMetadataCacheTest`, `DeviceServiceTest`, `DeviceWatchdogServiceTest`, `DiscoveredDeviceServiceTest`, `IntrospectServiceTest`, `LatestTelemetryCacheTest`, `MqttMessageDispatcherServiceTest`, `PermissionServiceTest`, `RealtimePublisherImplTest`, `RoleServiceTest`, `RoomFurnitureTest`, `RoomServiceTest`, `TelemetryConflationServiceTest`, `TelemetrySanitizerServiceTest`, `TelemetryServiceTest`, `UserServiceTest`, `ZoneAccessServiceTest`, `Phase3BackendFixesTest`, `WaveCDomainAndTelemetryFixesTest`...

---

## 2. Kiểm Thử Frontend (`TypeScript`, `Vitest`, `Testing Library`, `axe-core`) / Frontend Test Suite

### Lệnh chạy / Commands
```bash
cd frontend
npm run lint         # Kiểm tra ESLint (0 lỗi / 0 cảnh báo)
npm run typecheck    # Kiểm tra kiểu TypeScript nghiêm ngặt (tsc --noEmit)
npm test             # Chạy 29 Vitest files / 247 tests
npm run build        # Kiểm tra đóng gói Next.js standalone cho Docker
```

### Danh mục 29 Test Files trong [`frontend/src/`](../../frontend/src)
0. `lib/rbac/__tests__/capabilities.test.ts` & `features/zones/__tests__/default-zone.test.ts` — Phân quyền thuần permission (`VIEW_ALL_ZONES`, `EDIT_FURNITURE`) & suy dẫn phân khu chuẩn (`defaultZoneForRoom`).
1. `core-standard.test.ts` — Core HTTP envelope, RBAC `CapabilityMatrix`, error mapping, formatters, `8` lớp dữ liệu heatmap.
2. `floorplan-manager-layout.test.tsx` — Unit test bố cục quản lý & `ManagerSummaryStrip` *(component được giữ trong thư viện; `layout-streamline.test.tsx` đảm bảo `[MAP-01]` giữ tinh gọn trên `/floorplan`)*.
3. `floor-room-tree.test.tsx` — Unit test cây điều hướng WAI-ARIA Tree View (`↑↓←→`, `Home`/`End`, tìm kiếm) *(module độc lập, không gắn trên `/floorplan` theo `[MAP-01]`)*.
4. `furniture-editor.test.tsx` — Kéo thả/xoay/snap lưới, SAT OBB va chạm, ranh giới phòng, Undo/Redo, Kiosk ẩn `IOT_NODE`.
5. `semantic-zoom-declutter.test.tsx` — 3 cấp Semantic Zoom, gom cụm node (`clusterRadiusPx = 28px`, vùng chạm tối thiểu `44px`), chống đè nhãn.
6. `heatmap-color-transition.test.tsx` — Chuyển màu 450ms (`8` lớp heatmap gồm `co2`), Reduced Motion, Low-FPS fallback, bảng màu mù màu & WCAG contrast.
7. `data-reliability.test.tsx` — 4 trạng thái `MEASURED / INTERPOLATED / BLINDSPOT / STALE`.
8. `alert-display-unit.test.tsx`, `alert-map-workflow.test.tsx`, `alert-ux-polish.test.tsx`, `alert-zone-isolation.test.tsx` — Inspector Drawer, workflow 4 bước, phân quyền zone, `axe-core` A11y scan.
9. `time-deeplink-export.test.tsx` — Unit test module `timeAnalysis` (`-1h`, Playback, Typical Day), Deep Link 2 chiều, Export PNG/PDF *(`TimeComparisonBar` không gắn trên `/floorplan` theo `[MAP-01]`)*.
10. `step4-acceptance.test.tsx` — Bộ test nghiệm thu đầu-cuối (kết hợp kiểm toán `axe-core` A11y cho màn hình `/floorplan`).
11. `i18n.test.ts`, `input-focus-and-forms.test.tsx` *(ổn định focus trong `ModalDialog`/`Drawer`, nhập số tầng/ngưỡng thập phân, giữ nháp `RoomSensorPositionPicker`/`ProfilePage`/`AdminDeviceDetailPage`/`FurnitureLayerEditor`, reset nháp modal)*, `layout-streamline.test.tsx`, `phase2c-wave-fixes.test.tsx`, `phase3-wave-fixes.test.tsx`, `phase5-pages.test.tsx`, `phase6-floorplan-kiosk.test.tsx`, `phase6-fixes-and-perf.test.tsx` *(gợi ý hành động 1 dòng, heatmap bitmap cache, bộ lọc `weak-wifi` RSSI, cách ly render `KioskClock`)*, `phase7-auxiliary-pages.test.tsx`, `polygon-editor-ux.test.tsx` *(trình chỉnh sửa polygon 4 lề đệm, hover-only sensor, zoom/fullscreen, mét gắn hướng, đường căn lề kéo cảm biến, hộp thoại `Thoát`/`Hủy`)*, `room-creation.test.tsx`, `sensor-meter-coords.test.tsx`, `streamlined-alert-workflow.test.tsx`, `wave-d-fixes.test.tsx`.

---

## 3. Kiểm Thử Simulator & Nghiệm Thu Thực Địa / Simulator Tests & E2E Acceptance Criteria

```bash
# Chạy 12 unit test của IoT Simulator
cd tools/iot-simulator && npm test
```

| Hạng mục / Scenario | Tiêu chí đạt / Acceptance Target | Cách kiểm chứng / Verification Method |
| :--- | :---: | :--- |
| **Phát hiện trạm mất kết nối** | `OFFLINE <= 120s`; phục hồi `ONLINE <= 5s` | Chạy `--scenario device-dropout` hoặc rút nguồn ESP32-S3; kiểm tra log `DeviceWatchdogService` & `GET /api/v1/alerts`. |
| **Gộp luồng STOMP Conflation** | Nhịp `500ms` (`~2 frames/s/phòng`) | Chạy `--scenario burst`; quan sát WebSocket frames `/ws-aiot` trên DevTools Network tab. |
| **Truy vấn Downsampling `$dateTrunc`** | Đúng bucket & chặn `<= 1000` buckets | Gọi `/api/v1/telemetry/room/{id}/buckets?interval=1h` trong 7 ngày (`168` buckets) và kiểm tra lỗi `7002` khi vượt `1000`. |
| **Xung đột đồng thời Nội thất (`5007`)** | Trả HTTP `409` khi sai `expectedVersion` | Mở 2 tab sửa cùng 1 phòng, lưu tab 1 trước rồi lưu tab 2. |
