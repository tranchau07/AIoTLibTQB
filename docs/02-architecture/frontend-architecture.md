# Kiến Trúc Frontend & Bản Đồ Nhiệt Không Gian 2D / Frontend & 2D Spatial Heatmap Architecture

> **Cơ sở kiểm chứng / Verified From:** [`frontend/src/`](../../frontend/src), [`floorplan/page.tsx`](../../frontend/src/app/%28protected%29/floorplan/page.tsx), [`FloorplanCanvas.tsx`](../../frontend/src/features/floorplan/components/FloorplanCanvas.tsx), [`tqb-floorplan-presets.ts`](../../frontend/src/config/tqb-floorplan-presets.ts), [`tqb-floorplan-presets-upper.ts`](../../frontend/src/config/tqb-floorplan-presets-upper.ts), [`floorplan-hmi.config.ts`](../../frontend/src/config/floorplan-hmi.config.ts), [`furniture-catalog.ts`](../../frontend/src/config/furniture-catalog.ts).

---

## 1. Cấu Trúc Thư Mục & 17 Tuyến Trang App Router / Directory Structure & 17 App Router Routes

```text
frontend/src/
├── app/
│   ├── layout.tsx, page.tsx
│   ├── login/page.tsx                          # Đăng nhập & hiển thị đếm ngược 429
│   ├── kiosk/page.tsx                          # Public Kiosk không cần login (FE-VIZ-09; KioskClock tách riêng)
│   └── (protected)/                            # Bọc bảo vệ qua AppShell
│       ├── dashboard/page.tsx                  # Tổng quan quản lý / overview summary
│       ├── floorplan/page.tsx                  # Không gian HMI Bản đồ nhiệt 2D 10 tầng (3,530 LOC)
│       ├── alerts/page.tsx                     # Trung tâm xử lý cảnh báo toàn tòa nhà + gợi ý 1 dòng
│       ├── rooms/[id]/page.tsx                 # Chi tiết 1 phòng + biểu đồ lịch sử (gồm CO2)
│       ├── telemetry-explorer/page.tsx         # Tra cứu 24h (X-Data-Truncated) & xuất CSV (gồm CO2)
│       ├── profile/page.tsx                    # Hồ sơ cá nhân & đổi mật khẩu
│       ├── settings/page.tsx                   # Cài đặt âm thanh & ngôn ngữ song ngữ VN/EN
│       └── admin/                              # Khu vực quản trị
│           ├── rooms/page.tsx                  # Quản lý phòng & ngưỡng cảnh báo
│           ├── rooms/[id]/polygon/page.tsx     # Biên tập đa giác CAD & vị trí cảm biến theo mét thực
│           ├── devices/page.tsx                # Quản lý thiết bị IoT (bảng gọn 5 cột & lọc sóng yếu < -75 dBm)
│           ├── devices/[id]/page.tsx           # Chi tiết trạm, thẻ Wi-Fi RSSI & cấp lại API Key
│           ├── devices/discovery/page.tsx      # Hàng đợi thiết bị mới phát hiện (Auto-Discovery, poll 15s)
│           ├── users/page.tsx                  # Quản lý tài khoản & assignedZones
│           └── roles/page.tsx                  # Ma trận vai trò & quyền RBAC
├── config/                                     # env.ts, thresholds.ts, floorplan-hmi.config.ts,
│                                               # furniture-catalog.ts (8 loại), tqb-floorplan-presets.ts &
│                                               # tqb-floorplan-presets-upper.ts (96 presets / 10 tầng)
├── features/                                   # 8 slices: alerts (actionHints.ts), auth, devices, floorplan,
│                                               # iam, rooms, telemetry, zones
├── i18n/                                       # Song ngữ đối xứng 1:1: vi.ts, en.ts (61 mã), floorplanMessages.ts
└── lib/
    ├── floorplan/                              # 15 module thuần: coords, polygon, idw, weatherPalette,
    │                                           # clustering, labelLayout, reliability, furnitureGeometry,
    │                                           # timeAnalysis, deepLink, exportReport, floorTreeBuilder,
    │                                           # alertWorkflow, metricTransition, popoverPosition
    ├── http/                                   # client.ts, pagination.ts, refresh-queue.ts, error-mapper.ts
    ├── rbac/                                   # capabilities.ts, scope-parser.ts (+ __tests__)
    ├── realtime/                               # stomp-client.ts (Singleton), use-room-stream.ts
    └── __tests__/                              # 27 suite (+ 2 suite tại rbac & zones = 29 files / 247 tests)
```

