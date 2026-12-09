# Đặc Tả Phần Cứng IoT & Giao Thức MQTT / IoT Hardware & MQTT Protocol Specification

> **Đối tượng đọc / Audience:** Kỹ sư Phần cứng / Firmware (ESP32-S3) & Kỹ sư Hệ thống IoT.  
> **Cơ sở kiểm chứng / Verified From:** [`MqttConfig.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java), [`MqttMessageDispatcherService.java`](../../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java), [`TelemetrySanitizerService.java`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java), [`TelemetryPayload.java`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java), [`StatusPayload.java`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java), [`DeviceCommandPayload.java`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/DeviceCommandPayload.java), [`DeviceCommandPublisherImpl.java`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java), [`LatestTelemetryCacheImpl.java`](../../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java), [`mosquitto.conf`](../../mosquitto/config/mosquitto.conf), [`acl.conf`](../../mosquitto/config/acl.conf), [`docker-compose.yml`](../../docker-compose.yml), [`DeviceController.java`](../../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java).

---

## 1. Kiến Trúc Trạm Đo ESP32-S3 & Cụm Cảm Biến / ESP32-S3 Node & Sensor Suite

**[VI]** Thông số phần cứng tham chiếu của trạm đo thực địa (khớp với dải kiểm định của [`TelemetrySanitizerService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java)):  
**[EN]** Reference hardware specification for deployed ESP32-S3 nodes aligned with server-side physical validation bounds:

- **MCU**: ESP32-S3 (Dual-core Xtensa LX7 @ 240 MHz, Wi-Fi 2.4 GHz 802.11 b/g/n; khuyến nghị 8 MB Octal PSRAM nếu đệm offline store-and-forward).
- **Cụm cảm biến & dải giá trị hợp lệ bắt buộc / Sensor Suite & Valid Physical Bounds**:

