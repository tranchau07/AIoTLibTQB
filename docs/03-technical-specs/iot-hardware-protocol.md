# Đặc Tả Phần Cứng IoT & Giao Thức MQTT / IoT Hardware & MQTT Protocol Specification

> **Đối tượng đọc / Audience:** Kỹ sư Phần cứng / Firmware (ESP32-S3) & Kỹ sư Hệ thống IoT.  
> **Cơ sở kiểm chứng / Verified From:** [`MqttConfig.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java), [`MqttMessageDispatcherService.java`](../../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java), [`TelemetrySanitizerService.java`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java), [`TelemetryPayload.java`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java), [`StatusPayload.java`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java), [`DeviceCommandPayload.java`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/DeviceCommandPayload.java), [`DeviceCommandPublisherImpl.java`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java), [`LatestTelemetryCacheImpl.java`](../../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java), [`mosquitto.conf`](../../mosquitto/config/mosquitto.conf), [`mosquitto.prod.conf`](../../mosquitto/config/mosquitto.prod.conf), [`acl.conf`](../../mosquitto/config/acl.conf), [`docker-compose.yml`](../../docker-compose.yml), [`docker-compose.prod.yml`](../../docker-compose.prod.yml), [`DeviceController.java`](../../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java).

---

## 1. Kiến Trúc Trạm Đo ESP32-S3 & Cụm Cảm Biến / ESP32-S3 Node & Sensor Suite

**[VI]** Thông số phần cứng tham chiếu của trạm đo thực địa (khớp với dải kiểm định của [`TelemetrySanitizerService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java)):  
**[EN]** Reference hardware specification for deployed ESP32-S3 nodes aligned with server-side physical validation bounds:

- **MCU**: ESP32-S3 (Dual-core Xtensa LX7 @ 240 MHz, Wi-Fi 2.4 GHz 802.11 b/g/n; khuyến nghị 8 MB Octal PSRAM nếu đệm offline store-and-forward).
- **Cụm cảm biến & dải giá trị hợp lệ bắt buộc / Sensor Suite & Valid Physical Bounds**:

