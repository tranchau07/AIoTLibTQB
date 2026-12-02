# AIoTLibTQB — Acceptance Video Recorder

Công cụ tự động quay **10 clip nghiệm thu độc lập** bao phủ toàn bộ 17 route của Frontend ở độ phân giải `1440×900` bằng Playwright + `ffmpeg`, sử dụng Stateful Mock API trong bộ nhớ (không cần MongoDB / EMQX / Docker Backend).

## Yêu cầu môi trường

- Đã cài Node dependencies & build Frontend:
  ```bash
  cd frontend && npm run build
  ```
- Python 3.10+ đã cài `playwright` (cùng trình duyệt Chromium hoặc `/usr/bin/google-chrome`).
- Khuyến nghị có `ffmpeg` để tự động xuất `.mp4` (`sudo apt-get install -y ffmpeg`). Nếu không có `ffmpeg`, công cụ vẫn xuất `.webm` bình thường.

## Cách chạy

Quay toàn bộ 10 clip (`.mp4`, bật chỉ báo thao tác & nhãn phân cảnh):

```bash
python3 tools/acceptance-recorder/record_acceptance.py --clips all --port 3120
```

Quay lại một hoặc vài clip cụ thể (ví dụ chỉ Clip 03 và Clip 06):

```bash
python3 tools/acceptance-recorder/record_acceptance.py --clips 03,06 --port 3120
```

Tắt nhãn phân cảnh & vòng tròn click (giữ giao diện thuần 100%):

```bash
python3 tools/acceptance-recorder/record_acceptance.py --clips all --no-overlay
```

Tùy chỉnh thư mục xuất & định dạng `.webm`:

```bash
python3 tools/acceptance-recorder/record_acceptance.py \
  --clips all \
  --format webm \
  --output-dir ./my_videos
```

## Cấu trúc đầu ra

- `clip_01_xac_thuc_va_kiosk.mp4` ... `clip_10_cai_dat_va_song_ngu_vn_en.mp4`: 10 file video hoàn chỉnh.
- `keyframes/*.png`: Ảnh chụp keyframe tiêu biểu của từng phân hệ.
- `manifest.json`: Báo cáo tổng hợp trạng thái `PASS/FAIL`, thời lượng, kích thước file và kết quả kiểm toán DOM (`docOverflow`, `minFont >= 12`, `maxWeight <= 600`, `0 pageerror`).
