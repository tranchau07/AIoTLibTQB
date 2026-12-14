# Giải Thích Chi Tiết Cơ Chế Hoạt Động — Chức Năng Discovered Device (Auto-Discovery)

Tài liệu này giải thích từng bước, từ dễ hiểu đến chi tiết kỹ thuật trong mã nguồn, cách chức năng **Discovered Device (Thiết bị mới phát hiện)** hoạt động trong hệ thống **AIoTLibTQB**.

---

## 1. Hiểu nhanh trong 1 phút: Tại sao cần chức năng này?

Khi triển khai hàng chục nút cảm biến ESP32 tại thư viện, sẽ rất bất tiện nếu kỹ thuật viên phải lên web gõ tay từng mã phần cứng (`hardwareId`) trước khi cắm điện, nhưng cũng **rất nguy hiểm** nếu để bất kỳ thiết bị lạ nào gửi dữ liệu lên là tự động tạo bản ghi trong cơ sở dữ liệu (dễ gây rác DB, sai phòng đọc, sai cảnh báo).

**Discovered Device** là "phòng chờ trung gian" nằm giữa hai thái cực đó:

1. Kỹ thuật viên chỉ cần cấp tài khoản kết nối MQTT cho mạch ESP32 mới và cắm điện.
2. Mạch bắt đầu phát gói tin MQTT lên hệ thống.
3. Backend kiểm tra trong MongoDB thấy `hardwareId` này **chưa được đăng ký** → **không lưu dữ liệu đo vào DB**, mà tạm ghi tên nó vào một **hàng đợi trên RAM** (tồn tại tối đa **10 phút**).
4. Quản trị viên (`ADMIN` hoặc `LIBRARIAN`) mở trang `/admin/devices/discovery` thấy ngay mạch vừa cắm điện hiện lên cùng cường độ sóng Wi-Fi và số gói tin đã gửi.
5. Quản trị viên bấm **Cấp phát (Claim)** → chọn tên, phòng đọc, phân khu, chấm vị trí `(posX, posY)` trên sơ đồ phòng → lưu.
6. Ngay lập tức: thiết bị được lưu vào MongoDB, biến mất khỏi hàng đợi chờ, và **từ gói MQTT kế tiếp trở đi**, dữ liệu của nó đi thẳng vào Dashboard, Bản đồ 2D, Kiosk và Hệ thống cảnh báo.

---

## 2. Phân biệt 2 tầng xác thực (Điểm dễ gây nhầm lẫn nhất)

Nhiều người mới đọc thường thắc mắc: *"Thiết bị chưa đăng ký thì sao kết nối được MQTT? Và API Key hiện ra lúc duyệt dùng để làm gì?"*

Hệ thống tách bạch **2 tầng độc lập**:

| Tầng | Dùng để làm gì? | Thông tin xác thực | Nơi lưu trữ |
| :--- | :--- | :--- | :--- |
| **Tầng 1: Kết nối mạng IoT (MQTT Broker)** | Cho phép mạch ESP32 kết nối vào Mosquitto và gửi/nhận tin trên đúng topic của chính nó | `username = hardwareId` + `password` MQTT (tạo bằng `deploy/mqtt-device-user.sh add <hardwareId>`) | `/mosquitto/data/password.txt` + `mosquitto/config/acl.conf` |
| **Tầng 2: Quản lý nghiệp vụ (Backend & MongoDB)** | Xác định mạch này thuộc **phòng nào, phân khu nào, tọa độ nào** và có được phép ghi telemetry/kích hoạt cảnh báo hay không | Bản ghi trong collection `devices` của MongoDB | MongoDB (`devices`) |
| **Kênh phụ: HTTP REST Fallback** | Dành cho thiết bị gọi API REST lấy JWT và gửi heartbeat (`POST /api/v1/devices/authenticate`, `POST /api/v1/devices/{id}/heartbeat`) | **One-Time API Key** sinh ra lúc bấm Cấp phát (lưu dạng hash BCrypt trong `devices.apiKeyHash`) | MongoDB (`devices.apiKeyHash`) |

