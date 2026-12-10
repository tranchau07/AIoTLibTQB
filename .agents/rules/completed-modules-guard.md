---
name: completed-modules-guard
description: Bảo vệ các phân hệ đã đạt điểm mốc COMPLETED / LOCKED trong docs/audit/COMPLETED_CHECKPOINTS.md, hạn chế chỉnh sửa không cần thiết và cảnh báo rủi ro regression cho người dùng.
trigger: always_on
---

# Quy Tắc Bảo Vệ Các Phân Hệ Đã Hoàn Thiện (`COMPLETED / LOCKED`)

Trước khi chỉnh sửa bất kỳ tệp mã nguồn hoặc tệp cấu hình nào trong dự án:

1. Kiểm tra danh sách phân hệ đã đạt mốc `COMPLETED / LOCKED` tại `docs/audit/COMPLETED_CHECKPOINTS.md`.
2. Nếu tệp dự định sửa nằm trong một phân hệ đã `COMPLETED / LOCKED`:
   - **Hạn chế động vào** nếu không thực sự cần thiết cho yêu cầu hiện tại.
   - **Cảnh báo rõ cho người dùng trước khi sửa** rằng phân hệ này đã được kiểm chứng ổn định, nêu rõ các bất biến (invariants) có nguy cơ bị ảnh hưởng và rủi ro phát sinh lỗi hồi quy (regression).
   - Nếu vẫn phải sửa sau khi được xác nhận, bắt buộc chạy lại toàn bộ bộ test kiểm chứng của phân hệ đó và cập nhật lại `docs/audit/COMPLETED_CHECKPOINTS.md`.
