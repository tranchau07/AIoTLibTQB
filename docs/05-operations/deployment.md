# Triển Khai Hạ Tầng & Chia Sẻ Public Tunnel / Deployment & Public Gateway Operations

> **Cơ sở kiểm chứng / Verified From:** [`docker-compose.yml`](../../docker-compose.yml), [`docker-compose.dev.yml`](../../docker-compose.dev.yml), [`docker-compose.prod.yml`](../../docker-compose.prod.yml), [`docker-compose.tunnel.yml`](../../docker-compose.tunnel.yml), [`deploy/Caddyfile`](../../deploy/Caddyfile), [`deploy/Caddyfile.tunnel`](../../deploy/Caddyfile.tunnel), [`Dockerfile`](../../Dockerfile), [`frontend/Dockerfile`](../../frontend/Dockerfile), [`tools/iot-simulator/Dockerfile`](../../tools/iot-simulator/Dockerfile), [`tools/cloudflared/gateway.js`](../../tools/cloudflared/gateway.js), [`start-public-web.ps1`](../../tools/cloudflared/start-public-web.ps1), [`.github/workflows/ci-cd.yml`](../../.github/workflows/ci-cd.yml), [`.trivyignore`](../../.trivyignore).

---

## 1. Kiến Trúc Container & Giới Hạn Tài Nguyên / Docker Compose Topology & Resource Limits

**[VI]** Hệ thống dùng Docker Compose gồm `4` dịch vụ chạy mặc định (`mongodb`, `mosquitto`, `backend`, `frontend`) + `2` dịch vụ tùy chọn theo profile (`--profile simulator` và `--profile dev` / `debug`), chuẩn hóa quay vòng log (`json-file`, `max-size: 10m`, `max-file: 3`), container non-root (`appuser`, `nextjs`, `node`) và JVM flag `-XX:+UseContainerSupport -XX:MaxRAMPercentage=60.0 -XX:MaxMetaspaceSize=160m -XX:+ExitOnOutOfMemoryError`.  
**[EN]** The stack runs `4` default services (`mongodb`, `mosquitto`, `backend`, `frontend`) + `2` optional profile services (`--profile simulator` and `--profile dev` / `debug`), enforcing `json-file` log rotation (`10m × 3`), non-root container users (`appuser`, `nextjs`, `node`), and container-aware JVM memory limits (`MaxRAMPercentage=60.0`, `MaxMetaspaceSize=160m`, `ExitOnOutOfMemoryError`).

| Service (`container_name`) | Base Image | CPU / RAM Limit | Volumes / Persistent Data | Healthcheck |
| :--- | :--- | :---: | :--- | :--- |
| **`mongodb`** (`aiot_mongodb`) | `mongo:8.0` (`--wiredTigerCacheSizeGB 0.4`) | `1.50 CPU` / `1024M` | `aiot_mongo_data` (`/data/db`) | `mongosh db.adminCommand('ping')` (10s) |
| **`mongo-express`** *(profile `dev/debug`)* | `mongo-express:1.0.2` | `0.50 CPU` / `256M` | — | `nc -z 127.0.0.1 8081` (15s) |
| **`mosquitto`** (`aiot_mosquitto`) | `eclipse-mosquitto:2.0` | `0.50 CPU` / `256M` | `aiot_mosquitto_data`, bind `mosquitto.conf` (dev) hoặc `mosquitto.prod.conf` + `certs/mqtt` (prod MQTTS `:8883`) & `acl.conf` | Dev: `nc -z 127.0.0.1 1883` (10s); Prod: `nc -z 127.0.0.1 8883` (10s) |
| **`backend`** (`aiot_backend`) | `eclipse-temurin:21-jre-alpine` | `1.50 CPU` / `1024M` | — | `wget http://localhost:8080/actuator/health/liveness` (10s) |
| **`frontend`** (`aiot_frontend`) | `node:22-alpine` (Next standalone) | `1.00 CPU` / `512M` | — | `wget http://127.0.0.1:3000` (15s) |
| **`simulator`** *(profile `simulator`)* | `node:22-alpine` (`tzdata`, `TZ=Asia/Ho_Chi_Minh`) | `0.50 CPU` / `256M` | — | `kill -0 1` (30s), chờ `backend` & `mosquitto` healthy |