> **Lưu ý quan trọng:**
> - **One-Time API Key** hiện ra sau khi duyệt trên Web UI **KHÔNG phải** là mật khẩu đăng nhập Mosquitto MQTT.
> - Một thiết bị xuất hiện ở **Discovered Device** nghĩa là: nó **đã qua Tầng 1** (có tài khoản Mosquitto và kết nối được Broker), nhưng **chưa có ở Tầng 2** (chưa được khai báo trong MongoDB).

---

## 3. Kiến trúc tổng quan & Sơ đồ luồng dữ liệu

```mermaid
flowchart LR
    ESP["Mạch ESP32 mới\n(đã có user Mosquitto)"]
    MQ["Mosquitto Broker\n(allow_anonymous false,\nACL theo %u)"]
    DISP["MqttMessageDispatcherService\n(Kiểm tra topic, anti-spoof,\nrate-limit, tra cache)"]
    MCACHE["DeviceMetadataCache\n(Caffeine 30p -> MongoDB)"]
    QUEUE["DiscoveredDeviceService\n(Hàng đợi RAM: Caffeine\nmax 1.000, TTL 10 phút)"]
    DB["MongoDB\n(devices + telemetry)"]
    API["DeviceController\nGET /api/v1/devices/discovered\nPOST /api/v1/devices/register"]
    UI["Web UI\n/admin/devices/discovery\n(Poll mỗi 15 giây)"]

    ESP -->|"MQTT QoS 1\ndevices/{id}/status\ndevices/{id}/telemetry"| MQ
    MQ --> DISP
    DISP --> MCACHE
    MCACHE -->|"Không có trong DB\n(Unregistered)"| QUEUE
    MCACHE -->|"Đã có & isActive=true"| DB
    QUEUE --> API
    API -->|"Danh sách chờ"| UI
    UI -->|"Bấm Cấp phát (Claim)\nchọn phòng, zone, (posX, posY)"| API
    API -->|"Lưu Device mới\n+ sinh API Key"| DB
    API -->|"removeDiscovered(hardwareId)"| QUEUE
```

---

## 4. Ví dụ thực tế từng giây (Walkthrough một vòng đời hoàn chỉnh)

Giả sử bạn chuẩn bị lắp một cảm biến mới có mã phần cứng là **`ESP32_TQB_411_NEW`** vào phòng đọc `TQB_411`.

### Bước 1 (`T = 0s`): Cấp tài khoản MQTT ở Broker và cắm điện mạch

Quản trị hạ tầng chạy lệnh cấp tài khoản trên Mosquitto:

```bash
./deploy/mqtt-device-user.sh add ESP32_TQB_411_NEW
```

Script [mqtt-device-user.sh](../../deploy/mqtt-device-user.sh) sẽ ghi cặp `ESP32_TQB_411_NEW:<hash-password>` vào `/mosquitto/data/password.txt` và gửi tín hiệu `SIGHUP` để Mosquitto nạp lại cấu hình mà không ngắt kết nối các mạch khác.

Nhờ quy tắc ACL trong [acl.conf](../../mosquitto/config/acl.conf):

```text
pattern write devices/%u/telemetry
pattern write devices/%u/status
pattern read  devices/%u/command
```

Khi mạch `ESP32_TQB_411_NEW` kết nối với `username = ESP32_TQB_411_NEW`, Broker chỉ cho phép nó ghi vào đúng 2 topic `devices/ESP32_TQB_411_NEW/status` và `devices/ESP32_TQB_411_NEW/telemetry`.

---

### Bước 2 (`T = 2s`): Mạch gửi gói `status: "online"` đầu tiên

Mạch gửi JSON lên topic `devices/ESP32_TQB_411_NEW/status`:

```json
{
  "hardware_id": "ESP32_TQB_411_NEW",
  "status": "online",
  "reason": "power_on",
  "firmware_version": "1.3.0"
}
```

