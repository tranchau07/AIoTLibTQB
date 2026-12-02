---
name: no-code-comments
description: Quy định bắt buộc khi viết mới hoặc chỉnh sửa mã nguồn — không được phép viết comment (//, /* */, Javadoc, JSDoc, #, docstring) vào mã nguồn, ngoại trừ chỉ thị kỹ thuật bắt buộc cho compiler/linter/runtime.
trigger: always_on
---

# Quy Định Không Viết Comment Trong Mã Nguồn

Áp dụng mặc định cho mọi lần tạo mới, chỉnh sửa hoặc refactor mã nguồn trong dự án (`src/`, `frontend/src/`, `tools/` và các file mã nguồn khác):

## 1. Quy tắc bắt buộc
- **Không được phép** viết comment giải thích vào mã nguồn dưới mọi hình thức:
  - Single-line comment: `// ...`, `# ...`, `REM ...`
  - Multi-line / block comment: `/* ... */`
  - Doc comment / Docstring: `/** ... */` (Javadoc, JSDoc, TSDoc), `"""..."""` / `'''...'''` (Python module/class/function docstrings)
  - JSX comment: `{/* ... */}`
- Viết mã nguồn tự giải thích thông qua đặt tên biến, hàm, lớp, hằng số và kiểu dữ liệu rõ nghĩa.

## 2. Ngoại lệ kỹ thuật duy nhất được phép
Chỉ được phép giữ lại hoặc thêm các chỉ thị kỹ thuật bắt buộc cho trình biên dịch, linter hoặc hệ điều hành khi thiếu chúng sẽ gây lỗi build/chạy:
- Shebang ở dòng đầu tiên của script: `#!/usr/bin/env ...`, `#!/bin/bash`, ...
- Chỉ thị compiler/type-checker bắt buộc: `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, `/// <reference ... />`
- Chỉ thị linter bắt buộc khi không thể sửa theo quy tắc: `eslint-disable...`, `noqa`, `type: ignore`, `fmt: off/on`

## 3. Kiểm tra trước khi hoàn tất
- Trước khi kết thúc mỗi thay đổi mã nguồn, đảm bảo `git diff` không phát sinh bất kỳ dòng comment mới nào ngoài danh sách ngoại lệ kỹ thuật ở mục 2.
