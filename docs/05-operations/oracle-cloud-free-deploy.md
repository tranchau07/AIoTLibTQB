# Hướng Dẫn Deploy Miễn Phí Lên Oracle Cloud (Always Free)

Tài liệu này hướng dẫn từng bước đưa **AIoTLibTQB** lên máy chủ ảo miễn phí vĩnh viễn của Oracle Cloud Infrastructure (OCI), có tên miền miễn phí (DuckDNS), HTTPS tự động (Caddy + Let's Encrypt), ẩn cổng backend/frontend nội bộ và sao lưu MongoDB hằng ngày.

## Kiến trúc sau khi deploy

```text
Internet (TCP 80/443, UDP 443, TCP 8883 MQTTS)
  ├── aiot_caddy (172.28.0.10, TLS Let's Encrypt)
  │     ├── /actuator, /actuator/*   ──> 404 (chặn công khai)
  │     ├── /api/*, /ws-aiot, /ws-aiot/* ──> aiot_backend:8080 (không publish ra ngoài)
  │     └── /*                       ──> aiot_frontend:3000 (không publish ra ngoài)
  └── aiot_mosquitto:8883            (MQTTS TLS 1.2/1.3, cổng 1883 khóa nội bộ container)

Nội bộ Docker (không publish ra host):
  └── aiot_mongodb:27017       (mạng aiot_db_net internal: true, volume aiot_mongo_data)
```

---

## Bước 1: Tạo VM miễn phí trên Oracle Cloud

1. Đăng ký/đăng nhập tài khoản **Oracle Cloud Free Tier** (cần thẻ thanh toán để xác minh, không trừ phí khi dùng tài nguyên gắn nhãn *Always Free*).
2. Vào **Compute → Instances → Create instance**:
   - **Image**: Ubuntu `24.04` (hoặc `22.04`) Minimal/Standard.
   - **Shape**: chọn **Ampere** (`VM.Standard.A1.Flex`), gán tối thiểu `2 OCPU` và `6–12 GB RAM` (tổng giới hạn bộ nhớ 5 service Production là `2944M`; **không** chạy Production trên AMD Micro `1 GB RAM` do rủi ro OOM/swap thrashing). Nếu gặp lỗi *Out of capacity*, đổi **Availability Domain** hoặc thử lại sau vài giờ.
   - **Networking**: chọn VCN mặc định, bật **Assign a public IPv4 address**.
   - **Add SSH keys**: tải xuống file private key (`.key`) để đăng nhập SSH.
3. Sau khi VM ở trạng thái **Running**, ghi lại **Public IPv4 Address**.

## Bước 2: Mở cổng 80, 443 và 8883 trên Oracle Cloud Console

1. Tại trang chi tiết VM, bấm vào tên **Subnet** → bấm vào **Default Security List**.
2. Bấm **Add Ingress Rules** và thêm các rule sau:
   - **TCP** port `80` (`0.0.0.0/0` — xác thực Let's Encrypt và chuyển hướng HTTPS).
   - **TCP** port `443` (`0.0.0.0/0` — HTTPS + WebSocket `wss://`).
   - **UDP** port `443` (`0.0.0.0/0` — HTTP/3 QUIC cho Caddy, tùy chọn).
   - **TCP** port `8883` (khuyến nghị giới hạn Source CIDR về IP mạng thư viện — MQTTS TLS 1.2/1.3 cho thiết bị ESP32).
3. **Tuyệt đối không** mở cổng `8080`, `3000`, `27017` hay plaintext `1883` ra ngoài.

## Bước 3: Trỏ tên miền miễn phí (DuckDNS)

1. Vào [duckdns.org](https://www.duckdns.org/), đăng nhập và tạo một subdomain (ví dụ `aiotlibtqb.duckdns.org`).
2. Dán **Public IPv4 Address** của VM Oracle vào ô IP rồi bấm **update ip**.
3. Kiểm tra phân giải DNS trên máy cá nhân hoặc trên VM:
   ```bash
   getent hosts aiotlibtqb.duckdns.org
   ```

## Bước 4: Cài đặt Docker và mở tường lửa OS trên VM

Đăng nhập SSH vào VM:
```bash
chmod 600 <file-private-key>.key
ssh -i <file-private-key>.key ubuntu@<PUBLIC_IP>
```

Clone mã nguồn và chạy script khởi tạo (chỉ chạy 1 lần):
```bash
git clone https://github.com/tranchau07/AIoTLibTQB.git ~/aiotlibtqb
cd ~/aiotlibtqb
chmod +x deploy/*.sh
./deploy/setup-oracle-ubuntu.sh
```

> [!IMPORTANT]
> Ubuntu image của Oracle có sẵn rule `REJECT` trong `iptables`, nên script `setup-oracle-ubuntu.sh` cài Docker Engine + Docker Compose plugin (`v2.24.0+`, bắt buộc cho `!reset`), chèn rule mở TCP 80/443/8883 và UDP 443 phía trước rule `REJECT` rồi lưu lại bằng `netfilter-persistent`.
> Sau khi chạy xong, **đăng xuất SSH (`exit`) và đăng nhập lại** để user `ubuntu` nhận quyền nhóm `docker`.

## Bước 5: Sinh file `.env` production an toàn

```bash
cd ~/aiotlibtqb
./deploy/generate-env.sh aiotlibtqb.duckdns.org none ops@example.edu.vn
```

- Tham số 1: tên miền thật của bạn (`aiotlibtqb.duckdns.org`).
- Tham số 2:
  - `none` *(khuyến nghị cho production)*: tắt simulator và đặt `SEED_DEMO_MQTT_DEVICES=false`.
  - `simulator`: bật container giả lập cảm biến và tự đặt `SEED_DEMO_MQTT_DEVICES=true` để có dữ liệu chạy thử (nhớ đảm bảo giao diện thể hiện rõ dữ liệu mô phỏng).
- Tham số 3 *(tùy chọn)*: `[acme-email]` dùng đăng ký thông báo gia hạn chứng chỉ Let's Encrypt (mặc định `admin@<DOMAIN>`).
- Script tự sinh ngẫu nhiên toàn bộ mật khẩu, `JWT_SECRET` (128 ký tự hex) và `BACKUP_ENCRYPTION_KEY`, lưu `.env` với quyền `600`.
- Sinh chứng chỉ TLS nội bộ (CA 10 năm + Server Cert) cho MQTTS cổng `8883` (chỉ chạy 1 lần trước lần khởi chạy đầu tiên):
  ```bash
  ./deploy/generate-mqtt-certs.sh aiotlibtqb.duckdns.org
  ```
  *(Nhúng tệp `deploy/certs/mqtt/ca.crt` vào firmware ESP32-S3 để xác thực MQTTS.)*
- Xem mật khẩu tài khoản quản trị `admin` khởi tạo lần đầu:
  ```bash
  grep INITIAL_ADMIN_PASSWORD .env
  ```

## Bước 6: Kéo ảnh đa kiến trúc và khởi chạy hệ thống

CI/CD đã build ảnh đa kiến trúc (`linux/amd64,linux/arm64`) trên GHCR và để rỗng `NEXT_PUBLIC_*` (dùng same-origin qua Caddy). Khởi chạy bằng lệnh:

```bash
cd ~/aiotlibtqb
./deploy/up.sh
```

> [!NOTE]
> Script `deploy/up.sh` tự động kiểm tra đủ chứng chỉ MQTTS (`deploy/certs/mqtt/{ca.crt,server.crt,server.key}`), chờ MongoDB `healthy`, khởi tạo user `aiot_app` (`ensure-mongo-app-user.sh`) và tạo `@TimeSeries` `telemetry_records` (TTL 90 ngày) cùng toàn bộ **31 index** (`ensure-mongo-schema.sh`). Nếu nâng cấp từ DB cũ chưa dùng TimeSeries, chạy trước `./deploy/migrate-telemetry-timeseries.sh`. Nếu cần build trực tiếp trên máy chủ thay vì pull GHCR, truyền thêm cờ `./deploy/up.sh --local-build`.

Kiểm tra trạng thái các container và chứng chỉ HTTPS:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
docker logs --tail 50 aiot_caddy
```

Mở trình duyệt truy cập `https://aiotlibtqb.duckdns.org`:
- Trang web tải qua HTTPS hợp lệ (Let's Encrypt).
- Đăng nhập bằng `admin` và mật khẩu từ `INITIAL_ADMIN_PASSWORD` trong `.env`.
- Kiểm tra `/floorplan` cập nhật realtime (WebSocket đi qua `wss://<DOMAIN>/ws-aiot`).
- Kiểm tra cổng `8080` và `3000` không thể truy cập trực tiếp từ bên ngoài.

## Bước 7: Cài lịch sao lưu MongoDB mã hóa hằng ngày & DR offsite

Chạy thử sao lưu một lần ngay sau khi hệ thống chạy ổn định:
```bash
cd ~/aiotlibtqb
./deploy/backup-mongo.sh
ls -lh backups/
```

> [!TIP]
> `backup-mongo.sh` tự mã hóa bản dump bằng `BACKUP_ENCRYPTION_KEY` (`.archive.gz.enc` hoặc `.archive.gz.age`), tạo thêm gói DR cấu hình/chứng chỉ Mosquitto và có thể đẩy tự động ra Object Storage/S3/Google Drive nếu cấu hình `BACKUP_RCLONE_REMOTE` trong `.env`.

Cài lịch cron non-root hằng ngày (`02:00`, giữ `BACKUP_RETENTION_DAYS=7` ngày) kèm quay vòng log `logrotate`:
```bash
./deploy/install-backup-cron.sh
cat /etc/cron.d/aiot-mongo-backup
```

### Khôi phục dữ liệu từ bản sao lưu & DR bundle đã mã hóa
```bash
cd ~/aiotlibtqb
./deploy/restore-dr-bundle.sh backups/dr-bundle-<YYYYMMDD-HHMMSS>.tar.gz.enc
./deploy/restore-mongo.sh backups/mongo-aiot_identity_db-<YYYYMMDD-HHMMSS>.archive.gz.enc
```
*(Nếu dùng `age`, truyền file `.archive.gz.age`; đặt `BACKUP_ENCRYPTION_KEY` khớp với lúc sao lưu trong `.env`.)*

## Cập nhật phiên bản mới, Chuyển tên miền & Nghiệm thu Production

```bash
cd ~/aiotlibtqb
git pull origin main
./deploy/up.sh
./deploy/verify-prod.sh <DOMAIN>
```

- **Chuyển sang tên miền riêng (VD `aiottqb.cv`)**: dùng [`deploy/switch-domain.sh`](../../deploy/switch-domain.sh) và xem hướng dẫn chi tiết tại [custom-domain-aiottqb-cv.md](./custom-domain-aiottqb-cv.md).
- **Chạy qua Cloudflare Named Tunnel không mở cổng `80`/`443`**: dùng [`docker-compose.tunnel.yml`](../../docker-compose.tunnel.yml) + [`deploy/Caddyfile.tunnel`](../../deploy/Caddyfile.tunnel) (xem [deployment.md](./deployment.md)).
- **Làm rỗng DB Production về trạng thái lõi sạch (có tự sao lưu)**: dùng `./deploy/reset-prod-db.sh --yes-reset-prod-db` (chi tiết tại [runbook-and-troubleshooting.md](./runbook-and-troubleshooting.md)).

## Sự cố thường gặp

| Triệu chứng | Nguyên nhân & cách xử lý |
| :--- | :--- |
| Caddy không xin được chứng chỉ TLS | Kiểm tra DNS đã trỏ đúng IP công khai chưa (`getent hosts <DOMAIN>`), và đã mở TCP 80/443 ở cả **Oracle Security List** lẫn `iptables` trên VM. |
| Frontend báo lỗi CORS hoặc gọi nhầm `localhost:8080` | Kiểm tra GitHub Variables `NEXT_PUBLIC_API_BASE_URL` và `NEXT_PUBLIC_WS_URL` đang để rỗng (same-origin qua Caddy), sau đó kéo ảnh mới hoặc chạy `./deploy/up.sh --local-build`. |
| Quá giới hạn đăng nhập 429 cho mọi người dùng | Kiểm tra `aiot_caddy` đang dùng đúng IP `172.28.0.10` (`docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' aiot_caddy`) khớp với `SECURITY_RATE_LIMIT_TRUSTED_PROXIES=172.28.0.10/32`. |
| Muốn bật/tắt simulator sau khi đã chạy | Sửa đồng bộ `COMPOSE_PROFILES=simulator` + `SEED_DEMO_MQTT_DEVICES=true` (hoặc để trống `COMPOSE_PROFILES=` + `SEED_DEMO_MQTT_DEVICES=false`) trong `.env`, sau đó chạy lại `./deploy/up.sh`. |