Backend nhận gói tại `MqttMessageDispatcherService.dispatch()` ([MqttMessageDispatcherService.java](../../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java)) và chạy qua các cửa kiểm soát theo đúng thứ tự:

1. **Khớp định dạng Topic**: kiểm tra regex `^devices/([A-Za-z0-9_.-]{3,64})/status$` → trích xuất `topicHardwareId = "ESP32_TQB_411_NEW"`.
2. **Parse JSON & Anti-Spoofing**: đọc `StatusPayload` và xác minh `payload.hardware_id` **không rỗng và phải trùng tuyệt đối** với `topicHardwareId`. Nếu lệch (ví dụ sai chữ hoa/thường hoặc cố tình giả mạo ID mạch khác) → hủy gói tin, **không đưa vào Discovery**.
3. **Rate Limit theo thiết bị**: mỗi `hardwareId` có 1 Bucket4j riêng (sức chứa burst `60`, nạp lại `10 gói/giây`). Nếu mạch gửi quá ngưỡng → bỏ qua gói tin.
4. **Kiểm tra trạng thái hợp lệ**: chỉ chấp nhận `"online"` hoặc `"offline"` (không phân biệt hoa/thường).
5. **Tra cứu thiết bị qua `DeviceMetadataCache`**:
   - Tìm trong Caffeine Cache (TTL 30 phút). Không có → truy vấn `deviceRepository.findByHardwareId("ESP32_TQB_411_NEW")`.
   - MongoDB trả về rỗng (`Optional.empty()`). Lưu ý: cache **không** lưu negative cache (không cache kết quả `null`), nên ngay khi thiết bị được đăng ký sau này, gói tiếp theo sẽ đọc thấy ngay từ DB.
6. **Ghi nhận vào hàng đợi Discovery**:
   - Vì `metadata == null` và `!isOffline` (`status` là `"online"`), Backend gọi:
     ```java
     discoveredDeviceService.recordDiscovered("ESP32_TQB_411_NEW", null);
     ```
   - Trả về `shouldAck = true` để ACK gói QoS 1 với Mosquitto (tránh Broker gửi lại mãi).

Lúc này, trong RAM của `DiscoveredDeviceService` xuất hiện 1 mục:

| Trường | Giá trị tại `T = 2s` |
| :--- | :--- |
| `hardwareId` | `"ESP32_TQB_411_NEW"` |
| `firstSeenAt` | `T = 2s` |
| `lastSeenAt` | `T = 2s` |
| `messageCount` | `1` |
| `lastWifiRssi` | `null` (vì gói `status` không có trường RSSI) |

---

### Bước 3 (`T = 5s`): Mạch gửi gói `telemetry` đầu tiên (có sóng Wi-Fi)

Mạch gửi JSON lên topic `devices/ESP32_TQB_411_NEW/telemetry`:

```json
{
  "hardware_id": "ESP32_TQB_411_NEW",
  "timestamp": 1796974200000,
  "wifi_rssi": -62,
  "data": {
    "acoustics": { "noise_avg": 45.2, "noise_peak": 56.0 },
    "air_quality": { "pm2_5": 14.5 },
    "environment": { "temperature": 25.1, "humidity": 54.0, "lux": 420.0 }
  }
}
```

Backend đi vào `handleTelemetryMessage()`:

1. Kiểm tra regex `^devices/([A-Za-z0-9_.-]{3,64})/telemetry$`, kiểm tra Anti-Spoofing (`topicHardwareId == payload.hardware_id`) và Rate Limit Bucket4j.
2. **Lọc `wifi_rssi`** qua `sanitizeWifiRssi()`: giá trị phải nằm trong khoảng `[-120, 0]`, ngoài khoảng sẽ bị đưa về `null`. Với `-62` → hợp lệ.
3. **Tra cứu `DeviceMetadataCache`**: vẫn trả về `null` (chưa có trong MongoDB).
4. **Cập nhật hàng đợi Discovery & hủy dữ liệu đo**:
   - Gọi `discoveredDeviceService.recordDiscovered("ESP32_TQB_411_NEW", -62)`.
   - Hàm `cache.asMap().compute(...)` thấy entry đã tồn tại nên **cập nhật tại chỗ**:
     - Giữ nguyên `firstSeenAt = T = 2s`.
     - Cập nhật `lastSeenAt = T = 5s` (đồng thời **reset đồng hồ hết hạn 10 phút** của Caffeine vì đây là thao tác ghi mới).
     - Tăng `messageCount` từ `1` lên `2`.
     - Vì `wifiRssi = -62 != null` → cập nhật `lastWifiRssi = -62`.
   - **Dừng xử lý tại đây**: không chuẩn hóa cảm biến, không lưu vào collection `telemetry_records`, không tính Comfort Score, không chạy Alert FSM. Trả `true` để ACK gói QoS 1.

