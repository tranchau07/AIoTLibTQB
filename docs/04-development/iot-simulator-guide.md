# Hướng Dẫn Bộ Giả Lập Mạch IoT / IoT Circuit Simulator Guide

> **Vị trí mã nguồn / Source Path:** [`tools/iot-simulator/`](../../tools/iot-simulator) *(Node.js ESM `"type": "module"`, Dockerfile dùng `node:22-alpine` cài `tzdata` & `TZ=Asia/Ho_Chi_Minh`).*

---

## 1. Tổng Quan & Cấu Hình Phòng Mẫu / Overview & Sample Topology

**[VI]** `tools/iot-simulator` mô phỏng luồng cảm biến độc lập tương thích 100% với **ESP32-S3 MQTT Contract**, đồng bộ tự động (idempotent) **`4` zones / `1` phòng demo tiêu chuẩn `TQB_411` (Phòng Đọc Chuyên Ngành 411 — Tầng 4, `570.57 m²`, kèm bộ `61` món nội thất thư viện từ [`config/tqb-411-furniture.json`](../../tools/iot-simulator/config/tqb-411-furniture.json)) / `8` nút cảm biến tối ưu (`ESP32_TQB_411_*`, độ phủ `0%` điểm mù)** từ [`config/rooms.json`](../../tools/iot-simulator/config/rooms.json) lên Backend (trong khi `95` không gian kiến trúc còn lại trên 10 tầng hiển thị dạng preset trống cảm biến), rồi phát tín hiệu vật lý theo chu kỳ ngày đêm 24h múi giờ Việt Nam `UTC+7` (nhiễu Gauss Box-Muller + đột biến giờ cao điểm, bao gồm chỉ số `co2` theo `RoomType` qua [`signalModel.js`](../../tools/iot-simulator/src/signalModel.js)), đồng thời đăng ký `devices/{hardwareId}/command` để nhận lệnh `SET_LED_STATE` (hỗ trợ cả khóa `command`, `action` và `cmd`).

**[EN]** `tools/iot-simulator` simulates hardware telemetry compliant with the ESP32-S3 MQTT specification, idempotently provisioning **`4` zones / `1` showcase demo room `TQB_411` (Floor 4 North Reading Hall, `570.57 m²`, with a `61`-item library furniture layout from [`config/tqb-411-furniture.json`](../../tools/iot-simulator/config/tqb-411-furniture.json)) / `8` optimal sensor nodes (`ESP32_TQB_411_*`, `0%` blindspot coverage)** from [`config/rooms.json`](../../tools/iot-simulator/config/rooms.json) (leaving the other `95` architectural room presets across Floors 1–10 unequipped), and streaming diurnal (`Asia/Ho_Chi_Minh`, UTC+7) + Box-Muller Gaussian sensor waveforms (including room-type-aware `co2` via [`signalModel.js`](../../tools/iot-simulator/src/signalModel.js)), while subscribing to `devices/{hardwareId}/command` for `SET_LED_STATE` (accepting `command`, `action`, or `cmd`).

### Cài đặt & Biến Môi trường ([`.env.example`](../../tools/iot-simulator/.env.example))
```bash
cd tools/iot-simulator
npm install
cp .env.example .env
# Lưu ý thay các giá trị mật khẩu (MQTT_DEVICE_PASSWORD, ADMIN_PASSWORD...) khớp với .env gốc
```

| Biến / Variable | Giá trị mẫu / Default | Mô tả / Description |
| :--- | :--- | :--- |
| `MQTT_BROKER_URL` | `mqtt://localhost:1883` | Broker MQTT đích |
| `MQTT_PER_DEVICE_AUTH` | `true` | Dùng `username = hardwareId` tuân thủ Mosquitto ACL `%u` |
| `MQTT_DEVICE_PASSWORD` | `***` | Mật khẩu dùng chung cho node thiết bị dev |
| `MQTT_USERNAME`, `MQTT_PASSWORD` | `admin` (`.env.example`) / `aiot_backend` (`docker-compose.yml`), `***` | Tài khoản fallback khi tắt per-device auth |
| `API_BASE_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` | `http://localhost:8080`, `admin`, `***` | Thông tin REST API cho bước `--provision` |
| `SIM_INTERVAL_MS`, `SIM_SPEED`, `DEFAULT_SCENARIO` | `500` *(standalone CLI)* / `2000` *(`.env.example`, `docker-compose.yml`, `Dockerfile`)*, `1`, `normal` *(Compose: `demo`)* | Chu kỳ phát (ms), hệ số tua nhanh & kịch bản mặc định (`docker-compose.yml` đặt `demo`). |
| `FORCE_REMOTE` | `false` *(host `mosquitto` và `backend` đã nằm trong allowlist nội bộ)* | Cho phép kết nối broker ngoài allowlist nội bộ. |

---

## 2. Rào An Toàn & Provisioning / Safety Guard & Idempotent Provisioning

