# 01 — Báo cáo Kiểm toán Firmware & Tầng Biên (Production Readiness Audit)

- **Dự án**: Hệ thống AIoT Giám sát Vi khí hậu & Âm học Thư viện Tạ Quang Bửu (`AIoTLibTQB`)
- **Ngày kiểm toán**: `2026-12-09`
- **Phiên bản Firmware kiểm toán**: `1.2.5` (`ESP32-S3`, ESP-IDF v4.4 / FreeRTOS SMP Dual-Core)
- **Kết luận tổng thể**: **CHƯA ĐẠT CHUẨN PRODUCTION (NO-GO)** — tồn tại **8 lỗi `BLOCKER`** và **10 lỗi `HIGH`** (tổng 23 phát hiện) có thể khiến trạm đo treo chết vĩnh viễn, mất kết nối không tự phục hồi, gửi sai dữ liệu che giấu hỏng cảm biến, hoặc bị chiếm quyền điều khiển từ xa khi lắp đặt thực tế tại thư viện.

---

## 0. Ghi chú Đầu vào & Phạm vi Mã nguồn Thực tế

1. **Tệp ngữ cảnh `00-context.md`**:
   - Tệp tại đường dẫn yêu cầu `C:\Users\chautm\AioT\docs\00-context.md` **chưa tồn tại trực tiếp** dưới thư mục `docs\`.
   - Quét cấu trúc `C:\Users\chautm\AioT\docs\` phát hiện tệp ngữ cảnh thực tế nằm tại `C:\Users\chautm\AioT\docs\audit\00-context.md` (đã đọc đầy đủ toàn văn 420 dòng).
2. **Vị trí mã nguồn Firmware / Edge thực tế**:
   - Trong repository `C:\Users\chautm\AioT`: **không có mã nguồn Firmware nhúng** (`0` tệp `.c/.cpp/.h/.ino/sdkconfig`). Kho này chỉ chứa Backend Spring Boot (`src/`), Frontend Next.js (`frontend/`), cấu hình Mosquitto (`mosquitto/config/`), đặc tả phần cứng (`docs/03-technical-specs/iot-hardware-protocol.md`) và bộ giả lập phần mềm Node.js (`tools/iot-simulator/`).
   - **Toàn bộ mã nguồn Firmware ESP32-S3 thực tế** của cùng dự án (`AIoTLibTQB` — Thư viện Tạ Quang Bửu, đối chiếu trực tiếp `TelemetrySanitizerService.java`, Mosquitto 2.0 ACL `%u`, và thiết kế PCB Altium) nằm tại workspace hiện hành **`C:\Users\chautm\firmware`**:
     - Cấu trúc đã quét & đọc 100%: `CMakeLists.txt`, `Makefile`, `partitions.csv`, `sdkconfig`, `BANG_BOM_CHI_TIET_MUA_LINH_KIEN_NODE_1.csv`, `.gitignore`, `main/CMakeLists.txt`, `main/component.mk`, `main/app_config.h`, `main/secrets.example.h`, `main/main.c`, `main/audio_i2s.{c,h}`, `main/drv_i2c_sensors.{c,h}`, `main/drv_adc_sensors.{c,h}`, `main/led_alert.{c,h}`, `main/mock_sensor.{c,h}`, `main/offline_storage.{c,h}`, `main/ota_remote_cfg.{c,h}`.
     - Tệp `main/secrets.h` hiện **không tồn tại** trên đĩa và đã được loại trừ trong `.gitignore:13`.
3. **Nguyên tắc kiểm toán**: Toàn bộ nhận định dưới đây dựa 100% trên mã nguồn, `sdkconfig`, bảng phân vùng và hợp đồng Mosquitto/Backend có thật (đối chiếu chéo với `C:\Users\chautm\AioT`); không suy đoán và **không chỉnh sửa bất kỳ tệp mã nguồn nào**.

---

## 1. Tóm tắt Đánh giá theo 4 Hạng mục Bắt buộc (Production Matrix)

| Hạng mục Production | Trạng thái | Điểm mạnh đã triển khai trong code | Lỗ hổng trọng yếu cản trở Production |
| :--- | :---: | :--- | :--- |
| **1. Độ ổn định & Tự phục hồi** | **KHÔNG ĐẠT** | Phân tách Dual-Core SMP rõ ràng (Core 0 mạng, Core 1 DSP/cảm biến); dùng C thuần (không dùng C++ `String` động); bật `INT_WDT`, `BOOTLOADER_WDT`, stack canary (`CHECK_STACKOVERFLOW_CANARY`). | `PANIC_PRINT_HALT` treo chết vĩnh viễn khi crash; tắt `TASK_WDT_PANIC` & không đăng ký task vào TWDT; tắt `BROWNOUT_DET`; gọi `xSemaphoreGive` không kiểm tra ownership gây abort; `FREERTOS_HZ=100` làm cắt ngắn delay/timeout xuống 0 tick; tắt ngắt >320µs khi đọc Sharp; race condition trên `s_cfg`/`s_is_connected`. |
| **2. Kết nối mạng & Buffer ngoại tuyến** | **KHÔNG ĐẠT** | Có LWT (`QoS 1`, `retain 0`), có `keepalive=30s`, `buffer_size=1536`, có phân vùng SPIFFS 1MB lưu offline 64-byte/bản ghi. | Wi-Fi STA **bỏ cuộc vĩnh viễn sau 5 lần thử tức thì** (không backoff); gọi lặp `sntp_setoperatingmode`/`sntp_init` khi reconnect Wi-Fi gây assert crash; lệch ACL Mosquitto `%u` khi chọn `AUTO`; MQTT TLS thiếu chứng chỉ CA (bật lên là lỗi); SPIFFS xóa trắng toàn bộ 1MB khi đầy và xả bù làm sai dữ liệu/mất timestamp. |
| **3. Cảm biến, Dữ liệu & NTP** | **KHÔNG ĐẠT** | Lọc A-weighting IEC 61672-1 3 tầng Biquad; kiểm tra CRC-8 Sensirion cho SHT30/SCD40; có I2C Bus Recovery 9 xung SCL; có cấu hình `esp_sntp`. | Khởi tạo sẵn giá trị môi trường giả (`mock_sensor_init`) & clamp lỗi vào dải hợp lệ làm che giấu hoàn toàn hỏng cảm biến; SHT30/SCD40 lỗi định thời do `FREERTOS_HZ=100`; không kiểm tra `NaN`/`Inf` trước khi xuất JSON; thiếu lọc nhiễu & calibration offset; gửi kèm `"noise"` 16ms khiến Backend bỏ qua LAeq & Peak; chỉ có 1 NTP server (`MAX_SERVERS=1`). |
| **4. Bảo mật, OTA & Bảo trì** | **KHÔNG ĐẠT** | Đã chia 2 phân vùng `ota_0`/`ota_1` (2MB mỗi phân vùng) + `otadata`; tách mẫu `secrets.example.h` vào `.gitignore`. | Hardcode mật khẩu AP (`TQB_Setup_2026`), mật khẩu MQTT dev và IP dev; AP Setup bật 24/7 ở chế độ `APSTA` với Web Portal không xác thực & gửi mật khẩu qua `HTTP GET` (còn chạm giới hạn `URI_LEN=512`); OTA cho phép `HTTP` không mã hóa, tắt Rollback/Secure Boot/xác thực CA; log INFO + profiling bật mặc định & **in nguyên payload lệnh MQTT chứa mật khẩu ra USB Console**. |

**Thống kê số lượng phát hiện (23 phát hiện)**:

| Mức độ | Mã phát hiện | Số lượng |
| :--- | :--- | :---: |
| **BLOCKER** | `FW-01`, `FW-02`, `FW-07`, `FW-08`, `FW-11`, `FW-12`, `FW-18`, `FW-19` | **8** |
| **HIGH** | `FW-03`, `FW-04`, `FW-05`, `FW-09`, `FW-10`, `FW-13`, `FW-14`, `FW-15`, `FW-20`, `FW-21` | **10** |
| **MEDIUM** | `FW-06`, `FW-16`, `FW-17`, `FW-22` | **4** |
| **LOW** | `FW-23` | **1** |
| **Tổng cộng** | | **23** |

---

## 2. Chi tiết Phát hiện theo 4 Hạng mục Bắt buộc

---

### Hạng mục 1: Độ ổn định & Tự phục hồi (Stability & Self-Recovery)

#### `FW-01` — Panic Handler cấu hình HALT vĩnh viễn + Task Watchdog (TWDT) không kích hoạt reset và không giám sát task ứng dụng
- **[Mức độ: BLOCKER]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\sdkconfig:510-513` (`CONFIG_ESP_SYSTEM_PANIC_PRINT_HALT=y`, `# CONFIG_ESP_SYSTEM_PANIC_PRINT_REBOOT is not set`)
  - `C:\Users\chautm\firmware\sdkconfig:542-546` (`CONFIG_ESP_TASK_WDT=y`, `# CONFIG_ESP_TASK_WDT_PANIC is not set`, `CONFIG_ESP_TASK_WDT_TIMEOUT_S=5`)
  - `C:\Users\chautm\firmware\sdkconfig:605-607` (`CONFIG_ESP_COREDUMP_ENABLE_TO_NONE=y`)
  - `C:\Users\chautm\firmware\main\main.c:187-329,422,484-487` (không gọi `esp_task_wdt_add()`/`esp_task_wdt_reset()` trong bất kỳ task nào; `publisher_task` chặn vô hạn bằng `portMAX_DELAY` tại `:267`; dùng `ESP_ERROR_CHECK()` tại `:419,422`)
- **Vấn đề**:
  1. Khi xảy ra bất kỳ ngoại lệ nào (Guru Meditation, tràn stack, lỗi `assert`, lỗi `ESP_ERROR_CHECK`), chip chỉ in log rồi **dừng cứng (`HALT`) vĩnh viễn**, không tự khởi động lại.
  2. Task Watchdog đang tắt chế độ panic (`CONFIG_ESP_TASK_WDT_PANIC` không bật) nên khi hết 5 giây timeout chỉ in cảnh báo chứ không reset MCU.
  3. Toàn bộ 4 task ứng dụng (`audio_dsp_task`, `sensor_task`, `led_alert_task`, `publisher_task`) đều không đăng ký vào TWDT (TWDT hiện chỉ theo dõi 2 IDLE task). Nếu một task bị deadlock hoặc treo trong blocking call (ví dụ `publisher_task` hoặc `sensor_task`) mà IDLE task vẫn được chạy, WDT không hề phát hiện.
  4. Core dump tắt hoàn toàn nên không thể trích xuất trạng thái crash sau sự cố thực địa.
- **Rủi ro khi lắp thực tế tại thư viện**: Một ngoại lệ thoáng qua trên thiết bị gắn trên cột/tường/kệ cao sẽ khiến node **chết cứng 100% không tự hồi phục**. Vì mạch có pin UPS 18650 duy trì điện áp liên tục, ngay cả khi ngắt cầu dao điện tầng thư viện node cũng không tự reset — kỹ thuật viên buộc phải tháo vỏ và bấm nút Reset hoặc tháo pin thủ công từng node.
- **Hướng khắc phục cụ thể**:
  1. Đặt `CONFIG_ESP_SYSTEM_PANIC_PRINT_REBOOT=y`, `CONFIG_ESP_TASK_WDT_PANIC=y`, tăng `CONFIG_ESP_TASK_WDT_TIMEOUT_S=15` (hoặc `30`).
  2. Đăng ký `esp_task_wdt_add(NULL)` và gọi `esp_task_wdt_reset()` trong từng chu kỳ của `sensor_task`, `audio_dsp_task`, `led_alert_task`, và `publisher_task` (đổi `xQueueReceive(..., portMAX_DELAY)` ở `main.c:267` thành timeout hữu hạn `pdMS_TO_TICKS(5000)` để luôn kịp feed WDT).
  3. Thêm phân vùng `coredump, data, coredump, , 64K` vào `partitions.csv` và bật `CONFIG_ESP_COREDUMP_ENABLE_TO_FLASH=y` để chẩn đoán crash hậu kiểm.

