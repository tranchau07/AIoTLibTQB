# Kiến Trúc Tổng Thể Hệ Thống / System Architecture

> **Đối tượng đọc / Audience:** Software Architect, Tech Lead, Backend / Frontend / DevOps Engineers.  
> **Cơ sở kiểm chứng / Sources:** [`docker-compose.yml`](../../docker-compose.yml), [`docker-compose.dev.yml`](../../docker-compose.dev.yml), [`docker-compose.prod.yml`](../../docker-compose.prod.yml), [`docker-compose.tunnel.yml`](../../docker-compose.tunnel.yml), [`deploy/Caddyfile`](../../deploy/Caddyfile), [`deploy/Caddyfile.tunnel`](../../deploy/Caddyfile.tunnel), [`SecurityConfig.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/SecurityConfig.java), [`MqttConfig.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java), [`WebSocketConfig.java`](../../src/main/java/com/example/AIoTLibTQB/configuration/WebSocketConfig.java), [`frontend/next.config.ts`](../../frontend/next.config.ts), [`tools/cloudflared/gateway.js`](../../tools/cloudflared/gateway.js).

---

## 1. Sơ Đồ Kiến Trúc Tổng Thể 6 Tầng / 6-Layer System Context Diagram

**[VI]** **AIoTLibTQB** được thiết kế theo kiến trúc hướng sự kiện lai (**Hybrid Event-Driven & REST**): lớp thu thập IoT đi qua **MQTT Broker** vào **Java 21 Virtual Threads**, phân nhánh song song xuống **MongoDB TimeSeries** và **STOMP WebSocket Conflation (500ms)**, trong khi trình duyệt thao tác cấu hình và phân tích lịch sử qua **REST API (`/api/v1/**`)**. Toàn bộ hệ thống container được tách làm 2 mạng Docker cô lập (`aiot_app_net` và `aiot_db_net`) để MongoDB không lộ trực tiếp ra bên ngoài.

**[EN]** **AIoTLibTQB** implements a **Hybrid Event-Driven & REST Architecture**: IoT ingestion flows over **MQTT** into **Java 21 Virtual Threads**, fanning out to **MongoDB TimeSeries** persistence and **500ms STOMP WebSocket conflation**, while operator workflows and analytics execute over **REST (`/api/v1/**`)**. Docker containers are segmented across two isolated bridge networks (`aiot_app_net` and `aiot_db_net`) so MongoDB is never directly exposed to application edge containers.

```mermaid
flowchart TB
    subgraph EDGE ["Tầng Biên & Trình Duyệt / Edge & Clients"]
        ESP["Trạm ESP32-S3 / Node.js Simulator\n(MQTTS :8883 Prod / MQTT :1883 Dev, QoS 1 + LWT)"]
        USR["Trình duyệt Quản lý / Thủ thư / Kỹ thuật\n(Next.js 15 UI + Canvas HiDPI 10 Tầng)"]
        KIOSK["Màn hình Kiosk Công khai\n(/kiosk - Public Guest)"]
    end

    subgraph GW ["Biên Mạng & Reverse Proxy / Edge Reverse Proxy"]
        CADDY["Caddy 2 (172.28.0.10)\nProd HTTPS :80/:443 (Caddyfile)\nhoặc Tunnel :80 + cloudflared (Caddyfile.tunnel)"]
        CF["Local Quick Tunnel tùy chọn\n(gateway.js :4000)"]
    end

    subgraph APPNET ["Mạng Ứng Dụng / aiot_app_net (Docker Bridge)"]
        MOSQ["Eclipse Mosquitto 2.0\n(Dev :1883 / Prod MQTTS TLS :8883, ACL %u)"]
        FE["Next.js 15.5.29 Standalone\n(:3000 + /api/v1 Rewrite via INTERNAL_BACKEND_URL)"]
        BE["Spring Boot 3.5.16 Backend (:8080)\nMQTT Virtual Threads + REST + STOMP /ws-aiot + Async SMTP"]
    end

    subgraph DBNET ["Mạng Dữ Liệu Nội Bộ / aiot_db_net (internal: true ở Prod/Tunnel)"]
        MONGO["MongoDB 8.0\n(11 Collections: 1 TimeSeries + 2 Rollup + 8 Operational)"]
        MEXP["Mongo Express\n(:8081 — profile dev/debug)"]
    end

    EXT["SMTP Mail Server\n(Optional: ALERT_EMAIL_ENABLED=true)"]

    ESP -->|MQTTS :8883 / MQTT :1883| MOSQ
    MOSQ <-->|"telemetry/status inbound\ncommands outbound (SET_LED_STATE)"| BE
    USR -->|HTTPS/WSS| CADDY
    KIOSK -->|HTTPS/WSS| CADDY
    USR -.->|Dev Quick Tunnel| CF
    CADDY -->|"/* -> :3000"| FE
    CADDY -->|"/api/*, /ws-aiot* (chặn /actuator/* -> 404)"| BE
    CF -->|"/* -> :3000 ; /api/*, /ws-* -> :8080"| FE
    FE <-->|REST + STOMP| BE
    BE <-->|MongoDB Driver| MONGO
    MEXP -.->|Admin Dev UI| MONGO
    BE -.->|Async mailExecutor| EXT
```