---

## 2. Quản Lý Trạng Thái, HTTP Single-Flight & STOMP Singleton / State, HTTP Single-Flight & STOMP Singleton

- **HTTP Client & Single-Flight Refresh ([`client.ts`](../../frontend/src/lib/http/client.ts), [`refresh-queue.ts`](../../frontend/src/lib/http/refresh-queue.ts))**: Mọi API đi qua `unwrapEnvelope` (bắt buộc `code === 1000`, chuẩn hóa `result ?? null`), ánh xạ **61 mã lỗi/trạng thái** song ngữ qua [`i18n/vi.ts`](../../frontend/src/i18n/vi.ts) & [`i18n/en.ts`](../../frontend/src/i18n/en.ts) (`error-mapper.ts`) và đọc header `Retry-After` khi gặp `429`. Khi nhiều request cùng lúc gặp `401`/`1006`, `SingleFlightRefreshCoordinator` gom lại thành đúng 1 lệnh `POST /api/v1/auth/refresh` rồi phát lại kết quả.
- **Bảo mật phiên & Cô lập Staff vs Kiosk ([`auth/store.ts`](../../frontend/src/features/auth/store.ts))**: `accessToken` chỉ lưu trong RAM Zustand; `refreshToken` tách biệt hoàn toàn giữa phiên nhân viên (`sessionStorage['aiot_refresh_token']`) và phiên Kiosk (`localStorage['aiot_kiosk_refresh_token']`). Kênh `BroadcastChannel('aiot_auth_channel')` kiểm tra cả `senderId` lẫn `isKioskSession` để thao tác đăng xuất không bao giờ xóa chéo giữa tab nhân viên và tab Kiosk; kênh `BroadcastChannel('aiot_locale_channel')` đồng bộ ngôn ngữ `VN/EN`. Mọi mutation nhạy cảm chứa `rawApiKey` cấu hình `gcTime: 0`.
- **RBAC UI ([`capabilities.ts`](../../frontend/src/lib/rbac/capabilities.ts))**: Ánh xạ JWT `scope` sang các cờ năng lực thuần permission (`canViewFloorplan`, `canManageRooms`, `canViewDevices`, `canAcknowledgeAlert`, `canEditFurniture`, v.v.); `useAllRoomsQuery(params, enabled)` & `useAllDevicesQuery(params, enabled)` luôn kiểm tra quyền trước khi gọi API.
- **Realtime STOMP Singleton ([`stomp-client.ts`](../../frontend/src/lib/realtime/stomp-client.ts))**: Duy trì tối đa 1 kết nối WebSocket tại `/ws-aiot` (heartbeat `10s/10s`, backoff lũy tiến `5s → 30s`, tối đa `2` lần tự refresh JWT khi broker báo lỗi auth), tự tiêm JWT mới nhất ở `beforeConnect`, tự `resubscribeAll()` & `invalidateQueries` khi reconnect, và chuyển sang HTTP polling `15s` (`TIMING_CONFIG.fallbackPollingMs`) nếu rớt WebSocket.

---

## 3. Kiến Trúc Bản Đồ Nhiệt Không Gian 2D (HMI CAD 1:100 — 10 Tầng) / 2D Spatial Heatmap Architecture