---

#### `FW-02` — Tắt hoàn toàn bộ phát hiện sụt áp phần cứng (Brown-out Detector)
- **[Mức độ: BLOCKER]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\sdkconfig:329` (`# CONFIG_ESP32S3_BROWNOUT_DET is not set`)
- **Vấn đề**: Cơ chế phần cứng Brown-out Detection (BOD) của ESP32-S3 bị vô hiệu hóa hoàn toàn trong cấu hình biên dịch.
- **Rủi ro khi lắp thực tế tại thư viện**: Khi pin 18650 của mạch UPS xả gần cạn, khi mất điện lưới chuyển mạch qua diode OR-ing (`D_DC`/`D_BAT`), hoặc khi tải đỉnh đồng thời (Wi-Fi TX + loa MAX98357A bíp + xung LED Sharp 160mA) kéo tụt rail 3.3V qua LDO LM1117, CPU và Flash sẽ tiếp tục chạy ở vùng điện áp không xác định. Hậu quả là **hỏng dữ liệu Flash (corrupt phân vùng `nvs`, `storage` SPIFFS hoặc `otadata`)** hoặc treo lửng mạch mà không reset.
- **Hướng khắc phục cụ thể**:
  - Bật `CONFIG_ESP32S3_BROWNOUT_DET=y` và chọn ngưỡng cắt an toàn trong `sdkconfig` (mặc định ESP-IDF cho ESP32-S3, ví dụ mức 7 ~2.44V–2.5V), sau đó đo kiểm thực nghiệm trên bo mạch thật ở kịch bản cúp điện + tải đỉnh.

---

#### `FW-03` — Khóa ngắt toàn CPU (`portENTER_CRITICAL`) kéo dài > 320µs khi đọc Sharp PM2.5 + Blocking `i2s_write` 160ms trong `sensor_task`
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\drv_adc_sensors.c:69-91` (`portENTER_CRITICAL(&s_sharp_spinlock)` bọc `ets_delay_us(280)` + 4× `adc1_get_raw()` + `ets_delay_us(40)`)
  - `C:\Users\chautm\firmware\main\audio_i2s.c:158-170` (`audio_i2s_play_alert_tone()` chạy 10 vòng `i2s_write` = 2560 mẫu @ 16kHz ≈ 160ms blocking), gọi từ `C:\Users\chautm\firmware\main\mock_sensor.c:119` và `main.c:430`
  - `C:\Users\chautm\firmware\main\drv_i2c_sensors.c:220-236,407-424,458-473` (giữ `s_i2c_mutex` suốt `vTaskDelay` và suốt 16 lệnh I2C của `oled_flush` với tổng timeout lý thuyết lên tới 560ms)
- **Vấn đề**:
  1. `portENTER_CRITICAL` tắt toàn bộ ngắt (ISR) trên Core 1 trong tổng thời gian ~440–550µs (280µs + 4 lần đọc ADC1 + 40µs) mỗi 30 giây. Khoảng khóa ngắt gần nửa mili-giây làm tăng độ trễ ngắt I2S DMA, LEDC và hệ thống `esp_timer` trên Core 1 (ESP-IDF khuyến cáo critical section chỉ dài vài micro-giây).
  2. Mỗi khi loa phát bíp (`audio_i2s_play_alert_tone`), `sensor_task` bị block ~160ms; khi kết hợp với chu kỳ 30s (đọc BH1750 + OLED + SCD40 + SHT30 + Sharp trên cùng 1 tick `tick_sec % 30 == 0`), tổng thời gian thực thi tăng đột biến.
  3. Tại `main.c:227`, `xQueueSend(s_sensor_queue, &data, pdMS_TO_TICKS(100))` không kiểm tra kết quả trả về; nếu `publisher_task` bị nghẽn do SPIFFS GC hoặc MQTT/TCP chậm kéo dài, dữ liệu mới sẽ bị rơi âm thầm.
- **Rủi ro khi lắp thực tế tại thư viện**: Gây giật/mất khung DMA của micro INMP441 (làm sai lệch phép đo LAeq và phát hiện xung đỉnh), tăng rủi ro kích hoạt Interrupt Watchdog (`INT_WDT=300ms`) nếu kết hợp với truy cập Flash/SPIFFS, và làm trễ nhịp lấy mẫu định kỳ.
- **Hướng khắc phục cụ thể**:
  1. Thay `portENTER_CRITICAL` + `ets_delay_us(280)` bằng ngoại vi **RMT** hoặc **GPTimer / `esp_timer`** để tạo xung 320µs phần cứng và kích lấy mẫu tại 280µs mà không cần tắt ngắt toàn cục (hoặc tối thiểu chỉ bọc phần nhạy cảm tối giản sau khi nâng ưu tiên task tạm thời, không tắt ngắt toàn bộ Core 1 suốt 500µs).
  2. Tách việc phát âm thanh loa MAX98357A sang một task riêng (hoặc hàng đợi lệnh âm thanh không chặn `sensor_task`).
  3. Không giữ `s_i2c_mutex` trong khoảng thời gian chờ chuyển đổi ADC 15ms của SHT30 (gửi lệnh `0x2400` -> nhả mutex -> `vTaskDelay` -> khóa lại đọc 6 byte).

---

#### `FW-04` — Gọi `xSemaphoreGive()` vô điều kiện dù không kiểm tra `xSemaphoreTake()` trong `led_alert.c` (và `audio_i2s.c`) gây Abort/Halt do kiểm tra Mutex Ownership
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\led_alert.c:152-154,237-239` (`led_alert_update_level`)
  - `C:\Users\chautm\firmware\main\led_alert.c:249-256` (`led_alert_get_status`)
  - `C:\Users\chautm\firmware\main\led_alert.c:264-282` (`led_alert_should_beep`)
  - `C:\Users\chautm\firmware\main\led_alert.c:290-324` (`led_alert_apply_server_command`)
  - `C:\Users\chautm\firmware\main\led_alert.c:331-340` (`led_alert_clear_server_override`)
  - `C:\Users\chautm\firmware\main\led_alert.c:360-369` (`led_alert_task`)
  - `C:\Users\chautm\firmware\main\audio_i2s.c:351-392` (`audio_i2s_export_ring_summary` khi bật `ENABLE_TIER2_AUDIO_EVENT=1`)
  - Cấu hình đi kèm: `C:\Users\chautm\firmware\sdkconfig:685,693,708` (`CONFIG_FREERTOS_HZ=100`, `CONFIG_FREERTOS_ASSERT_FAIL_ABORT=y`, `CONFIG_FREERTOS_CHECK_MUTEX_GIVEN_BY_OWNER=y`)
- **Vấn đề**:
  - Cả 6 hàm trong `led_alert.c` gọi `xSemaphoreTake(s_led_mutex, pdMS_TO_TICKS(10))` nhưng **không kiểm tra giá trị trả về `== pdTRUE`**, sau đó vẫn đọc/ghi biến dùng chung và **gọi thẳng `xSemaphoreGive(s_led_mutex)`**.
  - Với `CONFIG_FREERTOS_HZ=100`, `pdMS_TO_TICKS(10)` chỉ là **1 tick (thực tế 0.1–10ms)** — xác suất timeout khi có tranh chấp giữa Core 0 (`mqtt_handler`) và Core 1 (`audio_dsp_task` Pri 6, `sensor_task` Pri 5, `led_alert_task` Pri 4) là hoàn toàn có thật.
  - Khi timeout xảy ra, task không sở hữu mutex lại gọi `xSemaphoreGive()`, vi phạm `CONFIG_FREERTOS_CHECK_MUTEX_GIVEN_BY_OWNER=y` -> kích hoạt `configASSERT` -> `abort()` -> kết hợp `FW-01` (`PANIC_PRINT_HALT`) làm **chết cứng toàn bộ thiết bị**!
  - Tương tự, tại `audio_i2s.c:281` (và `:224`), `pdMS_TO_TICKS(5)` và `pdMS_TO_TICKS(2)` bị chia nguyên ở 100Hz thành **`0` tick (non-blocking)**, khiến `audio_dsp_task` bỏ lỡ cập nhật snapshot 1 giây nếu `sensor_task` đang đọc mutex; còn `audio_i2s_get_snapshot()` (`audio_i2s.c:333-340`) vẫn đọc 4 biến float/bool kể cả khi `locked == false` (data race).
- **Rủi ro khi lắp thực tế tại thư viện**: Node chạy ổn định khi thử nghiệm ngắn nhưng sẽ bị **crash đột ngột và treo chết ngẫu nhiên** sau nhiều giờ/ngày vận hành khi có lệnh LED từ Server trùng đúng thời điểm cao tải âm thanh.
- **Hướng khắc phục cụ thể**:
  - Luôn kiểm tra `if (s_led_mutex != NULL && xSemaphoreTake(s_led_mutex, pdMS_TO_TICKS(50)) == pdTRUE)` trước khi truy cập dữ liệu và chỉ gọi `xSemaphoreGive()` bên trong nhánh thành công; xử lý trả về an toàn (giữ trạng thái cũ/bỏ qua tick) nếu không lấy được khóa.

---

#### `FW-05` — Tranh chấp dữ liệu (Data Race) không có Mutex/Atomic trên cấu hình toàn cục `s_cfg`, biến kết nối `s_is_connected`, trạng thái SPIFFS và tiến trình OTA
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:30,168-170,256-333,441-505` (`s_cfg` trả con trỏ thô `&s_cfg`, bị sửa đổi từ Core 0 trong khi Core 1 và `publisher_task` đang đọc trực tiếp)
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:31,192-196` (`s_ota_url` ghi đè không khóa; gọi `xTaskCreatePinnedToCore` mà không chặn chạy trùng nhiều `wifi_ota_task` song song)
  - `C:\Users\chautm\firmware\main\main.c:43,214,280,341,353,381` (`static bool s_is_connected` không `volatile`/atomic, chia sẻ giữa event loop và 2 task trên 2 nhân)
  - `C:\Users\chautm\firmware\main\offline_storage.c:22-23,53-109,186-200` (`s_cached_count` ghi ở Core 0, đọc ở Core 1 tại `mock_sensor.c:246` không có đồng bộ)
- **Vấn đề**: Các biến trạng thái liên nhân (Cross-core SMP) trên ESP32-S3 được đọc/ghi trực tiếp không có hàng rào bộ nhớ hoặc mutex. Đặc biệt, nếu Broker gửi lại bản tin QoS 1 chứa lệnh `ota` (duplicate delivery), firmware sẽ tạo **2 task `wifi_ota_task` chạy đồng thời** cùng dùng chung biến tĩnh `s_ota_url` và cùng ghi vào phân vùng Flash OTA.
- **Rủi ro khi lắp thực tế tại thư viện**: Đọc chuỗi `node_id` / `mqtt_uri` bị rách (torn read) khi cấu hình từ xa; chạy trùng 2 tiến trình OTA gây cạn Heap (mỗi task 8KB + TLS buffer ~20–40KB) hoặc ghi đè hỏng phân vùng OTA.
- **Hướng khắc phục cụ thể**:
  - Bảo vệ `s_cfg` bằng mutex và cung cấp hàm copy an toàn `ota_remote_cfg_get_copy(node_runtime_cfg_t *out)`.
  - Dùng `atomic_bool` / `atomic_uint_least32_t` (`<stdatomic.h>`) cho `s_is_connected`, `s_cached_count`, và cờ `s_ota_in_progress` để từ chối kích hoạt OTA mới khi đang có tiến trình OTA chạy.