---

## 2. Phân Tích Ranh Giới Mạng & Cổng Giao Tiếp / Network Boundaries & Ports

| Dịch vụ / Service | Cổng Expose (Host) | Mạng Docker / Networks | Cơ chế cách ly & bảo vệ / Security & Isolation |
| :--- | :---: | :--- | :--- |
| **`mongodb`** (`mongo:8.0`) | Dev: `127.0.0.1:27017` (`27018` ở `dev.yml`)<br>Prod/Tunnel: `!reset []` | `aiot_db_net` (`internal: true` ở Prod/Tunnel) | Không lộ cổng ở Prod/Tunnel; dùng user quyền tối thiểu `aiot_app` (`readWrite` trên `aiot_identity_db`). |
| **`mongo-express`** (`1.0.2`) | `127.0.0.1:8081` (`8082` ở `dev.yml`) | `aiot_db_net` | Chỉ khởi chạy khi kèm `--profile dev` hoặc `--profile debug`; bảo vệ bằng Basic Auth. |
| **`mosquitto`** (`eclipse-mosquitto:2.0`) | Dev: `${MQTT_BIND_HOST:-127.0.0.1}:1883` (`1884` ở `dev.yml`)<br>Prod: `${MQTT_TLS_BIND_HOST:-0.0.0.0}:8883` | `aiot_app_net` | Dev mặc định khóa loopback `127.0.0.1` (`0.0.0.0` chỉ khi test ESP32 LAN). Prod khóa `:1883` nội bộ container và mở **MQTTS TLS 1.2/1.3 `:8883`** (`mosquitto.prod.conf`). `allow_anonymous false`, `max_connections 200`, `max_packet_size 8192`, `max_inflight_messages 100`, `memory_limit 160 MiB`, ACL `%u`. |
| **`backend`** (Java 21 / Spring Boot `3.5.16`) | Dev: `8080` (`8088` ở `dev.yml`)<br>Prod/Tunnel: `!reset []` | `aiot_db_net`, `aiot_app_net` | `read_only: true`, non-root `appuser`, `cap_drop: ALL`. Cầu nối duy nhất xuống `mongodb`; `TraceIdFilter`, `RequestBodySizeLimitFilter` (1 MB), `RateLimitFilter` Bucket4j, JWT `HS512` & RBAC/ABAC. |
| **`frontend`** (Next.js `15.5.29` Standalone) | Dev: `3000` (`3001` ở `dev.yml`)<br>Prod/Tunnel: `!reset []` | `aiot_app_net` | `read_only: true`, non-root `nextjs`. [`next.config.ts`](../../frontend/next.config.ts) đặt Security Headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, HSTS có điều kiện `ENABLE_HSTS=true`) và rewrite `/api/v1/:path*` → `${INTERNAL_BACKEND_URL:-http://127.0.0.1:8080}/api/v1/:path*`. |
| **`caddy`** (`caddy:2-alpine`, Prod & Tunnel) | Prod: `80`, `443/tcp`, `443/udp`<br>Tunnel: *(no host ports)* | `aiot_app_net` (IP tĩnh `172.28.0.10`) | Chặn `/actuator` & `/actuator/*` trả `404`, giới hạn body `1MB`, gắn HSTS/CSP; IP tĩnh `172.28.0.10` khớp `SECURITY_RATE_LIMIT_TRUSTED_PROXIES`. Ở Tunnel (`Caddyfile.tunnel`) ghi `X-Forwarded-For` từ `CF-Connecting-IP`. |
| **`cloudflared`** (`docker-compose.tunnel.yml`) | *(no host ports)* | `aiot_app_net` | Kết nối outbound tới Cloudflare Edge qua `CLOUDFLARE_TUNNEL_TOKEN`, chuyển lưu lượng web/WS về `caddy:80` không cần mở port 80/443 trên modem/VPS. |
| **`simulator`** (`node:22-alpine`, profile `simulator`) | *(no ports)* | `aiot_app_net` | Chờ `backend` & `mosquitto` `service_healthy`; Prod hỗ trợ `mqtts://mosquitto:8883` kèm `ca.crt`. |
| **`gateway.js`** (`tools/cloudflared`) | `127.0.0.1:4000` *(host script)* | Host loopback | Gộp Frontend (`:3000`) và Backend (`:8080`) về cùng origin `4000` để cấp HTTPS/WSS nhanh qua Quick Tunnel (`*.trycloudflare.com`). |