> **Chi tiết tinh tế:** Nếu ở giây thứ 8 mạch lại gửi một gói `status: "online"` (có `wifiRssi = null`), `DiscoveredDeviceService` kiểm tra `if (wifiRssi != null)` trước khi gán nên giá trị `-62 dBm` **vẫn được giữ lại**, không bị ghi đè mất.

---

### Bước 4 (`T = 10s`): Quản trị viên mở màn hình `/admin/devices/discovery`

1. **Kiểm tra quyền ở Frontend**:
   - Mục menu **"Thiết bị mới"** trên thanh điều hướng ([AppShell.tsx](../../frontend/src/components/layout/AppShell.tsx)) và nút trên trang `/admin/devices` chỉ hiển thị khi người dùng có capability `canManageDevices` (tương ứng authority `MANAGE_DEVICES` trong JWT).
   - Nếu người dùng không có quyền mà gõ thẳng URL `/admin/devices/discovery`, trang sẽ không gọi API và hiển thị màn hình `ForbiddenState`.
2. **Tự động gọi API định kỳ (Polling 15 giây)**:
   - Hook `useDiscoveredDevicesQuery(canManageDevices)` trong [queries.ts](../../frontend/src/features/devices/queries.ts) gọi `GET /api/v1/devices/discovered` với `refetchInterval: 15000` (15 giây/lần), kèm nút **Làm mới** để gọi ngay lập tức.
3. **Backend phản hồi**:
   - `DeviceController.getDiscovered()` và `DiscoveredDeviceService.getDiscoveredDevices()` cùng kiểm tra `@PreAuthorize("hasAuthority('MANAGE_DEVICES')")`.
   - Gọi `cache.cleanUp()` để loại các mục đã quá hạn 10 phút.
   - Chuyển sang danh sách `DiscoveredDeviceResponse`, sắp xếp **giảm dần theo `lastSeenAt`** (thiết bị vừa phát tín hiệu gần nhất nằm trên cùng).
4. **Hiển thị trên bảng giao diện**:
   - Cột **Hardware ID**: `ESP32_TQB_411_NEW` (font monospace).
   - Cột **Wi-Fi RSSI**: phân loại theo [thresholds.ts](../../frontend/src/config/thresholds.ts):
     - `>= -67 dBm`: **Mạnh** (màu xanh `ok`)
     - `-75` đến `-68 dBm`: **Trung bình** (màu vàng `warn`)
     - `< -75 dBm`: **Yếu** (màu đỏ `danger`)
     - `null`: `--` (trạng thái trống `empty`)
   - Cột **Phát hiện lần đầu**: ngày giờ đầy đủ của `firstSeenAt`.
   - Cột **Gói tin cuối**: thời gian tương đối (ví dụ *"vài giây trước"*, tự cập nhật lại mỗi 15 giây bằng `nowTick`).
   - Cột **Số gói tin**: `messageCount` (tăng dần khi mạch vẫn đang phát tin).
   - Cột **Thao tác**: nút **Cấp phát**.

---

### Bước 5 (`T = 20s`): Bấm "Cấp phát" (Claim) và hoàn tất đăng ký

