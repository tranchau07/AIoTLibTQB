# Kiến Trúc Backend (Spring Boot & Java 21) / Backend Architecture

> **Cơ sở kiểm chứng / Verified From:** [`src/main/java/com/example/AIoTLibTQB/`](../../src/main/java/com/example/AIoTLibTQB) — **144 tệp Java chính**: `18` lớp cấu hình, `10` controllers (`56` handler methods), `31` tệp service, `21` document/sub-document models (`11` `@Document` collections + `10` embedded), `9` repositories, `60` mã lỗi trong `ErrorCode`, `9` tác vụ `@Scheduled` *(Java `21`, Spring Boot `3.5.16`, Tomcat `10.1.63`, Jackson `2.21.9`)*.

---

## 1. Cấu Trúc Gói Mã Nguồn / Package Topology

```text
src/main/java/com/example/AIoTLibTQB/
├── AIoTLibTQBApplication.java         # Entry point (@EnableScheduling, @EnableAsync, @EnableMongoAuditing)
├── configuration/                     # 18 lớp: SecurityConfig, TraceIdFilter, RequestBodySizeLimitFilter,
│                                      # RateLimitFilter, RateLimitProperties, CustomJwtDecoder,
│                                      # JwtAuthenticationEntryPoint, MqttConfig, MqttProperties,
│                                      # MqttHealthIndicator, WebSocketConfig, StompChannelInterceptor,
│                                      # StompSessionRegistry, MongoTimeSeriesInitConfig, AsyncConfig,
│                                      # ApplicationInitConfig, AlertConfiguration, ZoneProperties
├── controller/                        # 10 REST Controllers (/api/v1/* — 56 handler methods)
├── document/                          # 11 MongoDB @Document collections + 10 embedded records (21 lớp)
├── dto/
│   ├── mqtt/                          # TelemetryPayload, StatusPayload, DeviceCommandPayload (3)
│   ├── request/                       # 19 Bean-validated request DTOs
│   └── response/                      # 19 ApiResponse / PageResponse / Domain DTOs
├── enums/                             # AlertSeverity, AlertStatus, AlertType, AlertWorkflowStatus,
│                                      # ErrorCode (60), Permission (16), Role (7), RoomType (3)
├── exception/                         # AppException, GlobalExceptionHandler
├── mapper/                            # 3 MapStruct mappers (User, Role, Permission; Room & Device build thủ công)
├── repository/                        # 9 Spring Data MongoRepository interfaces
└── service/                           # 31 lớp: MQTT dispatch, Sanitizer, ComfortScore, Alert FSM, Email,
                                       # Rollup (TelemetryRollupService), Presets (TqbPresetColumnsRegistry),
                                       # ZoneAccess, Watchdog, Conflation, FurnitureGeometryValidator...
```

> **Lưu ý về Java 21 Virtual Threads:** `spring.threads.virtual.enabled` **không** bật toàn cục cho Tomcat HTTP trong `application.yaml`. Virtual Threads được sử dụng tường minh ở 3 luồng nền/I/O: (1) `MqttConfig.mqttInboundChannel()` (`Executors.newVirtualThreadPerTaskExecutor()`), (2) `MqttMessageDispatcherService.triggerAdapterReconnectAsync()` (`Thread.startVirtualThread`), và (3) `TelemetryRollupService.catchUpOnStartup()`. Mọi cache tra cứu phòng (`AlertRuleEngine.resolveRoomContext`, `ComfortScoreService.resolveRoomType`, `RealtimePublisherImpl.isPublicRoomVisible`) đều dùng mẫu không giữ khóa `synchronized` (`getIfPresent` → truy vấn DB → `put`) để tránh ghim carrier thread Java 21.

---

## 2. Pipeline Thu Nạp MQTT & Điều Tiết Tải / MQTT Ingestion Pipeline & Backpressure