---

#### `FW-06` — Rủi ro tràn Stack cục bộ, lãng phí RAM Queue và thiếu kiểm tra lỗi cấp phát/khởi tạo RTOS
- **[Mức độ: MEDIUM]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\main.c:442,480,486-487,490-521` (không kiểm tra `!= NULL` / `== pdPASS` / `== ESP_OK` cho `xQueueCreate`, `esp_mqtt_client_init`, `xTaskCreatePinnedToCore`, `esp_wifi_*`; không kiểm tra cấp phát trong `audio_i2s.c:321`, `led_alert.c:430`, `ota_remote_cfg.c:195`)
  - `C:\Users\chautm\firmware\sdkconfig:169,525` (`CONFIG_COMPILER_STACK_CHECK_MODE_NONE=y`, `CONFIG_ESP_MAIN_TASK_STACK_SIZE=3584`)
  - `C:\Users\chautm\firmware\main\main.c:253-259,445-516`, `C:\Users\chautm\firmware\main\offline_storage.c:132-135`, `C:\Users\chautm\firmware\main\audio_i2s.c:161` (cấp phát nhiều mảng lớn trực tiếp trên stack)
  - `C:\Users\chautm\firmware\main\app_config.h:301` (`char alert_msg[256]` nằm trong `sensor_data_t` chiếm `20 × 256 = 5,120 bytes` trong `s_sensor_queue` nhưng không hề được gửi lên MQTT hay in ra OLED)
- **Vấn đề**:
  - *Đánh giá tích cực*: Toàn bộ firmware viết bằng C thuần, **không dùng `String` động của C++/Arduino**, tránh được lỗi phân mảnh Heap phổ biến nhất. Chỉ có 2 điểm dùng Heap ở tầng ứng dụng là `malloc(4096)` trong `setup_portal_get_handler()` (`ota_remote_cfg.c:366`, đã có `free(html)` ở `:430`) và `cJSON_ParseWithLength()` (`ota_remote_cfg.c:201`, đã có `cJSON_Delete(root)` ở mọi nhánh thoát).
  - *Tuy nhiên*: Stack của `main` task chỉ `3584 bytes` (`sdkconfig:525`) nhưng `app_main()` khai báo ~1.2 KB biến cục bộ (`lwt_topic[128]`, `lwt_msg[160]`, `client_id[96]`, `resolved_mqtt_uri[140]`, `wifi_cfg`, `ap_cfg`, `mqtt_cfg`) và gọi trực tiếp `audio_i2s_play_alert_tone()` (`tone_buf[512]`), `drv_i2c_bus_init()` (`data_chunk[129]`), `ota_remote_cfg_init()`, `esp_wifi_init()` — biên độ an toàn stack rất hẹp trong khi `CONFIG_COMPILER_STACK_CHECK_MODE_NONE=y`. Tương tự, `publisher_task` (stack `6144B`) cấp phát ~1.9 KB biến cục bộ rồi gọi `offline_storage_flush_batch` (~1 KB cục bộ) + stdio/SPIFFS + MQTT.
- **Rủi ro khi lắp thực tế tại thư viện**: Tràn stack ở nhánh xử lý hiếm gặp (như xả bù SPIFFS kết hợp TLS/DNS hoặc boot khi SPIFFS tự format) gây ghi đè bộ nhớ hoặc panic.
- **Hướng khắc phục cụ thể**:
  - Bỏ trường thừa `alert_msg[256]` khỏi `sensor_data_t` (giảm ~70% kích thước queue & stack copy); tăng `CONFIG_ESP_MAIN_TASK_STACK_SIZE` lên `6144` và bật `CONFIG_COMPILER_STACK_CHECK_MODE_NORM=y`.
  - Đẩy các buffer lớn (`payload[896]`, `replay_payload[768]`) sang `static` (vì chỉ dùng trong 1 task đơn) và luôn kiểm tra mã lỗi trả về khi tạo task/queue/mutex/MQTT client.

---

### Hạng mục 2: Kết nối Mạng & Xử lý Ngoại tuyến (Network Connectivity)

#### `FW-07` — Wi-Fi STA bỏ cuộc vĩnh viễn sau đúng 5 lần thử tức thì (KHÔNG có Exponential Backoff)
- **[Mức độ: BLOCKER]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\main.c:367,380-390`
- **Vấn đề**:
  - Khi nhận `WIFI_EVENT_STA_DISCONNECTED`, hàm `wifi_handler()` gọi `esp_wifi_connect()` **ngay lập tức** (không có độ trễ backoff) tối đa 5 lần (`if (s_retry_num < 5)`).
  - Sau lần thứ 5 (thường kết thúc trong ~5–15 giây), code rơi vào nhánh `else` chỉ in log `"Tam dung thu ket noi Wi-Fi"` và **KHÔNG BAO GIỜ gọi `esp_wifi_connect()` thêm lần nào nữa** (không có timer khôi phục hay reset `s_retry_num`).
- **Rủi ro khi lắp thực tế tại thư viện**: Bất kỳ sự cố gián đoạn Wi-Fi nào dài quá 15 giây (AP Wi-Fi thư viện khởi động lại mất 1–2 phút, bảo trì mạng ban đêm, hoặc tòa nhà cúp điện rồi có lại trong khi node vẫn sống bằng pin UPS nên AP khởi động sau node) sẽ khiến **toàn bộ đội node mất mạng vĩnh viễn** và báo `DEVICE_OFFLINE` hàng loạt cho tới khi có người đi reset vật lý từng mạch.
- **Hướng khắc phục cụ thể**:
  - Dùng `esp_timer` one-shot để thử kết nối lại **vô hạn** với **Exponential Backoff + Jitter** (ví dụ: `2s -> 4s -> 8s -> 16s -> 32s -> 64s -> trần 120s`, cộng jitter ngẫu nhiên ±20% từ `esp_random()`). Không chặn trong event loop; reset chu kỳ backoff về `2s` khi nhận `IP_EVENT_STA_GOT_IP`.

---

#### `FW-08` — Gọi lặp `sntp_setoperatingmode()` & `sntp_init()` và `esp_mqtt_client_start()` mỗi lần `IP_EVENT_STA_GOT_IP` gây Assert Crash khi Wi-Fi Reconnect + MQTT thiếu Exponential Backoff
- **[Mức độ: BLOCKER]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\main.c:390-403` (`IP_EVENT_STA_GOT_IP` gọi không điều kiện `sntp_setoperatingmode()`, `sntp_init()`, `esp_mqtt_client_start()`)
  - `C:\Users\chautm\firmware\sdkconfig:905` (`CONFIG_LWIP_ESP_LWIP_ASSERT=y`)
  - `C:\Users\chautm\firmware\main\main.c:467-480` (`esp_mqtt_client_config_t` không cấu hình backoff; dùng `reconnect_timeout_ms` cố định mặc định 10 giây của `esp-mqtt`)
- **Vấn đề**:
  1. Mỗi lần Wi-Fi kết nối lại hoặc gia hạn IP làm phát sinh `IP_EVENT_STA_GOT_IP` lần thứ 2 trở đi, `main.c:395-398` gọi lại `sntp_setoperatingmode(SNTP_OPMODE_POLL)` và `sntp_init()` trong khi SNTP đã đang chạy. Với `CONFIG_LWIP_ESP_LWIP_ASSERT=y` (`sdkconfig:905`), lwIP sẽ kích hoạt **`LWIP_ASSERT("Operating mode must not be set while SNTP client is running", !sntp_enabled())`** -> `abort()` -> kết hợp `FW-01` làm **treo chết thiết bị ngay lúc vừa có Wi-Fi trở lại**!
  2. `esp_mqtt_client_start(s_mqtt_client)` (`main.c:401`) cũng được gọi lại không kiểm tra trạng thái đã khởi chạy, gây lỗi `ESP_FAIL` ở các lần kết nối lại.
  3. Kết nối lại MQTT không có Exponential Backoff + Jitter (cố định 10s theo mặc định ESP-IDF), dễ tạo bão kết nối (thundering herd) khi Broker Mosquitto khởi động lại với hàng chục node.
- **Rủi ro khi lắp thực tế tại thư viện**: Ngay cả khi đã sửa lỗi `FW-07` để Wi-Fi tự reconnect, ngay ở lần mất mạng thoáng qua đầu tiên rồi kết nối lại, thiết bị sẽ bị **crash ngay khi nhận IP mới**; khi Mosquitto nâng cấp/khởi động lại, toàn bộ node đập kết nối đồng loạt vào Broker (`max_connections 200`).
- **Hướng khắc phục cụ thể**:
  - Kiểm tra `if (!sntp_enabled())` (hoặc gọi `sntp_stop()` trước) và tách cờ `static bool s_mqtt_started = false;` để chỉ gọi `esp_mqtt_client_start()` lần đầu (các lần sau để client tự reconnect hoặc gọi `esp_mqtt_client_reconnect()`).
  - Bật `disable_auto_reconnect = true` trong `mqtt_cfg` và tự quản lý reconnect bằng `esp_timer` với Exponential Backoff + Jitter (`2s..60s`) khi `wifi_connected == true`.

---

#### `FW-09` — Lỗi nghiêm trọng trong cơ chế Buffer Ngoại tuyến SPIFFS (`offline_storage.c`): Xóa sạch toàn bộ dữ liệu khi đầy, mất vị trí xả bù sau reboot, làm sai lệch dữ liệu & sai mốc thời gian
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\offline_storage.c:22-23,46-50` (`s_read_offset` chỉ lưu RAM, mất sạch sau reboot)
  - `C:\Users\chautm\firmware\main\offline_storage.c:54-57` (khi `!s_spiffs_mounted`, chỉ tăng `s_cached_count++` mà không có bộ đệm RAM nào dù log ghi "Dung dem RAM")
  - `C:\Users\chautm\firmware\main\offline_storage.c:60-65` (khi đầy 14,680 bản ghi -> gọi `unlink()` xóa trắng toàn bộ 1MB lịch sử thay vì ghi đè kiểu FIFO vòng tròn)
  - `C:\Users\chautm\firmware\main\offline_storage.c:70-75,142-146` (lưu uptime khi chưa có NTP, lúc replay bỏ trường `timestamp`)
  - `C:\Users\chautm\firmware\main\offline_storage.c:92-100` (mở/đóng file `fopen("ab")` mỗi 5 giây khi mất mạng, không kiểm tra kết quả `fwrite()`)
  - `C:\Users\chautm\firmware\main\offline_storage.c:149-177` (xả bù bỏ qua `sensor_mask`, ép `co2 = 300 ppm` cả khi không có SCD40, hardcode `"wifi_rssi":-60`)
  - Đối chiếu Backend: `C:\Users\chautm\AioT\src\main\java\com\example\AIoTLibTQB\service\MqttMessageDispatcherService.java:212-213,242-250`