| Cảm biến / Sensor | Giao tiếp / Bus | Trường JSON (`@JsonAlias`) | Đơn vị / Unit | Dải hợp lệ `[Min, Max]` | Quy tắc firmware / Firmware Rule |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **INMP441** *(MEMS Mic)* | I2S DMA 24-bit | `noise` (`sound`, `db`, `dBA`) **hoặc** `noise_avg` (`noiseAvg`) + `noise_peak` (`noisePeak`) | `dBA` | `noise`: `[30.0, 130.0]`<br>`noiseAvg`: `[30.0, 110.0]`<br>`noisePeak`: `[30.0, 130.0]` | **Cấm gửi `0`**. Gửi `noise` tức thời thì Server tự tính `noiseAvg` cửa sổ trượt `30s` (trần `110.0`) & `noisePeak`; `noise_peak` không bao giờ được forward-fill. |
| **Sensirion SPS30** | UART / I2C | `pm1_0` (`pm1`), `pm2_5` (`pm25`), `pm4_0` (`pm4`), `pm10` | `µg/m³` | `[0.0, 1000.0]` | Không gửi mã lỗi âm (`-1`). |
| **Sensirion SHT30/31** | I2C (`0x44`/`0x45`) | `temperature`, `humidity` | `°C`, `%RH` | `[0.0, 60.0]` °C<br>`[0.0, 100.0]` %RH | Đổi về độ C; gửi %RH thang `0–100` (không gửi `0.0–1.0`). |
| **ROHM BH1750 / VEML7700** | I2C (`0x23`/`0x10`) | `lux` | `Lux` | `[0.0, 65535.0]` | Loại bỏ giá trị tràn thanh ghi lỗi cảm biến trước khi gửi. |
| **Sensirion SCD40 / NDIR CO₂** | I2C | `co2` (`CO2`, `co2_ppm`) *(trong `data.environment`)* | `ppm` | `[300.0, 5000.0]` | Trường tùy chọn. Nếu ngoài `[300.0, 5000.0]` (vd `0` lúc warm-up), [`TelemetrySanitizerService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java) bỏ qua âm thầm (`trackOutOfBounds = false`) và **không** phát `SENSOR_MALFUNCTION`; khuyến nghị bỏ key hoặc gửi `null` khi cảm biến chưa sẵn sàng. |
| **ESP32 Wi-Fi Core** | Internal | `wifi_rssi` (`wifiRssi`) | `dBm` | Số nguyên âm (vd `-58`) | Lưu vào cả `telemetry_records.wifiRssi` và `devices.lastWifiRssi` (cập nhật tiết chế mỗi `30s` trên gói tươi); hiển thị trên bản đồ heatmap `wifiRssi` và trang `/admin/devices` (kèm lọc sóng yếu `< -75 dBm`). |

- **Định danh & tính mở rộng của [`TelemetryPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java)**:
  - `hardware_id` hỗ trợ `@JsonAlias({"hardwareId", "device_id", "deviceId"})` trên cả [`TelemetryPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java) và [`StatusPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java).
  - [`TelemetryPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java) và các lớp lồng nhau (`TelemetryData`, `AcousticsData`, `AirQualityData`, `EnvironmentData`) đều gắn `@JsonIgnoreProperties(ignoreUnknown = true)`, nên các trường phần cứng chưa hỗ trợ hoặc mở rộng ngoài đặc tả (ví dụ `ups`) được bỏ qua an toàn mà không gây lỗi parse JSON.

---

## 2. Kết Nối MQTT Broker, ACL & Quy Tắc Chống Giả Mạo / MQTT Broker, ACL & Anti-Spoofing

| Tham số / Parameter | Giá trị bắt buộc / Required Value | Chi tiết kỹ thuật / Technical Notes |
| :--- | :--- | :--- |
| **Protocol & Port** | **MQTT v3.1.1 over TCP :1883** | [`docker-compose.yml`](../../docker-compose.yml) bind `"${MQTT_BIND_HOST:-0.0.0.0}:1883:1883"` (mặc định `0.0.0.0` cho kết nối ESP32 qua LAN; đặt `MQTT_BIND_HOST=127.0.0.1` nếu chỉ mở loopback). Không bật ẩn danh (`allow_anonymous false`); [`mosquitto.conf`](../../mosquitto/config/mosquitto.conf) giới hạn `max_packet_size 65536`, `max_connections 200`, `max_inflight_messages 20`, `max_queued_messages 1000`, `max_keepalive 300`. |
| **Authentication & ACL** | `username = <hardwareId>` | [`acl.conf`](../../mosquitto/config/acl.conf): thiết bị bị cô lập chặt theo `%u`: chỉ `write devices/%u/telemetry`, `write devices/%u/status`, `read devices/%u/command`. [`docker-compose.yml`](../../docker-compose.yml) nạp sẵn `aiot_backend`, `admin` và `26` `DEV_ID` mẫu (chưa có tài khoản onboarding chung trong `acl.conf`). |
| **Client ID** | Duy nhất mỗi trạm (vd `node_<hardwareId>`) | Tránh 2 mạch đá phiên nhau khỏi Broker. |
| **QoS, Retain & Keep-Alive** | `QoS = 1`, `retain = false`, `keepalive = 30s` | Không bật `retain` để tránh phát lại gói tin cũ khi backend kết nối lại. |
| **Anti-Spoofing** | `topic.{hardwareId} === payload.hardware_id` | Server từ chối gói tin nếu `hardware_id` trong JSON lệch với `{hardwareId}` trên topic (kể cả hoa/thường). |
| **Auto-Discovery** | Plug-and-Play (Caffeine cache `10` phút, tối đa `1,000` thiết bị) | Mạch chưa đăng ký khi gửi `telemetry` hoặc `status` lên MQTT được [`DiscoveredDeviceService`](../../src/main/java/com/example/AIoTLibTQB/service/DiscoveredDeviceService.java) ghi nhận (`lastWifiRssi`, `messageCount`) và trả tại `GET /api/v1/devices/discovered`. |

---

## 3. Hợp Đồng JSON Payloads & Chuẩn Thời Gian / JSON Payloads & Timestamps

### 3.1. Telemetry (`devices/{hardwareId}/telemetry`)
```json
{
  "hardware_id": "ESP32_ROOM_101",
  "timestamp": 1728543600000,
  "wifi_rssi": -58,
  "data": {
    "acoustics": { "noise": 45.2 },
    "air_quality": { "pm1_0": 9.2, "pm2_5": 15.6, "pm4_0": 19.3, "pm10": 22.4 },
    "environment": { "temperature": 24.8, "humidity": 52.5, "lux": 460.0, "co2": 580.0 }
  }
}
```
- **Định dạng âm học (`acoustics`)**:
  - **Chuẩn hiện hành (`main` — Firmware & Simulator):** Thiết bị chỉ gửi mức độ ồn tức thời `"noise"` (aliases `@JsonAlias`: `"sound"`, `"db"`, `"dBA"`, dải hợp lệ `[30.0, 130.0]` dBA). [`TelemetrySanitizerService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java) tự động tính trung bình trượt `noiseAvg` trong cửa sổ **`30s`** (tối đa `1,000` mẫu/thiết bị, trần `110.0` dBA) và tính `noisePeak = max(noise, noiseAvg)` tại Server.
  - **Tương thích ngược (Legacy fallback):** Nếu payload **không có** `"noise"` (`in.getNoise() == null`), Server vẫn chấp nhận cặp `"noise_avg"` (`[30.0, 110.0]`) và `"noise_peak"` (`[30.0, 130.0]`). Nếu gửi đồng thời cả hai, nhánh `"noise"` luôn được ưu tiên xử lý.