**[VI]** Mọi gói tin đến từ `devices/+/telemetry` và `devices/+/status` được xử lý bất đồng bộ trên **Java 21 Virtual Threads** (`Executors.newVirtualThreadPerTaskExecutor()` trong [`MqttConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java)) rồi đi qua [`MqttMessageDispatcherService`](../../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java):

**[EN]** All MQTT frames arriving on `devices/+/telemetry` and `devices/+/status` execute on **Java 21 Virtual Threads** (`MqttConfig`) and flow through [`MqttMessageDispatcherService`](../../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java):

1. **Tracing (`traceId` MDC), Regex Routing, Anti-Spoofing, Rate Limit & Dedup**:
   - Gắn `MDC.put("traceId", "mqtt-<8hex>")` (dọn trong `finally`); HTTP dùng [`TraceIdFilter`](../../src/main/java/com/example/AIoTLibTQB/configuration/TraceIdFilter.java) đọc/phát `X-Request-Id`.
   - Khớp nghiêm ngặt `^devices/([A-Za-z0-9_.-]{3,64})/(telemetry|status)$`; từ chối ngay nếu `hardwareId` trong payload khác `{hardwareId}` trên topic. [`TelemetryPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java) & [`StatusPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java) gắn `@JsonIgnoreProperties(ignoreUnknown = true)`.
   - Giới hạn tốc độ theo từng thiết bị bằng Bucket4j (burst `60`, nạp `10 gói/s`, Caffeine `10.000` entries) và chống trùng lặp QoS 1 bằng `telemetryDedupCache` (`60s`, tối đa `50.000` khóa `hardwareId:timestampMs:sha256_8B`).
2. **Zero-DB-Hit Device Lookup, Auto-Discovery & Stale LWT Guard**:
   - Tra cứu thiết bị qua `DeviceMetadataCache` (Caffeine `30 phút`, tối đa `10.000`, không negative-cache); nếu chưa tồn tại, đẩy vào `DiscoveredDeviceService` (Caffeine `10 phút`, tối đa `1.000`) cho gói `telemetry` hoặc `status="online"` (bỏ qua `offline` của thiết bị lạ); bỏ qua nếu `isActive == false`.
   - Với gói `status="offline"` / LWT, `isStaleOfflineStatus` chặn gói LWT đến muộn nếu thiết bị vừa hoạt động trong vòng `5 giây` (`LWT_RECENT_ACTIVITY_GUARD`).
3. **Device Recovery & Throttled `lastSeenAt` / `lastWifiRssi`**:
   - Nếu thiết bị nằm trong danh sách offline RAM (`DeviceWatchdogService`), khôi phục tức thời `ONLINE` và tự đóng cảnh báo `DEVICE_OFFLINE`.
   - Cập nhật `lastSeenAt` và (nếu gói tươi `!isStalePacket`) `lastWifiRssi` (`[-120, 0] dBm`) vào MongoDB tối đa 1 lần / **`30s`** / thiết bị nhờ `lastSeenThrottleCache` (Caffeine `10,000` entries).
4. **3-Layer Sanitizer ([`TelemetrySanitizerService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java)) & Stale Packet Handling**:
   - **Lớp 1 — Giới hạn vật lý**: Chuẩn hiện hành `v1.3.0` & Simulator ưu tiên gửi cặp `noise_avg ∈ [30, 110]` dBA + `noise_peak ∈ [30, 130]` dBA *(vẫn hỗ trợ tương thích ngược trường đơn `noise ∈ [30, 130]` với aliases `sound`/`db`/`dBA`)*, `PM ∈ [0, 1000]`, `temp ∈ [0, 60]`, `humidity ∈ [0, 100]`, `lux ∈ [0, 65535]`, `co2 ∈ [300, 5000]` ppm *(kiểm tra im lặng `trackOutOfBounds = false`, không kích hoạt `SENSOR_MALFUNCTION`)*.
   - **Lớp 2 — Cửa sổ trượt âm học & Forward-fill 30s**: Khi nhận trường legacy `noise`, `NoiseSlidingWindow` (`30s`, tối đa `1,000` mẫu/thiết bị) tính `noiseAvg` (trần `110.0`) và `noisePeak = max(noise, noiseAvg)`; tự bù giá trị gần nhất trong vòng `30s` khi trường cảm biến bị `null` (**ngoại trừ `noisePeak` không bao giờ forward-fill**, và giá trị khác `null` nhưng OOB trả `null` không forward-fill). Với gói trễ `isStalePacket` (`> 60s` hoặc `is_replay` không timestamp), gọi `sanitize(..., updateLiveCaches = false)` và bỏ qua đánh giá cảnh báo.
   - **Lớp 3 — Timestamp & Guard**: Tự phân giải Unix epoch giây (10 số) hoặc mili-giây (13 số), kẹp mốc `< 2020-01-01` hoặc vượt tương lai `> 60s` về `Instant.now()`; hủy gói tin nếu toàn bộ chỉ số rỗng sau làm sạch.