1. **Mở Modal cấp phát** ([discovery/page.tsx](../../frontend/src/app/%28protected%29/admin/devices/discovery/page.tsx)):
   - `hardwareId` được khóa cứng (`disabled` + `readOnly`) đúng bằng `"ESP32_TQB_411_NEW"`.
   - `name` gợi ý sẵn bằng `hardwareId` (có thể đổi thành tên dễ nhớ, ví dụ *"Cảm biến P411 - Bàn 9"*).
   - `deviceType` mặc định `ESP32_MULTI_SENSOR` (còn có `GATEWAY`, `OTHER`).
   - `roomId` chọn phòng đọc; `zoneId` (bắt buộc) được tự động gợi ý dựa trên zone phổ biến nhất của các thiết bị đang có trong phòng đó (`defaultZoneForRoom`).
   - `RoomSensorPositionPicker` hiển thị mặt bằng phòng kèm các cảm biến anh em đang có (chỉ tải danh sách thiết bị khi modal mở để tiết kiệm request) cho phép kéo/chấm chính xác tọa độ `(posX, posY)` trong phạm vi `[0.0, 1.0]`.
2. **Gửi yêu cầu đăng ký**:
   - Frontend gọi `POST /api/v1/devices/register` với `DeviceRegistrationRequest`.
   - `DeviceService.register()` ([DeviceService.java](../../src/main/java/com/example/AIoTLibTQB/service/DeviceService.java)) thực hiện:
     1. Kiểm tra `hardwareId` đã tồn tại trong MongoDB chưa.
     2. Kiểm tra quyền truy cập zone/phòng (`ZoneAccessService`) và xác nhận nếu có `roomId` thì phòng đó tồn tại và khớp `zoneId`.
     3. Tạo bản ghi `Device` mới với `isActive = true`.
     4. Sinh `rawApiKey` (UUID 32 ký tự hex), băm bằng BCrypt lưu vào `apiKeyHash`.
     5. Lưu vào MongoDB (`deviceRepository.save(device)`).
     6. **Xóa thiết bị khỏi hàng đợi Discovery**:
        ```java
        discoveredDeviceService.removeDiscovered(saved.getHardwareId());
        ```
     7. Trả `DeviceRegistrationResponse` gồm thông tin thiết bị, `rawApiKey` và `alreadyExisted = false`.
3. **Phản hồi trên giao diện**:
   - Mutation `useRegisterDeviceMutation` có cấu hình **`gcTime: 0`** (không lưu `rawApiKey` trong cache bộ nhớ React Query) và gọi `invalidateQueries({ queryKey: ['devices'] })` để bảng Discovery tự tải lại và ẩn thiết bị vừa cấp phát.
   - Mở hộp thoại [OneTimeKeyDialog.tsx](../../frontend/src/features/devices/components/OneTimeKeyDialog.tsx) hiển thị `rawApiKey` **duy nhất 1 lần**:
     - Nút **Sao chép** tự động xóa clipboard sau **60 giây**.
     - Nút **Đóng** bị khóa cho đến khi người dùng tick xác nhận đã lưu khóa; khi đóng gọi `registerMutation.reset()` để xóa bản rõ khóa khỏi bộ nhớ state.

---

### Bước 6 (`T = 25s` trở đi): Chuyển sang luồng hoạt động chính thức

Ở gói `telemetry` tiếp theo của `ESP32_TQB_411_NEW`:

1. `MqttMessageDispatcherService` hỏi `DeviceMetadataCache.get("ESP32_TQB_411_NEW")`.
2. Cache miss → đọc MongoDB → **tìm thấy bản ghi `Device` mới vừa lưu** (đã có `id`, `roomId`, `zoneId`, `isActive = true`) → nạp vào `DeviceMetadataCache` trong 30 phút.
3. Gói tin đi thẳng qua toàn bộ pipeline chính thức: chống trùng QoS 1 → làm sạch dữ liệu (`TelemetrySanitizerService`) → cập nhật trạng thái `ONLINE` / `lastSeenAt` / `lastWifiRssi` → tính điểm tiện nghi (`ComfortScoreService`) → lưu vào collection time-series `telemetry_records` → đánh giá cảnh báo FSM (`AlertService`) → cập nhật `LatestTelemetryCache` → phát WebSocket STOMP realtime lên Dashboard, Bản đồ 2D và Kiosk.

