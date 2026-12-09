from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any, Callable

OVERLAY_INIT_SCRIPT = """
(() => {
  if (window.__tqbRecInstalled) return;
  window.__tqbRecInstalled = true;

  const ensureNodes = () => {
    if (!document.body) return null;
    let host = document.getElementById('tqb-rec-overlay-root');
    if (!host) {
      host = document.createElement('div');
      host.id = 'tqb-rec-overlay-root';
      host.setAttribute('data-tqb-rec-overlay', '1');
      host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';

      const style = document.createElement('style');
      style.setAttribute('data-tqb-rec-overlay', '1');
      style.textContent = `
        @keyframes tqbRecRipple {
          0% { transform: translate(-50%, -50%) scale(0.45); opacity: 0.92; }
          100% { transform: translate(-50%, -50%) scale(1.9); opacity: 0; }
        }
        .tqb-rec-cursor {
          position: fixed;
          width: 14px;
          height: 14px;
          border-radius: 9999px;
          border: 2px solid #2F5D7C;
          background: rgba(47, 93, 124, 0.20);
          transform: translate(-50%, -50%);
          transition: left 80ms linear, top 80ms linear;
          display: none;
        }
        .tqb-rec-ring {
          position: fixed;
          width: 24px;
          height: 24px;
          border-radius: 9999px;
          border: 2px solid #2F5D7C;
          animation: tqbRecRipple 520ms ease-out forwards;
        }
        .tqb-rec-banner {
          position: fixed;
          left: 50%;
          bottom: 16px;
          transform: translateX(-50%);
          background: rgba(31, 41, 51, 0.88);
          color: #FFFFFF;
          padding: 7px 14px;
          border-radius: 9999px;
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 13px;
          font-weight: 500;
          line-height: 1.3;
          letter-spacing: 0.01em;
          box-shadow: 0 4px 14px rgba(0,0,0,0.18);
          max-width: 78vw;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          display: none;
        }
      `;
      host.appendChild(style);

      const cursor = document.createElement('div');
      cursor.id = 'tqb-rec-cursor';
      cursor.className = 'tqb-rec-cursor';
      cursor.setAttribute('data-tqb-rec-overlay', '1');
      host.appendChild(cursor);

      const banner = document.createElement('div');
      banner.id = 'tqb-rec-banner';
      banner.className = 'tqb-rec-banner';
      banner.setAttribute('data-tqb-rec-overlay', '1');
      host.appendChild(banner);

      document.body.appendChild(host);
    }
    return host;
  };

  window.addEventListener('pointermove', (e) => {
    ensureNodes();
    const cursor = document.getElementById('tqb-rec-cursor');
    if (cursor) {
      cursor.style.display = 'block';
      cursor.style.left = e.clientX + 'px';
      cursor.style.top = e.clientY + 'px';
    }
  }, { passive: true });

  window.addEventListener('pointerdown', (e) => {
    const host = ensureNodes();
    if (!host) return;
    const ring = document.createElement('div');
    ring.className = 'tqb-rec-ring';
    ring.setAttribute('data-tqb-rec-overlay', '1');
    ring.style.left = e.clientX + 'px';
    ring.style.top = e.clientY + 'px';
    host.appendChild(ring);
    window.setTimeout(() => ring.remove(), 550);
  }, { passive: true });

  window.__tqbRecSetScene = (text) => {
    ensureNodes();
    const banner = document.getElementById('tqb-rec-banner');
    if (!banner) return;
    if (!text) {
      banner.style.display = 'none';
      banner.textContent = '';
    } else {
      banner.textContent = text;
      banner.style.display = 'block';
    }
  };
})();
"""