> **Lưu ý Mosquitto Provisioning & Bind Port:** [`docker-compose.yml`](../../docker-compose.yml) mặc định bind `"${MQTT_BIND_HOST:-127.0.0.1}:1883:1883"` (đặt `MQTT_BIND_HOST=0.0.0.0` chỉ khi test ESP32 trong LAN dev). Ở [`docker-compose.prod.yml`](../../docker-compose.prod.yml), Mosquitto khóa plaintext `:1883` trong loopback nội bộ container, chỉ mở **MQTTS TLS 1.2/1.3** trên `${MQTT_TLS_BIND_HOST:-0.0.0.0}:8883:8883` và đặt `SEED_DEMO_MQTT_DEVICES=${SEED_DEMO_MQTT_DEVICES:-false}` (khi `false`, không seed `8` node demo `ESP32_TQB_411_*`, đồng thời luôn dọn sạch `28` tài khoản legacy cũ). Khi gắn phần cứng thực địa mới, dùng [`deploy/mqtt-device-user.sh`](../../deploy/mqtt-device-user.sh) (`add`, `rotate`, `revoke --kick`, `list`, hỗ trợ `--password-stdin`).
>
> **Cụm Dev cô lập chạy song song (`docker-compose.dev.yml`):** Dự án hỗ trợ chạy song song môi trường dev độc lập (volume/mạng/cổng riêng `3001`/`8088`/`27018`/`1884`/`8082`) qua `docker compose --env-file .env.dev -f docker-compose.yml -f docker-compose.dev.yml --profile dev --profile simulator up -d --build` (xem [`local-setup.md`](../04-development/local-setup.md)).

---

## 2. Lưu Ý Quan Trọng Khi Build Frontend Cho Môi Trường Khác Localhost / Build-Time Public URLs

- Trong [`frontend/Dockerfile`](../../frontend/Dockerfile) và [`docker-compose.yml`](../../docker-compose.yml), hai biến `NEXT_PUBLIC_API_BASE_URL` và `NEXT_PUBLIC_WS_URL` mặc định để **rỗng (`""`)** ở giai đoạn **`ARG` / `builder` (`npm run build`)** để trình duyệt tự nối relative origin (`/api/v1` và `/ws-aiot`), còn SSR proxy qua `INTERNAL_BACKEND_URL` (mặc định `http://backend:8080` trong Compose).

---

## 3. Chia Sẻ Public Web Nhanh Qua Cloudflare Tunnel / Cloudflare Quick Tunnel (`:4000`)

```text
[Remote Browser] --(HTTPS/WSS)--> [Cloudflare Edge] --> [cloudflared] --> [gateway.js 127.0.0.1:4000]
                                                                            ├── /api/*, /ws-* --> Backend (:8080)
                                                                            └── /*            --> Frontend (:3000)
```

**[VI]** [`tools/cloudflared/gateway.js`](../../tools/cloudflared/gateway.js) hợp nhất Backend (`:8080`) và Frontend (`:3000`) qua cổng duy nhất **`:4000`** (hỗ trợ cả HTTP và `upgrade` WebSocket thô TCP) để phát nhanh bản demo ra Internet mà không cần tên miền riêng hay mở port modem.  
**[EN]** [`gateway.js`](../../tools/cloudflared/gateway.js) unifies Next.js (`:3000`) and Spring Boot (`:8080`) behind port **`:4000`** (bridging HTTP and WebSocket `upgrade` sockets) for zero-domain demo exposure via `cloudflared`.

### Cách khởi chạy / Startup Commands
1. Đảm bảo Backend (`:8080`) và Frontend (`:3000`) đang lắng nghe.
2. Cài đặt `cloudflared` (`winget install Cloudflare.cloudflared` hoặc đặt `cloudflared.exe` vào `tools/cloudflared/` trên Windows; cài qua package manager trên Linux/macOS).
3. Chạy tunnel:
   - **Windows (1-Click)**: Mở `tools/cloudflared/start-public-web.bat` hoặc `.\tools\cloudflared\start-public-web.ps1`.
   - **Linux / macOS**:
     ```bash
     # Terminal 1: Unified Gateway (:4000)
     node tools/cloudflared/gateway.js

     # Terminal 2: Cloudflare Quick Tunnel
     cloudflared tunnel --url http://127.0.0.1:4000
     ```