- **Vấn đề**:
  1. **Mất toàn bộ dữ liệu lịch sử khi đầy**: `unlink(OFFLINE_FILE_PATH)` xóa sạch ~20 giờ dữ liệu thay vì xoay vòng ring buffer.
  2. **Trùng lặp / lệch bản ghi**: Nếu mất điện giữa lúc xả bù, `s_read_offset` mất về `0` nên phát lại toàn bộ dữ liệu đã gửi; nếu mất mạng trở lại giữa lúc đang xả bù dở rồi ghi nối thêm `"ab"`, biến `s_cached_count` lệch với tổng bản ghi thực trên file.
  3. **Ô nhiễm dữ liệu Live & Cảnh báo giả**: Bản ghi lưu lúc chưa đồng bộ NTP không có `timestamp` khi xả bù (`:142-146`). Backend (`MqttMessageDispatcherService.java:212-213`) gán `Instant.now()` cho gói thiếu `timestamp` (`isStalePacket = false`), biến **dữ liệu cũ hàng giờ trước thành dữ liệu hiện tại**, ghi đè cache live và có thể nổ cảnh báo giả!
  4. **Sai lệch phần cứng & hao mòn Flash**: Gói xả bù luôn xuất đủ mọi cảm biến (bỏ qua `sensor_mask`), ép `co2` từ `0` thành `300 ppm`, hardcode `wifi_rssi = -60`, và ghi 64 bytes/lần mỗi 5s trực tiếp lên SPIFFS làm tăng Flash wear và gây độ trễ Garbage Collection (GC) lớn. Ngoài ra, `rec.timestamp` là `uint32_t` (giây), không lưu mili-giây.
- **Rủi ro khi lắp thực tế tại thư viện**: Mất mạng qua cuối tuần làm xóa sạch lịch sử; khi mạng phục hồi, dữ liệu giả (CO2=300 ppm trên node không có SCD40, RSSI giả -60 dBm) và dữ liệu cũ bị gán giờ hiện tại làm hỏng đồ thị, sai Comfort Score và gây báo động giả cho thủ thư.
- **Hướng khắc phục cụ thể**:
  - Thiết kế bộ đệm vòng (Circular Ring Buffer) bằng 2 tệp luân phiên hoặc phân vùng raw/LittleFS kèm siêu dữ liệu (`head`, `tail`, `crc32`) bền vững trên Flash; gom batch trên RAM (vd 12 bản ghi = 1 phút) trước khi ghi Flash và kiểm tra kết quả `fwrite()`.
  - Lưu kèm `sensor_mask`, `valid_mask`, `wifi_rssi` trong mỗi bản ghi offline; với bản ghi không xác định được Epoch UTC thực thì không xả bù dưới dạng thiếu `timestamp` (tính bù `epoch` từ độ lệch `uptime` sau khi NTP đồng bộ xong, hoặc loại bỏ).

---

#### `FW-10` — MQTT TLS (`mqtt_tls_enabled = 1`) không thể hoạt động do thiếu chứng chỉ CA + Mosquitto chưa bật cổng TLS 8883
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\main.c:454-479` (`esp_mqtt_client_config_t mqtt_cfg` không gán `.cert_pem` lẫn `.crt_bundle_attach`)
  - `C:\Users\chautm\firmware\main\app_config.h:107` (`MQTT_TLS_ENABLED_DEFAULT 0`)
  - `C:\Users\chautm\firmware\sdkconfig:277` (`# CONFIG_ESP_TLS_INSECURE is not set`)
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:394` (UI quảng cáo tùy chọn `"Bật (MQTTS TLS 8883 - Production)"`)
  - Đối chiếu Broker: `C:\Users\chautm\AioT\mosquitto\config\mosquitto.conf:1` (chỉ có `listener 1883 0.0.0.0`, không có `listener 8883`)
- **Vấn đề**: Mặc dù UI và `main.c` cho phép bật `mqtt_tls_enabled = 1` để đổi URI sang `mqtts://...:8883`, cấu hình `esp_mqtt_client_config_t` **không cung cấp bất kỳ chứng chỉ CA hay certificate bundle nào**. Với `CONFIG_ESP_TLS_INSECURE` tắt (đúng chuẩn an toàn), `esp-tls` sẽ từ chối kết nối MQTTS ngay lập tức. Mặt khác, nếu giữ `MQTT_TLS_ENABLED_DEFAULT = 0`, toàn bộ mật khẩu MQTT, lệnh OTA và lệnh đổi mật khẩu Wi-Fi truyền bản rõ trên TCP `:1883`.
- **Rủi ro khi lắp thực tế tại thư viện**: Bật chế độ TLS trên Web Portal khiến node **mất kết nối vĩnh viễn**; để tắt TLS (TCP `:1883`) trên mạng LAN/Wi-Fi thư viện khiến mật khẩu thiết bị và kênh điều khiển bị nghe lén/giả mạo (MITM).
- **Hướng khắc phục cụ thể**:
  - Nhúng chứng chỉ CA gốc nội bộ (hoặc dùng `esp_crt_bundle_attach` khi Broker dùng CA công cộng) và cấu hình `.cert_pem` / `.crt_bundle_attach` vào `mqtt_cfg`; tắt TLS 1.0/1.1 (`sdkconfig:995-996`), chỉ giữ TLS 1.2+.
  - Đồng thời bật `listener 8883` + TLS trên Mosquitto (tại repo `AioT`) cho môi trường Production.

---

#### `FW-11` — Xung đột Hợp đồng ACL Mosquitto (`%u`) khi dùng chế độ tự sinh Hardware ID (`AUTO`)
- **[Mức độ: BLOCKER]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\app_config.h:61,90` (`DEFAULT_HARDWARE_ID = "Node_All_Sensors"`)
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:257-262,472-478` (khi chọn `AUTO`, sinh `node_id = "ESP32_S3_XXXXXX"` nhưng ép `mqtt_user = "Node_All_Sensors"`)
  - Đối chiếu Broker: `C:\Users\chautm\AioT\mosquitto\config\acl.conf:16-18` (`pattern write devices/%u/telemetry`, `pattern write devices/%u/status`, `pattern read devices/%u/command`) và `C:\Users\chautm\AioT\docker-compose.yml:89`, `docker-compose.prod.yml:21` (không có tài khoản `Node_All_Sensors` nào trong danh sách seed và Prod tắt seed).
- **Vấn đề**: Logic firmware giả định có thể dùng chung `mqtt_user = "Node_All_Sensors"` trong khi publish lên topic `devices/ESP32_S3_XXXXXX/telemetry`. Tuy nhiên Mosquitto `acl.conf` ràng buộc chặt `%u` (username) phải **trùng khớp tuyệt đối** với segment `{hardwareId}` của topic. Khi `mqtt_user != node_id`, Broker sẽ từ chối ghi telemetry/status và từ chối subscribe kênh command.
- **Rủi ro khi lắp thực tế tại thư viện**: Khi triển khai nhiều node bằng tùy chọn `AUTO` (theo đúng gợi ý trên giao diện Portal `192.168.4.1`), **toàn bộ các node đăng nhập thành công vào Mosquitto nhưng không gửi được bất kỳ gói dữ liệu nào tới Backend và không nhận được lệnh LED/OTA**.
- **Hướng khắc phục cụ thể**:
  - Xóa hoàn toàn các nhánh ép cứng `"Node_All_Sensors"` tại `ota_remote_cfg.c:261,473,477`; luôn bảo đảm `mqtt_user == node_id` ở mọi chế độ.
  - Chuẩn hóa quy trình cấp tài khoản per-device trên Broker bằng `deploy/mqtt-device-user.sh <ESP32_S3_XXXXXX> <secret>` trước khi lắp đặt.

---

### Hạng mục 3: Cảm biến, Dữ liệu & Đồng bộ Thời gian (Sensors & Data)

#### `FW-12` — Khởi tạo sẵn giá trị cảm biến giả & kẹp cứng (`clamp`) lỗi đọc vào dải hợp lệ làm che giấu hoàn toàn lỗi cảm biến
- **[Mức độ: BLOCKER]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\mock_sensor.c:43-63` (`mock_sensor_init` gán sẵn `laeq=41.5`, `temp=24.8`, `rh=54.0`, `lux=465.0`, `co2=580`, `pm25=13.5` cả khi `USE_MOCK_SENSOR_MODE == 0`)
  - `C:\Users\chautm\firmware\main\mock_sensor.c:133-135,167-173,190-194` (khi `drv_*_read*()` thất bại -> giữ nguyên giá trị cũ vĩnh viễn, không đánh dấu invalid)
  - `C:\Users\chautm\firmware\main\main.c:85-152` (`build_telemetry_json` chỉ dựa vào `sensor_mask` lúc boot, luôn gửi mọi trường đã clamp vào `[MIN, MAX]`)
  - `C:\Users\chautm\firmware\main\audio_i2s.c:34-36,199-203` (khởi tạo `41.5/44.5 dBA`; nếu `i2s_read` lỗi sẽ giữ mãi số cũ; nếu dây SD đứt trả toàn 0 sẽ kẹp cứng thành `30.0 dBA`)
  - `C:\Users\chautm\firmware\main\drv_adc_sensors.c:104-107` (Sharp tuột dây/chập nguồn bị `app_clampf` ép thành `0.0` hoặc `1000.0 µg/m³` hợp lệ)
- **Vấn đề**:
  1. Trong **29 giây đầu sau khởi động**, cảm biến chưa tới chu kỳ đọc (10s cho SHT30/SCD40, 30s cho PM2.5), firmware vẫn gửi các con số giả cố định (`24.8°C`, `54%`, `580 ppm`, `13.5 µg/m³`) lên hệ thống Production!
  2. Nếu bất kỳ cảm biến nào chết giữa chừng (đứt dây, lỗi CRC liên tiếp, mất nguồn cảm biến), firmware **không bao giờ ngừng gửi key đó** mà tiếp tục phát mãi con số cuối cùng (hoặc số khởi tạo giả) lên Server.
  3. Việc `app_clampf()` ép mọi số đo bất thường vào đúng dải `[MIN, MAX]` của Sanitizer làm **vô hiệu hóa hoàn toàn tính năng phát hiện hỏng cảm biến (`SENSOR_MALFUNCTION`)** ở Backend (`TelemetrySanitizerService.java`).
- **Rủi ro khi lắp thực tế tại thư viện**: Cảm biến nhiệt ẩm trong **Kho sách quý (`BOOK_STORAGE`)** bị hỏng hoặc tuột cáp nhưng Dashboard vẫn hiển thị xanh "24.8°C / 54%RH — Platinum" liên tục nhiều tuần trong khi độ ẩm thực tế tăng cao gây hư hại sách lưu trữ; thủ thư và kỹ thuật viên không bao giờ nhận được cảnh báo `SENSOR_MALFUNCTION`.
- **Hướng khắc phục cụ thể**:
  - Thêm cờ hợp lệ `bool valid_*` và bộ đếm lỗi liên tiếp (`fail_count_*`) cho từng cảm biến; khi `!is_mock` khởi tạo `valid_* = false` (không gán giá trị môi trường giả).
  - Nếu cảm biến lỗi đọc liên tiếp (vd `>= 3` lần) hoặc giá trị thô trước khi kẹp vượt biên vật lý bất khả thi (vd SHT30 `-45°C`, Sharp `adc_raw == 0` hoặc `4095`, BH1750 `0xFFFF`, INMP441 tất cả mẫu `== 0` trong 5 giây liên tiếp), **bỏ qua key JSON của cảm biến đó** (đúng đặc tả `iot-hardware-protocol.md:62`) hoặc phát trạng thái lỗi, không lặp lại số cũ và không ép kẹp giả.

---

#### `FW-13` — Lỗi định thời Bus I2C do `CONFIG_FREERTOS_HZ=100` (cắt ngắn delay SHT30/SCD40) + Thiếu `get_data_ready` SCD40 và bỏ sót xử lý lỗi OLED/BH1750
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\sdkconfig:685` (`CONFIG_FREERTOS_HZ=100`, 1 tick = 10ms)
  - `C:\Users\chautm\firmware\main\drv_i2c_sensors.c:419` (SHT30: `vTaskDelay(pdMS_TO_TICKS(15))` = `1` tick = **0.1–10ms** thực tế, thấp hơn mức 12.5–15.5ms High Repeatability theo Datasheet SHT30!)
  - `C:\Users\chautm\firmware\main\drv_i2c_sensors.c:468` (SCD40: `vTaskDelay(pdMS_TO_TICKS(3))` = **`0` tick**! Không hề chờ 1ms theo Datasheet SCD40 sau lệnh `0xEC05`!)
  - `C:\Users\chautm\firmware\main\drv_i2c_sensors.c:44-46,457-499` (SCD40 không gọi `0xE4B8` kiểm tra `data_ready_status`, không gọi `stop_periodic_measurement` `0x3F86` trước `0x21B1`; nếu CRC của RH lỗi vẫn trả `ESP_OK` khiến `mock_sensor.c:171` ghi đè `data->rh = 0.0f` khi không gắn SHT30!)
  - `C:\Users\chautm\firmware\main\drv_i2c_sensors.c:217-237,260,105-107` (`oled_flush()` và `oled_init_hardware()` bỏ qua toàn bộ mã lỗi trả về của I2C, không gọi `i2c_track_result_locked()`, và sau khi I2C Bus Recovery không khởi tạo lại OLED)
  - `C:\Users\chautm\firmware\main\drv_i2c_sensors.c:385-401` (`drv_bh1750_read_lux()` không lọc mã tràn `0xFFFF` và không gửi lại lệnh chế độ đo `0x10` nếu BH1750 bị sụt áp/reset nóng)