- **Quy tắc Payload**: Bắt buộc bọc trong object `"data"` và có ít nhất 1 chỉ số hợp lệ; không gửi `NaN` / `Infinity` hoặc mã lỗi giả (`-1`, `-999`, `0 dBA`). Nếu 1 cảm biến hỏng tạm thời, bỏ qua key đó — server có bộ đệm **Forward-fill 30s** cho các trường trừ `noise_peak`. Riêng `env.co2` ngoài dải `[300.0, 5000.0]` bị bỏ qua âm thầm (`trackOutOfBounds = false`), không phát cảnh báo `SENSOR_MALFUNCTION`; cập nhật `lastSeenAt` và `lastWifiRssi` xuống collection `devices` được tiết chế tối đa 1 lần / **`30s`** / thiết bị.
- **`timestamp` & Gói tin trễ (`isStalePacket`)**:
  - Chuẩn Unix Epoch UTC — tự nhận diện **10 chữ số (giây)** hoặc **13 chữ số (mili-giây)**; nếu chưa đồng bộ NTP có thể bỏ qua trường này để Server gắn `Instant.now()` (gói tin `pre-2020` hoặc vượt tương lai `> 60s` cũng bị kẹp về `Instant.now()`).
  - Nếu gói tin có `timestamp` cũ hơn giờ server **trên `60s`** (`isStalePacket == true` trong [`MqttMessageDispatcherService`](../../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java)):
    - Sanitize ở chế độ `updateLiveCaches = false` (không ghi vào `fieldCache`/`noiseWindowCache` đang phục vụ live) và vẫn lưu lịch sử vào `telemetry_records` (`Semaphore(30, true)`, timeout `3000ms`).
    - Bỏ qua đánh giá `evaluateSensorHealth` & `evaluateTelemetry` (không nổ cảnh báo), không ghi đè `Device.lastWifiRssi`, và không cập nhật [`LatestTelemetryCacheImpl`](../../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java).
    - Ngoài ra, [`LatestTelemetryCacheImpl#putRoomTelemetry`](../../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java) dùng `cache.compute` kiểm tra đơn điệu theo `timestamp` để chặn mọi gói cũ ghi đè bản ghi mới hơn.
- **Chu kỳ gửi khuyến nghị**: Phát đều đặn (`0.5s` – `30s`, tối đa `<= 60s`) để không kích hoạt Watchdog offline (`> 120s`).

### 3.2. Status & Last Will and Testament (`devices/{hardwareId}/status`)
- **Khi kết nối thành công (`online`)**:
  ```json
  {
    "hardware_id": "ESP32_ROOM_101",
    "status": "online",
    "reason": "power_on",
    "firmware_version": "1.2.0",
    "uptime_seconds": 15,
    "timestamp": 1728543600000
  }
  ```
- **LWT (`offline`)** *(đăng ký trong `mqtt.connect()`, Will QoS `1`, Will Retain `false`)*:
  ```json
  { "hardware_id": "ESP32_ROOM_101", "status": "offline", "reason": "lwt" }
  ```