**[VI]** Giao diện `/floorplan` được thiết kế tối giản theo phong cách **HMI/BMS thực tế cho Quản lý Thư viện Tạ Quang Bửu**, sử dụng nền **10 bản vẽ AutoCAD SVG** [`tqb-floor-1.svg` .. `tqb-floor-10.svg`](../../frontend/public/floorplans/) kích thước chuẩn `76.0m × 57.2m` (`TQB_BUILDING_ASPECT_RATIO = 57.2 / 76.0`) và **96 preset phòng** (`F1: 10, F2: 11, F3: 8, F4: 6 [gồm TQB_411 kế thừa TQB_401], F5: 13, F6: 13, F7: 9, F8: 9, F9: 10, F10: 7` trong [`tqb-floorplan-presets.ts`](../../frontend/src/config/tqb-floorplan-presets.ts) & [`tqb-floorplan-presets-upper.ts`](../../frontend/src/config/tqb-floorplan-presets-upper.ts)). Khung thông tầng `ATRIUM_VOID` (`GIẾNG TRỜI`) chỉ hiển thị trên Tầng `2..5`.

**[EN]** The `/floorplan` workspace adopts a streamlined **HMI/BMS design** on top of **10 AutoCAD SVG floorplans** (`tqb-floor-1..10.svg`, `76.0m × 57.2m`, **96 room presets** across Floors 1–10; `ATRIUM_VOID` rendered on Floors 2–5 only) optimized for Library Managers, Technicians, and Kiosk guests.

```mermaid
flowchart LR
    DATA["STOMP 500ms + Furniture 1:100 + CAD 10 Tầng"] --> ANIM["1. Chuyển màu mượt 450ms\n(Giảm hiệu ứng khi Low-FPS / Reduced Motion)"]
    ANIM --> CLIP["2. Cắt khuôn đa giác phòng\n(ctx.save -> boundaryPolygon -> ctx.clip)"]
    CLIP --> DIFF["3. Khuếch tán không gian 8 lớp\n(Adaptive Gaussian RBF + LRU 48 Bitmap)"]
    DIFF --> OVER["4. Lớp phủ chẩn đoán\n(Data Reliability 4 trạng thái + Vòng xung Alert)"]
    OVER --> FURN["5. Lớp Nội thất tỉ lệ 1:100\n(8 loại catalog, ẩn IOT_NODE ở Kiosk)"]
    FURN --> LOD["6. Nền CAD SVG + Semantic Zoom\n(Nhãn LOD 3 cấp + Cụm node + Toolbar 1 hàng)"]
```

### 3.1. Bộ Thành Phần Hoạt Động Trên `/floorplan` & Các Trang Vận Hành / Active Workspace & Admin Components
1. **Thanh công cụ 1 hàng, Zoom mượt tới `8.0x` & Chú giải đóng/mở ([`FloorplanCanvas.tsx`](../../frontend/src/features/floorplan/components/FloorplanCanvas.tsx), [`FloorplanLegend.tsx`](../../frontend/src/features/floorplan/components/FloorplanLegend.tsx), [`coords.ts`](../../frontend/src/lib/floorplan/coords.ts))**:
   - Thanh chọn tầng (`T1..T10`), 8 lớp nhiệt và nút bật nền CAD giữ gọn đúng **1 hàng** (`flex-nowrap` thích ứng `canvasSize.width`); thanh công cụ điều khiển trên canvas (`canvas-toolbar-toggle`) và hộp chú giải nổi (`floorplan-legend-toggle`) đều đóng/mở được tùy ý.
   - Zoom từ `1.0x` đến **`8.0x`** (`ZOOM_CONFIG.maxScale = 8.0`, wheel-at-cursor, touch pinch, pan, `+/−/fit/reset`, fullscreen). **`FloorplanMinimap` đã bị xóa bỏ hoàn toàn**.
   - Theo quyết định tinh gọn **`[MAP-01]`**, `/floorplan` chỉ gắn `FloorplanCanvas`, `FloorplanLegend`, `AlertInspectorDrawer` và `FurnitureLayerEditor` *(các component phụ cũ như `ManagerSummaryStrip.tsx`, `FloorRoomTree.tsx`, `TimeComparisonBar.tsx`, `RoomHoverPopover.tsx` vẫn được giữ trong mã nguồn kèm unit test nhưng **không gắn** lên `/floorplan`)*.