- **Vấn đề**: Kết hợp `CONFIG_FREERTOS_HZ=100` với `pdMS_TO_TICKS()` làm tròn xuống khiến độ trễ chờ chuyển đổi ADC của SHT30 và SCD40 bị ngắn hơn tối thiểu phần cứng, gây lỗi NACK/CRC thường xuyên trên mạch thật. Ngoài ra, việc không kiểm tra `data_ready` trên SCD40 (chu kỳ đo 5s) dễ đọc trùng hoặc đọc lỗi ngay sau khởi động.
- **Rủi ro khi lắp thực tế tại thư viện**: Tỷ lệ đọc lỗi SHT30 và SCD40 rất cao (đặc biệt SHT30 có thể thất bại gần như liên tục trên chip thật), kết hợp `FW-12` khiến node phát toàn số liệu giả; nếu OLED gặp nhiễu làm treo SDA, cơ chế phục hồi I2C không kích hoạt từ nhánh OLED, và nếu phục hồi xong thì màn hình OLED bị tắt đen hoàn toàn.
- **Hướng khắc phục cụ thể**:
  1. Nâng `CONFIG_FREERTOS_HZ=1000` (khuyến nghị chuẩn ESP-IDF cho dự án có I2C/audio real-time) hoặc dùng `vTaskDelay(pdMS_TO_TICKS(20) + 1)` cho SHT30 và `esp_rom_delay_us(2000)` cho độ trễ 1–2ms của SCD40.
  2. Với SCD40: lúc init gọi `0x3F86` (`stop_periodic_measurement`) + chờ 500ms rồi mới gửi `0x21B1`; trước mỗi lần đọc gửi `0xE4B8` (`get_data_ready_status`) và chỉ đọc `0xEC05` khi bit sẵn sàng khác 0; chỉ cập nhật `temp`/`rh` khi CRC của chính cặp byte đó hợp lệ.
  3. Với BH1750: chuyển sang One-Time High-Res (`0x20`) hoặc tự gửi lại `0x10` sau lỗi/recovery, và loại bỏ giá trị bão hòa/lỗi `0xFFFF`.
  4. Kiểm tra `esp_err_t` trong `oled_flush()` -> gọi `i2c_track_result_locked()` -> gọi lại `oled_init_hardware()` sau khi `i2c_recover_bus_locked()` thành công.

---

#### `FW-14` — Không kiểm tra `NaN` / `Infinity` trước khi xuất JSON + Thiếu bộ lọc nhiễu/outlier và Calibration Offset lưu NVS
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\app_config.h:307-311` (`app_clampf()` không kiểm tra `isnan`/`isfinite` — trong IEEE 754 `app_clampf(NAN, lo, hi)` trả thẳng về `NAN`!; toàn bộ codebase có `0` lời gọi `isnan`/`isfinite`/`isinf`)
  - `C:\Users\chautm\firmware\main\audio_i2s.c:55-76,245-268,418` (bộ lọc Biquad `s_a_weight_sos` không có guard `isfinite` tự reset; hằng số quy đổi cứng `+120.0f` không có calibration offset theo từng micro/vỏ hộp; `laeq_bg_db = 40.5f` hardcode tĩnh)
  - `C:\Users\chautm\firmware\main\drv_adc_sensors.c:63-112` (Sharp PM2.5 chỉ lấy mẫu 1 xung đơn duy nhất mỗi 30 giây, không có lọc trung vị/EMA chống gai nhiễu ADC; công thức cứng `0.17*vo - 0.1` không có hiệu chuẩn điện áp nền không bụi `Voc` hay hệ số độ dốc lưu NVS)
  - `C:\Users\chautm\firmware\main\drv_i2c_sensors.c:399,437-440,490-496` (không có lọc nhiễu/outlier, không có `temp_offset`/`rh_offset`/`lux_scale` bù tự phát nhiệt PCB, không cấu hình `SCD40 temperature offset` `0x241D` / áp suất)
  - `C:\Users\chautm\firmware\main\mock_sensor.c:193` (`drv_sht30_set_heater(rh > 90.0f)` bật thanh sấy không giới hạn thời gian và vẫn gửi nhiệt độ bị tăng ảo do thanh sấy lên Server)
- **Vấn đề**:
  1. Nếu bất kỳ biến `float` nào rơi vào `NaN`/`Inf`, `app_clampf()` cho đi qua và `snprintf("%.1f")` ghi `"nan"`/`"inf"` vào JSON -> sai chuẩn JSON, Backend `ObjectMapper` báo lỗi và **vứt bỏ cả gói telemetry**.
  2. Mọi cảm biến đều thiếu **Calibration Offset** cấu hình được trong NVS (nhiệt độ SHT30/SCD40 lắp cùng PCB với ESP32-S3 và LDO LM1117 sẽ bị lệch dương 2–5°C; micro INMP441 có dung sai ±3 dB chưa kể cộng hưởng vỏ; Sharp GP2Y1014 có `Voc` dao động mạnh giữa từng linh kiện và trôi theo độ bám bụi).
  3. Cảm biến bụi Sharp GP2Y1014 lấy mẫu đơn xung mỗi 30s không lọc trung vị/EMA rất dễ nhảy vọt giá trị ảo do nhiễu xung nguồn 5V.
- **Rủi ro khi lắp thực tế tại thư viện**: Sai số nhiệt độ (+2–5°C), độ ẩm và độ ồn (±3–8 dBA) làm hệ thống báo động sai liên tục (đặc biệt ở kho sách ngưỡng chặt 18–24°C) hoặc mất niềm tin của Ban quản lý thư viện; 1 lỗi `NaN` làm tắc toàn bộ gói tin của node.
- **Hướng khắc phục cụ thể**:
  1. Bổ sung kiểm tra `isfinite()` cho mọi chỉ số trước khi đưa vào `build_telemetry_json()` (nếu `!isfinite()` -> bỏ qua key đó và tăng bộ đếm lỗi; tự reset trạng thái Biquad `w1=w2=0` nếu phát hiện `!isfinite(y)`).
  2. Thêm cấu trúc `sensor_cal_t` lưu NVS (cho phép chỉnh qua MQTT/Portal): `noise_offset_db`, `temp_offset_c`, `rh_offset_pct`, `lux_gain`, `sharp_voc_v`, `sharp_slope`, `co2_temp_offset_c`.
  3. Với Sharp GP2Y1014: đọc 9–11 xung cách nhau 10ms mỗi chu kỳ 30s, lọc **Median** kết hợp **EMA** để loại bỏ hoàn toàn xung gai ADC.
  4. Giới hạn thời gian bật heater SHT30 (tối đa 30s, có cooldown 10 phút) và tạm bỏ gửi nhiệt/ẩm trong thời gian sấy + 60s làm nguội.

---

#### `FW-15` — Cấu hình SNTP thiếu máy chủ dự phòng (`MAX_SERVERS=1`) và thiếu hỗ trợ mạng nội bộ không có Internet
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\sdkconfig:893-895` (`CONFIG_LWIP_SNTP_MAX_SERVERS=1`, `# CONFIG_LWIP_DHCP_GET_NTP_SRV is not set`, `CONFIG_LWIP_SNTP_UPDATE_DELAY=3600000`)
  - `C:\Users\chautm\firmware\sdkconfig:334` (`CONFIG_ESP32S3_RTC_CLK_SRC_INT_RC=y`)
  - `C:\Users\chautm\firmware\main\main.c:395-398` (gọi `sntp_setservername(0, "pool.ntp.org")` và `sntp_setservername(1, "time.google.com")`)
- **Vấn đề**:
  1. Do `CONFIG_LWIP_SNTP_MAX_SERVERS=1`, máy chủ thứ hai `"time.google.com"` tại `main.c:397` **bị lwIP bỏ qua hoàn toàn** (chỉ dùng duy nhất `pool.ntp.org`).
  2. Không bật nhận NTP qua DHCP Option 42 (`CONFIG_LWIP_DHCP_GET_NTP_SRV`) và không cho cấu hình NTP Server nội bộ LAN qua NVS. Nếu VLAN IoT tại Thư viện Tạ Quang Bửu chặn UDP 123 ra Internet, thiết bị không thể đồng bộ thời gian.
  3. Dùng đồng hồ RTC RC nội (`INT_RC`, sai số tần số có thể tới ±5%) nên nếu mất mạng kéo dài, đồng hồ trôi nhanh làm lệch timestamp các bản ghi lưu trong SPIFFS.
- **Rủi ro khi lắp thực tế tại thư viện**: Trong mạng nội bộ trường đại học có firewall chặn NTP ngoài Internet, toàn bộ node không có mốc thời gian thực -> mọi dữ liệu lưu offline khi mất mạng bị thiếu `timestamp`, dẫn tới sai lệch lịch sử (kết hợp `FW-09`).
- **Hướng khắc phục cụ thể**:
  - Tăng `CONFIG_LWIP_SNTP_MAX_SERVERS=3`, bật `CONFIG_LWIP_DHCP_GET_NTP_SRV=y`, và cho phép cấu hình `ntp_server` (IP máy chủ nội bộ/VPS thư viện) trong NVS/Web Portal với fallback `pool.ntp.org` / `time.google.com`.

---

