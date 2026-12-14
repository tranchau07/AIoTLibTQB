# Triển Khai Production AIoTLibTQB Trên Tên Miền Riêng `aiottqb.cv`

> **Cơ sở đối chiếu mã nguồn:** [`docker-compose.prod.yml`](../../docker-compose.prod.yml), [`deploy/Caddyfile`](../../deploy/Caddyfile), [`deploy/generate-env.sh`](../../deploy/generate-env.sh), [`deploy/generate-mqtt-certs.sh`](../../deploy/generate-mqtt-certs.sh), [`deploy/switch-domain.sh`](../../deploy/switch-domain.sh), [`deploy/verify-prod.sh`](../../deploy/verify-prod.sh), [`.github/workflows/ci-cd.yml`](../../.github/workflows/ci-cd.yml).

Tài liệu này hướng dẫn triển khai **Production sạch** (`COMPOSE_PROFILES=""`, `SEED_DEMO_MQTT_DEVICES=false`, sẵn sàng gắn thiết bị **ESP32-S3 thật** qua MQTTS `:8883`) cho tên miền **`https://aiottqb.cv`** theo mô hình **VPS Ubuntu 24/7 + Cloudflare Free DNS (DNS-Only) + Caddy HTTPS tự động + CI/CD GitHub Actions**.

---

## Kiến Trúc Tổng Thể

```text
Trình duyệt / Kiosk  ──(HTTPS 443 / WSS)──► aiottqb.cv (Cloudflare DNS-Only / Grey)
                                                │
Khách gõ www.aiottqb.cv ──► Cloudflare Edge (Proxied / Orange) ──(301)──► https://aiottqb.cv
                                                │
                                                ▼
                                  VPS: aiot_caddy (80/443, IP 172.28.0.10)
                                    ├── /actuator, /actuator/*       ──► 404 (chặn công khai)
                                    ├── /api/*, /ws-aiot, /ws-aiot/* ──► aiot_backend:8080 (nội bộ)
                                    └── /*                           ──► aiot_frontend:3000 (nội bộ)

Cảm biến ESP32-S3    ──(MQTTS TLS 8883)──► aiottqb.cv:8883 ──► aiot_mosquitto:8883 (ACL %u)
                                                                       │
Nội bộ Docker (aiot_db_net internal:true):                      aiot_mongodb:27017
```

> [!TIP]
> **Phương án thay thế không mở cổng `80`/`443` (Cloudflare Named Tunnel):** Nếu triển khai trên máy chủ nội bộ sau NAT/CGNAT thay vì VPS có Public IPv4, dự án đã có sẵn [`docker-compose.tunnel.yml`](../../docker-compose.tunnel.yml) + [`deploy/Caddyfile.tunnel`](../../deploy/Caddyfile.tunnel) (cấu hình sẵn `DOMAIN:-aiottqb.cv`, giữ IP tĩnh `172.28.0.10`, ánh xạ `CF-Connecting-IP` → `X-Forwarded-For`, chặn `/actuator/*` `404` và cô lập volume `aiot_tunnel_*`). Xem chi tiết tại [deployment.md](./deployment.md).

---

## Bước 0: Kiểm Tra Hiện Trạng VPS (30 Giây)

Trước khi thao tác DNS/VPS, kiểm tra 2 nơi để xác định bạn đi theo **Luồng A** hay **Luồng B**:

1. Mở GitHub repo → **Settings → Secrets and variables → Actions** (cả mục **Repository** lẫn **Environment `production`**): xem đã cấu hình `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` chưa.
2. Mở bảng điều khiển Cloud (ví dụ **Oracle Cloud Console → Compute → Instances**): kiểm tra xem đã có VM Ubuntu đang chạy AIoTLibTQB hay chưa.

- **Nếu ĐÃ có VPS đang chạy AIoTLibTQB** → sau Bước 1, thực hiện **Bước 2A (Chuyển domain không mất dữ liệu)**.
- **Nếu CHƯA có VPS (hoặc VPS mới trắng)** → thực hiện **Bước 2B (Tạo & dựng mới VPS)** rồi làm Bước 1 (cần Public IP của VPS để trỏ DNS).

---