2. **Semantic Zoom 3 cấp & Gom cụm ([`labelLayout.ts`](../../frontend/src/lib/floorplan/labelLayout.ts), [`clustering.ts`](../../frontend/src/lib/floorplan/clustering.ts))**:
   - `Overview` (`scale < 1.25x`): hiện mã phòng và gom cụm node cảm biến khi khoảng cách `< 28px` (`FLOORPLAN_INTERACTION_CONFIG.clusterRadiusPx = 28`; vùng bấm tối thiểu `minTouchTargetPx = 44`).
   - `Intermediate` (`1.25x <= scale < 1.85x`): hiện pill trạng thái và chỉ số chính; tiếp tục gom cụm khi `scale < 1.55x` (`clusterMaxScale = 1.55`) và tách thành từng node đơn lẻ từ **`scale >= 1.55x`**.
   - `Detail` (`scale >= 1.85x`): bung nhãn chi tiết, hiện bàn đọc/nội thất đầy đủ mà không đè nhãn nhờ thuật toán né va chạm 8 hướng (`computeLabelPlacements`).
3. **8 Lớp Dữ liệu, Bảng màu Mù màu & 4 Ký hiệu hình học ([`weatherPalette.ts`](../../frontend/src/lib/floorplan/weatherPalette.ts))**:
   - 8 lớp: `comfortScore`, `noiseAvg`, `temperature`, `humidity`, `lux`, `pm2_5`, `co2`, `wifiRssi` (Kiosk hiển thị 7 lớp, ẩn `wifiRssi`).
   - Mọi trạng thái luôn kết hợp màu sắc với ký hiệu hình học (`●` Tốt / Bình thường, `▲` Lưu ý, `◆` Cảnh báo, `○` Không dữ liệu) kèm kiểm chứng tương phản WCAG (`getWcagContrastRatio`) và giả lập mù màu (`simulateColorVisionDeficiency`).