#### `FW-16` — Gửi đồng thời trường `"noise"` (16ms tức thời) khiến Backend bỏ qua hoàn toàn `LAeq` và `Peak` đã xử lý tại biên
- **[Mức độ: MEDIUM]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\main.c:105-115` (`"acoustics":{"noise":%.1f,"noise_avg":%.1f,"noise_peak":%.1f}` với `noise = rx->inst_db` 16ms)
  - `C:\Users\chautm\firmware\main\offline_storage.c:168-174` (gói replay gửi `"noise": noise_avg` đồng thời với `noise_avg` và `noise_peak`)
  - `C:\Users\chautm\firmware\main\audio_i2s.c:262-277` (chỉ tích phân LAeq & Peak trên cửa sổ 1 giây trong khi chu kỳ gửi MQTT là 5 giây)
  - Đối chiếu Backend: `C:\Users\chautm\AioT\src\main\java\com\example\AIoTLibTQB\service\TelemetrySanitizerService.java:127-144` (ưu tiên `if (in.getNoise() != null)` và bỏ qua hoàn toàn `noise_avg`, `noise_peak`!)
- **Vấn đề**: Do Firmware gửi trường `"noise"` (là mẫu tức thời 16ms ở đúng thời điểm đóng gói), Backend nhảy vào nhánh `in.getNoise() != null` và **phớt lờ `noise_avg` (LAeq) và `noise_peak` (Lpeak)** mà nhân Core 1 tốn công tính theo IEC 61672-1! Nghĩa là trên Server, hệ thống thực chất chỉ lấy mẫu 16ms mỗi 5 giây (**duty cycle 0.32%**), bỏ sót mọi tiếng va đập/la hét xảy ra ở 4.98 giây còn lại! Trên gói replay (`updateLiveCaches = false`), Backend cũng bỏ qua `noise_peak` thật và gán `noisePeak = noise_avg` (`TelemetrySanitizerService.java:133-134`).
- **Rủi ro khi lắp thực tế tại thư viện**: Dashboard và Alert Engine trên Server bỏ lọt các xung tiếng ồn lớn ngắn hạn (`NOISE_PEAK >= 85 dBA`) xảy ra giữa chu kỳ gửi 5s, gây sai lệch giữa LED Đỏ đang nháy tại bàn đọc và biểu đồ "yên tĩnh" trên màn hình của thủ thư.
- **Hướng khắc phục cụ thể**:
  - Tích phân năng lượng LAeq và giữ `max(spl_peak)` trên **toàn bộ khoảng thời gian giữa 2 lần publish** (5s hoặc 30s) thay vì chỉ 1s cuối.
  - Gửi đúng cặp `{"noise_avg": ..., "noise_peak": ...}` và **không gửi key `"noise"`** để Backend dùng nhánh `TelemetrySanitizerService.java:163-173` giữ nguyên `noiseAvg` và `noisePeak` chuẩn IEC 61672-1 từ biên (hoặc cập nhật hợp đồng Backend để nhận cả 3).

---

#### `FW-17` — Bịa đặt 3 chỉ số PM1.0 / PM4.0 / PM10 bằng hệ số cố định từ Sharp GP2Y1014 + Ngưỡng LED biên hardcode không đồng bộ theo loại phòng + Dead code chế độ UPS
- **[Mức độ: MEDIUM]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\drv_adc_sensors.c:115-124` (nhân cố định `pm25 * 0.55`, `* 1.15`, `* 1.35` cho `pm1_0`, `pm4_0`, `pm10`; trái với cảm biến laser SPS30 đa kênh trong `C:\Users\chautm\AioT\docs\03-technical-specs\iot-hardware-protocol.md:19`)
  - `C:\Users\chautm\firmware\main\app_config.h:203-209` (hardcode ngưỡng biên `SAFE=45`, `ALERT=65 dBA`, `NOISE_LIMIT_WARN_DB=55` không sử dụng) vs Backend `RoomThresholdConfig` (`BOOK_STORAGE`/`CIRCULATION_HALL` ngưỡng 70 dBA) và `BANG_BOM_CHI_TIET_MUA_LINH_KIEN_NODE_1.csv:60-61` (ghi >55 dBA)
  - `C:\Users\chautm\firmware\main\mock_sensor.c:207-208` & `main.c:217` (hardcode `power_mode = 1; battery_pct = 100;` khiến `PUBLISH_PERIOD_UPS_SEC = 30s` ở `app_config.h:195` trở thành dead code không bao giờ kích hoạt)
- **Vấn đề**: Dữ liệu PM1.0/PM4.0/PM10 gửi lên MongoDB không phải số đo vật lý thật mà là phép nhân tuyến tính từ 1 cảm biến quang học đơn kênh; ngưỡng LED/loa biên cố định 65 dBA không khớp với phòng `CIRCULATION_HALL` (ngưỡng 70 dBA); chế độ tiết kiệm pin UPS mỗi 30s không bao giờ chạy do không có cảm biến phát hiện mất điện AC.
- **Rủi ro khi lắp thực tế tại thư viện**: Node đặt ở sảnh lưu thông nháy đèn Đỏ & hú loa ở mức 66–69 dBA dù Server đánh giá bình thường; khi cúp điện tòa nhà, node vẫn gửi MQTT mỗi 5s thay vì 30s làm cạn pin 18650 nhanh hơn dự kiến; báo cáo bụi PM1.0/PM10 không phản ánh đúng thực tế.
- **Hướng khắc phục cụ thể**:
  - Nếu giữ phần cứng Sharp GP2Y1014 ở Production, chỉ gửi `pm2_5` (không gửi `pm1_0`/`pm4_0`/`pm10` ước lượng giả) hoặc nâng cấp sang SPS30/PMS7003 nếu cần đa dải hạt thật.
  - Cho phép cấu hình `noise_safe_db` / `noise_alert_db` qua NVS & lệnh MQTT `config` theo từng loại phòng.

---

### Hạng mục 4: Bảo mật, OTA & Bảo trì Vận hành (Security & Maintenance)

#### `FW-18` — Hardcode mật khẩu AP, mật khẩu MQTT Dev, IP Dev + AP Setup Portal bật 24/7 không xác thực và truyền mật khẩu qua HTTP GET
- **[Mức độ: BLOCKER]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\app_config.h:83` (`MQTT_BROKER_URI_DEFAULT "mqtt://192.168.1.100:1883"`)
  - `C:\Users\chautm\firmware\main\app_config.h:97` (`MQTT_PASSWORD_DEFAULT "CHANGE_ME_LOCAL_DEV_DEVICE"`, làm fallback ở `ota_remote_cfg.c:117,147-150`)
  - `C:\Users\chautm\firmware\main\app_config.h:103` (`AP_SETUP_PASS_DEFAULT "TQB_Setup_2026"`)
  - `C:\Users\chautm\firmware\main\main.c:507-521` (`esp_wifi_set_mode(WIFI_MODE_APSTA)` bật vĩnh viễn AP `"TQB_NODE_SETUP"` trên kênh 1, không bao giờ tắt sau khi cấu hình xong!)
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:384,434-524,526-552` (Web Portal HTTP `:80` không xác thực, dùng `<form method='GET' action='/save'>` đưa `pass` và `mqtt_pass` lên URL query string)
- **Vấn đề**:
  1. Mật khẩu AP mặc định `"TQB_Setup_2026"`, mật khẩu MQTT dev `"CHANGE_ME_LOCAL_DEV_DEVICE"` và IP dev `192.168.1.100` bị hardcode trực tiếp trong `app_config.h` (điểm tích cực: `WIFI_SSID_DEFAULT`/`WIFI_PASS_DEFAULT` để rỗng `""` và `main/secrets.h` nằm trong `.gitignore`).
  2. Thiết bị luôn chạy chế độ `WIFI_MODE_APSTA` và mở Web Portal `http://192.168.4.1/` **suốt 24/7** ngay cả khi đã vận hành ổn định trong thư viện, **không có xác thực quản trị** trên trang cấu hình.
  3. Toàn bộ N node cùng phát sóng SSID `"TQB_NODE_SETUP"` trên **cùng kênh 1** (`main.c:511`), và form `/save` gửi mật khẩu Wi-Fi + MQTT dưới dạng HTTP GET plaintext.
- **Rủi ro khi lắp thực tế tại thư viện**:
  1. **Chiếm quyền vật lý/không dây dễ dàng**: Bất kỳ sinh viên hay khách nào trong phòng đọc biết mật khẩu chung `"TQB_Setup_2026"` có thể kết nối vào AP đang phát 24/7, truy cập `192.168.4.1`, đọc `wifi_ssid`/`mqtt_uri`/`node_id`, bật `mock=1` làm giả dữ liệu toàn thư viện, hoặc trỏ `mqtt_uri` về broker giả để **đánh cắp `mqtt_pass`**!
  2. **Nhiễu Wi-Fi & hao pin UPS**: Hàng chục AP ảo phát trùng kênh 1 trong cùng tòa nhà gây nghẽn băng tần 2.4 GHz của thư viện và tiêu tốn điện năng liên tục khi chạy pin dự phòng.
  3. Mật khẩu Wi-Fi thư viện bị lưu vết trong lịch sử trình duyệt điện thoại kỹ thuật viên do dùng HTTP GET.
- **Hướng khắc phục cụ thể**:
  1. **Chỉ mở AP Setup** khi chưa có Wi-Fi cấu hình hoặc khi kỹ thuật viên giữ nút nhấn vật lý (ví dụ GPIO0 BOOT 5 giây); **tự động tắt AP (`WIFI_MODE_STA`) và gọi `httpd_stop()`** ngay khi kết nối Wi-Fi thành công (hoặc sau timeout 5 phút).
  2. Loại bỏ toàn bộ giá trị dev mặc định (`CHANGE_ME_LOCAL_DEV_DEVICE`, `192.168.1.100`, `TQB_Setup_2026`) ở build Production; sinh mật khẩu AP/PIN riêng duy nhất cho từng thiết bị (từ MAC + khóa nhà máy hoặc nạp NVS khi xuất xưởng).
  3. Đổi form `/save` sang **`HTTP POST`**, bổ sung xác thực phiên/PIN quản trị và ẩn các giá trị nhạy cảm.

---

#### `FW-19` — Cơ chế OTA hoàn toàn KHÔNG AN TOÀN: Cho phép HTTP bản rõ, TẮT Anti-Rollback, TẮT Secure Boot/Chữ ký số, KHÔNG xác thực chứng chỉ TLS
- **[Mức độ: BLOCKER]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\sdkconfig:68,1339` (`# CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE is not set`)
  - `C:\Users\chautm\firmware\sdkconfig:81-83` (`# CONFIG_SECURE_SIGNED_APPS_NO_SECURE_BOOT is not set`, `# CONFIG_SECURE_BOOT is not set`)
  - `C:\Users\chautm\firmware\sdkconfig:402` (`CONFIG_OTA_ALLOW_HTTP=y`)
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:172-196,240-245` (`esp_https_ota(&http_cfg)` không truyền `.cert_pem`/`.crt_bundle_attach`, không kiểm tra scheme `https://` hay whitelist host, không kiểm tra chữ ký/phiên bản chống downgrade, không có lời gọi `esp_ota_mark_app_valid_cancel_rollback()` ở bất kỳ đâu trong codebase)
- **Vấn đề**:
  1. **Không có Anti-Rollback**: Dù `partitions.csv:5-6` đã có 2 phân vùng `ota_0`/`ota_1` (2MB), cờ `BOOTLOADER_APP_ROLLBACK_ENABLE` đang **tắt** và `app_main()` không có cơ chế tự kiểm tra sức khỏe sau OTA để xác nhận (`mark_app_valid`) hoặc hoàn tác (`mark_app_invalid_rollback_and_reboot`).
  2. **Thực thi mã từ xa (RCE) qua mạng LAN**: Lệnh `{"cmd":"ota","url":"http://..."}` đến qua MQTT TCP `:1883` không mã hóa và `CONFIG_OTA_ALLOW_HTTP=y` cho phép tải binary firmware qua HTTP plaintext không có bất kỳ kiểm tra chữ ký số nào.
  3. **OTA qua HTTPS sẽ lỗi**: Do `esp_http_client_config_t` không cấp `.cert_pem` hay `.crt_bundle_attach`, mọi URL `https://` đều bị `esp-tls` từ chối.