---

## 5. Sơ đồ tuần tự (Sequence Diagram)

```mermaid
sequenceDiagram
    actor Tech as Kỹ thuật viên
    participant ESP as Mạch ESP32
    participant MQ as Mosquitto Broker
    participant Disp as MqttMessageDispatcherService
    participant Cache as DeviceMetadataCache + MongoDB
    participant Disc as DiscoveredDeviceService (RAM 10m)
    actor Admin as Admin / Thủ thư
    participant UI as Web UI (/admin/devices/discovery)
    participant DevSvc as DeviceService

    Tech->>MQ: deploy/mqtt-device-user.sh add ESP32_NEW
    Tech->>ESP: Nạp hardwareId & cấp nguồn
    ESP->>MQ: PUBLISH devices/ESP32_NEW/status (online)
    MQ->>Disp: Chuyển tiếp gói tin
    Disp->>Cache: get("ESP32_NEW")
    Cache-->>Disp: Optional.empty()
    Disp->>Disc: recordDiscovered("ESP32_NEW", null)

    ESP->>MQ: PUBLISH devices/ESP32_NEW/telemetry (wifi_rssi: -62)
    MQ->>Disp: Chuyển tiếp gói tin
    Disp->>Cache: get("ESP32_NEW")
    Cache-->>Disp: Optional.empty()
    Disp->>Disc: recordDiscovered("ESP32_NEW", -62)
    Note over Disp: Không lưu telemetry vào MongoDB

    loop Poll mỗi 15 giây
        UI->>Disc: GET /api/v1/devices/discovered (MANAGE_DEVICES)
        Disc-->>UI: [ESP32_NEW, rssi=-62, count=2, ...]
    end

    Admin->>UI: Bấm Cấp phát -> chọn Phòng, Zone, (posX, posY)
    UI->>DevSvc: POST /api/v1/devices/register
    DevSvc->>Cache: Lưu Device mới vào MongoDB (isActive=true)
    DevSvc->>Disc: removeDiscovered("ESP32_NEW")
    DevSvc-->>UI: DeviceRegistrationResponse (rawApiKey hiện 1 lần)
    UI-->>Admin: Mở OneTimeKeyDialog + làm mới danh sách

    ESP->>MQ: PUBLISH devices/ESP32_NEW/telemetry (gói kế tiếp)
    MQ->>Disp: Chuyển tiếp gói tin
    Disp->>Cache: get("ESP32_NEW")
    Cache-->>Disp: DeviceMetadata (roomId, zoneId, isActive=true)
    Note over Disp: Đi vào pipeline Telemetry, Alert & Realtime chính thức
```

---

## 6. Sơ đồ quyết định khi Backend nhận gói MQTT

Sơ đồ dưới đây tóm tắt chính xác **khi nào một gói tin rơi vào Discovered Device và khi nào không**:

```mermaid
flowchart TD
    IN["Nhận gói MQTT tại dispatch()"] --> REGEX{"Topic khớp\ndevices/{id}/telemetry\nhoặc /status?"}
    REGEX -->|"Không\n(ID chứa ký tự lạ / <3 / >64)"| DROP1["Bỏ qua gói tin"]
    REGEX -->|"Có"| SPOOF{"payload.hardware_id\n== topicHardwareId?"}
    SPOOF -->|"Không"| DROP2["Chặn Anti-Spoofing\n(log WARN, ACK)"]
    SPOOF -->|"Có"| RATE{"Qua Bucket4j\nRate Limit?"}
    RATE -->|"Vượt ngưỡng"| DROP3["Chặn Rate Limit\n(log WARN, ACK)"]
    RATE -->|"Hợp lệ"| LOOKUP{"Có trong\nDeviceMetadataCache\nhoặc MongoDB?"}

    LOOKUP -->|"Không có\n(Thiết bị chưa đăng ký)"| TYPE{"Loại gói tin?"}
    TYPE -->|"telemetry"| REC1["Ghi DiscoveredDeviceService\n(kèm wifiRssi hợp lệ [-120..0])\nKHÔNG lưu telemetry DB"]
    TYPE -->|"status = online"| REC2["Ghi DiscoveredDeviceService\n(wifiRssi = null)"]
    TYPE -->|"status = offline / LWT"| DROP4["Bỏ qua\n(Không làm nhiễu Discovery)"]

    LOOKUP -->|"Có trong DB"| ACTIVE{"isActive == true?"}
    ACTIVE -->|"false (Bị vô hiệu hóa)"| DROP5["Từ chối gói tin\n(KHÔNG vào Discovery)"]
    ACTIVE -->|"true"| NORMAL["Xử lý Telemetry / Status chính thức"]
```