| Cảm biến / Sensor | Giao tiếp / Bus | Trường JSON (`@JsonAlias`) | Đơn vị / Unit | Dải hợp lệ `[Min, Max]` | Quy tắc firmware / Firmware Rule |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **INMP441** *(MEMS Mic)* | I2S DMA 24-bit | `noise_avg` (`noiseAvg`) + `noise_peak` (`noisePeak`) **hoặc** `noise` (`sound`, `db`, `dBA`) | `dBA` | `noise`: `[30.0, 130.0]`<br>`noiseAvg`: `[30.0, 110.0]`<br>`noisePeak`: `[30.0, 130.0]` | **Cấm gửi `0`**. Firmware `v1.3.0` & Simulator ưu tiên gửi cặp `noise_avg` (RMS tích phân cửa sổ đo trên MCU) + `noise_peak` (đỉnh tức thời, không bao giờ forward-fill). Nếu thiết bị gửi trường đơn `noise`, Server tự tính `noiseAvg` cửa sổ trượt `30s` (trần `110.0`) & `noisePeak = max(noise, noiseAvg)`. |
| **Sharp GP2Y1014** *(hoặc Sensirion SPS30)* | ADC *(GP2Y1014)* / UART-I2C *(SPS30)* | `pm2_5` (`pm25`); tùy chọn `pm1_0` (`pm1`), `pm4_0` (`pm4`), `pm10` | `µg/m³` | `[0.0, 1000.0]` | Trạm phần cứng chuẩn `v1.3.0` dùng **Sharp GP2Y1014** chỉ phát `pm2_5` (bỏ qua `pm1_0`, `pm4_0`, `pm10` để tránh giá trị nội suy giả). Các trạm dùng SPS30 có thể gửi đủ 4 kênh. Không gửi mã lỗi âm (`-1`). |
| **Sensirion SHT30/31** | I2C (`0x44`/`0x45`) | `temperature`, `humidity` | `°C`, `%RH` | `[0.0, 60.0]` °C<br>`[0.0, 100.0]` %RH | Đổi về độ C; gửi %RH thang `0–100` (không gửi `0.0–1.0`). |
| **ROHM BH1750 / VEML7700** | I2C (`0x23`/`0x10`) | `lux` | `Lux` | `[0.0, 65535.0]` | Loại bỏ giá trị tràn thanh ghi lỗi cảm biến trước khi gửi. |
| **Sensirion SCD40 / NDIR CO₂** | I2C | `co2` (`CO2`, `co2_ppm`) *(trong `data.environment`)* | `ppm` | `[300.0, 5000.0]` | Trường tùy chọn. Nếu ngoài `[300.0, 5000.0]` (vd `0` lúc warm-up), [`TelemetrySanitizerService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java) bỏ qua âm thầm (`trackOutOfBounds = false`) và **không** phát `SENSOR_MALFUNCTION`; khuyến nghị bỏ key hoặc gửi `null` khi cảm biến chưa sẵn sàng. |
| **ESP32 Wi-Fi Core** | Internal | `wifi_rssi` (`wifiRssi`) | `dBm` | `[-120, 0]` (số nguyên âm, vd `-58`) | Giá trị ngoài `[-120, 0]` bị loại bỏ (`sanitizeWifiRssi`). Lưu vào cả `telemetry_records.wifiRssi` và `devices.lastWifiRssi` (cập nhật nguyên tử cùng `lastSeenAt`/`connectionState`, tiết chế mỗi `30s` trên gói tươi); hiển thị trên bản đồ heatmap `wifiRssi` và trang `/admin/devices` (kèm lọc sóng yếu `< -75 dBm`). |

- **Định danh & tính mở rộng của [`TelemetryPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java) & [`StatusPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java)**:
  - `hardware_id` hỗ trợ `@JsonAlias({"hardwareId", "device_id", "deviceId"})` trên cả hai DTO và **bắt buộc** khớp định dạng `^[A-Za-z0-9_.-]{3,64}$` trùng tuyệt đối với `{hardwareId}` trên topic MQTT.
  - Cả [`TelemetryPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java) (kèm `TelemetryData`, `AcousticsData`, `AirQualityData`, `EnvironmentData`) lẫn [`StatusPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java) đều gắn `@JsonIgnoreProperties(ignoreUnknown = true)`, nên các trường mở rộng (ví dụ `ups`, `is_replay`) được bỏ qua hoặc xử lý an toàn mà không gây lỗi parse JSON.

---

## 2. Kết Nối MQTT Broker, ACL & Quy Tắc Chống Giả Mạo / MQTT Broker, ACL & Anti-Spoofing

| Tham số / Parameter | Giá trị bắt buộc / Required Value | Chi tiết kỹ thuật / Technical Notes |
| :--- | :--- | :--- |
| **Protocol & Port** | **Production: MQTTS TLS 1.2/1.3 `:8883`**<br>**Dev local: MQTT `:1883` (`127.0.0.1`)** | [`mosquitto.prod.conf`](../../mosquitto/config/mosquitto.prod.conf) mở `listener 8883 0.0.0.0` (TLS 1.2+, chứng chỉ tại `/mosquitto/data/certs/`) và khóa `listener 1883 127.0.0.1` nội bộ; [`docker-compose.yml`](../../docker-compose.yml) mặc định bind `"${MQTT_BIND_HOST:-127.0.0.1}:1883:1883"`. Không bật ẩn danh (`allow_anonymous false`); giới hạn `max_packet_size 8192`, `max_connections 200`, `max_inflight_messages 100`, `max_inflight_bytes 262144`, `max_queued_messages 1000`, `max_queued_bytes 2097152`, `memory_limit 167772160` (160 MiB), `persistent_client_expiration 7d`, `max_keepalive 300`. |
| **Authentication & ACL** | `username = <hardwareId>` | [`acl.conf`](../../mosquitto/config/acl.conf): thiết bị bị cô lập chặt theo `%u` với đúng 3 quyền: `write devices/%u/telemetry`, `write devices/%u/status`, `read devices/%u/command`. Môi trường production đặt `SEED_DEMO_MQTT_DEVICES=false` (chỉ nạp `aiot_backend` và `admin`; `8` node demo `ESP32_TQB_411_*` trong [`rooms.json`](../../tools/iot-simulator/config/rooms.json) chỉ được seed khi `SEED_DEMO_MQTT_DEVICES=true`, còn `28` node legacy cũ luôn bị dọn sạch). Quản trị thiết bị thực địa qua [`deploy/mqtt-device-user.sh`](../../deploy/mqtt-device-user.sh) (`add`, `rotate`, `revoke --kick`, `list`). |
| **Client ID** | Duy nhất mỗi trạm (vd `node_<hardwareId>`) | Tránh 2 mạch đá phiên nhau khỏi Broker. |
| **QoS, Retain, Manual ACK & Keep-Alive** | `QoS = 1`, `retain = false`, `keepalive = 30s` | Không bật `retain` để tránh phát lại gói tin cũ khi backend kết nối lại. Backend bật `manualAcks = true` ([`MqttConfig.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java), hỗ trợ cả Paho `SimpleAcknowledgment` lẫn `AcknowledgmentCallback`) và chỉ `PUBACK` sau khi xử lý xong; nếu ghi DB lỗi thì không ACK và tự recycle adapter ở ngưỡng `10` gói unacked (cooldown `15s`); áp dụng Bucket4j per-device (`10 gói/s`, burst `60`) và `LWT_RECENT_ACTIVITY_GUARD = 5s` chống LWT đến muộn. |
| **Anti-Spoofing** | `topic.{hardwareId} === payload.hardware_id` | Server bắt buộc `payload.hardware_id` không rỗng, khớp regex `^[A-Za-z0-9_.-]{3,64}$` và khớp chính xác `{hardwareId}` trên topic (kể cả hoa/thường); sai lệch bị từ chối ngay. |
| **Auto-Discovery** | Plug-and-Play (Caffeine cache `10` phút, tối đa `1,000` thiết bị) | Mạch chưa đăng ký khi gửi `telemetry` hoặc `status: "online"` lên MQTT được [`DiscoveredDeviceService`](../../src/main/java/com/example/AIoTLibTQB/service/DiscoveredDeviceService.java) ghi nhận (`lastWifiRssi`, `messageCount`) và trả tại `GET /api/v1/devices/discovered` *(gói `offline` của thiết bị lạ bị bỏ qua; xem [discovered-device-mechanism.md](./discovered-device-mechanism.md))*. |