- **Rủi ro khi lắp thực tế tại thư viện**:
  1. **Soft-brick hàng loạt**: Một bản firmware OTA có lỗi khởi động/mạng sẽ biến toàn bộ đội node trên 5 tầng thư viện thành "cục gạch", buộc tháo dỡ toàn bộ để nạp lại qua cáp USB.
  2. **Nguy cơ nghe lén phòng đọc (Privacy Breach)**: Kẻ tấn công trong mạng LAN có thể đẩy firmware độc hại qua HTTP OTA để chiếm quyền ESP32-S3 — thiết bị vốn **gắn sẵn micro INMP441 16kHz và Wi-Fi** đặt ngay tại bàn đọc/phòng làm việc thư viện!
- **Hướng khắc phục cụ thể**:
  1. Bật `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=y`; trong `app_main()` thực hiện self-test (khởi tạo driver + kết nối Wi-Fi & MQTT thành công trong 60s) rồi mới gọi `esp_ota_mark_app_valid_cancel_rollback()`, nếu thất bại tự gọi `esp_ota_mark_app_invalid_rollback_and_reboot()`.
  2. Tắt `CONFIG_OTA_ALLOW_HTTP`; bắt buộc `https://` kèm whitelist domain OTA, gán `.crt_bundle_attach = esp_crt_bundle_attach` (hoặc pin CA `.cert_pem`).
  3. Bật tối thiểu `CONFIG_SECURE_SIGNED_APPS_NO_SECURE_BOOT=y` (xác thực chữ ký ECDSA/RSA của binary OTA trước khi kích hoạt) và khuyến nghị `CONFIG_SECURE_BOOT=y` (Secure Boot V2) cho bản lắp đặt cố định; kiểm tra version chống downgrade bằng `esp_https_ota_begin()` + `esp_https_ota_get_img_desc()`.

---

#### `FW-20` — Không mã hóa Flash/NVS + In thẳng Payload lệnh MQTT chứa mật khẩu bản rõ ra Console Log
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\main.c:358` (`ESP_LOGI(TAG, "Nhan lenh MQTT tu xa (len=%d): %.*s", event->data_len, event->data_len, event->data);` — in nguyên bản tin JSON lệnh `wifi`/`config` có thể chứa `"pass"` và `"mqtt_pass"`!)
  - `C:\Users\chautm\firmware\sdkconfig:83,1340` (`# CONFIG_SECURE_FLASH_ENC_ENABLED is not set`)
  - `C:\Users\chautm\firmware\partitions.csv:1-7` (không có phân vùng `nvs_keys` cho NVS Encryption)
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:51-76` (lưu `wifi_pass`, `mqtt_pass` dạng bản rõ trong NVS)
  - `C:\Users\chautm\firmware\sdkconfig:533` (`CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG=y` mở sẵn cổng console/JTAG qua USB-C)
- **Vấn đề**: Mật khẩu Wi-Fi thư viện và mật khẩu MQTT lưu không mã hóa trên Flash ngoài (SPI Flash) và bị in nguyên bản rõ ra cổng USB Serial/JTAG nếu có lệnh `wifi`/`config` gửi từ xa.
- **Rủi ro khi lắp thực tế tại thư viện**: Thiết bị đặt tại không gian công cộng dễ bị tiếp cận vật lý; chỉ cần cắm laptop vào cổng USB-C của ESP32-S3 là có thể dump toàn bộ phân vùng `nvs` bằng `esptool.py` để lấy mật khẩu mạng Wi-Fi nội bộ thư viện và mật khẩu MQTT, hoặc xem log trực tiếp.
- **Hướng khắc phục cụ thể**:
  - Tuyệt đối không log nguyên văn `event->data` tại `main.c:358` (chỉ log tên lệnh `cmd` và `led_state`, che toàn bộ trường `pass`/`mqtt_pass`).
  - Cho bản Production vật lý: bật Flash Encryption (Release mode) + NVS Encryption (bổ sung phân vùng `nvs_keys` trong `partitions.csv`), vô hiệu hóa JTAG/ROM Download hoặc chuyển sang Secure Download Mode qua eFuse, kết hợp khóa cơ khí vỏ hộp.

---

#### `FW-21` — Không tắt Debug / Info / Profiling Log ở bản Production và chưa tách cấu hình Build Dev vs Prod
- **[Mức độ: HIGH]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\app_config.h:42-43` (`#define ENABLE_PERF_PROFILING 1`, `PERF_LOG_PERIOD_SEC 30`)
  - `C:\Users\chautm\firmware\sdkconfig:49,52,89,533,756-764` (`CONFIG_BOOTLOADER_LOG_LEVEL_INFO=y`, `CONFIG_BOOT_ROM_LOG_ALWAYS_ON=y`, `CONFIG_LOG_DEFAULT_LEVEL_INFO=y`, `CONFIG_LOG_COLORS=y`, `CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG=y`)
  - `C:\Users\chautm\firmware\sdkconfig:161-164,328,711` (`ASSERTIONS_ENABLE=y`, `ESP32S3_DEBUG_OCDAWARE=y`, `FREERTOS_DEBUG_OCDAWARE=y`)
  - `C:\Users\chautm\firmware\main\main.c:180,289,358` và `ota_remote_cfg.c:72-74,155-157` (in toàn bộ JSON telemetry mỗi 5s, thông tin cấu hình NVS và 4 dòng profiling mỗi 30s ở mức `ESP_LOGI`)
  - `C:\Users\chautm\firmware\CMakeLists.txt:8` (`project(main)`) và `Makefile:6` (`PROJECT_NAME := sample_project`)
- **Vấn đề**: Firmware chưa có tách biệt build `Dev` vs `Prod` (`sdkconfig.defaults.prod` không tồn tại). Mọi log INFO, mã màu ANSI và bộ đo hiệu năng `ENABLE_PERF_PROFILING=1` đều bật mặc định, ghi liên tục ra USB Serial/JTAG và tăng chi phí CPU/stack `vsnprintf` + lộ thông tin cấu hình mạng/broker/dữ liệu. Tên dự án build vẫn là `main` / `sample_project`, bất tiện khi xác minh tên ứng dụng trong `esp_app_desc_t` lúc OTA.
- **Rủi ro khi lắp thực tế tại thư viện**: Lộ thông tin cấu hình & vận hành qua cổng USB-C; tiêu tốn tài nguyên CPU/stack không cần thiết khi vận hành liên tục 24/7; dễ nạp nhầm nhị phân khác dự án qua OTA do `project_name = "main"`.
- **Hướng khắc phục cụ thể**:
  - Tạo tệp `sdkconfig.defaults.prod` riêng cho bản Production: đặt `CONFIG_LOG_DEFAULT_LEVEL_WARN=y` (hoặc `ERROR`), `CONFIG_BOOTLOADER_LOG_LEVEL_WARN=y`, `CONFIG_BOOT_ROM_LOG_ALWAYS_OFF=y`, tắt `CONFIG_LOG_COLORS`, tắt `OCDAWARE`, đặt `ENABLE_PERF_PROFILING=0` (chuyển sang Kconfig `CONFIG_APP_ENABLE_PERF_PROFILING`).
  - Hạ các log in gói JSON/cấu hình xuống `ESP_LOGD`; đổi `project(aiot_lib_tqb_node)` trong `CMakeLists.txt`.

---