5. **MongoDB Write Semaphore, Manual QoS 1 ACK & Monotonic Latest Cache**:
   - Ghi vào `telemetry_records` qua `Semaphore(30, true)` (timeout `3000ms`, luôn giải phóng trong `finally`). Backend bật `manualAcks = true` (hỗ trợ cả Paho `SimpleAcknowledgment` lẫn `AcknowledgmentCallback`): nếu ghi DB lỗi đơn lẻ thì **không ACK** và gỡ khóa dedup để Broker giữ gói QoS 1; khi số gói chưa ACK chạm ngưỡng `UNACKED_RECONNECT_THRESHOLD = 10`, Virtual Thread tự recycle inbound adapter (cooldown `15s`) với `cleanSession = false` để phát lại.
   - Với gói tươi (`!isStalePacket`), cập nhật [`LatestTelemetryCacheImpl`](../../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java) qua `cache.compute` đơn điệu theo `timestamp` (`ACTIVE_NODE_WINDOW = 5m`).

---

## 3. Thuật Toán Điểm Tiện Nghi Thư Viện (LCS) / Library Comfort Score (LCS) Algorithm

Hiện thực tại [`ComfortScoreService`](../../src/main/java/com/example/AIoTLibTQB/service/ComfortScoreService.java) với 2 nguyên lý cốt lõi:

### 3.1. Tái phân bổ trọng số động theo loại phòng / Dynamic Re-weighting by `RoomType`

| `RoomType` | Âm học ($W_{\text{acoustic}}$) | Không khí PM2.5 ($W_{\text{air}}$) | Nhiệt ẩm ($W_{\text{thermal}}$) | Ánh sáng ($W_{\text{light}}$) | Trọng tâm chuẩn |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `STUDY_ROOM` | `0.35` | `0.30` | `0.20` | `0.15` | ANSI/ASA S12.60, EN 12464-1, ASHRAE 55 |
| `BOOK_STORAGE` | `0.05` | `0.30` | `0.50` | `0.15` | ISO 11799, IFLA *(ưu tiên nhiệt ẩm bảo quản sách)* |
| `CIRCULATION_HALL` | `0.20` | `0.30` | `0.25` | `0.25` | Cân bằng phục vụ sảnh bạn đọc |

Nếu một hoặc nhiều cảm biến vắng mặt (`null`), trọng số khả dụng được chuẩn hóa lại theo công thức $w_i' = \frac{W_i}{\sum_{j \in \text{available}} W_j}$ để điểm tổng vẫn phản ánh đúng thang `0–100`.

### 3.2. Công thức Thùng gỗ Liebig (Non-linear Gating Formula)

$$S_{\text{weighted}} = \sum_{i \in \text{available}} w_i' \cdot S_i, \qquad S_{\min} = \min_{i \in \text{available}} S_i$$

$$\text{bottleneckRatio} = \operatorname{clamp}\left(\frac{S_{\min}}{S_{\text{weighted}}}, 0, 1\right), \qquad \text{LCS} = \operatorname{clamp}\Big(S_{\text{weighted}} \cdot (0.30 + 0.70 \cdot \text{bottleneckRatio}),\, 0,\, 100\Big)$$

**[VI]** Khi một yếu tố tụt sâu (VD: ồn `80 dBA` khiến $S_{\text{acoustic}} = 0$), `bottleneckRatio = 0` kéo điểm LCS tổng tối đa chỉ còn `30%` của phần trung bình có trọng số — ngăn hiện tượng "lấy điểm đẹp che khuyết điểm nghiêm trọng".  
**[EN]** When a single dimension collapses (e.g. $S_{\text{acoustic}} = 0$), `bottleneckRatio = 0` caps total LCS at `30%` of the weighted sum — preventing healthy metrics from masking critical discomfort.

### 3.3. Bảng phân hạng 5 mức / 5-Tier Grading