---

## 7. Các trường hợp đặc biệt & Giới hạn vận hành

| Tình huống | Hệ thống xử lý thế nào? | Lý do thiết kế / Lưu ý |
| :--- | :--- | :--- |
| **Mạch chưa có tài khoản Mosquitto** | Bị Mosquitto từ chối ngay ở bước `MQTT CONNECT`, **không bao giờ hiện** trên `/admin/devices/discovery`. | Bảo mật broker (`allow_anonymous false`). Cần chạy `deploy/mqtt-device-user.sh add <hardwareId>` trước. |
| **Thiết bị lạ gửi `status: "offline"` (LWT)** | Bị bỏ qua hoàn toàn, không ghi vào hàng đợi. | Tránh rác hàng đợi khi mạch vừa mất kết nối hoặc phát LWT cũ. |
| **Thiết bị ngừng gửi tin quá 10 phút** | Tự động biến mất khỏi danh sách. | Caffeine cấu hình `expireAfterWrite(Duration.ofMinutes(10))`. |
| **Hơn 1.000 thiết bị lạ gửi tin cùng lúc** | Cache chỉ giữ tối đa `1.000` phần tử. | Chống cạn bộ nhớ RAM (OOM) nếu xảy ra bão kết nối. |
| **Thiết bị đã đăng ký nhưng bị tắt (`isActive = false`)** | Gói tin bị từ chối, **không** quay lại Discovery. | Phân biệt rõ "chưa cấp phát" với "đã cấp phát nhưng bị khóa". |
| **Xóa thiết bị trong MongoDB nhưng quên thu hồi user MQTT** | Ở gói `telemetry` hoặc `status: "online"` kế tiếp, thiết bị sẽ **tự xuất hiện lại** trong Discovery. | Cần chạy thêm `deploy/mqtt-device-user.sh revoke <hardwareId> --kick` như cảnh báo log trong `DeviceService.delete()`. |
| **Hai quản trị viên bấm Cấp phát cùng 1 `hardwareId`** | Người đầu tiên tạo thành công và nhận `rawApiKey`. Nếu người thứ hai gửi sau khi bản ghi đã có trong DB, API trả về bản ghi hiện hữu với `alreadyExisted = true` và `rawApiKey = null`. | Cơ chế idempotent trên `DeviceService.register()`; nếu xảy ra trùng đúng cùng mili-giây, unique index `hardwareId` của MongoDB chặn ghi trùng. |
| **Khởi động lại (Restart) Backend** | Toàn bộ hàng đợi Discovery trên RAM bị xóa trắng. | Không có vấn đề lớn vì thiết bị đang hoạt động sẽ tự hiện lại ở gói MQTT tiếp theo. Tuy nhiên, nếu scale ngang nhiều instance Backend sau này sẽ cần chuyển hàng đợi sang Redis dùng chung. |
| **Muốn ẩn/xóa thủ công 1 mục đang chờ trên UI** | Hiện **chưa có** API hoặc nút xóa thủ công. | Chỉ tự hết hạn sau 10 phút im lặng hoặc biến mất sau khi cấp phát. |

---