#### `FW-22` — Tràn giới hạn `CONFIG_HTTPD_MAX_URI_LEN=512` trên Web Portal, thiếu Validate/Escape dữ liệu đầu vào và Restart thô gây LWT giả
- **[Mức độ: MEDIUM]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\sdkconfig:392` (`CONFIG_HTTPD_MAX_URI_LEN=512`) kết hợp `C:\Users\chautm\firmware\main\ota_remote_cfg.c:384,435-505` (form `GET /save?...` gồm 9 tham số)
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:347-362,372-427` (`url_decode_inplace` không kiểm tra `isxdigit`; HTML template không escape `'`, `"`, `<`, `>` khi chèn `s_cfg.*` vào `value='%s'`)
  - `C:\Users\chautm\firmware\main\main.c:97,169-177,448-449` (`hw_id` chèn thô vào JSON không kiểm tra ký tự `"`/`\`)
  - `C:\Users\chautm\firmware\main\ota_remote_cfg.c:298-299,335-336,517-518` (gọi `vTaskDelay` + `esp_restart()` ngay trong handler mà không gửi status offline chủ đích / `esp_mqtt_client_disconnect()` / unmount SPIFFS)
- **Vấn đề**:
  1. Vì form dùng `HTTP GET`, khi nhập đầy đủ các trường Production (đặc biệt `mqtt_pass` 32–64 ký tự + `wifi_pass` + `mqtt_uri` + `node_id` sau khi URL-encode), tổng độ dài URI dễ vượt `512 bytes` -> ESP HTTP Server trả lỗi **`414 URI Too Long`**, khiến kỹ thuật viên **không lưu được cấu hình**!
  2. Nếu `node_id` chứa dấu `"` hoặc khoảng trắng, toàn bộ JSON Telemetry/Status/LWT bị hỏng cú pháp; nếu SSID chứa dấu `'` sẽ gây lỗi giao diện/XSS trên Web Portal.
  3. Gọi `esp_restart()` đột ngột mà không ngắt MQTT sạch sẽ làm Mosquitto kích hoạt LWT sau keepalive timeout -> nổ cảnh báo `DEVICE_OFFLINE` giả sau mỗi lần đổi cấu hình.
- **Rủi ro khi lắp thực tế tại thư viện**: Kỹ thuật viên không thể lưu mật khẩu MQTT mạnh trên Portal khi lắp đặt thực địa; thao tác bảo trì cấu hình tạo cảnh báo giả gửi email/WebSocket tới thủ thư.
- **Hướng khắc phục cụ thể**:
  - Chuyển `/save` sang `HTTP POST` (đọc body qua `httpd_req_recv`); validate chặt `node_id` và `mqtt_user` chỉ chấp nhận `[A-Za-z0-9_-]`; kiểm tra `isxdigit` trong `url_decode_inplace` và HTML-escape giá trị trước khi render.
  - Trước `esp_restart()`, phát status `{"status":"offline","reason":"reboot"}` (hoặc gọi `esp_mqtt_client_disconnect()` + `esp_mqtt_client_stop()`) và chờ 300ms để Broker đóng phiên sạch không bắn LWT.

---

#### `FW-23` — Các lỗi biên & Tinh chỉnh vận hành khác (Bíp loa lúc khởi động, rò rỉ driver I2S khi init một phần, `strcpy` không giới hạn, xung nhịp CPU & Simulator)
- **[Mức độ: LOW]**
- **Vị trí (`file:line`)**:
  - `C:\Users\chautm\firmware\main\main.c:430` (`audio_i2s_play_alert_tone()` luôn phát tiếng bíp 1000Hz mỗi lần khởi động)
  - `C:\Users\chautm\firmware\main\audio_i2s.c:144-152,181,316` (nếu `I2S_SPK_PORT` lỗi init thì để `s_i2s_hw_ready=false` làm tắt luôn micro `I2S_MIC_PORT` đã cài đặt; biến chết `last_beep_us`)
  - `C:\Users\chautm\firmware\main\led_alert.c:234` (`strcpy(status_out, state_to_str(effective))` không kiểm tra kích thước buffer đích)
  - `C:\Users\chautm\firmware\sdkconfig:292,995-996` (CPU đặt `160 MHz` khác tài liệu `240 MHz`; bật sẵn giao thức TLS cũ `TLS 1.0` & `TLS 1.1`)
  - `C:\Users\chautm\AioT\tools\iot-simulator\src\index.js:177` (ghi nhận tại tầng giả lập Edge: `reconnectPeriod: 2000` cố định không backoff — chỉ ảnh hưởng môi trường test/simulator)
- **Vấn đề**: Tiếng bíp 1000Hz mỗi lần boot sẽ gây ồn nếu node tự reboot trong giờ học yên tĩnh; tách biệt lỗi init giữa Micro và Loa chưa độc lập; `strcpy` thiếu an toàn chiều dài.
- **Rủi ro khi lắp thực tế tại thư viện**: Nếu xảy ra mất điện/reboot nhiều node đồng loạt trong phòng đọc yên tĩnh, hàng loạt loa cùng kêu bíp 1000Hz gây gián đoạn không gian đọc; hỏng mạch loa làm mất luôn chức năng đo độ ồn của micro.
- **Hướng khắc phục cụ thể**:
  - Tắt bíp loa khi boot ở bản Production (hoặc chỉ nháy nhẹ LED xanh kiểm tra khởi động); tách riêng 2 cờ `s_mic_ready` và `s_spk_ready`; thay `strcpy` bằng `snprintf` kèm tham số `max_len`; tắt `CONFIG_MBEDTLS_SSL_PROTO_TLS1` & `TLS1_1`.

---

## 3. Cần xác minh thực tế trên phần cứng

Các cơ chế dưới đây gắn chặt với thiết kế mạch in (`PCB Altium`, `BANG_BOM_CHI_TIET_MUA_LINH_KIEN_NODE_1.csv`) và môi trường vật lý tại Thư viện Tạ Quang Bửu — **không thể khẳng định chỉ bằng đọc mã nguồn**, bắt buộc đo kiểm trên bo mạch thật trước khi triển khai hàng loạt:

1. **Chuyển mạch nguồn UPS, Dropout của LDO `LM1117-3.3` và Sụt áp tải đỉnh (Oscilloscope)**:
   - BOM sử dụng Adapter 5V -> PPTC 2A (`F1`) + diode Schottky `SS34` (`D_DC`, sụt áp ~0.35–0.45V) OR-ing với Module UPS 5V 1A (`U3`: TP4056 + MT3608 + `D_BAT`), cấp vào `LM1117-3.3` (`U1`, điện áp dropout điển hình **1.1–1.2V**, nghĩa là cần `VIN >= 4.4–4.5V` để giữ vững `3.3V`!).
   - **Cần đo thực tế**: Điện áp `+5V_BUS` và `+3.3V` khi (a) rút nóng Adapter 5V chuyển sang pin 18650 (đặc biệt khi pin còn ~3.5V), và (b) chạy tải đỉnh đồng thời (Wi-Fi TX + loa MAX98357A phát âm + xung LED Sharp 160mA) xem có vượt giới hạn `1A` của module UPS 5V hoặc kích hoạt Brown-out Reset sau khi bật `BOD` hay không; đồng thời đo nhiệt độ bề mặt `LM1117-3.3` và trở `R_VLED` (150Ω 1206) sau 24 giờ chạy liên tục.
2. **Mất khả năng giám sát nguồn AC / dung lượng pin UPS trên phần cứng**:
   - `app_config.h:169-171` xác nhận PCB dùng OR-ing phần cứng hoàn toàn, không đưa tín hiệu `V_DC`/`V_BAT` về ADC của ESP32-S3. Cần xác nhận với nhóm Phần cứng xem phiên bản PCB Production có bổ sung mạch phân áp đo điện áp pin & trạng thái điện lưới để kích hoạt chế độ tiết kiệm pin (`PUBLISH_PERIOD_UPS_SEC`) và cảnh báo sắp hết pin hay không.
3. **Tự phát nhiệt (Self-heating) ảnh hưởng đến SHT30 và SCD40 trong vỏ hộp thật**:
   - Cần đặt bo mạch hoàn chỉnh trong vỏ hộp thực tế ít nhất 2 giờ cạnh nhiệt ẩm kế chuẩn tham chiếu để đo sai số nhiệt độ (+2–5°C thường gặp do nhiệt từ ESP32-S3, LM1117, TP4056, OLED) và độ ẩm, làm cơ sở nạp calibration offset.
4. **Dạng sóng Bus I2C (GPIO8/GPIO9) với 4 ngoại vi dùng chung & tổng trở Pull-up**:
   - Code bật kéo nội (`GPIO_PULLUP_ENABLE`) song song với `R5, R6 = 4.7kΩ` trên PCB, chưa kể trở kéo có sẵn trên từng module breakout (BH1750, SHT30, SCD40, OLED). Cần soi oscilloscope đường SDA/SCL ở 100kHz để xác minh điện áp mức thấp `VOL < 0.4V` và thời gian sườn lên `tr` đạt chuẩn I2C, không bị quá dòng sink.
5. **Hiệu chuẩn âm học INMP441 & Vòng hồi tiếp âm thanh với loa MAX98357A**:
   - Cần đối chứng với máy đo độ ồn chuẩn (SPL Meter Class 1/2, A-weighting) tại 40 / 55 / 65 / 85 dBA trong vỏ hộp thật để chốt hệ số `noise_offset_db`.
   - Kiểm tra thực tế xem khi loa MAX98357A phát tiếng bíp răn đe (~1000Hz) ngay trên cùng bo mạch, micro INMP441 có thu ngược tiếng bíp của chính nó và kéo dài trạng thái `RED_ALERT` liên tục (self-trigger loop) hay không.
6. **Xung quang học 280µs, điện áp nền `Voc` của Sharp GP2Y1014AU0F & Strapping Pin GPIO3 / GPIO42**:
   - Đo oscilloscope dạng sóng cực Collector `Q_DUST` (SS8050) và điện áp tại `GPIO3` (`DUST_ADC`) với tụ `C_VLED = 220µF` và `Cf = 1nF`; đối chứng phòng sạch (`Voc`) và máy đo bụi laser chuẩn.
   - Xác minh phần cứng trạng thái khởi động trên **GPIO3** (strapping pin chọn nguồn JTAG của ESP32-S3, có R3=20k kéo xuống GND) và **GPIO42** (`R_LED` trùng chân `MTMS` JTAG) đảm bảo mạch luôn boot ổn định vào Flash 100% ở mọi trạng thái nguồn và không làm nháy/sáng nhầm đèn Đỏ lúc boot.
7. **Khớp dung lượng Flash / PSRAM thực tế trên module ESP32-S3**:
   - BOM đề xuất `ESP32-S3 DevKitC-1 N16R8` (16MB Flash, 8MB Octal PSRAM) hoặc `N8R8`, trong khi `sdkconfig` đang cấu hình `8MB DIO` và **tắt PSRAM** (`# CONFIG_ESP32S3_SPIRAM_SUPPORT is not set`). Cần xác minh đúng mã chip trên lô mạch hàn (đặc biệt xác nhận GPIO 35/36/37 trống hoàn toàn nếu dùng N16R8/N8R8 Octal PSRAM).
8. **Khảo sát hạ tầng Wi-Fi & Firewall thực tế tại 5 tầng Thư viện Tạ Quang Bửu**:
   - Đo RSSI thực tế tại các điểm lắp đặt (kệ sách kim loại, phòng kín, kho sách — mục tiêu > `-75 dBm`).
   - Xác minh mạng Wi-Fi thư viện dùng **WPA2-PSK** (firmware hiện KHÔNG hỗ trợ WPA2-Enterprise 802.1X hay Captive Portal), đồng thời kiểm tra firewall nội bộ có mở cổng `8883` (MQTTS), `443` (HTTPS OTA) và `UDP 123` (NTP hoặc máy chủ NTP nội bộ) hay không.

---

## 4. Lộ trình Khắc phục Ưu tiên trước Go-Live (Checklist)

| Giai đoạn | Công việc bắt buộc | Mã liên quan |
| :--- | :--- | :--- |
| **P0 — Bắt buộc trước lắp thử nghiệm (Fix toàn bộ BLOCKER)** | 1. Đổi `PANIC_PRINT_REBOOT`, bật `TASK_WDT_PANIC`, đăng ký 4 task vào TWDT, bật `BROWNOUT_DET`.<br>2. Sửa Wi-Fi STA reconnect vô hạn bằng Exponential Backoff + Jitter; sửa crash lặp `sntp_init()` trên `IP_EVENT_STA_GOT_IP`.<br>3. Sửa lỗi ép `mqtt_user = "Node_All_Sensors"` khi chọn `AUTO` để khớp Mosquitto ACL `%u`.<br>4. Bỏ khởi tạo số đo giả trong `mock_sensor_init()` khi chạy mạch thật; thêm cờ `valid_*` và bỏ key khi cảm biến lỗi thay vì clamp giả.<br>5. Tắt AP Setup sau khi cấu hình xong, bỏ mật khẩu/IP dev mặc định, chuyển Portal sang `POST` có xác thực.<br>6. Bật `BOOTLOADER_APP_ROLLBACK_ENABLE`, gọi `esp_ota_mark_app_valid_cancel_rollback()`, tắt `OTA_ALLOW_HTTP`, bắt buộc HTTPS + CA + ký firmware. | `FW-01`, `FW-02`, `FW-07`, `FW-08`, `FW-11`, `FW-12`, `FW-18`, `FW-19` |
| **P1 — Bắt buộc trước lắp Production toàn thư viện (Fix toàn bộ HIGH)** | 1. Nâng `CONFIG_FREERTOS_HZ=1000` (sửa triệt để lỗi cắt delay SHT30/SCD40 và timeout mutex `audio_i2s`/`led_alert`); kiểm tra `xSemaphoreTake() == pdTRUE` trước `xSemaphoreGive()`.<br>2. Bổ sung `isfinite()` chống `NaN`/`Inf` JSON; thêm calibration offset NVS + lọc Median/EMA cho Sharp PM2.5 + `get_data_ready` cho SCD40 + xử lý lỗi I2C cho OLED/BH1750.<br>3. Nâng `SNTP_MAX_SERVERS=3`, bật DHCP NTP / cấu hình NTP LAN.<br>4. Bổ sung chứng chỉ CA cho MQTTS và bật TLS `:8883` trên Mosquitto.<br>5. Viết lại `offline_storage` theo Ring Buffer vòng tròn bền vững, lưu `sensor_mask`/`valid_mask`, xử lý an toàn timestamp chưa có NTP.<br>6. Bảo vệ `s_cfg`/`s_is_connected`/`s_ota_in_progress` bằng mutex/atomic; thay `portENTER_CRITICAL` >320µs bằng timer/RMT.<br>7. Tạo profile `sdkconfig.defaults.prod` tắt INFO/profiling log, không log payload lệnh MQTT chứa mật khẩu, bật Flash/NVS Encryption. | `FW-03`, `FW-04`, `FW-05`, `FW-09`, `FW-10`, `FW-13`, `FW-14`, `FW-15`, `FW-20`, `FW-21` |
| **P2 — Hoàn thiện & Kiểm định hiện trường (MEDIUM/LOW + HW)** | 1. Gửi cặp `noise_avg` + `noise_peak` tích phân đủ chu kỳ 5s (bỏ `"noise"` 16ms) để khớp Backend Sanitizer.<br>2. Đồng bộ ngưỡng LED biên theo phòng; không gửi PM1.0/PM4.0/PM10 ước lượng giả nếu giữ Sharp GP2Y1014; bỏ `alert_msg[256]` khỏi queue; tắt bíp lúc boot.<br>3. Chạy đủ 8 bài đo kiểm phần cứng thực tế (Mục 3) và burn-in 72 giờ liên tục (kèm kịch bản rút mạng, rút điện lưới, ngắt cảm biến, OTA lỗi kiểm thử rollback). | `FW-06`, `FW-16`, `FW-17`, `FW-22`, `FW-23` + Mục 3 |