| Hạng (`grade`) | Ngưỡng điểm `overall` | Ý nghĩa vận hành / Operational Meaning |
| :--- | :---: | :--- |
| **`Platinum`** | `>= 90.0` | Xuất sắc / Optimal conditions |
| **`Gold`** | `75.0 – 89.9` | Tốt / Good |
| **`Silver`** | `60.0 – 74.9` | Trung bình — cần lưu ý / Moderate (Attention) |
| **`Bronze`** | `45.0 – 59.9` | Kém — cần can thiệp / Poor |
| **`Poor`** | `< 45.0` *(hoặc `null`)* | Rất xấu / Critical discomfort |

---

## 4. Động Cơ Cảnh Báo, Watchdog & Gộp Luồng / Alert FSM, Watchdog & Conflation

### 4.1. Chín Tiến Trình Nền Định Kỳ (`@Scheduled`, Pool `4` threads `aiot-sched-*`) / 9 Scheduled Background Jobs

| Service & Method | Tần suất / Schedule | Trách nhiệm / Responsibility |
| :--- | :--- | :--- |
| [`TelemetryConflationService#conflateAndPublish`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetryConflationService.java) | `${app.telemetry.conflation-ms:500}` (`500ms` = `2Hz`) | Gom `ConcurrentHashMap<roomId, TelemetryResponse>` và phát qua WebSocket STOMP tới `/topic/rooms/{id}/telemetry` và `/topic/public/rooms/{id}/telemetry` khi chữ ký thay đổi. |
| [`DeviceWatchdogService#scanOfflineDevices`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceWatchdogService.java) | `15,000ms` (`15s`) | Phát hiện thiết bị `isActive=true` mất tin `> 2 phút` (`lastSeenAt < now - 2m` hoặc `null`), đánh dấu `OFFLINE` trong DB, xóa cache phòng, kích hoạt `DEVICE_OFFLINE` (`HIGH`) và tự đóng cảnh báo môi trường cũ *(đồng bộ hoàn toàn với `DeviceService.ONLINE_THRESHOLD_MINUTES = 2L`)*. |
| [`StompSessionRegistry#evictExpiredOrRevokedSessions`](../../src/main/java/com/example/AIoTLibTQB/configuration/StompSessionRegistry.java) | `30,000ms` (`30s`) | Tái kiểm tra JWT các phiên WebSocket STOMP đang mở và đóng cưỡng bức (`CloseStatus.POLICY_VIOLATION`) nếu token hết hạn hoặc bị thu hồi. |
| [`AlertRuleEngine#sweepStaleFsmMetrics`](../../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java) | `30,000ms` (`30s`) | Giải phóng trạng thái FSM môi trường nếu một kênh cảm biến ngừng cập nhật quá `2 phút` (`STALE_METRIC_RESOLVE_WINDOW`). |
| [`AlertRuleEngine#sweepRecoveredUnconfirmedAlerts`](../../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java) | `60,000ms` (`60s`) | Tự động chốt `AUTO_STABILIZED` các cảnh báo đã có nhân sự nhận ca (`IN_PROGRESS`) và cảm biến đã hồi phục (`sensorRecovered = true`) quá `15 phút` (`CONFIRM_GRACE_WINDOW`). |
| [`AlertEmailNotificationService#scanUnacknowledgedHighAlerts`](../../src/main/java/com/example/AIoTLibTQB/service/AlertEmailNotificationService.java) | `60,000ms` (`60s`) | Leo thang email (chạy trên `@Async("mailExecutor")`) cho các cảnh báo `HIGH` vẫn `FIRING` quá `high-escalation-minutes` (`10 phút`). |
| [`TelemetryRollupService#rollupHourly`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetryRollupService.java) | Cron `0 5 * * * *` (phút `:05` hàng giờ) | Tổng hợp `$dateTrunc` + `$merge` cửa sổ 2 giờ gần nhất từ `telemetry_records` vào `telemetry_hourly` (TTL `365 ngày`). |
| [`TelemetryRollupService#rollupDaily`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetryRollupService.java) | Cron `0 15 0 * * *` (`00:15 UTC` hàng ngày) | Tổng hợp 2 ngày gần nhất vào `telemetry_daily` (TTL `5 năm`), phục vụ truy vấn dài hạn `TelemetryService#queryBucketsHybrid`. |
| [`AuthenticationService#cleanExpiredTokens`](../../src/main/java/com/example/AIoTLibTQB/service/AuthenticationService.java) | Cron `0 0 2 * * ?` (`02:00` hàng ngày) | Dọn phụ trợ các JWT hết hạn trong `invalidated_tokens` (song song TTL index `expireAfter="0s"`). |