> **4 tệp Docker Compose hỗ trợ đa môi trường:** [`docker-compose.yml`](../../docker-compose.yml) (lõi/dev chuẩn), [`docker-compose.dev.yml`](../../docker-compose.dev.yml) (cụm dev cô lập chạy song song cổng `3001`/`8088`/`27018`/`1884`/`8082`), [`docker-compose.prod.yml`](../../docker-compose.prod.yml) (VPS Production + Caddy Let's Encrypt + MQTTS `:8883` + ảnh GHCR) và [`docker-compose.tunnel.yml`](../../docker-compose.tunnel.yml) (chạy sau Cloudflare Named Tunnel + `Caddyfile.tunnel` với volume cô lập `aiot_tunnel_*`).

---

## 3. Luồng Dữ Liệu Xuyên Tầng / Cross-Tier Data & Control Paths

1. **Đường dẫn Nóng (Hot Ingestion Path — Sub-second):**
   - `ESP32-S3 / Simulator` $\xrightarrow{\text{MQTT/MQTTS QoS 1}}$ `Mosquitto` $\xrightarrow{\text{MqttPahoAdapter (manualAcks)}}$ `VirtualThread Executor` $\xrightarrow{\text{MqttMessageDispatcherService (Anti-Spoof, Bucket4j, Dedup 60s)}}$ `TelemetrySanitizerService` $\rightarrow$ `ComfortScoreService` $\rightarrow$ `LatestTelemetryCache` $\xrightarrow{\text{500ms Scheduler}}$ `TelemetryConflationService` $\xrightarrow{\text{STOMP /ws-aiot}}$ `Next.js FloorplanCanvas`.
2. **Đường dẫn Lưu trữ Lịch sử, Rollup & Truy vấn Hybrid (Cold Persistence & Analytics Path):**
   - `MqttMessageDispatcherService` xin giấy phép `Semaphore(30, true)` (timeout `3000ms`) $\rightarrow$ ghi append-only (`insert`) vào MongoDB TimeSeries `telemetry_records` (TTL `90 ngày = 7,776,000s`).
   - [`TelemetryRollupService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetryRollupService.java) tổng hợp định kỳ theo giờ (`0 5 * * * *`) sang `telemetry_hourly` (TTL `365 ngày`) và theo ngày (`0 15 0 * * *`) sang `telemetry_daily` (TTL `5 năm`).
   - API `GET /api/v1/telemetry/room/{id}/buckets` định tuyến **hybrid** (`TelemetryService#queryBucketsHybrid`): đọc bảng rollup và tự động nối bù phần `live tail` (2 giờ hoặc 2 ngày cuối) từ `telemetry_records` (giới hạn `<= 1000` buckets, `allowDiskUse=true`, `maxTime=10s`).
3. **Đường dẫn Điều phối Sự cố, Lệnh LED & Thông báo (Incident & Notification Path):**
   - `AlertRuleEngine` đánh giá FSM thuần RAM bên ngoài lock I/O (`30s` môi trường / `60s` Tier-1 ồn + `SET_LED_STATE` downlink về `devices/{id}/command`) $\rightarrow$ lưu `Alert` (`@Version`, gộp sự cố cấp phòng với `ReentrantLock[256]`) $\rightarrow$ phát `/topic/alerts` & `/topic/zones/{zoneId}/alerts` $\rightarrow$ `AlertEmailNotificationService` gửi email SMTP bất đồng bộ qua `@Async("mailExecutor")` tức thì cho `CRITICAL` hoặc leo thang định kỳ `60s` cho `HIGH` chưa ACK sau `10 phút`.

---

## 4. Tích Hợp Bên Ngoài / External Integrations

| Hệ thống tích hợp / Integration | Giao thức / Protocol | Thành phần code / Module | Trạng thái / Status |
| :--- | :--- | :--- | :--- |
| **MQTT Hardware Fleet** | Dev: MQTT v3.1.1 TCP (`:1883`)<br>Prod: **MQTTS TLS 1.2/1.3 (`:8883`)** | [`MqttConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/MqttConfig.java), [`mosquitto.prod.conf`](../../mosquitto/config/mosquitto.prod.conf) | Đã triển khai đầy đủ (Server-auth TLS + CA TrustStore + ACL `%u`) |
| **SMTP Email Server** | SMTP STARTTLS (`:587`, `@Async("mailExecutor")`) | [`AlertEmailNotificationService`](../../src/main/java/com/example/AIoTLibTQB/service/AlertEmailNotificationService.java) | Bật qua `ALERT_EMAIL_ENABLED=true` (mặc định `false`) |
| **Caddy 2 & Cloudflare Tunnel** | HTTPS / WSS / HTTP/3 (`:443`) & Named/Quick Tunnel | [`deploy/Caddyfile`](../../deploy/Caddyfile), [`Caddyfile.tunnel`](../../deploy/Caddyfile.tunnel), [`docker-compose.tunnel.yml`](../../docker-compose.tunnel.yml), [`gateway.js`](../../tools/cloudflared/gateway.js) | Hoạt động cho cả VPS trực tiếp (`aiottqb.cv`) lẫn sau NAT/Tunnel |
| **Swagger / OpenAPI Runtime** | HTTP REST | — | Không tích hợp (`springdoc` không có trong `pom.xml`; dùng [API Spec](../03-technical-specs/api-and-realtime-spec.md)) |