4. Sao chép URL `https://<random>.trycloudflare.com` từ terminal; lưu ý thêm origin này vào `CORS_ALLOWED_ORIGINS` nếu Frontend cấu hình gọi trực tiếp domain backend thay vì relative path.

### 3.2. Cloudflare Named Tunnel Bằng Docker (`docker-compose.tunnel.yml` + `deploy/Caddyfile.tunnel`)
Khi triển khai trên máy chủ nội bộ sau NAT/CGNAT hoặc không muốn mở cổng `80`/`443` ra Internet (nhưng vẫn phục vụ tên miền chính thức như `https://aiottqb.cv`):
- [`docker-compose.tunnel.yml`](../../docker-compose.tunnel.yml) chạy `backend` ở profile `prod` với user MongoDB quyền tối thiểu `aiot_app`, tắt publish cổng host của `mongodb`/`backend`/`frontend`, gắn **`caddy`** (`172.28.0.10`, đọc [`deploy/Caddyfile.tunnel`](../../deploy/Caddyfile.tunnel) — giữ đầy đủ CSP/HSTS, chặn `/actuator/*` `404` và ghi `X-Forwarded-For` từ `CF-Connecting-IP`) phía sau container **`cloudflared`** (`TUNNEL_TOKEN=${CLOUDFLARE_TUNNEL_TOKEN}`), đồng thời cô lập toàn bộ volume (`aiot_tunnel_mongo_data`, `aiot_tunnel_mosquitto_data`, `aiot_caddy_tunnel_*`).
- Khởi chạy:
  ```bash
  # Đảm bảo .env đã cấu hình CLOUDFLARE_TUNNEL_TOKEN, DOMAIN, MONGO_*, JWT_SECRET, INITIAL_ADMIN_PASSWORD
  docker compose -f docker-compose.yml -f docker-compose.tunnel.yml up -d --build
  ```
  *(Lưu ý: Cloudflare Tunnel chỉ chuyển tiếp HTTP/HTTPS/WebSocket; thiết bị ESP32 kết nối MQTT trực tiếp trong mạng LAN hoặc qua kênh MQTTS `:8883` riêng.)*

---

## 4. Pipeline CI/CD Tự Động (GitHub Actions + GHCR + VPS SSH) / Automated CI/CD Pipeline

> **Tệp cấu hình / Workflow Files:** [`.github/workflows/ci-cd.yml`](../../.github/workflows/ci-cd.yml), [`.trivyignore`](../../.trivyignore), [`docker-compose.prod.yml`](../../docker-compose.prod.yml).

```text
[PR / Push main & dev] ─► Secret Scan (Gitleaks) + CI (Backend ./mvnw test │ Frontend audit+lint+typecheck+vitest+build │ Simulator audit+test)
                              │
                              ▼ (khóa cứng trên refs/heads/main; kiểm tra NEXT_PUBLIC_* không chứa localhost)
                       Build & Push 3 Docker images đa kiến trúc (amd64/arm64) lên ghcr.io (:sha-<7>)
                       -> Trivy scan CRITICAL,HIGH (kèm .trivyignore) -> Promote :latest chỉ khi pass
                              │
                              ▼ (GitHub Environment: production; bỏ qua nếu skip_deploy=true hoặc chưa có VPS secrets)
                       SSH Deploy lên VPS (StrictHostKeyChecking=yes, sync compose/deploy/mosquitto,
                       tùy chọn reset_prod_db=true qua deploy/reset-prod-db.sh, ensure-mongo-app-user/schema,
                       smoke test HTTPS & /actuator/* -> 404, tự động rollback_release về PREV_TAG nếu lỗi)
```

- **Tùy chọn chạy thủ công (`workflow_dispatch`)**: `skip_deploy`, `enable_simulator`, và `reset_prod_db` (làm rỗng DB Production về trạng thái lõi sạch có tự sao lưu trước khi xóa; pipeline chặn nếu bật đồng thời `reset_prod_db=true` và `enable_simulator=true`).
- **Quét lỗ hổng Trivy & [`.trivyignore`](../../.trivyignore)**: Quét nghiêm ngặt `CRITICAL,HIGH` (`ignore-unfixed: true`, `exit-code: 1`) trên tag bất biến `:sha-<7>` trước khi promote `:latest`; các ngoại lệ có thời hạn (`CVE-2026-47884`, `CVE-2026-47890`, `exp:2027-06-30`) được theo dõi tập trung trong `.trivyignore`.