## 8. Bản đồ mã nguồn (Code Map) để tra cứu nhanh

| Thành phần | Tệp nguồn | Điểm quan trọng |
| :--- | :--- | :--- |
| **Cấu hình Broker & ACL** | [mosquitto.conf](../../mosquitto/config/mosquitto.conf), [acl.conf](../../mosquitto/config/acl.conf), [mqtt-device-user.sh](../../deploy/mqtt-device-user.sh) | `allow_anonymous false`, ACL `devices/%u/*`, script cấp/thu hồi user MQTT |
| **Cấu hình MQTT Backend** | [MqttProperties.java](../../src/main/java/com/example/AIoTLibTQB/configuration/MqttProperties.java), [MqttConfig.java](../../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java) | Subscribe `devices/+/telemetry` và `devices/+/status` với QoS 1, `manualAcks = true` |
| **Bộ phân phối & phát hiện** | [MqttMessageDispatcherService.java](../../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java) | `handleStatusMessage` (dòng 299–307, 363–369), `handleTelemetryMessage` (dòng 400–408), `sanitizeWifiRssi` (dòng 687–692) |
| **Cache tra cứu thiết bị** | [DeviceMetadataCacheImpl.java](../../src/main/java/com/example/AIoTLibTQB/service/DeviceMetadataCacheImpl.java) | Caffeine 30 phút, không cache kết quả miss (`null`) |
| **Hàng đợi Discovery (RAM)** | [DiscoveredDeviceService.java](../../src/main/java/com/example/AIoTLibTQB/service/DiscoveredDeviceService.java) | Caffeine max `1_000`, TTL `10m`; `recordDiscovered`, `getDiscoveredDevices`, `removeDiscovered` |
| **API & DTO** | [DeviceController.java](../../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java), [DiscoveredDeviceResponse.java](../../src/main/java/com/example/AIoTLibTQB/dto/response/DiscoveredDeviceResponse.java) | `GET /api/v1/devices/discovered`, `POST /api/v1/devices/register` |
| **Đăng ký & gỡ khỏi hàng đợi** | [DeviceService.java](../../src/main/java/com/example/AIoTLibTQB/service/DeviceService.java) | `register()` -> `createNewDevice()` gọi `discoveredDeviceService.removeDiscovered(...)` |
| **Phân quyền RBAC** | [ApplicationInitConfig.java](../../src/main/java/com/example/AIoTLibTQB/configuration/ApplicationInitConfig.java) | Quyền `MANAGE_DEVICES` cấp cho `ADMIN` và `LIBRARIAN` |
| **Frontend API & Polling** | [api.ts](../../frontend/src/features/devices/api.ts), [queries.ts](../../frontend/src/features/devices/queries.ts) | `devicesApi.listDiscovered()`, `useDiscoveredDevicesQuery` (`refetchInterval: 15000`), `useRegisterDeviceMutation` (`gcTime: 0`) |
| **Giao diện Discovery & Claim** | [discovery/page.tsx](../../frontend/src/app/%28protected%29/admin/devices/discovery/page.tsx), [OneTimeKeyDialog.tsx](../../frontend/src/features/devices/components/OneTimeKeyDialog.tsx), [RoomSensorPositionPicker.tsx](../../frontend/src/features/devices/components/RoomSensorPositionPicker.tsx) | Bảng danh sách, phân loại Wi-Fi RSSI, Modal cấp phát + chọn tọa độ, Dialog hiển thị API Key 1 lần |
| **Unit Test kiểm chứng** | [DiscoveredDeviceServiceTest.java](../../src/test/java/com/example/AIoTLibTQB/service/DiscoveredDeviceServiceTest.java), [MqttMessageDispatcherServiceTest.java](../../src/test/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherServiceTest.java), [phase7-auxiliary-pages.test.tsx](../../frontend/src/lib/__tests__/phase7-auxiliary-pages.test.tsx) | Kiểm thử ghi nhận, cộng dồn, xóa hàng đợi, chặn LWT/ID sai, render UI |