---

## 3. Hợp Đồng JSON Payloads & Chuẩn Thời Gian / JSON Payloads & Timestamps

### 3.1. Telemetry (`devices/{hardwareId}/telemetry`)
```json
{
  "hardware_id": "ESP32_TQB_411_NW",
  "timestamp": 1728543600000,
  "wifi_rssi": -58,
  "is_replay": false,
  "data": {
    "acoustics": { "noise_avg": 45.2, "noise_peak": 58.6 },
    "air_quality": { "pm2_5": 15.6 },
    "environment": { "temperature": 24.8, "humidity": 52.5, "lux": 460.0 }
  }
}
```
- **Định dạng âm học (`acoustics`)**:
  - **Chuẩn hiện hành (`v1.3.0` — Firmware ESP32-S3 & Simulator):** Thiết bị gửi cặp `"noise_avg"` (`[30.0, 110.0]` dBA — mức trung bình cửa sổ đo trên MCU) và `"noise_peak"` (`[30.0, 130.0]` dBA — đỉnh tức thời, không bao giờ forward-fill).
  - **Tương thích legacy (`noise`):** Nếu thiết bị gửi trường đơn `"noise"` (aliases `@JsonAlias`: `"sound"`, `"db"`, `"dBA"`, dải `[30.0, 130.0]` dBA), [`TelemetrySanitizerService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java) ưu tiên nhánh `noise` để tự tính `noiseAvg` cửa sổ trượt **`30s`** (tối đa `1,000` mẫu/thiết bị, trần `110.0` dBA) và `noisePeak = max(noise, noiseAvg)`. Vì vậy firmware `v1.3.0` **không** gửi đồng thời cả `noise` và `noise_avg`/`noise_peak`.
- **Quy tắc Payload**: Bắt buộc bọc trong object `"data"` và có ít nhất 1 chỉ số hợp lệ; không gửi `NaN` / `Infinity` hoặc mã lỗi giả (`-1`, `-999`, `0 dBA`). Nếu 1 cảm biến hỏng tạm thời, bỏ qua key đó — server có bộ đệm **Forward-fill 30s** cho các trường trừ `noise_peak`. Riêng `env.co2` ngoài dải `[300.0, 5000.0]` bị bỏ qua âm thầm (`trackOutOfBounds = false`), không phát cảnh báo `SENSOR_MALFUNCTION`; cập nhật `lastSeenAt`, `lastWifiRssi` và hồi phục `ONLINE` xuống collection `devices` được thực hiện nguyên tử (tiết chế tối đa 1 lần / **`30s`** / thiết bị khi đang `ONLINE`, và cập nhật ngay lập tức khi hồi phục từ `OFFLINE`).
- **`timestamp`, Chống trùng (`Dedup 60s`), `is_replay` & Gói tin trễ (`isStalePacket`)**:
  - Chuẩn Unix Epoch UTC — tự nhận diện **10 chữ số (giây)** hoặc **13 chữ số (mili-giây)**; nếu chưa đồng bộ NTP có thể bỏ qua trường này để Server gắn `Instant.now()` (gói tin `pre-2020` hoặc vượt tương lai `> 60s` cũng bị kẹp về `Instant.now()`).
  - **Chống trùng bản tin (Idempotency)**: [`MqttMessageDispatcherService`](../../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java) dùng bộ đệm Caffeine **`60s`** theo khóa `(hardwareId, timestampMs)` để loại bỏ bản tin QoS 1 gửi lặp.
  - **Gói tin replay / trễ (`is_replay == true` hoặc `timestamp` cũ hơn giờ server trên `60s`)**:
    - Sanitize ở chế độ `updateLiveCaches = false` (không ghi vào `fieldCache`/`noiseWindowCache` đang phục vụ live) và vẫn lưu lịch sử vào `telemetry_records` (`Semaphore(30, true)`, timeout `3000ms`).
    - Bỏ qua đánh giá `evaluateSensorHealth` & `evaluateTelemetry` (không nổ cảnh báo), không ghi đè `Device.lastWifiRssi`, và không cập nhật [`LatestTelemetryCacheImpl`](../../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java).
    - Ngoài ra, [`LatestTelemetryCacheImpl#putRoomTelemetry`](../../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java) dùng `cache.compute` kiểm tra đơn điệu theo `timestamp` để chặn mọi gói cũ ghi đè bản ghi mới hơn.
- **Chu kỳ gửi khuyến nghị**: Phát đều đặn (`0.5s` – `30s`, tối đa `<= 60s`) để không kích hoạt Watchdog offline (`> 120s`).

### 3.2. Status & Last Will and Testament (`devices/{hardwareId}/status`)
- **Khi kết nối thành công (`online`)**:
  ```json
  {
    "hardware_id": "ESP32_TQB_411_NW",
    "status": "online",
    "reason": "power_on",
    "firmware_version": "1.3.0",
    "uptime_seconds": 15,
    "timestamp": 1728543600000
  }
  ```
- **LWT (`offline`)** *(đăng ký trong `esp_mqtt_client_config_t.session.last_will`, Will QoS `1`, Will Retain `false`; không đóng băng `timestamp` tĩnh trong LWT để Server tự gắn thời điểm mất kết nối)*:
  ```json
  { "hardware_id": "ESP32_TQB_411_NW", "status": "offline", "reason": "lwt" }
  ```
- **Deserialize [`StatusPayload`](../../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java)**: Hỗ trợ alias `hardware_id` (`hardwareId`, `device_id`, `deviceId`), `firmware_version` (`firmwareVersion`), `uptime_seconds` (`uptimeSeconds`) và đã gắn `@JsonIgnoreProperties(ignoreUnknown = true)` tương tự `TelemetryPayload`. Trường `hardware_id` là bắt buộc và phải trùng khớp với `{hardwareId}` trên topic.

### 3.3. Command (`devices/{hardwareId}/command`) — `SET_LED_STATE`
- Firmware cần `subscribe` `devices/{hardwareId}/command` (theo ACL `%u`) để nhận lệnh điều khiển đèn LED cảnh báo từ [`DeviceCommandPublisherImpl`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java) (`QoS = 1`, `retained = false`) và kiểm tra `command === "SET_LED_STATE"`, `hardware_id === <self>`, `led_state` nằm trong 4 giá trị hợp lệ trước khi thực thi:
  ```json
  {
    "command": "SET_LED_STATE",
    "hardware_id": "ESP32_TQB_411_NW",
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
    - `WARN_PULSE`: Kích hoạt ngay khi cảnh báo ồn bước vào giai đoạn `PENDING` (cảnh báo nhẹ tại chỗ trước khi leo thang dashboard) hoặc cảnh báo ồn đang mở ở mức thấp hơn `CRITICAL`.
    - `CRITICAL_BLINK`: Khi cảnh báo chuyển mức `CRITICAL` (VD đỉnh ồn `>= 85.0 dBA`).
    - `STAFF_DISPATCHED`: Khi thủ thư/quản trị viên bấm Tiếp nhận (`ACKNOWLEDGED` hoặc đang xử lý `IN_PROGRESS` với mức chưa phải `CRITICAL`).
    - `NORMAL`: Khi không còn cảnh báo ồn cục bộ nào đang mở trên thiết bị/phòng, cảnh báo được đóng (`ALERT_RESOLVED`), thiết bị hồi phục kết nối không còn cảnh báo, hoặc thiết bị bị vô hiệu hóa (`DEVICE_DEACTIVATED`).
  - [`DeviceCommandPublisherImpl`](../../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java) chống gửi trùng qua `lastSentLedStatesCache`: lưu cả trạng thái `NORMAL` sau khi phát để không gửi lặp `NORMAL`, đồng thời bỏ qua lệnh `NORMAL` khởi đầu nếu trước đó thiết bị chưa từng ở trạng thái cảnh báo.

---

## 4. REST API Dự Phòng & Mẫu Firmware ESP32-S3 / HTTP Fallback & ESP-IDF Reference Snippet

- **Xác thực & Heartbeat qua HTTP** (dành cho kịch bản cần lấy Device JWT `8h`):
  - `POST /api/v1/devices/authenticate` với body `{"hardwareId": "...", "apiKey": "..."}` (`apiKey <= 72` ký tự) → trả JWT có `scope = "DEVICE WRITE_SENSOR_DATA"`.
  - `POST /api/v1/devices/{id}/heartbeat` kèm `Authorization: Bearer <DEVICE_JWT>`.

```c
esp_mqtt_client_config_t mqtt_cfg = {
    .broker.address.uri = "mqtts://<DOMAIN>:8883",
    .broker.verification.certificate = (const char *)ca_cert_pem_start,
    .credentials.client_id = "node_" DEVICE_HARDWARE_ID,
    .credentials.username = DEVICE_HARDWARE_ID,
    .credentials.authentication.password = device_mqtt_password,
    .session.keepalive = 30,
    .session.last_will = {
        .topic = "devices/" DEVICE_HARDWARE_ID "/status",
        .msg = "{\"hardware_id\":\"" DEVICE_HARDWARE_ID "\",\"status\":\"offline\",\"reason\":\"lwt\"}",
        .qos = 1,
        .retain = 0,
    },
    .buffer.size = 2048,
    .buffer.out_size = 2048,
};
```

### Checklist 6 Lỗi Firmware Hay Gặp / Top 6 Hardware Integration Pitfalls
1. **Thiếu chứng chỉ CA (`deploy/certs/mqtt/ca.crt`) hoặc đồng hồ NTP chưa đồng bộ**: Kết nối MQTTS `:8883` thất bại do lỗi xác thực chuỗi TLS hoặc chứng chỉ chưa tới hạn.
2. **Lệch chữ hoa/thường hoặc thiếu `hardware_id` giữa Topic và JSON**: Bị `MqttMessageDispatcherService` chặn vì Anti-Spoofing (`^[A-Za-z0-9_.-]{3,64}$`).
3. **Gửi `0` dBA cho `noise` / `noise_avg` / `noise_peak`**: Nằm dưới sàn `30.0 dBA` nên bị `TelemetrySanitizerService` loại bỏ.
4. **Gửi JSON phẳng không có `"data"` wrapper hoặc buffer MQTT quá nhỏ**: Bị coi là bản tin rỗng hoặc bị cắt cụt gói JSON khi publish.
5. **Mạch chưa được cấp tài khoản Mosquitto hoặc chưa duyệt từ Auto-Discovery**: Chạy `./deploy/mqtt-device-user.sh add <hardwareId>` để cấp quyền Broker và duyệt mạch tại `/admin/devices/discovery`.
6. **Gửi gói replay lịch sử từ bộ đệm offline mà không gắn `"is_replay": true` hoặc gửi đồng thời `noise` và `noise_avg`**: Có thể làm nhiễu cache live hoặc bỏ qua `noise_avg`/`noise_peak` đã tính trên MCU.