class ClipContext:

    def __init__(
        self,
        page: Any,
        base_url: str,
        mock_api: Any,
        keyframe_dir: str,
        overlay: bool = True,
        pace_scale: float = 1.0,
    ) -> None:
        self.page = page
        self.base_url = base_url
        self.mock = mock_api
        self.keyframe_dir = keyframe_dir
        self.overlay = overlay
        self.pace_scale = max(0.2, pace_scale)
        self.audits: list[dict[str, Any]] = []
        self.keyframes: list[str] = []

    def pause(self, ms: int = 800) -> None:
        self.page.wait_for_timeout(int(ms * self.pace_scale))

    def scene(self, caption: str, wait_ms: int = 400) -> None:
        if not self.overlay:
            if wait_ms > 0:
                self.pause(wait_ms)
            return
        try:
            self.page.evaluate(
                "(msg) => { if (window.__tqbRecSetScene) window.__tqbRecSetScene(msg); }",
                caption,
            )
        except Exception:
            pass
        if wait_ms > 0:
            self.pause(wait_ms)

    def clear_scene(self) -> None:
        if not self.overlay:
            return
        try:
            self.page.evaluate(
                "() => { if (window.__tqbRecSetScene) window.__tqbRecSetScene(''); }"
            )
        except Exception:
            pass

    def goto(self, path: str, wait_ms: int = 700) -> None:
        self.page.goto(f"{self.base_url}{path}", wait_until="networkidle")
        try:
            self.page.evaluate("() => document.fonts.ready")
        except Exception:
            pass
        self.pause(wait_ms)

    def click_cue(self, locator: Any, wait_ms: int = 700) -> None:
        locator.scroll_into_view_if_needed()
        box = locator.bounding_box()
        if box:
            cx = box["x"] + box["width"] / 2.0
            cy = box["y"] + box["height"] / 2.0
            self.page.mouse.move(cx, cy, steps=8)
            self.pause(150)
        locator.click()
        self.pause(wait_ms)

    def fill_cue(self, locator: Any, value: str, wait_ms: int = 500) -> None:
        locator.scroll_into_view_if_needed()
        box = locator.bounding_box()
        if box:
            self.page.mouse.move(box["x"] + min(24.0, box["width"] / 2.0), box["y"] + box["height"] / 2.0, steps=6)
        locator.fill(value)
        self.pause(wait_ms)

    def select_cue(self, locator: Any, value: str, wait_ms: int = 600) -> None:
        locator.scroll_into_view_if_needed()
        locator.select_option(value)
        self.pause(wait_ms)

    def keyframe(self, filename: str) -> str:
        os.makedirs(self.keyframe_dir, exist_ok=True)
        path = os.path.join(self.keyframe_dir, filename)
        self.clear_scene()
        self.pause(120)
        self.page.screenshot(path=path, full_page=False)
        self.keyframes.append(path)
        return path

    def audit(self, label: str, expect_shell: bool = True, check_modal: bool = False) -> dict[str, Any]:
        metrics = self.page.evaluate(
            """(checkModal) => {
              const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
              const connCount = document.querySelectorAll('[data-testid="topbar-connection-status"]').length;
              let minFont = 999;
              let maxWeight = 0;
              for (const el of document.querySelectorAll('*')) {
                if (el.closest('[data-tqb-rec-overlay="1"]')) continue;
                if (el.offsetParent === null && !(el instanceof SVGElement)) continue;
                if (el instanceof SVGElement) {
                  if (el.tagName.toLowerCase() === 'text') {
                    const attrFs = parseFloat(el.getAttribute('font-size') || '12');
                    if (attrFs > 0 && attrFs < minFont) minFont = attrFs;
                    const attrFw = parseFloat(el.getAttribute('font-weight') || '400');
                    if (attrFw > maxWeight) maxWeight = attrFw;
                  }
                  continue;
                }
                const cs = getComputedStyle(el);
                const fs = parseFloat(cs.fontSize);
                const fw = parseFloat(cs.fontWeight);
                if (fs > 0 && fs < minFont && el.textContent && el.textContent.trim().length > 0) {
                  minFont = fs;
                }
                if (!Number.isNaN(fw) && fw > maxWeight) maxWeight = fw;
              }
              let modalPrimaryCount = 0;
              if (checkModal) {
                const dlg = document.querySelector('[role="dialog"]');
                if (dlg) {
                  for (const el of dlg.querySelectorAll('button, a')) {
                    if (el.offsetParent === null) continue;
                    if (el.classList.contains('bg-primary')) modalPrimaryCount++;
                  }
                }
              }
              return { docOverflow, connCount, minFont, maxWeight, modalPrimaryCount };
            }""",
            check_modal,
        )
        record = {"label": label, **metrics}
        self.audits.append(record)
        assert not metrics["docOverflow"], f"{label} overflow: {metrics}"
        if expect_shell:
            assert metrics["connCount"] == 1, f"{label} connCount != 1: {metrics}"
        assert metrics["minFont"] >= 12.0, f"{label} minFont < 12: {metrics}"
        assert metrics["maxWeight"] <= 600, f"{label} maxWeight > 600: {metrics}"
        if check_modal:
            assert metrics["modalPrimaryCount"] <= 1, f"{label} modalPrimaryCount > 1: {metrics}"
        return record

@dataclass(frozen=True)
class ClipSpec:
    clip_id: str
    title: str
    routes: list[str]
    authenticated: bool
    role: str
    runner: Callable[[ClipContext], None]