- **Safety Guard ([`src/safety.js`](../../tools/iot-simulator/src/safety.js))**: Chặn mọi kết nối tới host không nằm trong allowlist `7` host nội bộ (`localhost`, `127.0.0.1`, `::1`, `0.0.0.0`, `host.docker.internal`, `mosquitto`, `backend` — **không** cho phép `*.local`) trừ khi truyền `--force-remote` hoặc `FORCE_REMOTE=true`.
- **Idempotent Provisioning ([`src/provision.js`](../../tools/iot-simulator/src/provision.js))**: Lệnh `npm run provision` (hoặc thêm cờ `--provision`) tạo phân khu, phòng kèm `boundaryPolygon` / `structuralColumns` / `RoomType`, tự nạp layout nội thất (`PUT /api/v1/rooms/{id}/furniture` nếu phòng khai báo `furnitureFile` và chưa có nội thất) và đăng ký thiết bị mẫu mà không tạo trùng lặp khi chạy lại.

---

## 3. Tham Số Dòng Lệnh & 11 Kịch Bản Kiểm Thử / CLI Flags & 11 Test Scenarios

### Các Cờ CLI Chính ([`src/index.js`](../../tools/iot-simulator/src/index.js))
- `--scenario <name>`: Chọn kịch bản (`normal`, `noise-spike`, `pm25-high`, `heat/humid`, `mold-risk`, `device-dropout`, `flap`, `lwt`, `bad-payload`, `burst`, `demo`).
- `--provision`: Tự động chạy provisioning trước khi phát telemetry (hỗ trợ kèm `--create-only` và `--provision-strict`).
- `--speed <number>`: Tua nhanh thời gian ảo (VD: `--speed 60`).
- `--interval <seconds>`: Chu kỳ gửi mỗi thiết bị tính bằng giây, tối thiểu `0.01s` (`10ms`).
- `--duration <seconds>`: Tự dừng sau N giây (`0` = chạy vô hạn).
- `--devices <count>`: Giới hạn số thiết bị giả lập.
- `--broker <url>`, `--ca-cert <path>` & `--force-remote`: Ghi đè URL MQTT/MQTTS broker (`ssl://`, `tls://`, `tcps://`, `tcp://` tự chuẩn hóa).

### Bảng 11 Kịch Bản Thực Nghiệm ([`src/scenarios.js`](../../tools/iot-simulator/src/scenarios.js))

| `--scenario` | Mô phỏng thực địa / Simulated Condition | Lệnh chạy mẫu / Example Command |
| :--- | :--- | :--- |
| `normal` | Vi khí hậu ổn định theo chu kỳ 24h (`Asia/Ho_Chi_Minh`) | `node src/index.js --provision --scenario normal --devices 3 --duration 60 --interval 0.5` |
| `noise-spike` | Ồn nền `>= 68.5 dBA` + xung đột ngột `76–88 dBA` kích hoạt `NOISE_AVG` & `NOISE_PEAK` | `node src/index.js --scenario noise-spike --devices 3 --duration 40 --interval 0.5` |
| `pm25-high` | Bụi mịn `PM2.5` mức `68–80 µg/m³` vượt ngưỡng `50` kích hoạt `AIR_UNHEALTHY` | `node src/index.js --scenario pm25-high --devices 2 --duration 40 --interval 2` |
| `heat/humid` | Quá nhiệt `35.5–36.5°C` & ẩm cao `85–88%RH` | `node src/index.js --scenario heat/humid --devices 2 --duration 40 --interval 2` |
| `mold-risk` | Nguy cơ nấm mốc kho sách (`78.0%RH`, `22.5°C`) kích hoạt `HUMIDITY_HIGH` trên `BOOK_STORAGE` | `node src/index.js --scenario mold-risk --devices 4 --duration 90 --interval 2` |
| `device-dropout` | Ngừng gửi sau 2 bước để Watchdog đánh `OFFLINE` sau 2 phút | `node src/index.js --scenario device-dropout --devices 2 --duration 140 --interval 5` |
| `flap` | Bật/tắt kết nối liên tục test chống rung `OFFLINE_FLAP_WINDOW` | `node src/index.js --scenario flap --devices 1 --duration 30` |
| `lwt` | Đóng socket đột ngột kích hoạt Mosquitto Last Will & Testament (tự dừng khi `duration=0`) | `node src/index.js --scenario lwt --devices 1` |
| `bad-payload` | Gửi 8 biến thể lỗi (`250°C`/`999 dBA`, `{}` rỗng, `null`, giả mạo/thiếu `hardware_id`, timestamp 1970/tương lai, `is_replay` không timestamp) + raw malformed JSON | `node src/index.js --scenario bad-payload --devices 2 --duration 20 --interval 3` |
| `burst` | Đẩy nhanh phân tán qua nhiều thiết bị (`>= 20` gói/thiết bị) kiểm tra `Semaphore(30)` & Conflation `500ms` | `node src/index.js --scenario burst --devices 5` |
| `demo` | Chu kỳ 180s thực tế: duy trì ồn `> 68 dBA` liên tục 70s ở Zone B/Sảnh hoặc thiết bị gắn cờ `demoSurge: true` (`ESP32_TQB_411_SCW`, `SE`) (`FIRING` + `WARN_PULSE`), xung `88.5 dBA` (`CRITICAL_BLINK`) rồi hạ ổn định (auto-resolve + `NORMAL`) | `node src/index.js --provision --scenario demo --speed 3` |

```bash
# Chạy 12 unit test nội bộ của simulator / Run 12 simulator unit tests
cd tools/iot-simulator && npm test
```