## Bước 1: Chuyển Quản Lý DNS `aiottqb.cv` Sang Cloudflare Free

### 1.1. Đổi Nameserver từ `hola.cv` sang Cloudflare
1. Đăng nhập [dash.cloudflare.com](https://dash.cloudflare.com/) → **Add a domain** → nhập `aiottqb.cv` → chọn gói **Free (\$0)**.
2. Cloudflare sẽ cấp 2 Nameserver (dạng `*.ns.cloudflare.com`).
3. Đăng nhập trang quản lý tên miền `.cv` (nơi mua `aiottqb.cv`, mặc định đang dùng `ns1.hola.cv` và `ns2.hola.cv`) → thay bằng 2 Nameserver của Cloudflare và lưu lại.
4. Chờ trạng thái trên Cloudflare chuyển sang **Active** (thường 5–30 phút). Kiểm tra từ máy Windows:
   ```powershell
   Resolve-DnsName aiottqb.cv -Type NS
   ```

### 1.2. Khai báo bản ghi DNS trên Cloudflare

Vào **Cloudflare → `aiottqb.cv` → DNS → Records** và tạo đúng 2 bản ghi sau:

| Type | Name | Target / IPv4 | Proxy status | Mục đích |
| :---: | :--- | :--- | :---: | :--- |
| **`A`** | `@` (`aiottqb.cv`) | `<VPS_PUBLIC_IP>` | **DNS only (Đám mây xám)** | Trỏ thẳng về VPS để Caddy tự xin SSL Let's Encrypt, RateLimit nhận đúng IP thật và ESP32 kết nối MQTTS `:8883` thông suốt. |
| **`CNAME`** | `www` | `aiottqb.cv` | **Proxied (Đám mây cam)** | Tiếp nhận cả `http://` và `https://www.aiottqb.cv` tại Cloudflare Edge để chuyển hướng 301 về tên miền chính. |

> [!IMPORTANT]
> **Không bật đám mây cam (Proxied) cho bản ghi `@` (`aiottqb.cv`)** nếu ESP32 kết nối MQTTS qua `aiottqb.cv:8883`, vì Cloudflare Free chỉ proxy HTTP/HTTPS/WebSocket và chặn TCP `8883`. Nếu sau này muốn bật Proxied cho web `aiottqb.cv`, bắt buộc tách riêng một bản ghi `A` DNS-Only `mqtt.aiottqb.cv` → `<VPS_PUBLIC_IP>` cho ESP32 và cấu hình Cloudflare SSL mode = **Full (Strict)**.

### 1.3. Tạo luật chuyển hướng `www.aiottqb.cv` → `https://aiottqb.cv` (301)

Vào **Cloudflare → `aiottqb.cv` → Rules → Redirect Rules → Create rule**:
- **Rule name**: `Redirect www to apex`
- **When incoming requests match**: Custom filter expression → Field: `Hostname`, Operator: `equals`, Value: `www.aiottqb.cv`
- **Then**:
  - Type: `Dynamic`
  - Expression: `concat("https://aiottqb.cv", http.request.uri.path)`
  - Status code: `301`
  - Tích chọn **Preserve query string**
- Bấm **Deploy**.

Kiểm tra phân giải DNS trên máy Windows trước khi tiếp tục:
```powershell
Resolve-DnsName aiottqb.cv -Type A
```

---

## Bước 2A (Luồng A): Chuyển VPS Đang Chạy Sang `aiottqb.cv`

Chỉ áp dụng khi bạn **đã có sẵn VPS đang vận hành AIoTLibTQB** và muốn giữ nguyên toàn bộ dữ liệu MongoDB, mật khẩu JWT/DB/MQTT hiện có:

1. SSH vào VPS và cập nhật mã nguồn từ nhánh `main`:
   ```bash
   cd ~/aiotlibtqb
   git fetch origin
   git checkout main
   git pull origin main
   chmod +x deploy/*.sh
   ```
2. Chạy script chuyển domain an toàn (thay `<email-that@gmail.com>` bằng email nhận thông báo gia hạn chứng chỉ Let's Encrypt):
   ```bash
   ./deploy/switch-domain.sh aiottqb.cv <email-that@gmail.com>
   ```
   Script sẽ tự động:
   - Sao lưu `.env` và `deploy/certs/mqtt/` cũ vào `backups/pre-domain-switch-<timestamp>/` (`chmod 600`).
   - Cập nhật `DOMAIN=aiottqb.cv`, `ACME_EMAIL`, `ALERT_EMAIL_FROM=noreply@aiottqb.cv`, tắt `COMPOSE_PROFILES` và `SEED_DEMO_MQTT_DEVICES=false`.
   - Tái sinh chứng chỉ MQTTS TLS cho SAN `DNS:aiottqb.cv,DNS:mosquitto,IP:127.0.0.1` và in ra SHA-256 fingerprint của `ca.crt`.
   - Force-recreate `mosquitto`, `backend`, `caddy`, gỡ `aiot_simulator` nếu đang chạy, và gọi luôn `./deploy/verify-prod.sh aiottqb.cv`.
3. *(Tùy chọn)* Nếu VPS cũ trước đây từng chạy simulator và bạn muốn xóa sạch dữ liệu mô phỏng về trạng thái lõi (chỉ giữ quyền hệ thống, vai trò và tài khoản `admin` — tự động sao lưu trước khi xóa):
   ```bash
   ./deploy/reset-prod-db.sh --yes-reset-prod-db
   ```

---

## Bước 2B (Luồng B): Tạo Mới VPS & Dựng Production Từ Đầu

Áp dụng khi bạn **chưa có VPS** hoặc vừa khởi tạo VPS Ubuntu mới.

### 2B.1. Khởi tạo máy chủ Ubuntu (tối thiểu 4 GB RAM)
- Tổng giới hạn bộ nhớ của 5 container production là `2944M`, do đó **yêu cầu VPS Ubuntu 22.04/24.04 với tối thiểu 4 GB RAM** (không chạy trên VM 1–2 GB RAM).
- **Lựa chọn miễn phí vĩnh viễn**: **Oracle Cloud Always Free** — chọn Shape **Ampere `VM.Standard.A1.Flex`** (`2 OCPU`, `6–12 GB RAM`), bật **Assign a public IPv4 address** và tải xuống private SSH key (chi tiết chụp màn hình/thao tác VCN xem [oracle-cloud-free-deploy.md](./oracle-cloud-free-deploy.md)).
- **Mở cổng tường lửa trên bảng điều khiển Cloud** (Oracle VCN Default Security List / Firewall của nhà cung cấp VPS):
  - **TCP `22`** (SSH — khuyến nghị giới hạn IP quản trị nếu có IP tĩnh)
  - **TCP `80`** (`0.0.0.0/0` — xác thực ACME Let's Encrypt & redirect HTTPS)
  - **TCP `443`** (`0.0.0.0/0` — HTTPS & WebSocket `wss://`)
  - **UDP `443`** (`0.0.0.0/0` — HTTP/3 QUIC cho Caddy)
  - **TCP `8883`** (MQTTS TLS 1.2/1.3 cho ESP32 — khuyến nghị giới hạn Source CIDR về dải IP mạng thư viện khi vận hành chính thức)
  - **Tuyệt đối không mở** `1883`, `3000`, `8080`, `27017` ra ngoài Internet.

### 2B.2. Chuẩn bị tài khoản SSH an toàn (BẮT BUỘC cho VPS ngoài Oracle)

> [!CAUTION]
> Script `deploy/setup-oracle-ubuntu.sh` sẽ vô hiệu hóa đăng nhập SSH bằng mật khẩu (`PasswordAuthentication no`). Nếu VPS mới của bạn hiện đang đăng nhập bằng `root` + mật khẩu, hãy thực hiện đoạn sau **trước khi chạy `setup-oracle-ubuntu.sh`** và mở một cửa sổ terminal thứ 2 kiểm tra đăng nhập bằng SSH key thành công trước khi đóng phiên cũ.

```bash
adduser --disabled-password --gecos "" aiot
usermod -aG sudo aiot
echo "aiot ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/90-aiot-nopasswd
chmod 440 /etc/sudoers.d/90-aiot-nopasswd
install -d -m 700 -o aiot -g aiot /home/aiot/.ssh
printf '%s\n' "<DAN_PUBLIC_KEY_ED25519_CUA_BAN>" > /home/aiot/.ssh/authorized_keys
chown aiot:aiot /home/aiot/.ssh/authorized_keys
chmod 600 /home/aiot/.ssh/authorized_keys
```
*(Trên Oracle Cloud Ubuntu mặc định đã có sẵn user `ubuntu` đăng nhập bằng SSH key, không cần bước tạo user trên.)*

### 2B.3. Cài Docker, sinh cấu hình `aiottqb.cv` và khởi chạy

Đăng nhập SSH bằng user non-root (`ubuntu` hoặc `aiot`):

```bash
git clone https://github.com/tranchau07/AIoTLibTQB.git ~/aiotlibtqb
cd ~/aiotlibtqb
git checkout main
chmod +x deploy/*.sh
./deploy/setup-oracle-ubuntu.sh
```

**Đăng xuất SSH (`exit`) rồi đăng nhập lại** để tài khoản nhận quyền nhóm `docker`, sau đó khởi chạy:

```bash
cd ~/aiotlibtqb
./deploy/generate-env.sh aiottqb.cv none <email-that@gmail.com>
./deploy/generate-mqtt-certs.sh aiottqb.cv
./deploy/up.sh
```

Xem mật khẩu khởi tạo lần đầu của tài khoản `admin` (sau khi đăng nhập web tại `https://aiottqb.cv`, hãy đổi mật khẩu ngay ở mục Hồ sơ cá nhân):
```bash
grep '^INITIAL_ADMIN_PASSWORD=' .env
```

---

## Bước 3: Kết Nối Phần Cứng ESP32-S3 Thật Qua MQTTS `:8883`

1. **Lấy chứng chỉ Root CA (hạn 10 năm) để nạp vào firmware ESP32-S3**:
   - Tệp trên VPS: `~/aiotlibtqb/deploy/certs/mqtt/ca.crt` (chỉ copy `ca.crt`, **tuyệt đối không copy** `ca.key` hay `server.key`).
   - Cấu hình trên firmware ESP32-S3:
     - Broker host: `aiottqb.cv`
     - Port: `8883` (TLS 1.2/1.3, xác thực server cert bằng `ca.crt`, bật SNI `aiottqb.cv`).
2. **Cấp phát tài khoản MQTT riêng cho từng thiết bị ESP32** (khớp ACL `%u` trong [`mosquitto/config/acl.conf`](../../mosquitto/config/acl.conf)):
   ```bash
   cd ~/aiotlibtqb
   ./deploy/mqtt-device-user.sh add ESP32_TQB_411_01
   ```
   *(Script tự sinh mật khẩu mạnh ngẫu nhiên và reload Mosquitto không gián đoạn kết nối khác. Muốn chỉ định mật khẩu qua stdin, dùng cờ `--password-stdin`.)*
3. **Kiểm tra danh sách tài khoản MQTT** (xác nhận không còn tài khoản demo `ESP32_TQB_411_NW..SE`):
   ```bash
   ./deploy/mqtt-device-user.sh list
   ```
4. **Thu hồi thiết bị khi hỏng/mất** (ngắt ngay phiên đang mở):
   ```bash
   ./deploy/mqtt-device-user.sh revoke ESP32_TQB_411_01 --kick
   ```

---

## Bước 4: Sao Lưu MongoDB Mã Hóa Hằng Ngày & DR Offsite

1. Chạy thử sao lưu ngay sau khi hệ thống ổn định:
   ```bash
   cd ~/aiotlibtqb
   ./deploy/backup-mongo.sh
   ls -lh backups/
   ```
   Kiểm tra có đủ cặp tệp `mongo-aiot_identity_db-<ts>.archive.gz.enc` + `dr-bundle-<ts>.tar.gz.enc` và checksum `.sha256`.
2. Cài lịch cron tự động chạy lúc `02:00` hằng ngày kèm `logrotate` (truyền đúng tên user vận hành thuộc nhóm `docker`):
   ```bash
   BACKUP_CRON_USER="$(whoami)" ./deploy/install-backup-cron.sh
   cat /etc/cron.d/aiot-mongo-backup
   ```
3. **Lưu trữ khóa giải mã bên ngoài VPS**: Sao chép giá trị `BACKUP_ENCRYPTION_KEY` trong `.env` vào trình quản lý mật khẩu an toàn (nếu mất VPS mà không có khóa này sẽ không thể giải mã file `.enc`).
4. *(Khuyến nghị)* Đồng bộ sao lưu ra ngoài VPS (Cloudflare R2 / AWS S3 / Google Drive) bằng cách cấu hình `rclone config` rồi đặt `BACKUP_RCLONE_REMOTE=<ten-remote>:aiot-backups` và `BACKUP_REQUIRE_OFFSITE=true` trong `.env`.

---

## Bước 5: Kích Hoạt GitHub Actions CI/CD Tự Động (`main` → VPS)

Pipeline [`.github/workflows/ci-cd.yml`](../../.github/workflows/ci-cd.yml) đã hỗ trợ tự động build ảnh đa kiến trúc (`linux/amd64,linux/arm64`), quét lỗ hổng Trivy, đẩy lên GHCR, SSH vào VPS deploy và kiểm thử HTTPS `https://aiottqb.cv/api/v1/public/rooms` kèm tự động rollback nếu lỗi.

### 5.1. Tạo cặp khóa SSH ED25519 riêng cho CI/CD (chạy trên máy cá nhân)
```powershell
ssh-keygen -t ed25519 -C "github-actions-aiottqb" -f "$env:USERPROFILE\.ssh\aiottqb_deploy_ed25519"
```
- Nạp nội dung file `.pub` vào `~/.ssh/authorized_keys` của user deploy trên VPS.
- Lấy host fingerprint của VPS (bắt buộc cho `StrictHostKeyChecking=yes`):
  ```powershell
  ssh-keyscan -H <VPS_PUBLIC_IP>
  ```

### 5.2. Khai báo tại GitHub (`Settings → Environments → production`)

| Key | Loại | Giá trị khuyến nghị |
| :--- | :---: | :--- |
| `VPS_SSH_KEY` | **Secret** | Toàn bộ nội dung private key `aiottqb_deploy_ed25519` |
| `VPS_HOST` | **Secret / Variable** | `<VPS_PUBLIC_IP>` (khuyên dùng IP trực tiếp thay vì domain để tránh gián đoạn khi đổi DNS) |
| `VPS_USER` | **Secret / Variable** | `ubuntu` (Oracle Cloud) hoặc `aiot` (user non-root thuộc nhóm `docker`) |
| `VPS_SSH_KNOWN_HOSTS` | **Secret / Variable** | Toàn bộ kết quả lệnh `ssh-keyscan -H <VPS_PUBLIC_IP>` |
| `VPS_PORT` | **Variable** | `22` *(hoặc cổng SSH tùy chỉnh)* |
| `VPS_DEPLOY_PATH` | **Variable** | `~/aiotlibtqb` |
| `VPS_ENABLE_SIMULATOR` | **Variable** | `false` *(Production sạch)* |
| `NEXT_PUBLIC_API_BASE_URL` | **Variable** | **Để trống** *(dùng same-origin qua Caddy)* |
| `NEXT_PUBLIC_WS_URL` | **Variable** | **Để trống** *(dùng same-origin `wss://aiottqb.cv/ws-aiot`)* |

---

## Bước 6 (Tùy Chọn): Bật Email Cảnh Báo Từ `noreply@aiottqb.cv`

Nhờ sở hữu tên miền `aiottqb.cv`, bạn có thể bật tính năng gửi Email cảnh báo vi khí hậu bằng địa chỉ chính thức `noreply@aiottqb.cv` thông qua dịch vụ SMTP có gói miễn phí (như **Brevo** hoặc **Resend**):

1. Đăng ký tài khoản Brevo hoặc Resend → thêm tên miền gửi thư `aiottqb.cv`.
2. Thêm các bản ghi DNS `TXT` (`SPF`, `DKIM`, `DMARC`) mà nhà cung cấp SMTP yêu cầu vào bảng **Cloudflare DNS** của `aiottqb.cv` cho đến khi trạng thái **Verified**.
   - Bản ghi `DMARC` tối thiểu khuyên dùng: Type `TXT`, Name `_dmarc`, Content `v=DMARC1; p=quarantine; adkim=r; aspf=r;`.
3. Tạo SMTP API Key / SMTP Password trên nhà cung cấp, cập nhật `.env` trên VPS:
   ```dotenv
   ALERT_EMAIL_ENABLED=true
   ALERT_EMAIL_FROM=noreply@aiottqb.cv
   SPRING_MAIL_HOST=smtp-relay.brevo.com
   SPRING_MAIL_PORT=587
   SPRING_MAIL_USERNAME=<smtp-login-cua-ban>
   SPRING_MAIL_PASSWORD=<smtp-key-cua-ban>
   ```
   *(Nếu dùng Resend: `SPRING_MAIL_HOST=smtp.resend.com`, `SPRING_MAIL_PORT=587`, `SPRING_MAIL_USERNAME=resend`, `SPRING_MAIL_PASSWORD=re_...`.)*
4. Khởi động lại container `backend` để nạp cấu hình SMTP:
   ```bash
   cd ~/aiotlibtqb
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --no-build backend
   ```

---

## Bước 7: Nghiệm Thu Sau Triển Khai & Xử Lý Sự Cố

### 7.1. Chạy bộ kiểm chứng tự động trên VPS
```bash
cd ~/aiotlibtqb
./deploy/verify-prod.sh aiottqb.cv
```
Hoặc kiểm tra từ xa (từ máy cá nhân có Git Bash / Linux):
```bash
./deploy/verify-prod.sh aiottqb.cv --remote-only
```

### 7.2. Checklist kiểm tra thủ công trên trình duyệt
- [ ] `https://aiottqb.cv` hiển thị ổ khóa HTTPS hợp lệ (Let's Encrypt), đăng nhập `admin` thành công và đổi mật khẩu mặc định.
- [ ] `https://www.aiottqb.cv` tự chuyển hướng `301` về `https://aiottqb.cv`.
- [ ] `/floorplan` báo trạng thái WebSocket kết nối trực tuyến (`wss://aiottqb.cv/ws-aiot`), không có lỗi CORS hay `429`.
- [ ] `https://aiottqb.cv/kiosk` tải được màn hình Kiosk công khai.
- [ ] `https://aiottqb.cv/actuator/health` và `/actuator/prometheus` trả về `404`.

### 7.3. Sự cố thường gặp

| Triệu chứng | Nguyên nhân & Cách xử lý |
| :--- | :--- |
| Caddy báo lỗi không cấp được chứng chỉ Let's Encrypt | Kiểm tra `Resolve-DnsName aiottqb.cv -Type A` đã trả đúng IP VPS chưa, bản ghi `@` đang là **DNS Only (Grey)** chưa, và đã mở cả **Cloud Security List** lẫn `iptables` cổng `80`/`443`. Xem log bằng `docker logs --tail 80 aiot_caddy`. |
| ESP32 không kết nối được `aiottqb.cv:8883` | Kiểm tra: (1) Bản ghi `@` trên Cloudflare có bị bật nhầm đám mây cam không; (2) Cloud firewall đã mở TCP `8883` chưa; (3) Firmware đã nạp đúng file `deploy/certs/mqtt/ca.crt` mới nhất và đúng mật khẩu từ `deploy/mqtt-device-user.sh`. |
| `www.aiottqb.cv` báo lỗi SSL hoặc không chuyển hướng | Kiểm tra bản ghi `www` đang bật **Proxied (Orange Cloud)** trên Cloudflare và đã kích hoạt Redirect Rule ở Bước 1.3. |
| GitHub Actions CI/CD báo lỗi `Host key verification failed` | Cập nhật lại Secret `VPS_SSH_KNOWN_HOSTS` bằng kết quả mới nhất của `ssh-keyscan -H <VPS_PUBLIC_IP>`. |
| Thay đổi IP VPS mới trong tương lai | Cập nhật IP mới ở bản ghi `A` `@` trên Cloudflare (DNS-Only), cập nhật `VPS_HOST` & `VPS_SSH_KNOWN_HOSTS` trên GitHub; **không** cần sinh lại chứng chỉ MQTTS vì SAN gắn theo tên miền `DNS:aiottqb.cv`. |