def clip_01_auth_kiosk(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/login", wait_ms=900)
    ctx.scene("Clip 01 · Màn hình đăng nhập & chuyển đổi ngôn ngữ VN / EN")
    ctx.click_cue(p.get_by_test_id("login-locale-en"), wait_ms=900)
    p.get_by_role("heading", name="Sign in").wait_for(state="visible", timeout=10000)
    ctx.click_cue(p.get_by_test_id("login-locale-vi"), wait_ms=700)
    p.get_by_role("heading", name="Đăng nhập").wait_for(state="visible", timeout=10000)
    ctx.audit("/login", expect_shell=False)

    ctx.scene("Kiểm thử báo lỗi thân thiện khi sai mật khẩu")
    ctx.fill_cue(p.locator("#login-username"), "admin", wait_ms=400)
    ctx.fill_cue(p.locator("#login-password"), "WrongPassword1", wait_ms=400)
    ctx.click_cue(p.locator("button[type='submit']"), wait_ms=900)
    p.locator("[role='alert']:not(#__next-route-announcer__)").wait_for(state="visible", timeout=8000)
    ctx.pause(700)

    ctx.scene("Đăng nhập thành công với tài khoản quản trị")
    ctx.fill_cue(p.locator("#login-password"), "Admin@Demo123", wait_ms=400)
    ctx.click_cue(p.locator("button[type='submit']"), wait_ms=900)
    p.wait_for_url("**/dashboard", timeout=10000)
    ctx.pause(900)

    ctx.scene("Màn hình Kiosk công khai (không cần quyền quản trị)")
    ctx.goto("/kiosk", wait_ms=1000)
    p.get_by_test_id("kiosk-best-room-card").wait_for(state="visible", timeout=12000)
    p.get_by_test_id("kiosk-overview-card").wait_for(state="visible", timeout=12000)
    ctx.click_cue(p.get_by_test_id("kiosk-floor-btn-4"), wait_ms=900)
    ctx.click_cue(p.get_by_test_id("kiosk-floor-btn-3"), wait_ms=900)
    ctx.click_cue(p.get_by_test_id("kiosk-layer-btn-temperature"), wait_ms=900)
    ctx.click_cue(p.get_by_test_id("kiosk-layer-btn-co2"), wait_ms=900)
    ctx.click_cue(p.get_by_test_id("kiosk-layer-btn-comfortScore"), wait_ms=900)
    ctx.audit("/kiosk", expect_shell=False)
    ctx.keyframe("clip_01_kiosk.png")

    ctx.scene("Trang điều hướng lỗi 404 khi sai đường dẫn")
    ctx.goto("/nonexistent-acceptance-404", wait_ms=900)
    p.get_by_text("Không tìm thấy trang").wait_for(state="visible", timeout=8000)
    ctx.audit("/_not-found", expect_shell=False)
    ctx.keyframe("clip_01_notfound.png")

def clip_02_dashboard(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/dashboard", wait_ms=1000)
    ctx.scene("Clip 02 · Tổng quan KPI & bảng ưu tiên phòng có chất lượng kém")
    p.get_by_text("71,8").wait_for(state="visible", timeout=12000)
    first_row = p.locator("tbody tr").first.inner_text()
    assert "TQB_301" in first_row and "52" in first_row, f"Expected TQB_301 Poor first, got: {first_row}"
    ctx.audit("/dashboard", expect_shell=True)
    ctx.keyframe("clip_02_dashboard.png")

    ctx.scene("Lọc danh sách phòng theo Tầng 3 và mở lại Tất cả")
    ctx.click_cue(p.get_by_role("button", name="Tầng 3"), wait_ms=900)
    ctx.click_cue(p.get_by_role("button", name="Tầng 4"), wait_ms=800)
    ctx.click_cue(p.locator("button", has_text="Tất cả").first, wait_ms=800)

    ctx.scene("Mở chuông cảnh báo trên thanh tiêu đề & tiếp nhận nhanh")
    ctx.click_cue(p.get_by_test_id("alert-bell-button"), wait_ms=800)
    p.get_by_test_id("alert-bell-popover").wait_for(state="visible", timeout=8000)
    ctx.keyframe("clip_02_bell_popover.png")
    ctx.click_cue(p.get_by_test_id("bell-ack-alert-301"), wait_ms=900)
    p.get_by_test_id("bell-feedback-banner").wait_for(state="visible", timeout=8000)
    ctx.click_cue(p.get_by_test_id("alert-bell-button"), wait_ms=600)

def clip_03_floorplan(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/floorplan?floor=3", wait_ms=1100)
    p.locator("canvas").first.wait_for(state="visible", timeout=15000)
    ctx.scene("Clip 03 · Bản đồ tầng 2D, lớp nhiệt đa chỉ số & nền kiến trúc CAD")
    ctx.audit("/floorplan?floor=3", expect_shell=True)

    for layer_id, label in [
        ("layer-btn-temperature", "Chuyển lớp nhiệt: Nhiệt độ (°C)"),
        ("layer-btn-noiseAvg", "Chuyển lớp nhiệt: Độ ồn (dBA)"),
        ("layer-btn-co2", "Chuyển lớp nhiệt: Nồng độ CO2 (ppm)"),
        ("layer-btn-pm2_5", "Chuyển lớp nhiệt: Bụi mịn PM2.5"),
        ("layer-btn-comfortScore", "Quay lại lớp Điểm tiện nghi (LCS)"),
    ]:
        ctx.scene(label, wait_ms=250)
        ctx.click_cue(p.get_by_test_id(layer_id), wait_ms=900)

    ctx.scene("Bật/tắt lọc vùng vượt ngưỡng, độ tin cậy dữ liệu & nền CAD")
    ctx.click_cue(p.get_by_test_id("only-exceeding-toggle"), wait_ms=800)
    ctx.click_cue(p.get_by_test_id("only-exceeding-toggle"), wait_ms=700)
    ctx.click_cue(p.get_by_test_id("reliability-toggle-btn"), wait_ms=900)
    ctx.keyframe("clip_03_floorplan_reliability.png")
    ctx.click_cue(p.get_by_test_id("reliability-toggle-btn"), wait_ms=700)
    ctx.click_cue(p.locator('button[title="Bật/tắt nền kiến trúc"]'), wait_ms=800)
    ctx.click_cue(p.locator('button[title="Bật/tắt nền kiến trúc"]'), wait_ms=700)

    ctx.scene("Mở bảng chi tiết phòng P.301 & trình biên tập lớp nội thất 1:100")
    ctx.goto("/floorplan?floor=3&roomId=room-301", wait_ms=1100)
    p.get_by_test_id("room-detail-drawer").wait_for(state="visible", timeout=12000)
    p.get_by_test_id("room-detail-drawer").get_by_text("845 ppm").wait_for(state="visible", timeout=8000)
    p.get_by_test_id("drawer-reliability-card").wait_for(state="visible", timeout=10000)

    ctx.click_cue(p.get_by_test_id("drawer-furniture-edit-btn"), wait_ms=900)
    p.get_by_test_id("furniture-layer-editor").wait_for(state="visible", timeout=10000)
    ctx.click_cue(p.get_by_test_id("furniture-catalog-add-CHAIR"), wait_ms=800)
    ctx.keyframe("clip_03_furniture_edit.png")
    ctx.click_cue(p.get_by_test_id("furniture-save-btn"), wait_ms=1000)
    ctx.click_cue(p.get_by_test_id("furniture-exit-edit-btn"), wait_ms=700)
    ctx.scene("Nhấn Escape thoát chọn phòng & đặt lại khung nhìn 1.00x")
    p.keyboard.press("Escape")
    ctx.pause(800)

def clip_04_alerts(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/alerts", wait_ms=1000)
    ctx.scene("Clip 04 · Trung tâm Cảnh báo: lọc, đơn vị đo, gợi ý xử lý & quy trình sự cố")
    p.get_by_test_id("alerts-claim-alert-301").wait_for(state="visible", timeout=12000)
    p.get_by_test_id("alert-action-hint-alert-301").wait_for(state="visible", timeout=8000)
    ctx.audit("/alerts", expect_shell=True)
    ctx.keyframe("clip_04_alerts_list.png")

    ctx.scene("Lọc cảnh báo theo loại sự cố & trạng thái")
    ctx.select_cue(p.locator("#filter-type"), "NOISE_EXCEEDED", wait_ms=800)
    ctx.select_cue(p.locator("#filter-type"), "", wait_ms=600)
    ctx.select_cue(p.locator("#filter-status"), "FIRING", wait_ms=800)
    ctx.select_cue(p.locator("#filter-status"), "", wait_ms=600)

    ctx.scene("Tiếp nhận sự cố P.301 và cập nhật ghi chú xử lý")
    ctx.click_cue(p.get_by_test_id("alerts-claim-alert-301"), wait_ms=900)
    p.get_by_test_id("alerts-resolve-toggle-alert-301").wait_for(state="visible", timeout=10000)
    ctx.click_cue(p.get_by_test_id("alerts-resolve-toggle-alert-301"), wait_ms=900)

    note_box = p.locator("#drawer-note-alert-301")
    note_box.wait_for(state="visible", timeout=8000)
    ctx.fill_cue(note_box, "Đã nhắc nhở nhóm sinh viên giữ trật tự tại khu tra cứu P.301", wait_ms=600)
    ctx.keyframe("clip_04_alert_drawer.png")
    ctx.click_cue(p.get_by_role("button", name="Cập nhật xử lý"), wait_ms=900)

    ctx.scene("Đóng sự cố nhanh bằng nhãn kết luận xử lý")
    ctx.click_cue(p.locator('[data-testid^="alerts-tag-alert-301-"]').first, wait_ms=1000)

    ctx.scene("Điều hướng từ cảnh báo T3 (Nhiệt độ) sang bản đồ mặt bằng")
    ctx.click_cue(p.locator("tbody button", has_text="Phòng Đọc Lớn").first, wait_ms=800)
    ctx.click_cue(p.get_by_role("link", name="Xem trên bản đồ"), wait_ms=1000)
    p.wait_for_url("**/floorplan**", timeout=10000)
    ctx.pause(900)

def clip_05_room_telemetry(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/rooms/room-301", wait_ms=1100)
    ctx.scene("Clip 05 · Chi tiết phòng đọc TQB_301, chỉ số CO2 & biểu đồ 24h")
    p.get_by_role("heading", name="Chỉ số tiện nghi").wait_for(state="visible", timeout=12000)
    co2_chart_btn = p.get_by_role("button", name="CO2", exact=True)
    if co2_chart_btn.count() > 0:
        ctx.click_cue(co2_chart_btn.first, wait_ms=700)
    sec_btn = p.get_by_role("button", name="Thông số chi tiết", exact=False)
    if sec_btn.count() > 0:
        ctx.click_cue(sec_btn.first, wait_ms=600)
        p.get_by_text("845 ppm").wait_for(state="visible", timeout=8000)
    ctx.audit("/rooms/room-301", expect_shell=True)
    ctx.keyframe("clip_05_room_detail.png")
    p.mouse.wheel(0, 460)
    ctx.pause(1100)

    ctx.scene("Trang Khám phá Dữ liệu Cảm biến (bao gồm CO2) & Xuất CSV")
    ctx.goto("/telemetry-explorer", wait_ms=900)
    ctx.select_cue(p.locator("#telemetry-mode"), "room", wait_ms=500)
    ctx.select_cue(p.locator("#telemetry-target"), "room-301", wait_ms=600)
    ctx.click_cue(p.get_by_role("button", name="24 giờ"), wait_ms=600)
    ctx.click_cue(p.get_by_role("button", name="Tra cứu"), wait_ms=1000)
    p.locator("tbody tr").first.wait_for(state="visible", timeout=12000)
    p.locator("thead").get_by_text("CO2 (ppm)").wait_for(state="visible", timeout=8000)
    ctx.audit("/telemetry-explorer", expect_shell=True)
    ctx.keyframe("clip_05_telemetry_explorer.png")
    ctx.click_cue(p.get_by_role("button", name="Xuất CSV"), wait_ms=1000)

def clip_06_rooms_polygon(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/admin/rooms", wait_ms=1000)
    ctx.scene("Clip 06 · Quản trị Phòng đọc, ngưỡng tùy chọn & vẽ đa giác mặt bằng")
    p.get_by_role("button", name="Thêm phòng").wait_for(state="visible", timeout=12000)
    ctx.click_cue(p.get_by_role("button", name="Tầng 3"), wait_ms=800)
    ctx.click_cue(p.get_by_role("button", name="Tất cả"), wait_ms=700)

    ctx.scene("Mở modal Thêm phòng, mở rộng Ngưỡng cảnh báo & chọn Kho sách")
    ctx.click_cue(p.get_by_role("button", name="Thêm phòng"), wait_ms=800)
    dlg = p.locator("[role='dialog']")
    dlg.wait_for(state="visible", timeout=8000)
    dlg.locator("button", has_text="Ngưỡng cảnh báo").click()
    ctx.pause(600)
    ctx.select_cue(p.locator("#room-type"), "BOOK_STORAGE", wait_ms=700)
    p.locator("#th-hum-min").wait_for(state="visible", timeout=5000)

    ctx.scene("Kiểm thử chặn lỗi logic khi ngưỡng ồn TB >= ngưỡng đỉnh")
    ctx.fill_cue(p.locator("#room-code"), "KHO_499", wait_ms=350)
    ctx.fill_cue(p.locator("#room-floor"), "4", wait_ms=300)
    ctx.fill_cue(p.locator("#room-name"), "Kho Tài Liệu Mới 499", wait_ms=400)
    ctx.fill_cue(p.locator("#th-noise-avg"), "78", wait_ms=350)
    ctx.fill_cue(p.locator("#th-noise-peak"), "70", wait_ms=350)
    ctx.click_cue(p.get_by_role("button", name="Tạo phòng"), wait_ms=900)
    dlg.get_by_text("Ngưỡng ồn TB phải nhỏ hơn ồn đỉnh và không vượt quá ồn khẩn cấp.").wait_for(state="visible", timeout=8000)

    ctx.scene("Sửa ngưỡng hợp lệ & bấm Tạo & vẽ mặt bằng")
    ctx.fill_cue(p.locator("#th-noise-avg"), "55", wait_ms=350)
    ctx.fill_cue(p.locator("#th-noise-peak"), "75", wait_ms=350)
    ctx.audit("/admin/rooms[modal]", expect_shell=True, check_modal=True)
    ctx.keyframe("clip_06_room_modal.png")
    ctx.click_cue(p.get_by_role("button", name="Tạo & vẽ mặt bằng"), wait_ms=1000)
    p.wait_for_url("**/admin/rooms/room-new-*/polygon", timeout=12000)
    ctx.pause(900)

    ctx.scene("Chấm 4 đỉnh tạo đa giác mặt bằng cho phòng mới KHO_499")
    canvas_svg = p.get_by_test_id("polygon-editor-canvas")
    canvas_svg.wait_for(state="visible", timeout=12000)
    box = canvas_svg.bounding_box()
    assert box is not None, "Polygon SVG bounding box missing"
    for rx, ry in [(0.76, 0.40), (0.98, 0.40), (0.98, 0.68), (0.76, 0.68)]:
        cx = box["x"] + rx * box["width"]
        cy = box["y"] + ry * box["height"]
        p.mouse.move(cx, cy, steps=8)
        p.mouse.click(cx, cy)
        ctx.pause(450)

    p.get_by_text("Đa giác hợp lệ").wait_for(state="visible", timeout=8000)
    ctx.audit("/admin/rooms/[id]/polygon", expect_shell=True)
    ctx.keyframe("clip_06_polygon_editor.png")
    ctx.click_cue(p.get_by_role("button", name="Lưu đa giác"), wait_ms=1000)

    ctx.scene("Quay lại danh sách Phòng đọc kiểm tra KHO_499 đã lưu 4 đỉnh")
    ctx.goto("/admin/rooms", wait_ms=900)
    p.locator("tbody").get_by_text("KHO_499").wait_for(state="visible", timeout=10000)
    p.locator("tr", has_text="KHO_499").get_by_text("4 đỉnh").wait_for(state="visible", timeout=8000)
    ctx.pause(700)

def clip_07_devices_discovery(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/admin/devices/discovery", wait_ms=1000)
    ctx.scene("Clip 07 · Tự động phát hiện thiết bị mới & cấp phát API Key 1 lần")
    p.get_by_text("ESP32-NEW-T4-09").wait_for(state="visible", timeout=12000)
    ctx.audit("/admin/devices/discovery", expect_shell=True)
    ctx.keyframe("clip_07_discovery.png")

    ctx.click_cue(p.locator("tr", has_text="ESP32-NEW-T4-09").get_by_role("button", name="Cấp phát"), wait_ms=800)
    p.locator("#claim-room").wait_for(state="visible", timeout=8000)
    ctx.select_cue(p.locator("#claim-room"), "room-402", wait_ms=600)
    ctx.fill_cue(p.locator("#claim-name"), "Cảm biến Kho Sách 402 - Bổ sung", wait_ms=500)
    ctx.click_cue(p.get_by_role("button", name="Xác nhận cấp phát"), wait_ms=900)

    p.get_by_test_id("one-time-api-key-value").wait_for(state="visible", timeout=10000)
    ctx.keyframe("clip_07_one_time_key.png")
    ctx.click_cue(p.get_by_label("Tôi đã lưu khóa"), wait_ms=500)
    ctx.click_cue(p.get_by_role("button", name="Đóng", exact=True), wait_ms=800)

    ctx.scene("Danh sách thiết bị: kiểm tra Wi-Fi RSSI, lọc Wi-Fi yếu & chi tiết thiết bị")
    ctx.goto("/admin/devices", wait_ms=900)
    p.get_by_text("ESP32-LIB-T3-01").wait_for(state="visible", timeout=10000)
    p.get_by_text("-79 dBm").first.wait_for(state="visible", timeout=8000)
    ctx.select_cue(p.get_by_label("Trạng thái"), "weak-wifi", wait_ms=800)
    p.get_by_text("ESP32-LIB-T5-01").wait_for(state="visible", timeout=8000)
    assert p.get_by_text("ESP32-LIB-T3-01").count() == 0, "Expected ESP32-LIB-T3-01 filtered out under weak-wifi"
    ctx.click_cue(p.get_by_role("button", name="Đặt lại"), wait_ms=600)
    ctx.fill_cue(p.locator('input[type="search"]'), "T3-01", wait_ms=700)
    ctx.click_cue(p.get_by_role("button", name="Đặt lại"), wait_ms=600)

    ctx.goto("/admin/devices/dev-301", wait_ms=1000)
    p.locator("#dev-name").wait_for(state="visible", timeout=10000)
    p.get_by_text("-52 dBm").first.wait_for(state="visible", timeout=8000)
    ctx.audit("/admin/devices/dev-301", expect_shell=True)
    ctx.fill_cue(p.locator("#dev-name"), "Cảm biến T3 - P.301 Cửa Bắc (Hiệu chuẩn)", wait_ms=500)
    ctx.click_cue(p.get_by_role("button", name="Lưu thay đổi"), wait_ms=900)
    ctx.keyframe("clip_07_device_detail.png")

    ctx.click_cue(p.get_by_role("button", name="Cấp lại API Key"), wait_ms=700)
    ctx.click_cue(p.get_by_role("button", name="Cấp khóa mới"), wait_ms=900)
    p.get_by_test_id("one-time-api-key-value").wait_for(state="visible", timeout=8000)
    ctx.click_cue(p.get_by_label("Tôi đã lưu khóa"), wait_ms=400)
    ctx.click_cue(p.get_by_role("button", name="Đóng", exact=True), wait_ms=700)

    ctx.click_cue(p.get_by_role("button", name="Tạm ngưng"), wait_ms=900)
    ctx.click_cue(p.get_by_role("button", name="Kích hoạt"), wait_ms=800)

def clip_08_users_roles_rbac(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/admin/users", wait_ms=1000)
    ctx.scene("Clip 08 · Quản trị Người dùng, phân vùng cảnh báo & ma trận RBAC")
    p.get_by_role("button", name="Thêm người dùng").wait_for(state="visible", timeout=12000)
    ctx.audit("/admin/users", expect_shell=True)

    ctx.click_cue(p.get_by_role("button", name="Thêm người dùng"), wait_ms=800)
    ctx.fill_cue(p.locator("#create-username"), "nhanvien_t4", wait_ms=350)
    ctx.fill_cue(p.locator("#create-password"), "Staff@1234", wait_ms=350)
    ctx.fill_cue(p.locator("#create-email"), "nv4@tqb.hust.edu.vn", wait_ms=350)
    ctx.fill_cue(p.locator("#create-phone"), "0911223344", wait_ms=350)
    ctx.click_cue(p.locator("[role='dialog'] label", has_text="ZONE_MANAGER"), wait_ms=500)
    ctx.click_cue(p.get_by_test_id("create-zone-chip-ZONE_A"), wait_ms=450)
    ctx.click_cue(p.get_by_test_id("create-zone-chip-ZONE_B"), wait_ms=450)
    ctx.keyframe("clip_08_create_user.png")
    ctx.click_cue(p.get_by_role("button", name="Tạo tài khoản"), wait_ms=1000)
    p.locator("tbody").get_by_text("nhanvien_t4").first.wait_for(state="visible", timeout=10000)

    ctx.scene("Chỉnh sửa ma trận Vai trò × Quyền hạn & thanh lưu đồng bộ")
    ctx.goto("/admin/roles", wait_ms=1000)
    perm_chk = p.get_by_label("Gán quyền ACKNOWLEDGE_ALERT cho vai trò LIBRARIAN")
    perm_chk.wait_for(state="visible", timeout=12000)
    ctx.click_cue(perm_chk, wait_ms=800)
    p.get_by_test_id("roles-save-bar").wait_for(state="visible", timeout=8000)
    ctx.keyframe("clip_08_roles_matrix.png")
    ctx.audit("/admin/roles", expect_shell=True)
    ctx.click_cue(p.get_by_role("button", name="Lưu thay đổi"), wait_ms=1000)

    ctx.scene("Kiểm chứng giao diện khi đăng nhập quyền VIEWER (ẩn mục Quản trị)")
    ctx.mock.set_role("VIEWER")
    p.evaluate("window.sessionStorage.setItem('aiot_refresh_token', 'viewer-refresh-token')")
    ctx.goto("/dashboard", wait_ms=1100)
    assert p.get_by_role("link", name="Người dùng").count() == 0, "VIEWER must not see Người dùng link"
    assert p.get_by_role("link", name="Vai trò & quyền").count() == 0, "VIEWER must not see Vai trò link"
    ctx.audit("/dashboard[VIEWER]", expect_shell=True)
    ctx.keyframe("clip_08_rbac_viewer.png")

def clip_09_profile(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/profile", wait_ms=1000)
    ctx.scene("Clip 09 · Hồ sơ cá nhân: thông tin tài khoản, đổi mật khẩu & đăng xuất")
    p.get_by_role("heading", name="Thông tin tài khoản").wait_for(state="visible", timeout=12000)
    ctx.audit("/profile", expect_shell=True)
    ctx.keyframe("clip_09_profile.png")

    ctx.scene("Cập nhật email & số điện thoại liên hệ")
    ctx.fill_cue(p.locator("#profile-email"), "admin.library@tqb.hust.edu.vn", wait_ms=400)
    ctx.fill_cue(p.locator("#profile-phone"), "0909888777", wait_ms=400)
    ctx.click_cue(p.get_by_role("button", name="Lưu thay đổi"), wait_ms=900)

    ctx.scene("Đổi mật khẩu (tự động đăng xuất về màn hình đăng nhập)")
    ctx.fill_cue(p.locator("#profile-old-password"), "Admin@Demo123", wait_ms=350)
    ctx.fill_cue(p.locator("#profile-new-password"), "NewPass@2026", wait_ms=350)
    ctx.fill_cue(p.locator("#profile-confirm-password"), "NewPass@2026", wait_ms=350)
    ctx.click_cue(p.get_by_role("button", name="Đổi mật khẩu"), wait_ms=900)
    p.wait_for_url("**/login", timeout=10000)

    ctx.scene("Đăng nhập lại với mật khẩu mới & thực hiện Đăng xuất")
    ctx.fill_cue(p.locator("#login-username"), "admin", wait_ms=350)
    ctx.fill_cue(p.locator("#login-password"), "NewPass@2026", wait_ms=350)
    ctx.click_cue(p.locator("button[type='submit']"), wait_ms=900)
    p.wait_for_url("**/dashboard", timeout=10000)
    ctx.goto("/profile", wait_ms=900)
    ctx.click_cue(p.get_by_role("button", name="Đăng xuất"), wait_ms=900)
    p.wait_for_url("**/login", timeout=10000)
    ctx.pause(600)

def clip_10_settings_bilingual(ctx: ClipContext) -> None:
    p = ctx.page
    ctx.goto("/settings", wait_ms=1000)
    ctx.scene("Clip 10 · Cài đặt âm thanh cảnh báo & kiểm chứng song ngữ VN ↔ EN")
    p.get_by_test_id("settings-locale-en").wait_for(state="visible", timeout=12000)
    ctx.click_cue(p.get_by_test_id("settings-sound-off"), wait_ms=700)
    ctx.click_cue(p.get_by_test_id("settings-sound-on"), wait_ms=700)

    ctx.scene("Chuyển giao diện toàn hệ thống sang Tiếng Anh (EN)")
    ctx.click_cue(p.get_by_test_id("settings-locale-en"), wait_ms=900)
    p.get_by_role("heading", name="Settings").wait_for(state="visible", timeout=8000)
    ctx.audit("/settings[EN]", expect_shell=True)
    ctx.keyframe("clip_10_settings_en.png")

    for route, text_check, caption in [
        ("/dashboard", "Overview", "Dashboard đồng bộ 100% tiếng Anh"),
        ("/floorplan?floor=3", "Comfort Score", "Floorplan & chỉ số nhiệt chuyển tiếng Anh"),
        ("/alerts", "Alerts", "Alerts Center đồng bộ nhãn tiếng Anh"),
    ]:
        ctx.scene(caption, wait_ms=250)
        ctx.goto(route, wait_ms=950)
        p.get_by_text(text_check).first.wait_for(state="visible", timeout=10000)
        ctx.audit(f"{route}[EN]", expect_shell=True)

    ctx.scene("Kiểm chứng modal Tạo phòng tiếng Anh (Alert thresholds & Create & draw)")
    ctx.goto("/admin/rooms", wait_ms=950)
    ctx.click_cue(p.get_by_role("button", name="Add room"), wait_ms=750)
    dlg = p.locator("[role='dialog']")
    dlg.locator("button", has_text="Alert thresholds").click()
    ctx.pause(600)
    dlg.get_by_text("Room type defaults").wait_for(state="visible", timeout=6000)
    dlg.get_by_role("button", name="Create & draw floorplan").wait_for(state="visible", timeout=6000)
    ctx.audit("/admin/rooms[EN-modal]", expect_shell=True, check_modal=True)
    ctx.keyframe("clip_10_rooms_en_modal.png")
    ctx.click_cue(dlg.get_by_role("button", name="Cancel"), wait_ms=500)

    ctx.scene("Chuyển lại giao diện Tiếng Việt")
    ctx.goto("/settings", wait_ms=800)
    ctx.click_cue(p.get_by_test_id("settings-locale-vi"), wait_ms=800)
    p.get_by_role("heading", name="Cài đặt").wait_for(state="visible", timeout=8000)

ALL_CLIPS: list[ClipSpec] = [
    ClipSpec(
        clip_id="01",
        title="01_xac_thuc_va_kiosk",
        routes=["/login", "/kiosk", "/", "/_not-found"],
        authenticated=False,
        role="ADMIN",
        runner=clip_01_auth_kiosk,
    ),
    ClipSpec(
        clip_id="02",
        title="02_tong_quan_dashboard",
        routes=["/dashboard"],
        authenticated=True,
        role="ADMIN",
        runner=clip_02_dashboard,
    ),
    ClipSpec(
        clip_id="03",
        title="03_ban_do_mat_bang_va_noi_that",
        routes=["/floorplan"],
        authenticated=True,
        role="ADMIN",
        runner=clip_03_floorplan,
    ),
    ClipSpec(
        clip_id="04",
        title="04_trung_tam_canh_bao",
        routes=["/alerts"],
        authenticated=True,
        role="ADMIN",
        runner=clip_04_alerts,
    ),
    ClipSpec(
        clip_id="05",
        title="05_chi_tiet_phong_va_du_lieu",
        routes=["/rooms/[id]", "/telemetry-explorer"],
        authenticated=True,
        role="ADMIN",
        runner=clip_05_room_telemetry,
    ),
    ClipSpec(
        clip_id="06",
        title="06_quan_tri_phong_va_ve_da_giac",
        routes=["/admin/rooms", "/admin/rooms/[id]/polygon"],
        authenticated=True,
        role="ADMIN",
        runner=clip_06_rooms_polygon,
    ),
    ClipSpec(
        clip_id="07",
        title="07_thiet_bi_va_tu_dong_phat_hien",
        routes=["/admin/devices/discovery", "/admin/devices", "/admin/devices/[id]"],
        authenticated=True,
        role="ADMIN",
        runner=clip_07_devices_discovery,
    ),
    ClipSpec(
        clip_id="08",
        title="08_nguoi_dung_va_phan_quyen_rbac",
        routes=["/admin/users", "/admin/roles"],
        authenticated=True,
        role="ADMIN",
        runner=clip_08_users_roles_rbac,
    ),
    ClipSpec(
        clip_id="09",
        title="09_ho_so_ca_nhan_va_bao_mat",
        routes=["/profile"],
        authenticated=True,
        role="ADMIN",
        runner=clip_09_profile,
    ),
    ClipSpec(
        clip_id="10",
        title="10_cai_dat_va_song_ngu_vn_en",
        routes=["/settings", "/dashboard", "/floorplan", "/alerts", "/admin/rooms"],
        authenticated=True,
        role="ADMIN",
        runner=clip_10_settings_bilingual,
    ),
]