4. **Lớp Độ tin cậy Dữ liệu 4 trạng thái ([`reliability.ts`](../../frontend/src/lib/floorplan/reliability.ts))**: Phân loại điểm lưới và phòng thành `MEASURED` (`fieldPresence >= 0.55`), `INTERPOLATED` (`0.25..0.55`), `BLINDSPOT` (`< 0.25` hoặc offline) và `STALE` (**`> 2 phút`**, đồng bộ `TIMING_CONFIG.staleTelemetryMs = 120_000ms` với Backend Watchdog).
5. **Alert Inspector Drawer & Gợi ý Hành động 1 Dòng ([`AlertInspectorDrawer.tsx`](../../frontend/src/features/floorplan/components/AlertInspectorDrawer.tsx), [`actionHints.ts`](../../frontend/src/features/alerts/actionHints.ts), [`alertWorkflow.ts`](../../frontend/src/lib/floorplan/alertWorkflow.ts))**: Panel trượt cho phép xem tuổi sự cố, gợi ý hành động 1 dòng cho admin theo loại phòng/chỉ số (đồng bộ cùng `AlertBellPopover` và `/alerts`), gán người xử lý, nhập ghi chú, nhãn kết luận và chuyển trạng thái `NEW → ACKNOWLEDGED → IN_PROGRESS → RESOLVED` kèm snooze tùy chọn.
6. **Biên tập Nội thất Tỉ lệ 1:100 ([`FurnitureLayerEditor.tsx`](../../frontend/src/features/floorplan/components/FurnitureLayerEditor.tsx), [`furnitureGeometry.ts`](../../frontend/src/lib/floorplan/furnitureGeometry.ts))**: Danh mục **8 loại vật thể** tại [`furniture-catalog.ts`](../../frontend/src/config/furniture-catalog.ts) (`5` loại chính trên thanh chọn: `DESK`, `CHAIR`, `BENCH`, `BOOKSHELF`, `COUNTER` + `3` loại kế thừa/kỹ thuật: `PC_TERMINAL`, `IOT_NODE`, `DOOR`); hỗ trợ kéo thả, xoay, snap lưới, căn hàng, Undo/Redo, kiểm tra OBB va chạm & cột kết cấu trước khi `PUT /api/v1/rooms/{id}/furniture`.
7. **Deep Link URL, Trình Biên Tập Đa Giác & UX Quản Trị**:
   - **Deep Link ([`deepLink.ts`](../../frontend/src/lib/floorplan/deepLink.ts))**: Đồng bộ tham số URL (`floor`, `roomId`, `deviceId`, `hardwareId`, `alertId`, `layer`, `scale`, `tx`, `ty`, v.v.).
   - **Trình biên tập Đa giác & Cảm biến ([`admin/rooms/[id]/polygon/page.tsx`](../../frontend/src/app/%28protected%29/admin/rooms/%5Bid%5D/polygon/page.tsx))**: Đệm 4 phía, nhãn cảm biến chỉ hiện khi hover, zoom `1x–5x` / pan / fit / fullscreen, tọa độ mét thực gắn hướng (Tây/Bắc thay vì `0–1`), đường gióng căn lề ngang/dọc theo mét khi kéo cảm biến (`sensor-alignment-guides`), và nút `Thoát` kèm hộp thoại cảnh báo mất nháp (`polygon-exit-dialog`).
   - **Bảng Thiết bị tối giản 5 cột ([`admin/devices/page.tsx`](../../frontend/src/app/%28protected%29/admin/devices/page.tsx))**: Gọn không tràn ngang (`Thiết bị` kèm `hardwareId`, `Phòng`, `Kết nối`, `Wi-Fi (dBm)`, `Thao tác`), đẩy toàn bộ cấu hình chi tiết & xoay API Key vào `/admin/devices/[id]`.
   - **Ổn định Focus & Form ([`primitives.tsx`](../../frontend/src/components/ui/primitives.tsx), [`Drawer.tsx`](../../frontend/src/components/ui/Drawer.tsx))**: Lưu `onClose`/`closable` qua ref nên `ModalDialog`/`Drawer` chỉ chạy effect focus khi `[open]` thay đổi và không giành focus khi đang gõ; chống refetch nền ghi đè nháp trên `/profile`, `/admin/devices/[id]` và `/admin/rooms/[id]/polygon`.
8. **Chế độ Kiosk (`FE-VIZ-09`)**: Trên `/kiosk`, gọi API `/api/v1/public/**`, ẩn toàn bộ `IOT_NODE` qua `filterVisibleFurnitureItems`, không tải `DeviceResponse` (`EMPTY_DEVICES`), ổn định callback (`handleSelectRoom`), tách riêng [`KioskClock`](../../frontend/src/app/kiosk/page.tsx) (1Hz) để không làm re-render canvas mỗi giây, hỗ trợ `?locked=1` / `NEXT_PUBLIC_KIOSK_LOCKED=true`, và tổng hợp `AnonymousMicroZone` (kèm `co2`) cho sinh viên tìm bàn đọc.
9. **Tối ưu Hiệu năng Render Canvas ([`weatherPalette.ts`](../../frontend/src/lib/floorplan/weatherPalette.ts), [`FloorplanCanvas.tsx`](../../frontend/src/features/floorplan/components/FloorplanCanvas.tsx))**: `HEATMAP_BITMAP_CACHE` (`MAX_HEATMAP_CACHE_ENTRIES = 48`, thu hồi bộ nhớ trực tiếp bằng `canvas.width = 0; canvas.height = 0` khi evict) lưu sẵn offscreen canvas đã pre-bake blur (không cache giữa chừng lúc đang chuyển màu `450ms`); `FloorplanCanvas` bọc `React.memo(FloorplanCanvasInner)` và gom cập nhật `hoverCursorPx` qua `requestAnimationFrame` (`>= 8px` delta & `needsCursorTooltip`).