### Biến & Secrets cần cấu hình trên GitHub (`Settings -> Secrets and variables -> Actions`)

| Tên / Key | Loại / Type | Bắt buộc / Required | Mô tả / Description |
| :--- | :---: | :---: | :--- |
| `VPS_SSH_KEY` | **Secret** | Khi bật VPS deploy | Private SSH key (ED25519/RSA) dùng để đăng nhập VPS. |
| `VPS_HOST` | **Secret / Variable** | Khi bật VPS deploy | Địa chỉ IP hoặc domain của VPS. |
| `VPS_USER` | **Secret / Variable** | Khi bật VPS deploy | Tài khoản Linux trên VPS (nằm trong group `docker`). |
| `VPS_PORT` | **Variable / Secret** | Tùy chọn *(mặc định `22`)* | Cổng SSH của VPS. |
| `VPS_DEPLOY_PATH` | **Variable / Secret** | Tùy chọn *(mặc định `~/aiotlibtqb`)* | Thư mục triển khai chứa `.env` trên VPS. |
| `VPS_SSH_KNOWN_HOSTS` | **Secret / Variable** | **Bắt buộc** khi bật VPS deploy | Kết quả `ssh-keyscan -H <VPS_HOST>` (`StrictHostKeyChecking=yes`; pipeline từ chối deploy nếu thiếu). |
| `VPS_ENABLE_SIMULATOR` | **Variable** | Tùy chọn *(mặc định `false`)* | Đặt `true` để bật `--profile simulator` và `SEED_DEMO_MQTT_DEVICES=true` trên môi trường demo/staging. |
| `NEXT_PUBLIC_API_BASE_URL` | **Variable** | Tùy chọn *(mặc định rỗng `""`)* | Để trống nếu dùng Reverse Proxy cùng tên miền; hoặc đặt URL public API (cấm `localhost`/`127.0.0.1`). |
| `NEXT_PUBLIC_WS_URL` | **Variable** | Tùy chọn *(mặc định rỗng `""`)* | Để trống nếu dùng Reverse Proxy cùng tên miền; hoặc đặt URL WebSocket `wss://` (cấm `localhost`/`127.0.0.1`). |

### Chuẩn bị VPS lần đầu (One-Time Bootstrap)
1. Cài Docker Engine (`24+`) & Docker Compose plugin (`v2.24.0+`, bắt buộc để hỗ trợ `!reset`), thêm user deploy vào group `docker`.
2. Tạo thư mục triển khai và sinh tệp `.env` chứa secret thật (**CI/CD không bao giờ ghi đè `.env`**):
   ```bash
   mkdir -p ~/aiotlibtqb && cd ~/aiotlibtqb
   # Dùng ./deploy/generate-env.sh <domain> [simulator|none] [acme-email] (từ .env.production.example)
   # hoặc tạo thủ công với JWT_SECRET (>= 64 ký tự), MONGO_*, MQTT_*, INITIAL_ADMIN_PASSWORD, BACKUP_ENCRYPTION_KEY
   ./deploy/generate-env.sh aiotlib.duckdns.org none ops@example.edu.vn
   ./deploy/generate-mqtt-certs.sh aiotlib.duckdns.org
   ```
3. Thêm public key tương ứng với `VPS_SSH_KEY` vào `~/.ssh/authorized_keys` trên VPS.
4. Push lên nhánh `main` (hoặc bấm **Run workflow** tại tab Actions) để tự động build, push GHCR và deploy.

### Rollback nhanh trên VPS
```bash
cd ~/aiotlibtqb
IMAGE_TAG=sha-<commit-7-ky-tu> docker compose -f docker-compose.yml -f docker-compose.prod.yml pull
IMAGE_TAG=sha-<commit-7-ky-tu> docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --no-build
```

---

## 5. Triển Khai Production Miễn Phí (Oracle Cloud + Caddy HTTPS + Backup)

Hệ thống đã có sẵn bộ cấu hình production một máy chủ (dùng chung cho Oracle Cloud Always Free hoặc mọi VPS Ubuntu):

