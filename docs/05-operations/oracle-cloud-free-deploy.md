# Hướng Dẫn Deploy Miễn Phí Lên Oracle Cloud (Always Free)

Tài liệu này hướng dẫn từng bước đưa **AIoTLibTQB** lên máy chủ ảo miễn phí vĩnh viễn của Oracle Cloud Infrastructure (OCI), có tên miền miễn phí (DuckDNS), HTTPS tự động (Caddy + Let's Encrypt), ẩn cổng backend/frontend nội bộ và sao lưu MongoDB hằng ngày.

## Kiến trúc sau khi deploy

```text
Internet (TCP 80/443, UDP 443)
  └── aiot_caddy (172.28.0.10, TLS Let's Encrypt)
        ├── /api/*, /ws-aiot*  ──> aiot_backend:8080  (không publish ra ngoài)
        └── /*                 ──> aiot_frontend:3000 (không publish ra ngoài)

Nội bộ host / kiểm soát qua tường lửa OCI:
  ├── aiot_mongodb:27017  (chỉ 127.0.0.1, volume aiot_mongo_data)
  └── aiot_mosquitto:1883 (mặc định MQTT_BIND_HOST=0.0.0.0; giữ đóng :1883 trên OCI Security List hoặc đặt MQTT_BIND_HOST=127.0.0.1 trong .env nếu chỉ chạy nội bộ)
```

---

## Bước 1: Tạo VM miễn phí trên Oracle Cloud

1. Đăng ký/đăng nhập tài khoản **Oracle Cloud Free Tier** (cần thẻ thanh toán để xác minh, không trừ phí khi dùng tài nguyên gắn nhãn *Always Free*).
2. Vào **Compute → Instances → Create instance**:
   - **Image**: Ubuntu `24.04` (hoặc `22.04`) Minimal/Standard.
   - **Shape**: chọn **Ampere** (`VM.Standard.A1.Flex`), gán `2 OCPU` và `12 GB RAM` (hoặc tối đa `4 OCPU / 24 GB RAM` trong hạn mức Always Free). Nếu gặp lỗi *Out of capacity*, đổi **Availability Domain** hoặc thử lại sau vài giờ.
   - **Networking**: chọn VCN mặc định, bật **Assign a public IPv4 address**.
   - **Add SSH keys**: tải xuống file private key (`.key`) để đăng nhập SSH.
3. Sau khi VM ở trạng thái **Running**, ghi lại **Public IPv4 Address**.

## Bước 2: Mở cổng 80 và 443 trên Oracle Cloud Console

1. Tại trang chi tiết VM, bấm vào tên **Subnet** → bấm vào **Default Security List**.
2. Bấm **Add Ingress Rules** và thêm 3 rule sau (Source CIDR: `0.0.0.0/0`):
   - **TCP** port `80` (HTTP — phục vụ xác thực Let's Encrypt và chuyển hướng sang HTTPS).
   - **TCP** port `443` (HTTPS + WebSocket `wss://`).
   - **UDP** port `443` (HTTP/3 QUIC cho Caddy, tùy chọn).
3. **Không** mở cổng `8080`, `3000`, `27017` hay `1883` ra `0.0.0.0/0`.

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
> Ubuntu image của Oracle có sẵn rule `REJECT` trong `iptables`, nên script `setup-oracle-ubuntu.sh` sẽ chèn rule mở TCP 80/443 và UDP 443 phía trước rule `REJECT` rồi lưu lại bằng `netfilter-persistent`.
> Sau khi chạy xong, **đăng xuất SSH (`exit`) và đăng nhập lại** để user `ubuntu` nhận quyền nhóm `docker`.

## Bước 5: Sinh file `.env` production an toàn

```bash
cd ~/aiotlibtqb
./deploy/generate-env.sh aiotlibtqb.duckdns.org simulator
```

- Thay `aiotlibtqb.duckdns.org` bằng tên miền thật của bạn.
- Tham số thứ hai:
  - `simulator`: bật container giả lập cảm biến để có dữ liệu chạy thử (nhớ đảm bảo giao diện thể hiện rõ dữ liệu mô phỏng).
  - `none`: tắt simulator khi chỉ dùng cảm biến thật hoặc muốn tiết kiệm tài nguyên.
- Script tự sinh ngẫu nhiên toàn bộ mật khẩu và `JWT_SECRET` (128 ký tự hex), lưu `.env` với quyền `600`.
- `docker-compose.yml` mặc định `MQTT_BIND_HOST=0.0.0.0`, nên nếu không kết nối node ESP32 qua Internet công cộng, hãy giữ đóng cổng `1883` trong OCI Security List (Bước 2) và có thể thêm `MQTT_BIND_HOST=127.0.0.1` vào `.env`.
- Xem mật khẩu tài khoản quản trị `admin` khởi tạo lần đầu:
  ```bash
  grep INITIAL_ADMIN_PASSWORD .env
  ```

## Bước 6: Build và khởi chạy hệ thống

Trên VM ARM64 (`VM.Standard.A1.Flex`), build trực tiếp tại máy chủ để dùng image native `arm64` (nhanh và ổn định, đồng thời nhúng đúng `DOMAIN` vào bundle frontend):

```bash
cd ~/aiotlibtqb
./deploy/up.sh
```

> [!NOTE]
> `docker-compose.prod.yml` cũng tương thích với ảnh dựng sẵn từ GHCR (`docker compose -f docker-compose.yml -f docker-compose.prod.yml pull && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --no-build`) khi triển khai trên máy chủ `amd64`.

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

## Bước 7: Cài lịch sao lưu MongoDB hằng ngày

Chạy thử sao lưu một lần ngay sau khi hệ thống chạy ổn định:
```bash
cd ~/aiotlibtqb
./deploy/backup-mongo.sh
ls -lh backups/
```

Thêm cron chạy lúc 02:00 mỗi ngày (tự giữ lại `BACKUP_RETENTION_DAYS=7` ngày gần nhất):
```bash
(crontab -l 2>/dev/null; echo "0 2 * * * /home/ubuntu/aiotlibtqb/deploy/backup-mongo.sh >> /home/ubuntu/aiotlibtqb/backups/cron.log 2>&1") | crontab -
crontab -l
```

### Khôi phục dữ liệu từ bản sao lưu
```bash
cd ~/aiotlibtqb
./deploy/restore-mongo.sh backups/mongo-aiot_identity_db-<YYYYMMDD-HHMMSS>.archive.gz
```

## Cập nhật phiên bản mới

```bash
cd ~/aiotlibtqb
git pull origin main
./deploy/up.sh
```

## Sự cố thường gặp

| Triệu chứng | Nguyên nhân & cách xử lý |
| :--- | :--- |
| Caddy không xin được chứng chỉ TLS | Kiểm tra DNS đã trỏ đúng IP công khai chưa (`getent hosts <DOMAIN>`), và đã mở TCP 80/443 ở cả **Oracle Security List** lẫn `iptables` trên VM. |
| Frontend báo lỗi CORS hoặc gọi nhầm `localhost:8080` | `NEXT_PUBLIC_*` là build-arg. Chạy lại `./deploy/up.sh` (có `--build`) sau khi sửa `DOMAIN` trong `.env`. |
| Quá giới hạn đăng nhập 429 cho mọi người dùng | Kiểm tra `aiot_caddy` đang dùng đúng IP `172.28.0.10` (`docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' aiot_caddy`) khớp với `SECURITY_RATELIMIT_TRUSTEDPROXIES=172.28.0.10`. |
| Muốn bật/tắt simulator sau khi đã chạy | Sửa `COMPOSE_PROFILES=simulator` (hoặc để trống `COMPOSE_PROFILES=`) trong `.env`, sau đó chạy lại `./deploy/up.sh`. |