- **Lưu ý deserialize [`StatusPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java)**: Hỗ trợ alias `hardware_id` (`hardwareId`, `device_id`, `deviceId`), `firmware_version` (`firmwareVersion`), `uptime_seconds` (`uptimeSeconds`), nhưng **không** gắn `@JsonIgnoreProperties(ignoreUnknown = true)` như `TelemetryPayload` — firmware chỉ gửi đúng các trường đã đặc tả trên kênh `status`.

### 3.3. Command (`devices/{hardwareId}/command`) — `SET_LED_STATE`
- Firmware cần `subscribe` `devices/{hardwareId}/command` (hoặc tương ứng `%u` theo ACL) để nhận lệnh điều khiển đèn LED cảnh báo từ [`DeviceCommandPublisherImpl`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java) (`QoS = 1`, `retained = false`):
  ```json
  {
    "command": "SET_LED_STATE",
    "hardware_id": "ESP32_ROOM_101",
    "led_state": "WARN_PULSE",
    "reason": "TIER1_NOISE_AVG_PENDING",
    "measured_value": 68.5,
    "threshold_value": 65.0,
    "timestamp": 1728543600000
  }
  ```
  *(Các trường `null` như `measured_value`/`threshold_value` khi tắt cảnh báo được bỏ qua nhờ `@JsonInclude(NON_NULL)` trên [`DeviceCommandPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/DeviceCommandPayload.java).)*
- **4 trạng thái `led_state` (`DeviceCommandPublisher`) & phạm vi kích hoạt ([`AlertRuleEngine`](../../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java))**:
  - Hiện Server phát lệnh LED cục bộ cho cảnh báo `NOISE_EXCEEDED` tại phòng `STUDY_ROOM` và `CIRCULATION_HALL` (`supportsLocalLedForAlert`):
    - `WARN_PULSE`: Kích hoạt ở Tier 1 sau `NOISE_TIER1_LED_WINDOW = 60s` duy trì vượt ngưỡng hoặc cảnh báo ồn chưa đạt `CRITICAL`.
    - `CRITICAL_BLINK`: Khi cảnh báo chuyển mức `CRITICAL` (VD đỉnh ồn `>= 85.0 dBA`).
    - `STAFF_DISPATCHED`: Khi thủ thư/quản trị viên bấm Tiếp nhận (`ACKNOWLEDGED`) cảnh báo.
    - `NORMAL`: Khi chỉ số hồi phục an toàn, cảnh báo được đóng (`ALERT_RESOLVED`), hoặc thiết bị bị vô hiệu hóa (`DEVICE_DEACTIVATED`).
  - [`DeviceCommandPublisherImpl`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java) chống gửi trùng qua `lastSentLedStates`: không phát lại nếu `led_state` không đổi, và bỏ qua lệnh `NORMAL` khởi đầu nếu trước đó thiết bị chưa từng ở trạng thái cảnh báo.

---

## 4. REST API Dự Phòng & Mẫu Firmware ESP32 / HTTP Fallback & ESP32 Reference Snippet

- **Xác thực & Heartbeat qua HTTP** (dành cho kịch bản cần lấy Device JWT `8h`):
  - `POST /api/v1/devices/authenticate` với body `{"hardwareId": "...", "apiKey": "..."}` → trả JWT có `scope = "DEVICE WRITE_SENSOR_DATA"`.
  - `POST /api/v1/devices/{id}/heartbeat` kèm `Authorization: Bearer <DEVICE_JWT>`.

```cpp
// BẮT BUỘC với Arduino PubSubClient: gói JSON telemetry (kèm co2) dài ~300-350 bytes,
// vượt quá mức mặc định 256 bytes nên phải tăng buffer tối thiểu 512 bytes.
mqttClient.setServer(MQTT_BROKER_IP, 1883);
mqttClient.setKeepAlive(30);
mqttClient.setBufferSize(512);
```

### Checklist 6 Lỗi Firmware Hay Gặp / Top 6 Hardware Integration Pitfalls
1. **Quên `mqttClient.setBufferSize(512)`**: `status` gửi được nhưng `telemetry` bị rớt âm thầm (`publish()` trả `false`).
2. **Lệch chữ hoa/thường `hardware_id` giữa Topic và JSON**: Bị `MqttMessageDispatcherService` chặn vì Anti-Spoofing.
3. **Gửi `0` dBA cho `noise` *(hoặc `noise_avg` / `noise_peak`)***: Nằm dưới sàn `30.0 dBA` nên bị `TelemetrySanitizerService` loại bỏ.
4. **Gửi JSON phẳng không có `"data"` wrapper**: Bị coi là bản tin rỗng.
5. **Mạch chưa được duyệt từ Auto-Discovery**: Tin đến Broker nhưng chưa vào phòng đọc cho đến khi Admin/Thủ thư đăng ký tại `/admin/devices/discovery`.
6. **Gửi field lạ trong kênh `status`**: Khác với `TelemetryPayload`, `StatusPayload` không gắn `@JsonIgnoreProperties(ignoreUnknown = true)` nên field ngoài đặc tả sẽ làm lỗi parse JSON.