- **Reverse Proxy & HTTPS tự động**: [`docker-compose.prod.yml`](../../docker-compose.prod.yml) gỡ publish trực tiếp cổng `8080`/`3000` của backend/frontend và bổ sung dịch vụ **`caddy`** ([`deploy/Caddyfile`](../../deploy/Caddyfile)) phục vụ `80`/`443`, tự cấp chứng chỉ Let's Encrypt theo `DOMAIN`/`ACME_EMAIL`, chặn công khai `/actuator` & `/actuator/*` trả `404`, giới hạn `request_body max_size 1MB`, và định tuyến `/api/*`, `/ws-aiot`, `/ws-aiot/*` về `backend:8080`, phần còn lại về `frontend:3000`.
- **Rate-Limit Trusted Proxy**: `caddy` được gán IP tĩnh `172.28.0.10` trên mạng `aiot_app_net` khớp với `SECURITY_RATE_LIMIT_TRUSTED_PROXIES=172.28.0.10/32` để bộ giới hạn tần suất đọc đúng IP thật từ `X-Forwarded-For`.
- **Template, Secret & MQTTS TLS**: [`.env.production.example`](../../.env.production.example), [`deploy/generate-env.sh`](../../deploy/generate-env.sh) và [`deploy/generate-mqtt-certs.sh`](../../deploy/generate-mqtt-certs.sh) sinh ngẫu nhiên toàn bộ mật khẩu, `JWT_SECRET` (128 ký tự hex), `BACKUP_ENCRYPTION_KEY` và chứng chỉ MQTTS `:8883` (TLS 1.2/1.3).
- **Sao lưu mã hóa, Migration TimeSeries & Khôi phục DR**: [`deploy/backup-mongo.sh`](../../deploy/backup-mongo.sh) (mã hóa AES-256-CBC/age, kèm DR bundle cho `.env`, chứng chỉ MQTTS, `acl.conf` và `password.txt`, hỗ trợ đẩy offsite qua `BACKUP_RCLONE_REMOTE` và tự dọn theo `BACKUP_RETENTION_DAYS`), [`deploy/install-backup-cron.sh`](../../deploy/install-backup-cron.sh) (cài `/etc/cron.d/aiot-mongo-backup` non-root + `logrotate`), [`deploy/restore-mongo.sh`](../../deploy/restore-mongo.sh), [`deploy/restore-dr-bundle.sh`](../../deploy/restore-dr-bundle.sh) và [`deploy/migrate-telemetry-timeseries.sh`](../../deploy/migrate-telemetry-timeseries.sh).
- **Chuyển tên miền, Nghiệm thu & Reset DB Production**:
  - [`deploy/switch-domain.sh`](../../deploy/switch-domain.sh): chuyển tên miền an toàn (sao lưu `.env`/certs cũ, tái sinh chứng chỉ MQTTS theo SAN mới, recreate `mosquitto`/`backend`/`caddy` và chạy kiểm chứng).
  - [`deploy/verify-prod.sh`](../../deploy/verify-prod.sh): kiểm chứng toàn diện DNS, HTTPS/headers/TLS `:443`, MQTTS `:8883` SAN & CA, chặn `/actuator/*` `404`, container `healthy` và rò rỉ cổng nội bộ (`--remote-only`, `--expect-simulator`).
  - [`deploy/reset-prod-db.sh`](../../deploy/reset-prod-db.sh): làm rỗng DB Production về trạng thái lõi sạch có tự động backup trước khi xóa (`--yes-reset-prod-db`, `--verify-only`).
- **Hướng dẫn chi tiết từng bước**: xem [oracle-cloud-free-deploy.md](./oracle-cloud-free-deploy.md) (Oracle Cloud + DuckDNS) và [custom-domain-aiottqb-cv.md](./custom-domain-aiottqb-cv.md) (Tên miền chính thức `aiottqb.cv` + Cloudflare Free DNS).

### Hạng mục nâng cao vẫn cần bổ sung khi vận hành quy mô lớn
- Nâng cấp xác thực MQTTS từ server-auth TLS + username/password lên **mTLS** (`require_certificate true`, chứng chỉ client riêng cho từng ESP32) nếu cần mức định danh thiết bị bằng phần cứng/PKI.
- Cấu hình SMTP server chính thức cho tính năng gửi Email cảnh báo (`ALERT_EMAIL_ENABLED=true`, `SPRING_MAIL_HOST/PORT/USERNAME/PASSWORD`).
- Cấu hình lưu trữ sao lưu offsite tự động (`BACKUP_RCLONE_REMOTE`) ra S3/Object Storage hoặc Google Drive tách khỏi VPS.