### 4.2. Luật Cảnh Báo FSM, Lệnh LED & Leo Thang Email / Alert FSM, LED Commands & Email Escalation
- **Ngưỡng & Anti-Flapping ([`AlertRuleEngine`](../../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java))**:
  - Thời gian xác nhận: `PENDING_WINDOW = 30s` (`NOISE_TIER1_LED_WINDOW = 60s` với cảnh báo `NOISE_EXCEEDED` tại `STUDY_ROOM` & `CIRCULATION_HALL`); Thời gian hồi phục: `HYSTERESIS_WINDOW = 60s`.
  - Xung ồn đỉnh kép (`NOISE_PEAK`): kích hoạt **tức thời (`CRITICAL`, xuyên qua `Snooze`)** nếu `noisePeak >= 85.0 dBA`; hoặc `HIGH` nếu `3` xung vượt `noisePeakMax` trong vòng `60s` (giãn cách xung tối thiểu `3s`).
  - Đánh giá đủ cả **nhiệt độ cao (`TEMPERATURE`) lẫn nhiệt độ thấp (`TEMPERATURE_LOW`)**, cùng độ ẩm (`HUMIDITY_HIGH`/`HUMIDITY_LOW`) trên `BOOK_STORAGE` và các phòng cấu hình ngưỡng độ ẩm tường minh.
  - Deadbands hồi phục: Âm học `2.0 dBA`, Nhiệt độ `0.8 °C`, Độ ẩm `2.0 %RH`, `PM2.5` `5.0 µg/m³`.
  - Chống rung Offline `30s` (`OFFLINE_FLAP_WINDOW`), tự đóng metric stale sau `2 phút`, gộp sự cố cấp phòng (`ReentrantLock[256]` + `@Version` tối đa 3 lần retry), và Snooze mặc định `15 phút` (`0–240 phút`) sau khi đóng thủ công.
  - Tự động đọc cấu hình ngưỡng riêng từng phòng từ `RoomThresholdConfig` (cache Caffeine `10 phút`, không gọi DB bên trong `cache.get` loader; Frontend hiển thị gợi ý hành động 1 dòng qua [`actionHints.ts`](../../frontend/src/features/alerts/actionHints.ts)).
  - Điều khiển LED cục bộ qua [`DeviceCommandPublisherImpl`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java): phát lệnh `"SET_LED_STATE"` (`WARN_PULSE`, `CRITICAL_BLINK`, `STAFF_DISPATCHED`, `NORMAL`) tới `devices/{hardwareId}/command` (`QoS = 1`, `retained = false`, chống trùng trạng thái qua Caffeine `lastSentLedStatesCache` `24h`).
  - Bất biến Threading: Toàn bộ tính trạng FSM nằm trong `fsmMap.compute(...)` thuần RAM; thao tác DB (`alertRepository.save`), MQTT outbound và STOMP (`realtimePublisher.publishAlert`) luôn chạy **bên ngoài lock** để tránh ghim Virtual Threads.
- **Email SMTP Escalation ([`AlertEmailNotificationService`](../../src/main/java/com/example/AIoTLibTQB/service/AlertEmailNotificationService.java) + [`AsyncConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/AsyncConfig.java))**:
  - Kích hoạt khi `app.alert.email.enabled=true` và có `JavaMailSender`; chạy bất đồng bộ trên pool `@Async("mailExecutor")` (core `2`, max `4`, queue `200`) để không làm đứng các `@Scheduled` khác.
  - Gửi email mở sự cố tức thì cho `CRITICAL`; gửi nhắc leo thang cho `HIGH` quá `10 phút` chưa ACK; gửi email `[ĐÃ KHẮC PHỤC - RESOLVED]` khi đóng sự cố; gửi ẩn danh sách người nhận qua `Bcc` (`setTo(fromAddress)`).
  - Cooldown mở sự cố theo phòng (`roomCooldownCache`, `cooldown-minutes: 30`, `CRITICAL` vượt qua cooldown của mức thấp hơn); người nhận gồm tài khoản đang hoạt động có email hợp lệ và quyền `VIEW_ALL_ZONES` + nhân sự phụ trách zone (`assignedZones`, trừ tài khoản chỉ có role `DEVICE`).
