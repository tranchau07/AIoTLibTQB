# Báo Cáo Phân Tích Kỹ Thuật Phần Mềm Dự Án `AIoTLibTQB`

> **Quy ước bằng chứng & phạm vi**: Báo cáo chỉ phân tích phần mềm hiện hữu trong repository `AIoTLibTQB` (không phân tích mạch điện/firmware ngoài repo). Mọi nhận định gắn nhãn `[XÁC NHẬN]` (có trực tiếp trong mã nguồn/cấu hình), `[SUY LUẬN]` (rút ra từ nhiều bằng chứng mã nguồn cụ thể) hoặc `[CHƯA RÕ]`, kèm tọa độ `file:dòng`. Mọi khóa bí mật/mật khẩu mẫu được che bằng `***`.
>
> **Xác nhận phạm vi nghiệp vụ thực tế trong mã nguồn** `[XÁC NHẬN]`: Hệ thống hiện tại chỉ giám sát **vi khí hậu, độ ồn, chất lượng không khí, ánh sáng và trạng thái thiết bị cảm biến môi trường** trong các không gian thư viện ([TelemetryRecord.java](../src/main/java/com/example/AIoTLibTQB/document/TelemetryRecord.java#L14-L53), [Room.java](../src/main/java/com/example/AIoTLibTQB/document/Room.java#L15-L58)). Trong toàn bộ mã nguồn **không có** chức năng quản lý danh mục sách, mượn/trả sách, cũng **không có** cảm biến đếm người hay theo dõi trạng thái trống/có người trên từng ghế ngồi.

---

## 1. Tổng quan Kiến trúc Phần mềm

### 1.1. Mô hình kiến trúc tổng thể
- `[XÁC NHẬN]` Hệ thống được tổ chức theo mô hình **Modular Monolith Backend + Single-Page/SSR Frontend (Client–Server) kết hợp Event-Driven IoT Pipeline** triển khai bằng Docker Compose gồm các container độc lập ([docker-compose.yml](../docker-compose.yml#L7-L355), [docker-compose.prod.yml](../docker-compose.prod.yml#L1-L131)):
  1. **Reverse Proxy / Edge**: Caddy 2 ([deploy/Caddyfile](../deploy/Caddyfile#L5-L46)) hoặc Node.js HTTP/WS Gateway kết hợp Cloudflare Tunnel ([gateway.js](../tools/cloudflared/gateway.js#L10-L161), [docker-compose.tunnel.yml](../docker-compose.tunnel.yml#L21-L92)) định tuyến `/api/*` và `/ws-aiot/*` về Backend (`:8080`), các đường dẫn còn lại về Frontend (`:3000`), đồng thời chặn `/actuator/*` từ bên ngoài bằng HTTP `404`.
  2. **Backend Monolith**: Ứng dụng Spring Boot đơn khối ([AIoTLibTQBApplication.java](../src/main/java/com/example/AIoTLibTQB/AIoTLibTQBApplication.java#L9-L17)) xử lý đồng thời 4 vai trò trong cùng một tiến trình JVM: (a) RESTful API & IAM/RBAC/ABAC, (b) MQTT Consumer/Publisher qua Spring Integration, (c) Engine lọc nhiễu – tính điểm tiện nghi – máy trạng thái cảnh báo (FSM) – tổng hợp dữ liệu (Rollup), và (d) STOMP In-Memory WebSocket Broker đẩy dữ liệu thời gian thực kèm gửi Email SMTP bất đồng bộ.
  3. **Frontend Web & Kiosk**: Ứng dụng Next.js App Router chạy chế độ `standalone` ([next.config.ts](../frontend/next.config.ts#L5-L17)) phục vụ cả giao diện điều hành nội bộ lẫn màn hình tra cứu công khai `/kiosk`.
  4. **Message Broker & Database**: Eclipse Mosquitto tiếp nhận luồng MQTT từ thiết bị/bộ giả lập; MongoDB lưu trữ dữ liệu danh mục và chuỗi thời gian (`TimeSeries`).

```mermaid
flowchart LR
    Sim["IoT Devices / Node.js Simulator"] -- "MQTT/MQTTS QoS 1 (1883/8883)" --> Mosq["Eclipse Mosquitto 2.0"]
    Mosq <-- "Spring Integration Paho" --> BE["Spring Boot 3.5.16 Monolith (:8080)"]
    BE <--> Mongo[("MongoDB 8.0 (:27017)")]
    BE -- "SMTP STARTTLS (:587)" --> Mail["SMTP Server"]
    Client["Browser (Staff / Public Kiosk)"] <--> Edge["Caddy 2 / Gateway (:80/:443/:4000)"]
    Edge -- "/api/v1/* & /ws-aiot" --> BE
    Edge -- "UI Routes & Static CAD SVG" --> FE["Next.js 15.5.29 (:3000)"]
    FE -- "Internal Rewrite /api/v1/*" --> BE
```

### 1.2. Tech Stack chính xác kèm phiên bản trong mã nguồn

| Thành phần | Công nghệ & Thư viện | Phiên bản khai báo | Dẫn chứng mã nguồn |
| :--- | :--- | :--- | :--- |
| **Ngôn ngữ Backend** | Java (chạy trên `eclipse-temurin:21-jre-alpine`) | `21` | [pom.xml](../pom.xml#L21-L22), [Dockerfile](../Dockerfile#L1-L11) |
| **Framework Backend** | Spring Boot (`spring-boot-starter-parent`) | `3.5.16` | [pom.xml](../pom.xml#L8-L13) |
| **Web Server nhúng** | Apache Tomcat (`tomcat.version`), Jackson BOM | `10.1.63` / `2.21.9` | [pom.xml](../pom.xml#L23-L24) |
| **Bảo mật & Rate Limit** | Spring OAuth2 Resource Server, `spring-security-crypto`, `nimbus-jose-jwt`, `bucket4j-core`, `caffeine` | Nimbus `10.0.2`, Bucket4j `8.10.1` | [pom.xml](../pom.xml#L43-L96) |
| **Codegen & Mapping** | Lombok, MapStruct, `lombok-mapstruct-binding` | `1.18.38`, `1.5.5.Final`, `0.2.0` | [pom.xml](../pom.xml#L25-L27) |
| **Quan sát & Email** | Spring Boot Actuator, `micrometer-registry-prometheus`, `spring-boot-starter-mail` | Quản lý bởi Spring Boot `3.5.16` | [pom.xml](../pom.xml#L64-L72), [pom.xml](../pom.xml#L119-L122) |
| **Ngôn ngữ & Runtime FE** | TypeScript trên Node.js (`node:22-alpine`) | TS `^5.6.3`, Node `22` | [frontend/package.json](../frontend/package.json#L28-L38), [frontend/Dockerfile](../frontend/Dockerfile#L1) |
| **Framework Frontend** | Next.js (App Router), React, React DOM | Next `^15.5.29`, React `^19.0.0` | [frontend/package.json](../frontend/package.json#L19-L21) |
| **State, Data & Styling FE** | TanStack React Query, Zustand, Tailwind CSS, Lucide React, `clsx`, `tailwind-merge` | Query `^5.59.0`, Zustand `^5.0.1`, Tailwind `^3.4.14`, Lucide `^0.454.0` | [frontend/package.json](../frontend/package.json#L16-L23), [frontend/package.json](../frontend/package.json#L37) |
| **Cơ sở dữ liệu** | MongoDB (`spring-boot-starter-data-mongodb`), công cụ dev `mongo-express` | MongoDB `8.0`, Mongo Express `1.0.2` | [docker-compose.yml](../docker-compose.yml#L9-L10), [docker-compose.yml](../docker-compose.yml#L51-L52), [pom.xml](../pom.xml#L54-L57) |
| **MQTT Broker & Client** | Eclipse Mosquitto; Backend: `spring-integration-mqtt` + Eclipse Paho MQTT v3; Simulator: `mqtt` (Node.js) | Mosquitto `2.0`, Paho `1.2.5`, `mqtt.js` `^5.10.3` | [docker-compose.yml](../docker-compose.yml#L87-L88), [pom.xml](../pom.xml#L103-L112), [tools/iot-simulator/package.json](../tools/iot-simulator/package.json#L18-L20) |
| **WebSocket / Realtime** | Backend: `spring-boot-starter-websocket` (STOMP + SockJS); Frontend: `@stomp/stompjs` | `@stomp/stompjs` `^7.0.0` | [pom.xml](../pom.xml#L114-L117), [frontend/package.json](../frontend/package.json#L15) |
| **Reverse Proxy / Tunnel** | Caddy, Cloudflare Tunnel (`cloudflared`) | `caddy:2-alpine`, `cloudflared:latest` | [docker-compose.prod.yml](../docker-compose.prod.yml#L68-L69), [docker-compose.tunnel.yml](../docker-compose.tunnel.yml#L64-L65) |
| **Kiểm thử tự động** | Backend: `spring-boot-starter-test` (JUnit 5/Mockito); Frontend: `vitest`, `@testing-library/react`, `axe-core`; Simulator: `node --test` | Vitest `^2.1.4`, RTL `^16.0.1`, `axe-core` `^4.14.1` | [pom.xml](../pom.xml#L124-L128), [frontend/package.json](../frontend/package.json#L26-L40), [tools/iot-simulator/package.json](../tools/iot-simulator/package.json#L14) |

> `[XÁC NHẬN]` **Lưu ý phạm vi Virtual Threads**: `spring.threads.virtual.enabled` không được bật toàn cục cho Tomcat trong [application.yaml](../src/main/resources/application.yaml#L1-L76); Java 21 Virtual Threads được khởi tạo tường minh cho kênh xử lý MQTT Inbound tại [MqttConfig.java](../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java#L103), tự recycle adapter tại [MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L215) và tác vụ rollup khởi động tại [TelemetryRollupService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetryRollupService.java#L51). Toàn bộ [README.md](../README.md) và bộ `docs/` đã được đối chiếu đồng bộ theo đúng phiên bản mã nguồn trên (`Spring Boot 3.5.16`, `Vitest ^2.1.4`, `11` `@Document` collections, `60` mã lỗi `ErrorCode`).

### 1.3. Cây thư mục chính và vai trò từng thư mục
`[XÁC NHẬN]` Cấu trúc thư mục thực tế của phần mềm trong repository:

```text
AioT/
├── src/
│   ├── main/java/com/example/AIoTLibTQB/
│   │   ├── configuration/       # Cấu hình Security, JWT, MQTT, WebSocket STOMP, RateLimit, Async, Seed DB
│   │   ├── controller/          # 10 REST Controllers (/api/v1/*)
│   │   ├── document/            # 11 MongoDB @Document collections & 10 embedded sub-documents
│   │   ├── dto/                 # Payloads cho MQTT (dto/mqtt), Request (dto/request), Response (dto/response)
│   │   ├── enums/               # 8 Enums (Role, Permission, ErrorCode, RoomType, AlertType/Status/Severity/Workflow)
│   │   ├── exception/           # AppException & GlobalExceptionHandler (@RestControllerAdvice)
│   │   ├── mapper/              # MapStruct mappers (UserMapper, RoleMapper, PermissionMapper)
│   │   ├── repository/          # 9 Spring Data MongoRepository interfaces
│   │   └── service/             # Nghiệp vụ lõi: MQTT dispatch, Sanitizer, ComfortScore, Alert FSM, Rollup, ABAC
│   ├── main/resources/          # application.yaml, application-prod.yaml, logback-spring.xml
│   └── test/java/...            # 44 lớp unit/integration test cho Backend
├── frontend/
│   ├── public/floorplans/       # 10 tệp bản vẽ vector tĩnh tqb-floor-1.svg .. tqb-floor-10.svg
│   └── src/
│       ├── app/                 # Next.js App Router: 17 routes (/, /login, /kiosk và nhóm (protected)/*)
│       ├── components/          # AppShell layout và các UI primitives (Modal, Drawer, Table, Toast, Status...)
│       ├── config/              # Biến môi trường, ngưỡng màu, catalog nội thất, 96 room presets TQB 10 tầng
│       ├── features/            # Logic gọi API, React Query hooks, Zustand auth store & UI theo từng phân hệ
│       ├── i18n/                # Từ điển đa ngôn ngữ đối xứng Việt - Anh (vi.ts, en.ts, floorplanMessages.ts)
│       ├── lib/                 # HTTP client + refresh queue, STOMP client, RBAC capabilities, thuật toán bản đồ 2D & 29 file test
│       └── types/               # Định nghĩa kiểu TypeScript (api.ts) khớp DTO Backend
├── mosquitto/config/            # Cấu hình Broker MQTT (mosquitto.conf, mosquitto.prod.conf) và ACL (acl.conf)
├── deploy/                      # Caddyfile, script khởi tạo schema/index MongoDB, quản lý user MQTT, backup/restore/DR
├── tools/
│   ├── iot-simulator/           # Bộ giả lập mạch cảm biến IoT bằng Node.js (provision REST + bắn kịch bản MQTT)
│   ├── cloudflared/             # Node.js reverse proxy gateway (:4000) & script mở Cloudflare Tunnel
│   ├── floorplan/               # Script Python trích xuất SVG mặt bằng từ file PDF kiến trúc
│   ├── furniture-layout/        # Script Python sinh dữ liệu JSON bố cục bàn ghế mẫu
│   └── acceptance-recorder/     # Script Python quay/chụp kiểm thử nghiệm thu giao diện
├── demo/scripts/                # Script kiểm chứng tự động ma trận phân quyền RBAC (Python) và cô lập vùng STOMP (Node.js)
└── docs/                        # Tài liệu kiến trúc, đặc tả API/giao thức và báo cáo kiểm toán hệ thống
```

---

## 2. Giao tiếp giữa Thiết bị IoT và Server

### 2.1. Giao thức truyền dữ liệu, Topic, QoS và Tần suất
- **Giao thức vận hành thực tế** `[XÁC NHẬN]`: Giao tiếp dữ liệu cảm biến và điều khiển thiết bị sử dụng **MQTT v3.1.1** qua Eclipse Mosquitto (`tcp://...:1883` ở môi trường dev tại [mosquitto.conf](../mosquitto/config/mosquitto.conf#L1) và **MQTTS One-way Server TLSv1.2+** trên cổng `8883` ở môi trường prod tại [mosquitto.prod.conf](../mosquitto/config/mosquitto.prod.conf#L1-L8), `require_certificate false`).
- **Xác thực & Phân quyền trên Broker** `[XÁC NHẬN]`: Cấm kết nối ẩn danh (`allow_anonymous false`), xác thực bằng `password_file` và phân quyền theo mẫu `%u` (MQTT username = `hardwareId`) trong [acl.conf](../mosquitto/config/acl.conf#L3-L18):
  - Thiết bị chỉ được `write devices/%u/telemetry`, `write devices/%u/status` và `read devices/%u/command`.
  - Tài khoản dịch vụ Backend (`aiot_backend`) mở 2 kết nối Paho độc lập: Inbound Consumer (`clientId = aiot_backend_consumer`, `cleanSession = false`, `manualAcks = true`, `maxInflight = 100`, xử lý trên Virtual Threads) và Outbound Publisher (`aiot_backend_consumer_publisher`, `async = true`) ([MqttConfig.java](../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java#L41-L141), [MqttProperties.java](../src/main/java/com/example/AIoTLibTQB/configuration/MqttProperties.java#L15-L26)).

| MQTT Topic | Chiều | QoS | `retain` | Mục đích & Tọa độ mã nguồn |
| :--- | :---: | :---: | :---: | :--- |
| `devices/{hardwareId}/telemetry` | Thiết bị -> Server | `1` | `false` | Gửi số đo cảm biến định kỳ ([MqttProperties.java](../src/main/java/com/example/AIoTLibTQB/configuration/MqttProperties.java#L19), [tools/iot-simulator/src/index.js](../tools/iot-simulator/src/index.js#L347-L350)) |
| `devices/{hardwareId}/status` | Thiết bị/Broker -> Server | `1` | `false` | Báo `online` khi kết nối, `offline` khi tắt chủ động hoặc bản tin LWT do Broker phát khi đứt kết nối ([tools/iot-simulator/src/index.js](../tools/iot-simulator/src/index.js#L208-L212), [tools/iot-simulator/src/index.js](../tools/iot-simulator/src/index.js#L269-L270)) |
| `devices/{hardwareId}/command` | Server -> Thiết bị | `1` | `false` | Đẩy lệnh đổi trạng thái đèn LED cảnh báo độ ồn xuống thiết bị ([DeviceCommandPublisherImpl.java](../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java#L74-L97)) |

- **Tần suất gửi/nhận trong code** `[XÁC NHẬN]`:
  - **Simulator CLI mặc định**: `500 ms`/gói/thiết bị (`SIM_INTERVAL_MS = 500` tại [tools/iot-simulator/src/config.js](../tools/iot-simulator/src/config.js#L26)).
  - **Simulator trên Docker Compose**: `2000 ms`/gói/thiết bị (`SIM_INTERVAL_MS = 2000` tại [docker-compose.yml](../docker-compose.yml#L324)).
  - **MQTT Keepalive**: `30 giây` ở cả Simulator ([tools/iot-simulator/src/config.js](../tools/iot-simulator/src/config.js#L25)) và Backend Paho ([MqttConfig.java](../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java#L58)).
  - **Throttle cập nhật `lastSeenAt` xuống MongoDB**: tối đa 1 lần / `30 giây` / thiết bị đang `ONLINE` ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L94)).
  - **Quét Watchdog thiết bị mất kết nối**: mỗi `15 giây`, ngưỡng đánh dấu `OFFLINE` là `2 phút` không có tin ([DeviceWatchdogService.java](../src/main/java/com/example/AIoTLibTQB/service/DeviceWatchdogService.java#L91-L95)).
  - **Chu kỳ gộp (Conflation) đẩy từ Backend xuống WebSocket UI**: mỗi `500 ms` ([TelemetryConflationService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetryConflationService.java#L30)).

### 2.2. Cấu trúc JSON Payload thực tế trong Code

1. **Payload Uplink Telemetry** (`devices/{hardwareId}/telemetry`) `[XÁC NHẬN]` — ánh xạ bởi [TelemetryPayload.java](../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java#L13-L106) (hỗ trợ thêm trường tùy chọn `is_replay` và `acoustics.noise` đơn lẻ; mẫu dưới đây trích từ [signalModel.js](../tools/iot-simulator/src/signalModel.js#L141-L160)):
```json
{
  "hardware_id": "ESP32_TQB_411_NW",
  "timestamp": 1733891284000,
  "wifi_rssi": -58,
  "data": {
    "acoustics": {
      "noise_avg": 45.2,
      "noise_peak": 54.6
    },
    "air_quality": {
      "pm2_5": 14.3
    },
    "environment": {
      "temperature": 24.8,
      "humidity": 56.4,
      "lux": 420.5,
      "co2": 512
    }
  }
}
```
*(DTO Backend [TelemetryPayload.java](../src/main/java/com/example/AIoTLibTQB/dto/mqtt/TelemetryPayload.java#L77-L90) còn chấp nhận `pm1_0`, `pm4_0`, `pm10` trong `air_quality` nếu thiết bị gửi lên).*

2. **Payload Uplink Status & LWT** (`devices/{hardwareId}/status`) `[XÁC NHẬN]` — ánh xạ bởi [StatusPayload.java](../src/main/java/com/example/AIoTLibTQB/dto/mqtt/StatusPayload.java#L13-L34) và phát bởi [signalModel.js](../tools/iot-simulator/src/signalModel.js#L163-L174) / LWT tại [tools/iot-simulator/src/index.js](../tools/iot-simulator/src/index.js#L208-L212):
```json
{
  "hardware_id": "ESP32_TQB_411_NW",
  "status": "online",
  "reason": "power_on",
  "uptime_seconds": 0,
  "timestamp": 1733891280000,
  "firmware_version": "1.3.0"
}
```
*(Bản tin LWT đăng ký với Broker có dạng: `{"hardware_id":"ESP32_TQB_411_NW","status":"offline","reason":"lwt"}`).*

3. **Payload Downlink Command** (`devices/{hardwareId}/command`) `[XÁC NHẬN]` — ánh xạ bởi [DeviceCommandPayload.java](../src/main/java/com/example/AIoTLibTQB/dto/mqtt/DeviceCommandPayload.java#L12-L33) và phát tại [DeviceCommandPublisherImpl.java](../src/main/java/com/example/AIoTLibTQB/service/DeviceCommandPublisherImpl.java#L80-L93) (`led_state` nhận 1 trong 4 giá trị: `NORMAL`, `WARN_PULSE`, `CRITICAL_BLINK`, `STAFF_DISPATCHED`):
```json
{
  "command": "SET_LED_STATE",
  "hardware_id": "ESP32_TQB_411_SCW",
  "led_state": "WARN_PULSE",
  "reason": "TIER1_NOISE_AVG_PENDING",
  "measured_value": 69.5,
  "threshold_value": 60.0,
  "timestamp": 1733891290000
}
```

### 2.3. Cơ chế xử lý mất kết nối, dữ liệu lỗi và đồng bộ lại
- **Khi thiết bị mất kết nối** `[XÁC NHẬN]`:
  - **Hai tầng phát hiện**: (1) Tức thời khi nhận gói `status="offline"` / LWT trên `devices/{hardwareId}/status` ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L322-L355)); (2) Quét bù mỗi `15s` bởi [DeviceWatchdogService.java](../src/main/java/com/example/AIoTLibTQB/service/DeviceWatchdogService.java#L91-L164) cho các thiết bị `isActive=true` có `lastSeenAt` quá `2 phút`.
  - **Chặn LWT đến muộn (Stale LWT Guard)**: `isStaleOfflineStatus` bỏ qua gói `offline` nếu `timestamp < recentSeen` hoặc có `reason` chứa `"lwt"` nhưng thiết bị vừa gửi dữ liệu trong vòng `5 giây` gần nhất ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L586-L605)).
  - **Hệ quả xử lý**: Đổi `connectionState = "OFFLINE"`, ghi `lastOfflineAt`, rút chỉ số của riêng node đó khỏi bộ nhớ gộp phòng (`latestTelemetryCache.removeDeviceTelemetry`), tự động đóng các cảnh báo môi trường đang mở của node đó và phát cảnh báo `DEVICE_OFFLINE` ([AlertRuleEngine.java](../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java#L1589-L1690)).
- **Khi thiết bị gửi dữ liệu lỗi, giả mạo hoặc trùng lặp** `[XÁC NHẬN]`:
  1. **Kiểm tra Topic & Anti-Spoofing**: Topic bắt buộc khớp regex `^devices/([A-Za-z0-9_.-]{3,64})/(status|telemetry)$` và `payload.hardware_id` phải trùng khít với `{hardwareId}` trên topic; nếu sai sẽ hủy gói và ACK ngay để không kẹt hàng đợi Broker ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L144-L183), [MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L389-L394)).
  2. **JSON hỏng & Rate Limit MQTT**: Lỗi cú pháp JSON được bắt riêng, cắt log tối đa `256` ký tự và ACK bỏ gói; mỗi `hardwareId` bị giới hạn bằng Bucket4j (burst `60` gói, tốc độ hồi `10` gói/giây) ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L102-L104), [MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L245-L270)).
  3. **Khử trùng lặp QoS 1**: Dùng Caffeine cache `telemetryDedupCache` (TTL `60s`, tối đa `50.000` khóa) theo khóa `hardwareId:timestampMs:sha256_8bytes(payload)` ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L423-L430), [MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L607-L615)).
  4. **Lọc biên vật lý (OOB)**: Giá trị vượt ngưỡng vật lý hoặc `NaN`/`Infinity` bị gán `null` (không forward-fill) và chuyển sang đánh giá lỗi `SENSOR_MALFUNCTION`; gói không có bất kỳ số đo hợp lệ nào sẽ không lưu DB ([TelemetrySanitizerService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java#L95-L116), [TelemetrySanitizerService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java#L318-L328)).
  5. **Thiết bị lạ chưa đăng ký**: Không lưu dữ liệu đo mà đẩy vào hàng đợi tạm trên RAM (`DiscoveredDeviceService`, tối đa `1.000` mục, TTL `10 phút`) để quản trị viên duyệt đăng ký; riêng gói `status="offline"` của thiết bị lạ bị bỏ qua ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L299-L307), [DiscoveredDeviceService.java](../src/main/java/com/example/AIoTLibTQB/service/DiscoveredDeviceService.java#L25-L79)).
- **Khi đồng bộ lại / tự phục hồi kết nối** `[XÁC NHẬN]`:
  - **Đồng bộ gói lưu ngoại tuyến (Offline Replay / Gói trễ)**: Nếu `now - timestamp > 60s` hoặc `(is_replay == true && rawTimestamp <= 0)`, Backend gắn cờ `isStalePacket = true`: chỉ lọc biên và ghi vào lịch sử MongoDB, **không** ghi đè `LatestTelemetryCache`/WebSocket, **không** cập nhật forward-fill cache và **không** kích hoạt cảnh báo giả ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L415-L421), [MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L503-L517)).
  - **Khôi phục trạng thái sống**: Khi nhận lại gói `online` hoặc gói `telemetry` hợp lệ, hệ thống tự chuyển thiết bị về `ONLINE`, đóng cảnh báo `DEVICE_OFFLINE` (có cửa sổ chống chập chờn `30s` `OFFLINE_FLAP_WINDOW`) và tính lại trung bình phòng ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L458-L485), [AlertRuleEngine.java](../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java#L1608-L1629)).
  - **Chống nghẽn DB & Tự recycle kết nối Paho**: Số luồng ghi `telemetry_records` đồng thời được chặn bởi `Semaphore(30, true)` (chờ tối đa `3000ms`). Nếu ghi DB lỗi/timeout, Backend **không gửi MQTT ACK** để giữ gói QoS 1 trên Broker và gỡ khóa dedup; khi số gói chưa ACK chạm ngưỡng `10` (`UNACKED_RECONNECT_THRESHOLD`), một Virtual Thread tự động `stop()` rồi `start()` lại MQTT Adapter (cooldown `15s`) với `cleanSession = false` để Broker phát lại các gói chưa xử lý ([MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L98-L101), [MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L184-L231), [MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L520-L543)).

---

## 3. Cơ sở dữ liệu (Database Schema)

### 3.1. Hệ quản trị CSDL và cơ chế quản lý Schema/Index
- `[XÁC NHẬN]` Sử dụng **MongoDB 8.0** chế độ Standalone container (`--wiredTigerCacheSizeGB 0.4`, database mặc định `aiot_identity_db` tại [docker-compose.yml](../docker-compose.yml#L9-L28)).
- `[XÁC NHẬN]` Toàn bộ dự án **không sử dụng `@DBRef` hay `@DocumentReference`**; quan hệ giữa các bảng được thiết kế theo 2 cơ chế: (1) **Tham chiếu khóa ngoại logic bằng chuỗi ID/mã tự nhiên** (`roomId`, `deviceId`, `hardwareId`, `zoneId`, `username`) được kiểm tra toàn vẹn ở tầng Service, và (2) **Nhúng bản sao (`Embedded Sub-documents`)** như `User.roles` nhúng `Set<Role>` (đồng bộ qua `mongoTemplate.updateMulti` khi sửa/xóa Role tại [RoleService.java](../src/main/java/com/example/AIoTLibTQB/service/RoleService.java#L134-L164)).
- `[XÁC NHẬN]` Ở môi trường dev, `auto-index-creation: true` cùng [MongoTimeSeriesInitConfig.java](../src/main/java/com/example/AIoTLibTQB/configuration/MongoTimeSeriesInitConfig.java#L14-L30) tự tạo collection TimeSeries và indexes. Ở môi trường prod, `auto-index-creation: false` ([application-prod.yaml](../src/main/resources/application-prod.yaml#L4)), toàn bộ TimeSeries collection và hơn 20 indexes/TTL được khởi tạo idempotent qua script [02-create-timeseries-and-indexes.js](../deploy/mongo-init/02-create-timeseries-and-indexes.js#L1-L133) và [ensure-mongo-schema.sh](../deploy/ensure-mongo-schema.sh#L25-L38).

### 3.2. Danh sách 11 Collections chính, khóa và mối quan hệ
`[XÁC NHẬN]` Mã nguồn trong `src/main/java/com/example/AIoTLibTQB/document/` định nghĩa **11 `@Document` collections** (cùng 10 lớp sub-document nhúng; riêng danh mục 4 phân khu `ZONE_A`, `ZONE_B`, `ZONE_C`, `ZONE_HALL` không lưu bảng DB mà cấu hình tĩnh trong [application.yaml](../src/main/resources/application.yaml#L61-L70)):

| # | Collection | Lớp nguồn | Khóa chính (`@Id`) | Trường dữ liệu quan trọng | Khóa ngoại logic / Nhúng & TTL / Index chính |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `users` | [User.java](../src/main/java/com/example/AIoTLibTQB/document/User.java#L17-L58) | `id` (`String`) | `username` (unique), `password` (BCrypt), `email`, `phone`, `isActive`, `credentialsUpdatedAt`, `assignedZones` (`Set<String>`), `createdAt` | Nhúng `roles: Set<Role>`; `assignedZones` tham chiếu `ZoneProperties`; compound index `{isActive, assignedZones}` và `{'roles._id': 1}` |
| 2 | `roles` | [document/Role.java](../src/main/java/com/example/AIoTLibTQB/document/Role.java#L11-L26) | `name` (`String`, VD: `ADMIN`) | `description`, `permissions` (`Set<Permission>`) | Nhúng `Set<Permission>` |
| 3 | `permissions` | [document/Permission.java](../src/main/java/com/example/AIoTLibTQB/document/Permission.java#L8-L21) | `name` (`String`) | `description` | Được nhúng vào `roles` và `users` |
| 4 | `invalidated_tokens` | [InvalidatedToken.java](../src/main/java/com/example/AIoTLibTQB/document/InvalidatedToken.java#L11-L24) | `id` (`String` = JWT `jti`) | `expiryTime` (`Date`) | **TTL Index `0s`** trên `expiryTime` (tự xóa khi token hết hạn) |
| 5 | `rooms` | [Room.java](../src/main/java/com/example/AIoTLibTQB/document/Room.java#L15-L58) | `id` (`String`) | `code` (unique, VD: `TQB_411`), `name`, `floor`, `capacity` (sức chứa thiết kế tĩnh), `targetComfortScore`, `type` (`STUDY_ROOM` / `BOOK_STORAGE` / `CIRCULATION_HALL`), `publicVisible` | `zoneId` -> `ZoneProperties`; nhúng `boundaryPolygon: List<Point2D>`, `structuralColumns: List<Point2D>`, `thresholds: RoomThresholdConfig`; index trên `code`, `floor`, `zoneId` |
| 6 | `room_furniture_layouts` | [RoomFurnitureLayout.java](../src/main/java/com/example/AIoTLibTQB/document/RoomFurnitureLayout.java#L15-L42) | `id` (`String`) | `roomId` (unique), `version` (`@Version`), `updatedBy`, `updatedAt`, `items`, `auditHistory` | **1–1** với `rooms._id` qua `roomId`; nhúng `List<FurnitureItemDoc>` và `List<FurnitureAuditEntry>` (tối đa 50 bản ghi) |
| 7 | `devices` | [Device.java](../src/main/java/com/example/AIoTLibTQB/document/Device.java#L15-L70) | `id` (`String`) | `hardwareId` (unique), `name`, `apiKeyHash`, `posX`, `posY` (`0..1`), `deviceType`, `firmwareVersion`, `lastWifiRssi`, `isActive`, `connectionState` (`ONLINE`/`OFFLINE`), `lastSeenAt`, `lastOfflineAt`, `credentialsUpdatedAt` | **N–1** với `rooms._id` qua `roomId`; `zoneId` -> `ZoneProperties`; compound index `{isActive, lastSeenAt}` cho Watchdog |
| 8 | `telemetry_records` | [TelemetryRecord.java](../src/main/java/com/example/AIoTLibTQB/document/TelemetryRecord.java#L14-L53) | `id` (`String`) | **MongoDB `@TimeSeries`** (`timeField="timestamp"`, `metaField="metadata"`, `granularity=SECONDS`): `wifiRssi`, `acoustics` (`noiseAvg`, `noisePeak`), `airQuality` (`pm1_0`, `pm2_5`, `pm4_0`, `pm10`), `environment` (`temperature`, `humidity`, `lux`, `co2`), `comfortScore` | `metadata` (`TelemetryMetadata`) chứa `deviceId` -> `devices._id`, `hardwareId` -> `devices.hardwareId`, `roomId` -> `rooms._id`; **TimeSeries TTL `90 ngày`** (`7.776.000s`); compound index theo `(deviceId, timestamp)` & `(roomId, timestamp)` |
| 9 | `telemetry_hourly` | [TelemetryHourlyRecord.java](../src/main/java/com/example/AIoTLibTQB/document/TelemetryHourlyRecord.java#L13-L56) | `id` (`String`) | `roomId`, `bucketTime` (đầu giờ UTC), `sampleCount`, và 7 bộ `(Avg, Min, Max)` cho `comfortScore`, `temp`, `humidity`, `noise`, `pm25`, `lux`, `co2` | **N–1** với `rooms._id` qua `roomId`; unique compound `{roomId, bucketTime}`; **TTL Index `365 ngày`** (`31.536.000s`) |
| 10 | `telemetry_daily` | [TelemetryDailyRecord.java](../src/main/java/com/example/AIoTLibTQB/document/TelemetryDailyRecord.java#L13-L56) | `id` (`String`) | Cấu trúc thống kê giống hệt `telemetry_hourly`, gom theo ngày (`00:00:00Z`) | **N–1** với `rooms._id` qua `roomId`; unique compound `{roomId, bucketTime}`; **TTL Index `1825 ngày` (5 năm)** (`157.680.000s`) |
| 11 | `alerts` | [Alert.java](../src/main/java/com/example/AIoTLibTQB/document/Alert.java#L20-L102) | `id` (`String`) | `version` (`@Version`), `type`, `metricType`, `severity`, `severityRank` (`1..4`), `status` (`FIRING`/`ACKNOWLEDGED`/`RESOLVED`), `workflowStatus` (`NEW`/`ACKNOWLEDGED`/`IN_PROGRESS`/`RESOLVED`), `currentValue`, `threshold`, `message`, `sensorRecovered`, `snoozeUntil`, `openingEmailSentAt`, `resolvedEmailSentAt`, `handlingNote`, `resolutionTag` | Tham chiếu logic `roomId` -> `rooms._id`, `deviceId`/`hardwareId` -> `devices`, `zoneId` -> `ZoneProperties`, `assignedTo`/`acknowledgedBy`/`resolvedBy` -> `users.username`; nhúng `affectedNodes: List<AffectedNodeSnapshot>`; **TTL `365 ngày`** trên `resolvedAt` + 8 compound indexes |

---

## 4. Danh sách API / Chức năng Backend

### 4.1. Danh sách REST API Endpoints chính
`[XÁC NHẬN]` Backend cung cấp **10 `@RestController`** (tổng cộng 39 phương thức xử lý tương ứng 42 đường dẫn REST) dưới tiền tố `/api/v1`, toàn bộ trả về cấu trúc chung `ApiResponse<T> { code, message, result }` ([ApiResponse.java](../src/main/java/com/example/AIoTLibTQB/dto/response/ApiResponse.java#L12-L20), mặc định `code = 1000` khi thành công), cùng endpoint WebSocket STOMP `/ws-aiot`:

#### a) Xác thực & Quản trị định danh (`AuthenticationController`, `UserController`, `RoleController`, `PermissionController`)
| Method | URL | Quyền truy cập | Đầu vào chính | Đầu ra `result` | Chức năng & Tọa độ |
| :---: | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/login` | Public | `AuthenticationRequest { username, password }` | `AuthenticationResponse { token, refreshToken }` | Đăng nhập BCrypt, cấp Access JWT (1h) & Refresh JWT (24h) ([AuthenticationController.java](../src/main/java/com/example/AIoTLibTQB/controller/AuthenticationController.java#L30-L35)) |
| `POST` | `/api/v1/auth/introspect` | Public | `IntrospectRequest { token }` | `IntrospectResponse { valid }` | Kiểm tra tính hợp lệ của JWT ([AuthenticationController.java](../src/main/java/com/example/AIoTLibTQB/controller/AuthenticationController.java#L37-L43)) |
| `POST` | `/api/v1/auth/logout` | Public | `LogoutRequest { token, refreshToken? }` | `Void` | Đưa `jti` của token vào blacklist `invalidated_tokens` ([AuthenticationController.java](../src/main/java/com/example/AIoTLibTQB/controller/AuthenticationController.java#L45-L50)) |
| `POST` | `/api/v1/auth/refresh` | Public | `RefreshRequest { token }` | `AuthenticationResponse` | Xoay vòng Refresh Token một lần (single-use rotation) ([AuthenticationController.java](../src/main/java/com/example/AIoTLibTQB/controller/AuthenticationController.java#L52-L58)) |
| `POST` | `/api/v1/users` | `MANAGE_USERS` | `UserCreationRequest { username, password, email, phone, roles, assignedZones }` | `UserResponse` | Tạo tài khoản nhân sự mới ([UserController.java](../src/main/java/com/example/AIoTLibTQB/controller/UserController.java#L28-L33)) |
| `GET` | `/api/v1/users` | `MANAGE_USERS` | Query: `page`, `size` (`<=100`), `sortBy`, `sortDir` | `PageResponse<UserResponse>` | Phân trang danh sách người dùng ([UserController.java](../src/main/java/com/example/AIoTLibTQB/controller/UserController.java#L35-L55)) |
| `GET` | `/api/v1/users/myInfo` | Authenticated | Không có | `UserResponse` | Lấy hồ sơ tài khoản đang đăng nhập ([UserController.java](../src/main/java/com/example/AIoTLibTQB/controller/UserController.java#L57-L62)) |
| `POST` | `/api/v1/users/change-password` | Authenticated | `PasswordChangeRequest { oldPassword, newPassword }` | `Void` | Đổi mật khẩu cá nhân & thu hồi tức thời các JWT cũ ([UserController.java](../src/main/java/com/example/AIoTLibTQB/controller/UserController.java#L64-L70)) |
| `GET` | `/api/v1/users/{userId}` | `MANAGE_USERS` hoặc chính chủ | Path: `userId` | `UserResponse` | Xem chi tiết người dùng ([UserController.java](../src/main/java/com/example/AIoTLibTQB/controller/UserController.java#L72-L77)) |
| `PUT` | `/api/v1/users/{userId}` | `MANAGE_USERS` hoặc chính chủ | `UserUpdateRequest { password?, email?, phone?, roles?, assignedZones? }` | `UserResponse` | Cập nhật hồ sơ (chỉ `MANAGE_USERS` mới sửa được `password`/`roles`/`assignedZones`) ([UserController.java](../src/main/java/com/example/AIoTLibTQB/controller/UserController.java#L79-L86)) |
| `PATCH` | `/api/v1/users/{userId}/status` | `MANAGE_USERS` | `UserStatusRequest { active }` | `UserResponse` | Khóa / mở khóa tài khoản (chặn tự khóa & khóa Admin cuối cùng) ([UserController.java](../src/main/java/com/example/AIoTLibTQB/controller/UserController.java#L88-L95)) |
| `DELETE` | `/api/v1/users/{userId}` | `MANAGE_USERS` | Path: `userId` | `String` | Xóa tài khoản (bảo vệ Admin cuối cùng) ([UserController.java](../src/main/java/com/example/AIoTLibTQB/controller/UserController.java#L97-L103)) |
| `GET` | `/api/v1/roles` | `MANAGE_ROLES` hoặc `MANAGE_USERS` | Không có | `List<RoleResponse>` | Danh sách vai trò kèm quyền hạn ([RoleController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoleController.java#L36-L42)) |
| `POST` / `PUT` / `DELETE` | `/api/v1/roles` & `/api/v1/roles/{name}` | `MANAGE_ROLES` | `RoleRequest { name, description, permissions }` | `RoleResponse` / `Void` | Tạo mới, cập nhật quyền (đồng bộ sang `users`), xóa role tùy chỉnh ([RoleController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoleController.java#L27-L55)) |
| `GET` / `POST` / `DELETE` | `/api/v1/permissions` & `/{name}` | `MANAGE_ROLES` | `PermissionRequest { name, description }` | `List<PermissionResponse>` / `PermissionResponse` / `Void` | Quản lý danh mục quyền nguyên tử ([PermissionController.java](../src/main/java/com/example/AIoTLibTQB/controller/PermissionController.java#L25-L43)) |

#### b) Quản lý Không gian, Nội thất, Thiết bị & Phân khu (`ZoneController`, `RoomController`, `DeviceController`, `PublicController`)
| Method | URL | Quyền truy cập (+ Zone ABAC) | Đầu vào chính | Đầu ra `result` | Chức năng & Tọa độ |
| :---: | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/zones` | 1 trong 6 quyền nghiệp vụ | Không có | `List<ZoneResponse>` | Liệt kê các phân khu nằm trong phạm vi của người dùng ([ZoneController.java](../src/main/java/com/example/AIoTLibTQB/controller/ZoneController.java#L24-L35)) |
| `POST` | `/api/v1/rooms` | `MANAGE_ZONES` | `RoomCreationRequest` (mã, tầng `0..20`, loại phòng, đa giác biên, cột, ngưỡng...) | `RoomResponse` | Tạo phòng mới kèm kiểm tra hình học đa giác ([RoomController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoomController.java#L44-L50)) |
| `GET` | `/api/v1/rooms` | `VIEW_ZONE_SUMMARY` | Query: `page`, `size` (`<=100`), `floor?` | `PageResponse<RoomResponse>` | Phân trang danh sách phòng theo tầng và phân khu ([RoomController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoomController.java#L52-L64)) |
| `GET` | `/api/v1/rooms/{id}` & `/code/{code}` | `VIEW_ZONE_SUMMARY` | Path: `id` hoặc `code` | `RoomResponse` | Chi tiết phòng theo ID hoặc mã phòng ([RoomController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoomController.java#L66-L80)) |
| `PUT` | `/api/v1/rooms/{id}` | `MANAGE_ZONES` | `RoomUpdateRequest` | `RoomResponse` | Cập nhật thông tin/đa giác phòng, tự đồng bộ `zoneId` xuống thiết bị ([RoomController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoomController.java#L103-L111)) |
| `PUT` | `/api/v1/rooms/{id}/thresholds` | `MANAGE_ALERT_CONFIG` | `RoomThresholdUpdateRequest` | `RoomResponse` | Cấu hình ngưỡng cảnh báo riêng cho phòng ([RoomController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoomController.java#L113-L121)) |
| `GET` / `PUT` | `/api/v1/rooms/{id}/furniture` | `GET`: `VIEW_ZONE_SUMMARY`<br>`PUT`: `EDIT_FURNITURE` hoặc `MANAGE_ZONES` | `PUT`: `RoomFurnitureUpdateRequest { expectedVersion, items, changeNote }` | `RoomFurnitureResponse` | Đọc / lưu sơ đồ nội thất 1:100 có kiểm tra va chạm OBB (SAT) và bảo toàn `IOT_NODE` ([RoomController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoomController.java#L82-L101)) |
| `DELETE` | `/api/v1/rooms/{id}` | Role `ADMIN` | Path: `id` | `Void` | Xóa phòng (chặn xóa nếu còn gắn thiết bị — mã lỗi `5006`) ([RoomController.java](../src/main/java/com/example/AIoTLibTQB/controller/RoomController.java#L123-L128)) |
| `GET` | `/api/v1/devices/discovered` | `MANAGE_DEVICES` | Không có | `List<DiscoveredDeviceResponse>` | Xem danh sách thiết bị lạ tự phát gói MQTT trong 10 phút qua ([DeviceController.java](../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java#L39-L45)) |
| `POST` | `/api/v1/devices` (hoặc `/register`) | `MANAGE_DEVICES` | `DeviceRegistrationRequest` (`hardwareId`, `zoneId`, `roomId`, `posX`, `posY`...) | `DeviceRegistrationResponse` | Đăng ký thiết bị mới, sinh khóa `rawApiKey` hiển thị 1 lần ([DeviceController.java](../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java#L47-L54)) |
| `GET` | `/api/v1/devices`, `/{id}`, `/zone/{zoneId}` | `VIEW_DEVICE_STATUS` | Query (`GET /devices`): `page`, `size`, `zoneId?`, `roomId?`, `search?`, `status?` (`online\|offline\|weak-wifi`) | `PageResponse<DeviceResponse>` / `DeviceResponse` / `List<DeviceResponse>` | Tra cứu và lọc trạng thái thiết bị theo vùng quản lý ([DeviceController.java](../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java#L89-L120)) |
| `PUT` | `/api/v1/devices/{id}` | `MANAGE_DEVICES` | `DeviceUpdateRequest` | `DeviceResponse` | Cập nhật thông tin, tọa độ, chuyển phòng thiết bị ([DeviceController.java](../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java#L56-L64)) |
| `POST` | `/api/v1/devices/{id}/regenerate-key` | `MANAGE_DEVICES` | Path: `id` | `DeviceRegistrationResponse` | Xoay lại `rawApiKey` và thu hồi Device JWT cũ ([DeviceController.java](../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java#L122-L128)) |
| `PATCH` | `/api/v1/devices/{id}/status` | `MANAGE_DEVICES` | Query: `active` (`boolean`) | `DeviceResponse` | Bật / vô hiệu hóa thiết bị (tự dọn cache & đóng cảnh báo) ([DeviceController.java](../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java#L130-L138)) |
| `DELETE` | `/api/v1/devices/{id}` | Role `ADMIN` | Path: `id` | `Void` | Xóa cứng thiết bị ([DeviceController.java](../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java#L140-L145)) |
| `POST` | `/api/v1/devices/authenticate` & `/{id}/heartbeat` | `authenticate`: Public<br>`heartbeat`: `WRITE_SENSOR_DATA` | `DeviceAuthRequest { hardwareId, apiKey }` | `AuthenticationResponse` / `Void` | Cấp Device JWT (8h) & gửi HTTP heartbeat *(hiện không dùng trong luồng MQTT thực tế — xem Mục 7)* ([DeviceController.java](../src/main/java/com/example/AIoTLibTQB/controller/DeviceController.java#L66-L87)) |
| `GET` | `/api/v1/public/rooms`, `/{id}/latest`, `/{id}/furniture` | Public | Query: `floor?` / Path: `id` | `List<PublicRoomStatusResponse>` / `PublicRoomStatusResponse` / `RoomFurnitureResponse` | API công khai cho Kiosk: ẩn phòng `BOOK_STORAGE` & `publicVisible=false`, gắn cờ `stale` (>10 phút), lọc sạch `IOT_NODE` và thông tin phần cứng ([PublicController.java](../src/main/java/com/example/AIoTLibTQB/controller/PublicController.java#L109-L181)) |

#### c) Truy vấn Telemetry & Quản lý Cảnh báo (`TelemetryController`, `AlertController`)
| Method | URL | Quyền truy cập (+ Zone ABAC) | Đầu vào chính | Đầu ra `result` | Chức năng & Tọa độ |
| :---: | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/telemetry/device/{deviceId}/latest` & `/room/{roomId}/latest` | `READ_SENSOR_DATA` | Path: `deviceId` / `roomId` | `TelemetryResponse` | Số đo mới nhất của 1 thiết bị hoặc trung bình gộp của 1 phòng ([TelemetryController.java](../src/main/java/com/example/AIoTLibTQB/controller/TelemetryController.java#L74-L88)) |
| `GET` | `/api/v1/telemetry/rooms/latest` | `READ_SENSOR_DATA` | Query: `roomIds?` (danh sách ID) | `Map<String, TelemetryResponse>` | Truy vấn hàng loạt số đo mới nhất nhiều phòng từ RAM cache + fallback DB ([TelemetryController.java](../src/main/java/com/example/AIoTLibTQB/controller/TelemetryController.java#L90-L195)) |
| `GET` | `/api/v1/telemetry/device/{deviceId}` & `/room/{roomId}` | `READ_SENSOR_DETAIL` | Query: `start?`, `end?` (cửa sổ `<= 24h`) | `List<TelemetryResponse>` (kèm header `X-Data-Truncated`, `X-Data-Limit: 2000`) | Lịch sử dữ liệu thô độ phân giải cao, trần tối đa `2.000` bản ghi ([TelemetryController.java](../src/main/java/com/example/AIoTLibTQB/controller/TelemetryController.java#L197-L235)) |
| `GET` | `/api/v1/telemetry/room/{roomId}/buckets` | `READ_SENSOR_DATA` | Query: `interval` (`15m\|1h\|1d`), `start`, `end` (`<= 1000` buckets) | `TelemetryBucketResponse` | Chuỗi thời gian gộp `min/max/avg` (định tuyến hybrid giữa bảng raw và bảng rollup) ([TelemetryController.java](../src/main/java/com/example/AIoTLibTQB/controller/TelemetryController.java#L237-L247)) |
| `GET` | `/api/v1/telemetry/overview/summary` | `READ_SENSOR_DATA` | Không có | `TelemetrySummaryResponse` | KPI tổng hợp toàn thư viện theo vùng: số phòng tối ưu, điểm TB, phân bố hạng, phòng tốt nhất/cần chú ý ([TelemetryController.java](../src/main/java/com/example/AIoTLibTQB/controller/TelemetryController.java#L249-L435)) |
| `GET` | `/api/v1/alerts`, `/unread-count`, `/unassigned-count` | `VIEW_ALERTS` | Query (`GET /alerts`): `roomId?`, `type?`, `status?`, `page`, `size`, `sortBy`, `direction` | `PageResponse<AlertResponse>` / `Long` | Phân trang cảnh báo, đếm số cảnh báo đang `FIRING` và số cảnh báo chưa có người nhận ([AlertController.java](../src/main/java/com/example/AIoTLibTQB/controller/AlertController.java#L30-L70)) |
| `POST` \| `PATCH` | `/api/v1/alerts/{id}/acknowledge` | `ACKNOWLEDGE_ALERT` | Path: `id` | `AlertResponse` | Xác nhận cảnh báo (`FIRING` -> `ACKNOWLEDGED`) ([AlertController.java](../src/main/java/com/example/AIoTLibTQB/controller/AlertController.java#L72-L79)) |
| `POST` \| `PATCH` | `/api/v1/alerts/{id}/resolve` | `ACKNOWLEDGE_ALERT` hoặc `MANAGE_ALERT_CONFIG` | Path: `id`, Query: `snoozeMinutes?` (`0..240`, mặc định `15`) | `AlertResponse` | Đóng cảnh báo thủ công kèm đặt thời gian snooze chống báo lặp ([AlertController.java](../src/main/java/com/example/AIoTLibTQB/controller/AlertController.java#L81-L94)) |
| `PATCH` | `/api/v1/alerts/{id}/workflow` | `ACKNOWLEDGE_ALERT` hoặc `MANAGE_ALERT_CONFIG` | `AlertWorkflowUpdateRequest { workflowStatus, assignedTo, handlingNote, resolutionTag, snoozeMinutes }` | `AlertResponse` | Cập nhật quy trình ca trực 1 chiều (`NEW -> ACKNOWLEDGED -> IN_PROGRESS -> RESOLVED`) ([AlertController.java](../src/main/java/com/example/AIoTLibTQB/controller/AlertController.java#L96-L109)) |

### 4.2. Các thuật toán và logic nghiệp vụ cốt lõi trong Backend

1. **Lọc nhiễu biên vật lý & Bù khuyết ngắn hạn (`TelemetrySanitizerService`)** `[XÁC NHẬN]` ([TelemetrySanitizerService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetrySanitizerService.java#L32-L342)):
   - Áp biên cứng: `noiseAvg [30, 110] dBA`, `noisePeak [30, 130] dBA` (ép `peak >= avg`), `PM [0, 1000] µg/m³`, `temperature [0, 60] °C`, `humidity [0, 100] %RH`, `lux [0, 65535]`, `co2 [300, 5000] ppm`, `wifiRssi [-120, 0] dBm`.
   - Nếu trường bị khuyết (`null`), tự động **Forward-Fill** từ giá trị hợp lệ gần nhất trong vòng `30 giây` (trừ `noisePeak` không bao giờ forward-fill). Nếu thiết bị chỉ gửi 1 trường `noise` đơn lẻ, hệ thống đưa vào cửa sổ trượt `30 giây` để tự tính `noiseAvg` và `noisePeak`.
   - Nếu giá trị khác `null` nhưng vượt biên (OOB): trả `null` (không forward-fill để tránh che giấu lỗi) và đẩy tên kênh vào danh sách kích hoạt cảnh báo `SENSOR_MALFUNCTION` (ngoại trừ kênh `co2` đặt `trackOutOfBounds = false`).

2. **Tính Điểm Tiện nghi Thư viện — Library Comfort Score (`ComfortScoreService`)** `[XÁC NHẬN]` ([ComfortScoreService.java](../src/main/java/com/example/AIoTLibTQB/service/ComfortScoreService.java#L81-L444)):
   - Chấm 4 điểm thành phần thang `0–100` (`acousticScore`, `airScore` tính từ `pm2_5`, `thermalScore` kết hợp nhiệt độ & độ ẩm, `lightScore`) theo đường cong riêng cho từng loại phòng:
     - `STUDY_ROOM`: trọng số `(0.35, 0.30, 0.20, 0.15)` — ưu tiên yên tĩnh (`<=35 dBA` đạt 100, phạt thêm nếu `noisePeak > 70 dBA`), nhiệt độ chuẩn `23.5–25.5°C`, ánh sáng `400–600 lux`.
     - `BOOK_STORAGE`: trọng số `(0.05, 0.30, 0.50, 0.15)` — ưu tiên bảo quản tài liệu (nhiệt độ `18–22°C`, độ ẩm `45–55%`, ánh sáng `<= 100 lux` đạt 100 điểm để chống lão hóa giấy).
     - `CIRCULATION_HALL`: trọng số `(0.20, 0.30, 0.25, 0.25)` — nới lỏng độ ồn (`<=50 dBA` đạt 100).
   - Khi thiếu một số cảm biến, trọng số các nhóm còn lại được chuẩn hóa động theo tổng trọng số khả dụng (`metricCoverageRatio`). Sau đó áp dụng **hình phạt điểm nghẽn theo nguyên lý Liebig** (chỉ số thấp nhất $\text{minScore}$ chiếm 70% trọng lượng điểm tổng):
     $$\text{overall} = 0.30 \times \text{weightedSum} + 0.70 \times \text{minScore}$$
   - Phân thành 5 hạng: `Platinum` (`>= 90`), `Gold` (`75..89.9`), `Silver` (`60..74.9`), `Bronze` (`45..59.9`), `Poor` (`< 45`).

3. **Gộp đa cảm biến cấp phòng (`LatestTelemetryCacheImpl`) & Conflation `500ms`** `[XÁC NHẬN]` ([LatestTelemetryCacheImpl.java](../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java#L176-L320), [TelemetryConflationService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetryConflationService.java#L30-L83)):
   - Giữ bản ghi mới nhất của từng thiết bị trong phòng trong cửa sổ hoạt động `5 phút` (`ACTIVE_NODE_WINDOW`); lấy **trung bình cộng** các chỉ số môi trường, lấy **cực đại (`max`)** cho `noisePeak`, rồi tính lại `ComfortScore` cấp phòng. Mỗi `500ms`, nếu chữ ký số liệu của phòng thay đổi thì mới phát bản tin STOMP WebSocket.

4. **Máy trạng thái cảnh báo (Alert FSM), Gộp sự cố phòng, Điều khiển LED & Leo thang Email (`AlertRuleEngine`, `AlertEmailNotificationService`)** `[XÁC NHẬN]` ([AlertRuleEngine.java](../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java#L66-L104), [AlertRuleEngine.java](../src/main/java/com/example/AIoTLibTQB/service/AlertRuleEngine.java#L543-L1554), [AlertEmailNotificationService.java](../src/main/java/com/example/AIoTLibTQB/service/AlertEmailNotificationService.java#L206-L386)):
   - **Debounce & Đếm xung**: Vi phạm môi trường phải duy trì liên tục `30s` (`PENDING_WINDOW`) mới chuyển sang `FIRING`. Riêng độ ồn tại `STUDY_ROOM` và `CIRCULATION_HALL` bật trước đèn LED `WARN_PULSE` tại mạch suốt **`60s`** (Tier-1 tự nhắc nhở tại chỗ) rồi mới tạo cảnh báo cho thủ thư. Với đỉnh ồn `NOISE_PEAK`: nếu `>= 85 dBA` (`noisePeakImmediate`) thì nổ ngay `CRITICAL` + LED `CRITICAL_BLINK`; nếu `> 75 dBA` thì phải tích lũy đủ **3 xung** (cách nhau `>= 3s`) trong cửa sổ `60s`. Khi thủ thư nhận ca (`IN_PROGRESS`), Backend tự gửi lệnh đổi LED mạch sang `STAFF_DISPATCHED`.
   - **Deadband & Hysteresis**: Chỉ số phải giảm lùi qua vùng đệm (`2.0 dBA`, `0.8°C`, `2.0%RH`, `5.0 µg/m³`) và giữ ổn định liên tục `60s` mới hồi phục. Nếu đã có nhân sự nhận ca `IN_PROGRESS`, cảnh báo chỉ gắn cờ `sensorRecovered = true` và chờ nhân sự nghiệm thu tối đa `15 phút` trước khi tự động chốt `AUTO_STABILIZED`.
   - **Gộp sự cố cấp phòng (`roomIncident`) & Snooze**: Nhiều trạm cùng phòng vượt ngưỡng cùng loại chỉ sinh **1 bản ghi `Alert` duy nhất**, bầu chọn trạm vượt nặng nhất làm tâm chấn và lưu danh sách trạm vào `affectedNodes[]` (đồng bộ bằng `ReentrantLock[256]` + `@Version`). Snooze mặc định `15 phút` khi đóng tay, tự động phá snooze sớm nếu nổ mức `CRITICAL` hoặc khi toàn bộ trạm đã thực sự hồi phục vật lý.
   - **Email bất đồng bộ**: Chạy trên `mailExecutor` riêng; gửi ngay cho mức `CRITICAL`, leo thang gửi sau `10 phút` chưa ai `ACK` cho mức `HIGH`, gửi ẩn danh sách qua `BCC` theo phân khu quản lý và áp cooldown `30 phút`/phòng.

5. **Tổng hợp lịch sử theo Giờ/Ngày & Truy vấn Hybrid (`TelemetryRollupService`, `TelemetryService`)** `[XÁC NHẬN]` ([TelemetryRollupService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetryRollupService.java#L49-L172), [TelemetryService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetryService.java#L231-L322)):
   - Cron chạy phút `:05` hàng giờ và `00:15 UTC` hàng ngày dùng pipeline `$dateTrunc` + `$group` + `$merge` ghi vào `telemetry_hourly` (giữ 1 năm) và `telemetry_daily` (giữ 5 năm).
   - Khi API `/buckets` truy vấn dải dài (`1d` hoặc `1h` cũ hơn 7 ngày), `queryBucketsHybrid` đọc từ bảng rollup và tự động nối bù phần dữ liệu tươi ở đầu/cuối (`live tail` 2 giờ hoặc 2 ngày cuối) từ `telemetry_records`.

6. **Kiểm tra va chạm hình học 2D (`FurnitureGeometryValidator`)** `[XÁC NHẬN]` ([FurnitureGeometryValidator.java](../src/main/java/com/example/AIoTLibTQB/service/FurnitureGeometryValidator.java#L28-L318)):
   - Quy đổi tọa độ chuẩn hóa `[0..1]` ra kích thước thực tòa nhà (`76.0m x 57.2m`), kiểm tra đa giác phòng không tự cắt (Shoelace + giao đoạn thẳng), kiểm tra 9 điểm của mỗi món nội thất bằng Ray Casting để đảm bảo nằm trọn trong tường phòng (kể cả đa giác lõm), và dùng **Định lý Trục Tách Rời (SAT)** trên hộp chữ nhật xoay (OBB) để chặn đặt bàn ghế đè lên nhau hoặc đè lên cột kết cấu `0.60m x 0.60m`.

---

## 5. Giao diện người dùng (Frontend / Dashboard)

### 5.1. Các màn hình chính và luồng thao tác theo đối tượng người dùng
`[XÁC NHẬN]` Frontend gồm **17 routes** trong `frontend/src/app` ([page.tsx](../frontend/src/app/page.tsx#L8-L33)), sử dụng song ngữ Việt – Anh (`vi.ts`/`en.ts`) và điều khiển hiển thị theo ma trận quyền [capabilities.ts](../frontend/src/lib/rbac/capabilities.ts#L34-L78).

> `[XÁC NHẬN]` **Lưu ý về vai trò thực tế trong code**: Hệ thống định nghĩa **7 Role** gồm `ADMIN`, `LIBRARIAN`, `ZONE_MANAGER` (Thủ thư phụ trách phân khu), `MAINTENANCE` (Kỹ thuật viên bảo trì), `VIEWER`, `USER`, `DEVICE` ([ApplicationInitConfig.java](../src/main/java/com/example/AIoTLibTQB/configuration/ApplicationInitConfig.java#L146-L211), [scope-parser.ts](../frontend/src/lib/rbac/scope-parser.ts#L3-L11)).

1. **Sinh viên / Độc giả (Màn hình công khai `/kiosk` — không cần tài khoản)** `[XÁC NHẬN]`:
   - Truy cập `/` khi chưa đăng nhập sẽ tự động chuyển hướng sang `/kiosk` ([app/page.tsx](../frontend/src/app/page.tsx#L20-L25)); trang `/login` không có chức năng tự đăng ký.
   - Trên `/kiosk` ([kiosk/page.tsx](../frontend/src/app/kiosk/page.tsx#L165-L1021)), độc giả xem thẻ **"Phòng tiện nghi nhất hiện tại"** (tự động loại trừ kho sách `BOOK_STORAGE`, phòng ẩn và phòng có dữ liệu cũ `stale` > 2 phút), xem bảng xếp hạng điểm tiện nghi các phòng theo từng tầng (`T1..T10`), chuyển đổi 7 lớp bản đồ nhiệt (`comfortScore`, `noiseAvg`, `temperature`, `humidity`, `lux`, `co2`, `pm2_5` — ẩn lớp kỹ thuật `wifiRssi`), phóng cận cảnh xem bố cục bàn ghế nhưng bị lọc ẩn hoàn toàn vị trí trạm cảm biến `IOT_NODE`, và chuyển ngôn ngữ `VN/EN`. Hỗ trợ tham số `?locked=1` để ẩn nút đăng nhập trên màn hình cảm ứng sảnh.
   - *(Trường hợp đặc biệt: nếu Admin chủ động tạo tài khoản gán role `USER` cho độc giả đăng nhập vào `/floorplan`, nhánh `isStudentView` tại [floorplan/page.tsx](../frontend/src/app/%28protected%29/floorplan/page.tsx#L388-L416) ẩn toàn bộ thiết bị/cảnh báo kỹ thuật và hiển thị bảng gợi ý khu vực ngồi học theo nhu cầu yên tĩnh/nhóm/cửa sổ/mát).*

2. **Thủ thư chính (`LIBRARIAN`) & Thủ thư phân khu (`ZONE_MANAGER`)** `[XÁC NHẬN]`:
   - **`/dashboard`** ([dashboard/page.tsx](../frontend/src/app/%28protected%29/dashboard/page.tsx#L52-L412)): Theo dõi 4 thẻ KPI tổng quan, bảng xếp hạng phòng theo mức độ cần chú ý (`DashboardRoomsTable`) và Top 5 cảnh báo đang mở. (`ZONE_MANAGER` chỉ thấy dữ liệu thuộc `assignedZones` được gán; `LIBRARIAN` có `VIEW_ALL_ZONES` thấy toàn thư viện).
   - **`/floorplan`** ([floorplan/page.tsx](../frontend/src/app/%28protected%29/floorplan/page.tsx#L208-L3530)): Quan sát bản đồ nhiệt 2D trên nền bản vẽ AutoCAD 10 tầng (`tqb-floor-1.svg`..`10.svg`), lọc phòng vượt ngưỡng, xem độ tin cậy vùng phủ cảm biến, đọc bảng khuyến nghị điều phối vận hành tầng. Với quyền `MANAGE_ZONES` / `EDIT_FURNITURE`, `LIBRARIAN` mở được trình kéo-thả/xoay bàn ghế `FurnitureLayerEditor` ngay trên bản đồ.
   - **`/alerts`** ([alerts/page.tsx](../frontend/src/app/%28protected%29/alerts/page.tsx#L92-L766)) & chuông `AlertBellPopover`: Nghe âm báo cảnh báo mới, nhận ca 1 chạm (`Claim` -> `IN_PROGRESS`), ghi chú xử lý, gắn thẻ nguyên nhân và đóng cảnh báo kèm chọn thời gian `snooze`.
   - **`/rooms/[id]`** & **`/telemetry-explorer`** ([rooms/[id]/page.tsx](../frontend/src/app/%28protected%29/rooms/%5Bid%5D/page.tsx#L91-L699), [telemetry-explorer/page.tsx](../frontend/src/app/%28protected%29/telemetry-explorer/page.tsx#L46-L508)): Xem đồng hồ điểm tiện nghi, biểu đồ lịch sử `MinMaxAvgChart` (`6h`/`24h`/`7d`), tra cứu dữ liệu thô 24h và xuất tệp CSV.
   - **Quản lý không gian & thiết bị (dành cho `LIBRARIAN` có `MANAGE_ZONES`, `MANAGE_ALERT_CONFIG`, `MANAGE_DEVICES`)**: Tạo/sửa phòng và ngưỡng cảnh báo tại `/admin/rooms`, vẽ đa giác tường phòng và kéo đặt vị trí cảm biến theo mét thực tế tại `/admin/rooms/[id]/polygon` ([polygon/page.tsx](../frontend/src/app/%28protected%29/admin/rooms/%5Bid%5D/polygon/page.tsx#L132-L2105)), nhận thiết bị tự báo danh tại `/admin/devices/discovery` và đăng ký/cấu hình thiết bị tại `/admin/devices`, `/admin/devices/[id]` *(nhưng không được phép xóa vĩnh viễn phòng hoặc thiết bị)*.

3. **Kỹ thuật viên (`MAINTENANCE`) & Người xem (`VIEWER`)** `[XÁC NHẬN]`:
   - `MAINTENANCE` trên `/floorplan` tự động bật lớp phủ chẩn đoán kỹ thuật (`ΔT` lệch nhiệt HVAC giữa các cảm biến cùng phòng, `% vùng mù`, sóng Wi-Fi yếu `< -75 dBm`), xử lý cảnh báo tại `/alerts`, xem trạng thái thiết bị tại `/admin/devices` và chỉnh sửa bố cục nội thất (`EDIT_FURNITURE`), nhưng không xem được dữ liệu thô `/telemetry-explorer` và không thêm/sửa được thiết bị.
   - `VIEWER` chỉ xem chỉ đọc trên `/dashboard`, `/floorplan`, `/rooms/[id]` và `/alerts` trong phân khu được cấp.

4. **Quản trị viên hệ thống (`ADMIN`)** `[XÁC NHẬN]`:
   - Toàn quyền trên tất cả màn hình trên, là vai trò duy nhất mở khóa thao tác **Xóa vĩnh viễn phòng** và **Xóa vĩnh viễn thiết bị** ([capabilities.ts](../frontend/src/lib/rbac/capabilities.ts#L64-L67)), đồng thời quản lý tài khoản nhân sự/phân khu tại **`/admin/users`** ([admin/users/page.tsx](../frontend/src/app/%28protected%29/admin/users/page.tsx#L63-L885)) và chỉnh sửa ma trận phân quyền `Role x Permission` tại **`/admin/roles`** ([admin/roles/page.tsx](../frontend/src/app/%28protected%29/admin/roles/page.tsx#L64-L774)).
   - Mọi tài khoản đăng nhập đều có trang **`/profile`** (đổi thông tin, đổi mật khẩu, đăng xuất) và **`/settings`** (chuyển ngôn ngữ, tắt/bật âm cảnh báo).

### 5.2. Cơ chế cập nhật dữ liệu thời gian thực và hiển thị bản đồ nhiệt
- **STOMP over WebSocket cập nhật thẳng vào TanStack Query Cache** `[XÁC NHẬN]`:
  - `RealtimeStompManager` ([stomp-client.ts](../frontend/src/lib/realtime/stomp-client.ts#L166-L520)) kết nối tới `/ws-aiot` (heartbeat `10s/10s`), gửi header `Authorization: Bearer <token>` cho nhân sự hoặc `X-Public-Kiosk: true` cho Kiosk ẩn danh.
  - Phía client đăng ký `/topic/rooms/{roomId}/telemetry` (hoặc `/topic/public/rooms/{roomId}/telemetry` trên Kiosk) và `/topic/alerts` (hoặc `/topic/zones/{zoneId}/alerts` theo từng vùng phụ trách).
  - Khi bản tin đến, hook [use-room-stream.ts](../frontend/src/lib/realtime/use-room-stream.ts#L36-L250) gọi `queryClient.setQueryData` vá trực tiếp vào cache của React Query (có so sánh `timestamp` để loại bỏ gói đến trễ out-of-order), đồng thời phát âm báo Web Audio API (`880Hz -> 660Hz`) khi có cảnh báo mới.
  - Khi đứt mạng, STOMP tự kết nối lại theo cấp số nhân (`5s -> 10s -> 20s -> 30s`) và tự động `invalidateQueries` toàn bộ `alerts`, `telemetry`, `rooms` ngay khi thông mạng trở lại.
- **Chiến lược HTTP Polling dự phòng & Đồng bộ đa Tab** `[XÁC NHẬN]`:
  - Khi `stompConnected === true`, toàn bộ HTTP polling cho telemetry phòng và cảnh báo tự động tắt (`refetchInterval: false`); khi WebSocket đứt, các trang tự bật HTTP polling dự phòng mỗi **`15 giây`**. Riêng API tổng hợp `/api/v1/telemetry/overview/summary` trên `/dashboard` không có kênh WS riêng nên luôn poll mỗi **`15 giây`** (`10 giây` khi rớt WS) ([dashboard/page.tsx](../frontend/src/app/%28protected%29/dashboard/page.tsx#L70-L73)).
  - Hai kênh `BroadcastChannel` (`aiot_auth_channel` và `aiot_locale_channel`) đồng bộ tức thời việc làm mới token, đăng xuất và đổi ngôn ngữ giữa các tab trình duyệt, đồng thời tách biệt hoàn toàn cờ phiên nhân sự (`sessionStorage`) và phiên Kiosk (`localStorage`) ([auth/store.ts](../frontend/src/features/auth/store.ts#L13-L182)).
- **Render bản đồ nhiệt Canvas 2D** `[XÁC NHẬN]`:
  - `FloorplanCanvas` ([FloorplanCanvas.tsx](../frontend/src/features/floorplan/components/FloorplanCanvas.tsx#L1509), [weatherPalette.ts](../frontend/src/lib/floorplan/weatherPalette.ts#L751-L1103)) nội suy không gian bằng **trường khuếch tán nhân Gaussian bất đẳng hướng** với bán kính thích ứng theo diện tích phòng và số trạm cảm biến, lưu cache LRU 48 bitmap, phủ họa tiết chấm bi cảnh báo dữ liệu cũ (`stale > 2 phút`) hoặc vùng mù (`blindspot`), và tự động gom cụm biểu tượng cảm biến khi mức zoom `< 1.55x` ([clustering.ts](../frontend/src/lib/floorplan/clustering.ts#L65-L198)).

---

## 6. Bảo mật, Phân quyền và Xử lý lỗi

### 6.1. Cơ chế Xác thực (Authentication) & Phân quyền (RBAC + Zone ABAC)
- **Xác thực người dùng bằng JWT HS512 & Thu hồi 2 tầng** `[XÁC NHẬN]`:
  - Mật khẩu băm bằng `BCryptPasswordEncoder(10)` kèm đối chiếu `DUMMY_BCRYPT_HASH` khi sai tên đăng nhập để chống dò tài khoản qua timing attack ([SecurityConfig.java](../src/main/java/com/example/AIoTLibTQB/configuration/SecurityConfig.java#L100-L102), [AuthenticationService.java](../src/main/java/com/example/AIoTLibTQB/service/AuthenticationService.java#L45-L74)).
  - Access JWT (mặc định `1 giờ`, `tokenType="ACCESS"`) và Refresh JWT (`24 giờ`, `tokenType="REFRESH"`, xoay vòng dùng 1 lần chống replay qua `DuplicateKeyException`) ký bằng thuật toán **HMAC-SHA512 (`HS512`)**; ứng dụng từ chối khởi động nếu `JWT_SECRET` ngắn hơn 64 bytes hoặc chứa chuỗi mẫu `CHANGE_ME` ([AuthenticationService.java](../src/main/java/com/example/AIoTLibTQB/service/AuthenticationService.java#L109-L180), [CustomJwtDecoder.java](../src/main/java/com/example/AIoTLibTQB/configuration/CustomJwtDecoder.java#L59-L95)).
  - **Thu hồi tức thời**: Kết hợp bảng blacklist `invalidated_tokens` (khi logout/refresh) và dấu thời gian `credentialsUpdatedAt` (làm tròn đến giây, cache Caffeine 5s kèm gọi `evictUser`/`evictAllUsers` ngay khi đổi mật khẩu, sửa quyền, đổi phân khu hoặc khóa tài khoản) ([CustomJwtDecoder.java](../src/main/java/com/example/AIoTLibTQB/configuration/CustomJwtDecoder.java#L97-L192)).
- **Xác thực & Cưỡng bức ngắt phiên WebSocket STOMP** `[XÁC NHẬN]`:
  - [StompChannelInterceptor.java](../src/main/java/com/example/AIoTLibTQB/configuration/StompChannelInterceptor.java#L88-L278) chặn mọi lệnh `STOMP SEND` từ client vào `/topic/*`, kiểm tra JWT lúc `CONNECT`, tái kiểm tra hiệu lực JWT và quyền RBAC/ABAC ở mỗi lần `SUBSCRIBE`. Ngoài ra, [StompSessionRegistry.java](../src/main/java/com/example/AIoTLibTQB/configuration/StompSessionRegistry.java#L57-L83) quét mỗi `30 giây` để đóng cưỡng bức (`CloseStatus.POLICY_VIOLATION`) các kết nối WebSocket có JWT vừa hết hạn hoặc bị thu hồi.
- **Phân quyền kép RBAC (7 Roles, 16 Permissions) + Zone-based ABAC** `[XÁC NHẬN]`:
  - Mức phương thức dùng `@PreAuthorize("hasAuthority(...)")` và `@PostAuthorize`, kết hợp chốt chặn chống leo thang đặc quyền (không cho phép xóa/khóa `LAST_ACTIVE_ADMIN`, không cho phép bỏ quyền `MANAGE_ROLES`/`MANAGE_USERS` khỏi Role `ADMIN`, không cho phép xóa 7 Role hệ thống) ([UserService.java](../src/main/java/com/example/AIoTLibTQB/service/UserService.java#L95-L138), [RoleService.java](../src/main/java/com/example/AIoTLibTQB/service/RoleService.java#L90-L130)).
  - Mức dữ liệu không gian ([ZoneAccessService.java](../src/main/java/com/example/AIoTLibTQB/service/ZoneAccessService.java#L70-L251)): Người dùng không có quyền `VIEW_ALL_ZONES` chỉ truy cập được phòng, thiết bị, dữ liệu đo và cảnh báo thuộc tập `User.assignedZones` của mình (cơ chế **fail-closed**: nếu `assignedZones` rỗng sẽ bị từ chối truy cập với mã `4031 ZONE_ACCESS_DENIED`).

### 6.2. Bảo vệ lưu lượng, Validation đầu vào và Xử lý ngoại lệ
- **Giới hạn kích thước & Rate Limiting** `[XÁC NHẬN]`:
  - Giới hạn kích thước request body tối đa **`1 MB`** ở cả Caddy và [RequestBodySizeLimitFilter.java](../src/main/java/com/example/AIoTLibTQB/configuration/RequestBodySizeLimitFilter.java#L27-L166) (đếm trực tiếp luồng byte để chặn cả `Transfer-Encoding: chunked`, trả HTTP `413` / mã `4130`).
  - [RateLimitFilter.java](../src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java#L35-L232) (Bucket4j + Caffeine) áp hạn mức theo IP thực (chỉ đọc `X-Forwarded-For` từ phải sang trái khi nguồn gửi thuộc `trustedProxies` như container Caddy `172.28.0.10/32`): `10 req/phút` cho các API `/auth/*`, `/devices/authenticate`, tạo user & đổi mật khẩu; `30 req/phút` cho `/heartbeat`; `60 req/phút` cho `/public/**`, `/telemetry/.../buckets` và `/ws-aiot` (vượt ngưỡng trả HTTP `429`, header `Retry-After`, mã `4029`).
- **Validation đa tầng & Xử lý ngoại lệ tập trung** `[XÁC NHẬN]`:
  - Kết hợp Jakarta Bean Validation (`@Valid`, `@Validated` với Validation Groups `RoleRequest.Create`), kiểm tra mật khẩu `<= 72` UTF-8 bytes cho BCrypt, whitelist trường `sortBy`, kẹp trần `size <= 100`, kiểm tra bất đẳng thức chéo ngưỡng cảnh báo (`min < max`) và kiểm tra hình học đa giác/nội thất OBB.
  - [GlobalExceptionHandler.java](../src/main/java/com/example/AIoTLibTQB/exception/GlobalExceptionHandler.java#L24-L184) cùng [JwtAuthenticationEntryPoint.java](../src/main/java/com/example/AIoTLibTQB/configuration/JwtAuthenticationEntryPoint.java#L25-L58) chuẩn hóa toàn bộ ngoại lệ về `ApiResponse` theo bảng **60 mã lỗi** trong [ErrorCode.java](../src/main/java/com/example/AIoTLibTQB/enums/ErrorCode.java#L11-L93) mà không làm lộ stacktrace ra ngoài; mỗi request đều được gắn mã vết `traceId` qua [TraceIdFilter.java](../src/main/java/com/example/AIoTLibTQB/configuration/TraceIdFilter.java#L18-L36).

---

## 7. Điểm chưa hoàn thiện & Giới hạn thực tế trong Code

*(Kết quả quét toàn bộ mã nguồn `src/main`, `frontend/src`, `tools/iot-simulator/src`, `mosquitto`, `deploy` ghi nhận **`0` dòng chú thích `TODO` / `FIXME` / `HACK`** `[XÁC NHẬN]` do dự án áp dụng quy tắc cấm viết comment trong code. Tuy nhiên, kiểm toán trực tiếp logic mã nguồn ghi nhận đầy đủ các giới hạn, thành phần hardcode và tính năng chưa hoàn thiện dưới đây để phục vụ mục **"Giới hạn đề tài"** và **"Hướng phát triển"**).*

### 7.1. Sự đứt gãy đồng bộ định danh thiết bị giữa Web/MongoDB và Mosquitto Broker
- **Tách rời API Key trên giao diện Web và tài khoản MQTT** `[XÁC NHẬN]`: Khi đăng ký thiết bị hoặc xoay khóa trên Web UI, Backend sinh `rawApiKey` (32 ký tự hex) lưu BCrypt vào `Device.apiKeyHash` ([DeviceService.java](../src/main/java/com/example/AIoTLibTQB/service/DeviceService.java#L651-L655)), phục vụ 2 REST API `POST /api/v1/devices/authenticate` và `POST /api/v1/devices/{id}/heartbeat`. Tuy nhiên, **toàn bộ hệ thống không có REST API nhận dữ liệu cảm biến qua HTTP** và Simulator/thiết bị thực tế chỉ giao tiếp qua Mosquitto bằng tệp `/mosquitto/data/password.txt` ([mosquitto.conf](../mosquitto/config/mosquitto.conf#L20)). Hai endpoint REST trên trở thành nhánh mã không được sử dụng trong vận hành thực tế (`Unused Operational Path`).
- **Cấp phát & thu hồi quyền MQTT vẫn phải chạy script thủ công** `[XÁC NHẬN]`: Khi khóa hoặc xóa thiết bị trên Web UI, Backend chỉ chặn xử lý gói tin ở tầng Java và in `log.warn` nhắc quản trị viên SSH vào máy chủ chạy tay lệnh `deploy/mqtt-device-user.sh revoke <hardwareId> --kick` ([DeviceService.java](../src/main/java/com/example/AIoTLibTQB/service/DeviceService.java#L525-L528), [DeviceService.java](../src/main/java/com/example/AIoTLibTQB/service/DeviceService.java#L553-L556)). Bản thân [mqtt-device-user.sh](../deploy/mqtt-device-user.sh#L19) đang hardcode tên container `aiot_mosquitto` và cờ `--kick` thực hiện `docker restart aiot_mosquitto` làm ngắt kết nối tạm thời toàn bộ thiết bị khác ([mqtt-device-user.sh](../deploy/mqtt-device-user.sh#L143-L149)).
- **Giới hạn của tính năng Tự động phát hiện thiết bị (`Discovery Queue`)** `[SUY LUẬN]` *(căn cứ `allow_anonymous false` tại [mosquitto.conf](../mosquitto/config/mosquitto.conf#L22) và luồng nhận tin tại [MqttMessageDispatcherService.java](../src/main/java/com/example/AIoTLibTQB/service/MqttMessageDispatcherService.java#L300-L307))*: Thiết bị phần cứng mới nếu chưa được tạo sẵn tài khoản trong `password.txt` của Mosquitto sẽ bị từ chối ngay từ bước `MQTT CONNECT`, không thể gửi gói tin tới Backend để xuất hiện trên màn hình `/admin/devices/discovery`.

### 7.2. Phụ thuộc kiến trúc Single-Node In-Memory (Chưa thể Scale ngang nhiều Replica Backend)
- `[XÁC NHẬN]` Toàn bộ trạng thái thời gian thực đang lưu trên bộ nhớ RAM cục bộ của 1 tiến trình JVM (sử dụng `ConcurrentHashMap` và `Caffeine`, không có Redis, Distributed Lock hay External Message Broker cho STOMP):
  1. MQTT Inbound Consumer dùng `clientId` tĩnh `aiot_backend_consumer` ([application.yaml](../src/main/resources/application.yaml#L50)), chưa dùng MQTT v5 Shared Subscriptions — nếu chạy `>= 2` container Backend sẽ đá văng kết nối MQTT của nhau liên tục.
  2. Máy trạng thái cảnh báo `AlertRuleEngine.fsmMap`, khóa gộp sự cố `ReentrantLock[256]`, bộ lọc forward-fill 30s, bộ nhớ gộp phòng `LatestTelemetryCacheImpl`, hàng đợi `DiscoveredDeviceService`, `RateLimitFilter` và STOMP `enableSimpleBroker("/topic")` ([WebSocketConfig.java](../src/main/java/com/example/AIoTLibTQB/configuration/WebSocketConfig.java#L53)) đều cục bộ trên 1 node; các `@Scheduled` jobs (Watchdog, Rollup, Quét Email) chưa có khóa phân tán (như ShedLock).
  3. MongoDB đang triển khai dạng Standalone 1 node (`wiredTigerCacheSizeGB = 0.4`), chưa cấu hình Replica Set nên không dùng Multi-document ACID Transactions ([docker-compose.yml](../docker-compose.yml#L9-L50)).

### 7.3. Các thành phần Cấu hình cứng (Hardcode) gắn chặt với Thư viện Tạ Quang Bửu
- **Hardcode kích thước kiến trúc & mặt bằng 10 tầng** `[XÁC NHẬN]`:
  - Kích thước tòa nhà `76.0m x 57.2m` và cột kết cấu `0.60m x 0.60m` được khai báo hằng số cứng ở cả Backend ([FurnitureGeometryValidator.java](../src/main/java/com/example/AIoTLibTQB/service/FurnitureGeometryValidator.java#L11-L13)) và Frontend ([tqb-floorplan-presets.ts](../frontend/src/config/tqb-floorplan-presets.ts#L20-L23)), kèm danh sách tọa độ cột cố định của 34 mã phòng trong [TqbPresetColumnsRegistry.java](../src/main/java/com/example/AIoTLibTQB/service/TqbPresetColumnsRegistry.java#L10-L86).
  - Frontend nhúng tĩnh `10` tệp bản vẽ `tqb-floor-1.svg`..`tqb-floor-10.svg`, `96` room presets (có bộ hệ số độ lệch vi vùng giả định `microOffsets` trong `synthesizeAnonymousMicroZones` tại [tqb-floorplan-presets.ts](../frontend/src/config/tqb-floorplan-presets.ts#L2179-L2287)) và vẽ cứng khung `GIẾNG TRỜI` cho các tầng `2..5` ([FloorplanCanvas.tsx](../frontend/src/features/floorplan/components/FloorplanCanvas.tsx#L1175-L1202)). Trong khi đó, form `/admin/rooms` lại cho phép tạo phòng ở tầng `0..20`, khiến phòng tạo ngoài dải `1..10` bị ép dùng bản vẽ SVG của tầng 1 hoặc tầng 10 ([tqb-floorplan-presets.ts](../frontend/src/config/tqb-floorplan-presets.ts#L2115-L2118)).
- **Danh mục Phân khu (`Zones`) và thông số vận hành tĩnh** `[XÁC NHẬN]`:
  - 4 phân khu (`ZONE_A`, `ZONE_B`, `ZONE_C`, `ZONE_HALL`) cấu hình cứng trong [application.yaml](../src/main/resources/application.yaml#L61-L70), không có bảng DB hay API thêm/sửa/xóa Zone (dù tên permission là `MANAGE_ZONES`).
  - Các ngưỡng kỹ thuật lõi như biên vật lý cảm biến, ngưỡng Watchdog `2 phút`, cửa sổ debounce `30s/60s`, hysteresis `60s`, semaphore `30` luồng ghi DB và danh sách 8 thiết bị demo `ESP32_TQB_411_*` trong [docker-compose.yml](../docker-compose.yml#L142) đang hardcode trực tiếp trong mã/script.

### 7.4. Tính năng Stub, Mã nguồn không được gắn lên UI (Unmounted / Dead Code) và Trần dữ liệu
- **Loạt component và thuật toán đã viết trên Frontend nhưng không được gắn lên giao diện (`Unmounted / Dead Code`)** `[XÁC NHẬN]`:
  - Các component [TimeComparisonBar.tsx](../frontend/src/features/floorplan/components/TimeComparisonBar.tsx#L1-L316) (so sánh 1 giờ trước, tua lại 24h, ngày điển hình 7 ngày), [FloorRoomTree.tsx](../frontend/src/features/floorplan/components/FloorRoomTree.tsx#L1-L636), [ManagerSummaryStrip.tsx](../frontend/src/features/floorplan/components/ManagerSummaryStrip.tsx#L1-L318), [RoomHoverPopover.tsx](../frontend/src/features/floorplan/components/RoomHoverPopover.tsx#L1-L253), `MapAlertQueuePanel` ([AlertInspectorDrawer.tsx](../frontend/src/features/floorplan/components/AlertInspectorDrawer.tsx#L573-L801)), module xuất báo cáo in PDF/PNG [exportReport.ts](../frontend/src/lib/floorplan/exportReport.ts#L143-L532), hàm tìm đường đi bộ `computeWayfindingPath` ([tqb-floorplan-presets.ts](../frontend/src/config/tqb-floorplan-presets.ts#L2289-L2429)) và hàm nội suy IDW cổ điển `computeIdwValue` ([idw.ts](../frontend/src/lib/floorplan/idw.ts#L8-L53)) đều tồn tại trong source code nhưng **không được import/gắn nút bấm ở bất kỳ màn hình thực tế nào**.
- **Quyền hạn và trang Cài đặt dạng Stub / Cục bộ** `[XÁC NHẬN]`:
  - Hai quyền `GENERATE_REPORT` và `VIEW_ANALYTICS` được seed vào DB ([ApplicationInitConfig.java](../src/main/java/com/example/AIoTLibTQB/configuration/ApplicationInitConfig.java#L108-L111)) nhưng không gắn vào bất kỳ `@PreAuthorize` hay tính năng UI nào; tệp [AlertFilterRequest.java](../src/main/java/com/example/AIoTLibTQB/dto/request/AlertFilterRequest.java#L13-L17) không được sử dụng.
  - Trang `/settings` ([settings/page.tsx](../frontend/src/app/%28protected%29/settings/page.tsx#L11-L110)) chỉ lưu ngôn ngữ và trạng thái tắt âm cảnh báo vào `localStorage` của trình duyệt, chưa có API lưu cấu hình theo tài khoản người dùng.
  - Trang `/login` truyền cứng `kioskMode = false` ([login/page.tsx](../frontend/src/app/login/page.tsx#L70)), chưa có tùy chọn giao diện để đăng nhập vào chế độ Kiosk lưu phiên bền vững.
- **Giới hạn điều khiển phần cứng chiều xuống & Đồng bộ trạng thái** `[XÁC NHẬN]`:
  - Kênh lệnh MQTT `devices/{hardwareId}/command` chỉ hỗ trợ duy nhất lệnh `SET_LED_STATE` cho cảnh báo tiếng ồn (không có ACK xác nhận lệnh từ thiết bị, chưa có điều khiển điều hòa/thông gió HVAC hay cấu hình chu kỳ đo từ xa); `CO₂` không có quy tắc phát cảnh báo trong `AlertRuleEngine` và không tham gia tính `airScore` trong `ComfortScoreService`.
  - Khi toàn bộ cảm biến của một phòng rơi xuống `OFFLINE`, phòng bị gỡ khỏi `LatestTelemetryCache` nên `TelemetryConflationService` không phát gói WebSocket thông báo ngừng cập nhật trên kênh telemetry (giao diện dựa vào đồng hồ đếm tuổi dữ liệu `> 2 phút` hoặc lần poll HTTP kế tiếp để gắn nhãn `stale`) ([LatestTelemetryCacheImpl.java](../src/main/java/com/example/AIoTLibTQB/service/LatestTelemetryCacheImpl.java#L407-L410), [TelemetryConflationService.java](../src/main/java/com/example/AIoTLibTQB/service/TelemetryConflationService.java#L32-L57)).
- **Các giới hạn phân trang và xuất dữ liệu trên UI** `[XÁC NHẬN]`:
  - `/telemetry-explorer` giới hạn truy vấn và xuất CSV tối đa **24 giờ / 2.000 dòng** mỗi lần ([telemetry-explorer/page.tsx](../frontend/src/app/%28protected%29/telemetry-explorer/page.tsx#L42-L44)).
  - `/floorplan` chỉ tải trang đầu tiên (`page: 0, size: 100`) cho danh sách phòng, thiết bị và cảnh báo ([floorplan/page.tsx](../frontend/src/app/%28protected%29/floorplan/page.tsx#L433-L457)); `/admin/users` lọc tìm kiếm cục bộ trên 10 bản ghi của trang hiện tại ([admin/users/page.tsx](../frontend/src/app/%28protected%29/admin/users/page.tsx#L118-L135)).

### 7.5. Các giới hạn về Bảo mật ứng dụng và Đồng bộ Metadata
- **Lưu Refresh Token trong Web Storage & Chính sách CSP** `[XÁC NHẬN]`: `refreshToken` (hạn 24h) đang lưu dạng chuỗi trong `sessionStorage` / `localStorage` ([auth/store.ts](../frontend/src/features/auth/store.ts#L13-L79)) thay vì cookie `HttpOnly; Secure; SameSite`, trong khi header `Content-Security-Policy` chỉ có ở tầng Caddy với `script-src 'self' 'unsafe-inline'` ([deploy/Caddyfile](../deploy/Caddyfile#L24)) và chưa được cấu hình trực tiếp trong `next.config.ts`.
- **Giới hạn tính năng IAM & Rate Limit** `[XÁC NHẬN]`: Chưa có xác thực đa yếu tố (MFA), chưa tích hợp OAuth2/OIDC SSO trường đại học, chưa có luồng tự đặt lại mật khẩu qua email khi quên mật khẩu; chính sách mật khẩu mới chỉ kiểm tra độ dài `8..72` bytes mà chưa bắt buộc độ phức tạp ký tự ([UserCreationRequest.java](../src/main/java/com/example/AIoTLibTQB/dto/request/UserCreationRequest.java#L22-L24)); rate-limit đăng nhập mới chặn theo IP (`10 lần/phút`), chưa có khóa tạm theo `username` và chưa áp rate-limit lên các API đọc lịch sử thô tốn tài nguyên ([RateLimitFilter.java](../src/main/java/com/example/AIoTLibTQB/configuration/RateLimitFilter.java#L35-L46)).
- **Độ lệch nhỏ trong Metadata / Annotation** `[XÁC NHẬN]`: [User.java](../src/main/java/com/example/AIoTLibTQB/document/User.java#L19) khai báo `@CompoundIndex` trên `{'roles.name': 1}` trong khi BSON thực tế lưu khóa `@Id` của `Role` là `roles._id` (đã được vá ở script Prod [02-create-timeseries-and-indexes.js](../deploy/mongo-init/02-create-timeseries-and-indexes.js#L120-L124) nhưng chưa sửa annotation Java); và [pom.xml](../pom.xml#L19) vẫn còn dòng mô tả cũ `<description>Identity Service — Authentication & Authorization with MongoDB</description>`.
