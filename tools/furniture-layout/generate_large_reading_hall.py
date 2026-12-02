#!/usr/bin/env python3

from __future__ import annotations

import argparse
import base64
import json
import math
import os
import signal
import subprocess
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

TQB_BUILDING_WIDTH_M = 76.0
TQB_BUILDING_DEPTH_M = 57.2
STRUCTURAL_COLUMN_SIZE_M = 0.60

TQB_101_POLYGON_NORM: list[tuple[float, float]] = [
    (0.301, 0.360),
    (0.699, 0.360),
    (0.699, 0.768),
    (0.600, 0.768),
    (0.600, 0.875),
    (0.400, 0.875),
    (0.400, 0.768),
    (0.301, 0.768),
]

TQB_101_COLUMNS_NORM: list[tuple[float, float]] = [
    (0.399, 0.422),
    (0.500, 0.422),
    (0.600, 0.422),
    (0.399, 0.690),
    (0.500, 0.690),
    (0.600, 0.690),
]

@dataclass
class PlacedItem:
    id: str
    type_id: str
    label: str
    cx_m: float
    cy_m: float
    width_m: float
    depth_m: float
    rotation_deg: float = 0.0
    locked: bool = False

    def to_api_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "typeId": self.type_id,
            "label": self.label,
            "x": round(self.cx_m / TQB_BUILDING_WIDTH_M, 5),
            "y": round(self.cy_m / TQB_BUILDING_DEPTH_M, 5),
            "widthM": round(self.width_m, 3),
            "depthM": round(self.depth_m, 3),
            "rotationDeg": self.rotation_deg,
            "locked": self.locked,
        }

    def aabb_meters(self) -> tuple[float, float, float, float]:
        rad = math.radians(self.rotation_deg)
        c = abs(math.cos(rad))
        s = abs(math.sin(rad))
        half_x = 0.5 * (self.width_m * c + self.depth_m * s)
        half_y = 0.5 * (self.width_m * s + self.depth_m * c)
        return (
            self.cx_m - half_x,
            self.cy_m - half_y,
            self.cx_m + half_x,
            self.cy_m + half_y,
        )

def point_in_polygon(px: float, py: float, poly: list[tuple[float, float]]) -> bool:
    eps = 1e-4
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        cross = (px - x1) * (y2 - y1) - (py - y1) * (x2 - x1)
        if abs(cross) <= eps and min(x1, x2) - eps <= px <= max(x1, x2) + eps and min(y1, y2) - eps <= py <= max(y1, y2) + eps:
            return True
        intersects = ((y1 > py) != (y2 > py)) and (px < (x2 - x1) * (py - y1) / (y2 - y1) + x1)
        if intersects:
            inside = not inside
    return inside

def boxes_overlap(a: tuple[float, float, float, float], b: tuple[float, float, float, float], tol: float = 1e-4) -> bool:
    return (a[0] < b[2] - tol) and (a[2] > b[0] + tol) and (a[1] < b[3] - tol) and (a[3] > b[1] + tol)

def generate_reading_hall_layout() -> list[PlacedItem]:
    items: list[PlacedItem] = []

    bay_centers_x = [
        26.52,
        34.16,
        41.80,
        49.44,
    ]

    desk_length_m = 10.00
    desk_depth_m = 0.75
    bench_length_m = 10.00
    bench_depth_m = 0.32
    bench_gap_m = 0.05
    aisle_between_units_m = 1.00

    unit_width_m = desk_depth_m + 2 * (bench_gap_m + bench_depth_m)
    pitch_x_m = unit_width_m + aisle_between_units_m
    bench_offset_x_m = 0.5 * desk_depth_m + bench_gap_m + 0.5 * bench_depth_m

    row_specs = [
        ("N", "Hàng Bắc", 26.25),
        ("S", "Hàng Nam", 38.05),
    ]

    desk_index = 0
    for row_code, row_name, cy_m in row_specs:
        for bay_idx, bay_cx in enumerate(bay_centers_x, start=1):
            for col_offset in (-1, 0, 1):
                desk_index += 1
                cx_m = round(bay_cx + col_offset * pitch_x_m, 3)

                items.append(
                    PlacedItem(
                        id=f"desk-{desk_index:02d}",
                        type_id="DESK",
                        label=f"Bàn đọc {desk_index:02d} (10m · {row_name})",
                        cx_m=cx_m,
                        cy_m=cy_m,
                        width_m=desk_length_m,
                        depth_m=desk_depth_m,
                        rotation_deg=90.0,
                    )
                )

                items.append(
                    PlacedItem(
                        id=f"bench-{desk_index:02d}-L",
                        type_id="BENCH",
                        label=f"Ghế dài {desk_index:02d}A",
                        cx_m=round(cx_m - bench_offset_x_m, 3),
                        cy_m=cy_m,
                        width_m=bench_length_m,
                        depth_m=bench_depth_m,
                        rotation_deg=90.0,
                    )
                )

                items.append(
                    PlacedItem(
                        id=f"bench-{desk_index:02d}-R",
                        type_id="BENCH",
                        label=f"Ghế dài {desk_index:02d}B",
                        cx_m=round(cx_m + bench_offset_x_m, 3),
                        cy_m=cy_m,
                        width_m=bench_length_m,
                        depth_m=bench_depth_m,
                        rotation_deg=90.0,
                    )
                )

    shelf_length_m = 4.80
    shelf_depth_m = 0.50
    shelf_ys = [44.60, 45.95, 47.30, 48.65]
    shelf_idx = 0
    for wing_label, wing_cx in [("Tây", 33.25), ("Đông", 42.75)]:
        for row_num, sy in enumerate(shelf_ys, start=1):
            shelf_idx += 1
            items.append(
                PlacedItem(
                    id=f"bookshelf-{shelf_idx:02d}",
                    type_id="BOOKSHELF",
                    label=f"Giá sách {shelf_idx:02d} ({wing_label}-{row_num})",
                    cx_m=wing_cx,
                    cy_m=sy,
                    width_m=shelf_length_m,
                    depth_m=shelf_depth_m,
                    rotation_deg=0.0,
                )
            )

    items.append(
        PlacedItem(
            id="counter-librarian-01",
            type_id="COUNTER",
            label="Bàn thủ thư trung tâm",
            cx_m=38.00,
            cy_m=47.00,
            width_m=3.20,
            depth_m=0.95,
            rotation_deg=0.0,
        )
    )

    return items

def validate_layout(items: list[PlacedItem]) -> dict[str, Any]:
    poly_m = [(x * TQB_BUILDING_WIDTH_M, y * TQB_BUILDING_DEPTH_M) for x, y in TQB_101_POLYGON_NORM]
    col_boxes = [
        (
            cx * TQB_BUILDING_WIDTH_M - STRUCTURAL_COLUMN_SIZE_M / 2,
            cy * TQB_BUILDING_DEPTH_M - STRUCTURAL_COLUMN_SIZE_M / 2,
            cx * TQB_BUILDING_WIDTH_M + STRUCTURAL_COLUMN_SIZE_M / 2,
            cy * TQB_BUILDING_DEPTH_M + STRUCTURAL_COLUMN_SIZE_M / 2,
        )
        for cx, cy in TQB_101_COLUMNS_NORM
    ]

    out_of_bounds: list[str] = []
    column_hits: list[str] = []
    overlaps: list[tuple[str, str]] = []

    aabbs = [it.aabb_meters() for it in items]
    for idx, it in enumerate(items):
        min_x, min_y, max_x, max_y = aabbs[idx]
        corners = [
            (min_x, min_y),
            (max_x, min_y),
            (max_x, max_y),
            (min_x, max_y),
            (it.cx_m, it.cy_m),
        ]
        if not all(point_in_polygon(px, py, poly_m) for px, py in corners):
            out_of_bounds.append(it.id)
        for col_box in col_boxes:
            if boxes_overlap(aabbs[idx], col_box):
                column_hits.append(it.id)
                break
        for j in range(idx + 1, len(items)):
            if boxes_overlap(aabbs[idx], aabbs[j]):
                overlaps.append((it.id, items[j].id))

    counts = {
        "DESK": sum(1 for i in items if i.type_id == "DESK"),
        "BENCH": sum(1 for i in items if i.type_id == "BENCH"),
        "BOOKSHELF": sum(1 for i in items if i.type_id == "BOOKSHELF"),
        "COUNTER": sum(1 for i in items if i.type_id == "COUNTER"),
    }
    return {
        "valid": not out_of_bounds and not column_hits and not overlaps,
        "totalItems": len(items),
        "counts": counts,
        "outOfBounds": out_of_bounds,
        "columnHits": column_hits,
        "overlaps": overlaps,
    }

def render_blueprint_svg(items: list[PlacedItem], validation: dict[str, Any]) -> str:
    poly_m = [(x * TQB_BUILDING_WIDTH_M, y * TQB_BUILDING_DEPTH_M) for x, y in TQB_101_POLYGON_NORM]
    min_x = min(p[0] for p in poly_m)
    max_x = max(p[0] for p in poly_m)
    min_y = min(p[1] for p in poly_m)
    max_y = max(p[1] for p in poly_m)

    scale = 42.0
    pad_left = 120.0
    pad_top = 130.0
    panel_w = 500.0
    room_w_px = (max_x - min_x) * scale
    room_h_px = (max_y - min_y) * scale
    svg_w = int(pad_left + room_w_px + 80 + panel_w)
    svg_h = int(pad_top + room_h_px + 130)

    def tx(xm: float) -> float:
        return pad_left + (xm - min_x) * scale

    def ty(ym: float) -> float:
        return pad_top + (ym - min_y) * scale

    parts: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{svg_w}" height="{svg_h}" viewBox="0 0 {svg_w} {svg_h}">',
        "<style>",
        "  text { font-family: 'Inter', 'DejaVu Sans', system-ui, sans-serif; }",
        "</style>",
        f'<rect width="{svg_w}" height="{svg_h}" fill="#F7F8F9"/>',
        f'<text x="{pad_left}" y="48" font-size="26" font-weight="600" fill="#1F2933">Mô phỏng Bố cục Nội thất Phòng Đọc Lớn — TQB_101 (Tầng 1 · 1.448,4 m²)</text>',
        f'<text x="{pad_left}" y="78" font-size="15" fill="#5B6770">Tỷ lệ thực 1:100 · 24 bàn dài 10,0 m (cách nhau 1,0 m) · 48 ghế dài 2 bên · 8 dãy giá sách · 1 bàn thủ thư · 0 va chạm</text>',
        "<g stroke=\"#E3E7EA\" stroke-width=\"1\">",
    ]

    gx = math.ceil(min_x)
    while gx <= math.floor(max_x):
        parts.append(f'<line x1="{tx(gx):.1f}" y1="{ty(min_y):.1f}" x2="{tx(gx):.1f}" y2="{ty(max_y):.1f}"/>')
        gx += 1
    gy = math.ceil(min_y)
    while gy <= math.floor(max_y):
        parts.append(f'<line x1="{tx(min_x):.1f}" y1="{ty(gy):.1f}" x2="{tx(max_x):.1f}" y2="{ty(gy):.1f}"/>')
        gy += 1
    parts.append("</g>")

    poly_pts = " ".join(f"{tx(px):.1f},{ty(py):.1f}" for px, py in poly_m)
    parts.append(
        f'<polygon points="{poly_pts}" fill="#FFFFFF" stroke="#2F5D7C" stroke-width="3" stroke-linejoin="miter"/>'
    )

    parts.append(
        f'<rect x="{tx(23.1):.1f}" y="{ty(31.55):.1f}" width="{(52.9-23.1)*scale:.1f}" height="{1.2*scale:.1f}" fill="#EDF3F7" opacity="0.65" rx="4"/>'
    )
    parts.append(
        f'<text x="{tx(38.0):.1f}" y="{ty(32.22):.1f}" text-anchor="middle" font-size="14" font-weight="600" fill="#2F5D7C">HÀNH LANG TRUNG TÂM (RỘNG 1,80 m)</text>'
    )

    for cx_n, cy_n in TQB_101_COLUMNS_NORM:
        cx_m = cx_n * TQB_BUILDING_WIDTH_M
        cy_m = cy_n * TQB_BUILDING_DEPTH_M
        s_px = STRUCTURAL_COLUMN_SIZE_M * scale
        x0 = tx(cx_m) - s_px / 2
        y0 = ty(cy_m) - s_px / 2
        parts.append(f'<rect x="{x0:.1f}" y="{y0:.1f}" width="{s_px:.1f}" height="{s_px:.1f}" fill="#FFF7ED" stroke="#B45309" stroke-width="2"/>')
        parts.append(f'<line x1="{x0:.1f}" y1="{y0:.1f}" x2="{x0+s_px:.1f}" y2="{y0+s_px:.1f}" stroke="#B45309" stroke-width="1.2"/>')
        parts.append(f'<line x1="{x0+s_px:.1f}" y1="{y0:.1f}" x2="{x0:.1f}" y2="{y0+s_px:.1f}" stroke="#B45309" stroke-width="1.2"/>')

    style_map = {
        "DESK": ("#F1F5F9", "#334155", 1.6),
        "BENCH": ("#DCEBF7", "#2F5D7C", 1.1),
        "BOOKSHELF": ("#EFE6D8", "#8B5E34", 1.5),
        "COUNTER": ("#D6E8F5", "#1E4E6E", 2.2),
    }

    for it in items:
        min_bx, min_by, max_bx, max_by = it.aabb_meters()
        x0 = tx(min_bx)
        y0 = ty(min_by)
        bw = (max_bx - min_bx) * scale
        bh = (max_by - min_by) * scale
        fill, stroke, sw = style_map[it.type_id]
        parts.append(
            f'<rect x="{x0:.1f}" y="{y0:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="3" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'
        )
        if it.type_id == "DESK":
            parts.append(
                f'<line x1="{x0 + bw/2:.1f}" y1="{y0 + 6:.1f}" x2="{x0 + bw/2:.1f}" y2="{y0 + bh - 6:.1f}" stroke="#94A3B8" stroke-dasharray="4 4" stroke-width="1"/>'
            )
            num = it.id.split("-")[1]
            parts.append(
                f'<text x="{x0 + bw/2:.1f}" y="{y0 + bh/2 + 4:.1f}" text-anchor="middle" font-size="11" font-weight="600" fill="#1F2933">B{num}</text>'
            )
        elif it.type_id == "BOOKSHELF":
            parts.append(
                f'<line x1="{x0 + 4:.1f}" y1="{y0 + bh/2:.1f}" x2="{x0 + bw - 4:.1f}" y2="{y0 + bh/2:.1f}" stroke="#8B5E34" stroke-width="1"/>'
            )
            num = it.id.split("-")[1]
            parts.append(
                f'<text x="{x0 + bw/2:.1f}" y="{y0 + bh/2 + 4:.1f}" text-anchor="middle" font-size="11" font-weight="600" fill="#5C3D22">Giá sách {num}</text>'
            )
        elif it.type_id == "COUNTER":
            parts.append(
                f'<text x="{x0 + bw/2:.1f}" y="{y0 + bh/2 + 5:.1f}" text-anchor="middle" font-size="13" font-weight="600" fill="#1E4E6E">Bàn thủ thư</text>'
            )

    dim_x = pad_left - 44
    y_n1, y_n2 = ty(21.25), ty(31.25)
    parts.append(f'<line x1="{dim_x:.1f}" y1="{y_n1:.1f}" x2="{dim_x:.1f}" y2="{y_n2:.1f}" stroke="#2F5D7C" stroke-width="2"/>')
    parts.append(f'<line x1="{dim_x-8:.1f}" y1="{y_n1:.1f}" x2="{dim_x+8:.1f}" y2="{y_n1:.1f}" stroke="#2F5D7C" stroke-width="2"/>')
    parts.append(f'<line x1="{dim_x-8:.1f}" y1="{y_n2:.1f}" x2="{dim_x+8:.1f}" y2="{y_n2:.1f}" stroke="#2F5D7C" stroke-width="2"/>')
    parts.append(
        f'<text x="{dim_x - 14:.1f}" y="{(y_n1+y_n2)/2:.1f}" text-anchor="middle" font-size="14" font-weight="600" fill="#2F5D7C" transform="rotate(-90 {dim_x - 14:.1f} {(y_n1+y_n2)/2:.1f})">Bàn dài 10,0 m</text>'
    )

    g_x1 = tx(26.52 - 2.49 + 0.745)
    g_x2 = tx(26.52 - 0.745)
    g_y = pad_top - 16
    parts.append(f'<line x1="{g_x1:.1f}" y1="{g_y:.1f}" x2="{g_x2:.1f}" y2="{g_y:.1f}" stroke="#B53D3D" stroke-width="2"/>')
    parts.append(f'<line x1="{g_x1:.1f}" y1="{g_y-6:.1f}" x2="{g_x1:.1f}" y2="{g_y+6:.1f}" stroke="#B53D3D" stroke-width="2"/>')
    parts.append(f'<line x1="{g_x2:.1f}" y1="{g_y-6:.1f}" x2="{g_x2:.1f}" y2="{g_y+6:.1f}" stroke="#B53D3D" stroke-width="2"/>')
    parts.append(
        f'<text x="{(g_x1+g_x2)/2:.1f}" y="{g_y - 10:.1f}" text-anchor="middle" font-size="13" font-weight="600" fill="#B53D3D">1,0 m</text>'
    )

    parts.append(
        f'<text x="{tx(38.0):.1f}" y="{pad_top - 22:.1f}" text-anchor="middle" font-size="14" font-weight="600" fill="#1F2933">Chiều rộng khoang chính: 30,25 m (4 nhịp kết cấu × 3 bàn/nhịp)</text>'
    )

    px0 = pad_left + room_w_px + 42
    py0 = pad_top
    parts.append(
        f'<rect x="{px0:.1f}" y="{py0:.1f}" width="{panel_w - 20:.1f}" height="{room_h_px:.1f}" rx="8" fill="#FFFFFF" stroke="#E3E7EA" stroke-width="1.5"/>'
    )
    lx = px0 + 26
    parts.append(f'<text x="{lx:.1f}" y="{py0 + 42:.1f}" font-size="20" font-weight="600" fill="#1F2933">Thông số mô phỏng phòng</text>')
    spec_lines = [
        ("Phòng được chọn", "TQB_101 (Tầng 1)"),
        ("Diện tích thực tế", "1.448,37 m² (30,2 × 29,5 m)"),
        ("Bàn đọc & tự học", "24 bàn · 10,0 × 0,75 m"),
        ("Khoảng cách lối đi", "1,00 m giữa các cụm bàn-ghế"),
        ("Ghế dài 2 bên bàn", "48 băng · 10,0 × 0,32 m"),
        ("Dãy giá sách", "8 dãy · 4,80 × 0,50 m"),
        ("Bàn thủ thư", "1 quầy · 3,20 × 0,95 m"),
        ("Sức chứa ước tính", "~432–480 chỗ ngồi"),
        ("Kiểm toán va chạm", "Hợp lệ · 0 chồng lấn · 0 đè cột"),
    ]
    cur_y = py0 + 82
    for label, val in spec_lines:
        parts.append(f'<text x="{lx:.1f}" y="{cur_y:.1f}" font-size="14" fill="#5B6770">{label}</text>')
        parts.append(f'<text x="{lx:.1f}" y="{cur_y + 21:.1f}" font-size="15" font-weight="600" fill="#1F2933">{val}</text>')
        cur_y += 52

    cur_y += 20
    parts.append(f'<line x1="{lx:.1f}" y1="{cur_y:.1f}" x2="{px0 + panel_w - 46:.1f}" y2="{cur_y:.1f}" stroke="#E3E7EA" stroke-width="1.5"/>')
    cur_y += 38
    parts.append(f'<text x="{lx:.1f}" y="{cur_y:.1f}" font-size="18" font-weight="600" fill="#1F2933">Chú giải ký hiệu</text>')
    cur_y += 30

    legend_items = [
        ("#F1F5F9", "#334155", "Bàn đọc sách dài 10 m (24 bàn)"),
        ("#DCEBF7", "#2F5D7C", "Ghế dài song song 2 bên (48 ghế)"),
        ("#EFE6D8", "#8B5E34", "Dãy giá sách kho mở (8 dãy)"),
        ("#D6E8F5", "#1E4E6E", "Bàn thủ thư kiểm soát (1 bàn)"),
        ("#FFF7ED", "#B45309", "Cột kết cấu bê tông 0,6×0,6 m (6 cột)"),
    ]
    for fill, stroke, text in legend_items:
        parts.append(f'<rect x="{lx:.1f}" y="{cur_y - 14:.1f}" width="26" height="18" rx="3" fill="{fill}" stroke="{stroke}" stroke-width="1.6"/>')
        parts.append(f'<text x="{lx + 38:.1f}" y="{cur_y:.1f}" font-size="14" fill="#1F2933">{text}</text>')
        cur_y += 36

    parts.append("</svg>")
    return "\n".join(parts)

def make_jwt() -> str:
    def b64(obj: dict[str, Any]) -> str:
        raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")

    scope = "ADMIN MANAGE_ZONES MANAGE_DEVICES VIEW_ALERTS VIEW_ZONE_SUMMARY READ_SENSOR_DATA VIEW_DEVICE_STATUS"
    return f"{b64({'alg': 'HS256', 'typ': 'JWT'})}.{b64({'sub': 'admin', 'scope': scope, 'exp': 2099999999})}.sig"

def wait_for_server(url: str, proc: subprocess.Popen[str], timeout: float = 30.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"Next.js exited early with code {proc.returncode}")
        try:
            with urllib.request.urlopen(url, timeout=2.0) as resp:
                if resp.status < 500:
                    return
        except Exception:
            time.sleep(0.3)
    raise TimeoutError("Timed out waiting for Next.js server")

def capture_visuals(
    items: list[PlacedItem],
    validation: dict[str, Any],
    out_dir: Path,
    frontend_dir: Path,
    port: int = 3121,
) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    svg_text = render_blueprint_svg(items, validation)
    svg_path = out_dir / "tqb_101_reading_hall_blueprint.svg"
    svg_path.write_text(svg_text, encoding="utf-8")

    blueprint_png = out_dir / "tqb_101_reading_hall_blueprint.png"
    floorplan_png = out_dir / "tqb_101_floorplan_ui_simulation.png"

    api_items = [it.to_api_dict() for it in items]
    poly_dicts = [{"x": x, "y": y} for x, y in TQB_101_POLYGON_NORM]
    mock_jwt = make_jwt()

    room_101 = {
        "id": "room-101",
        "code": "TQB_101",
        "name": "Phòng Đọc Lớn & Tự Học 101 (1.448,4 m²)",
        "floor": 1,
        "type": "STUDY_ROOM",
        "capacity": 450,
        "targetComfortScore": 85,
        "boundaryPolygon": poly_dicts,
    }
    mock_tel = {
        "id": "tel-101",
        "timestamp": "2026-12-02T09:00:00Z",
        "metadata": {"deviceId": "dev-101", "hardwareId": "ESP32-LIB-T1-01", "roomId": "room-101"},
        "environment": {"temperature": 24.4, "humidity": 54.0, "lux": 465},
        "acoustics": {"noiseAvg": 43.2, "noisePeak": 51.0},
        "airQuality": {"pm1_0": 8.0, "pm2_5": 13.5, "pm4_0": 15.0, "pm10": 18.0},
        "comfortScore": {"overall": 88, "grade": "Platinum", "acousticScore": 90, "airScore": 89, "thermalScore": 86, "lightScore": 88},
        "wifiRssi": -51,
    }

    proc = subprocess.Popen(
        ["./node_modules/.bin/next", "start", "-p", str(port), "-H", "127.0.0.1"],
        cwd=str(frontend_dir),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        start_new_session=True,
    )
    try:
        base_url = f"http://127.0.0.1:{port}"
        wait_for_server(f"{base_url}/login", proc)

        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path="/usr/bin/google-chrome",
                headless=True,
                args=["--no-sandbox", "--disable-gpu"],
            )

            bp_ctx = browser.new_context(viewport={"width": 1950, "height": 1520}, device_scale_factor=1)
            bp_page = bp_ctx.new_page()
            bp_page.set_content(
                f"<html><body style='margin:0;background:#F7F8F9'>{svg_text}</body></html>",
                wait_until="load",
            )
            bp_page.locator("svg").screenshot(path=str(blueprint_png))
            bp_ctx.close()

            ui_ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
            ui_ctx.add_init_script(
                "window.sessionStorage.setItem('aiot_refresh_token', 'mock-refresh');"
                "window.localStorage.setItem('aiot_locale', 'vi');"
            )
            page = ui_ctx.new_page()

            def handle_api(route: Any) -> None:
                req = route.request
                path = req.url.split("/api/v1", 1)[1].split("?")[0]

                def ok(res: Any) -> None:
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body=json.dumps({"code": 1000, "result": res}),
                    )

                if path == "/auth/refresh":
                    return ok({"token": mock_jwt, "refreshToken": "mock-refresh-2", "authenticated": True})
                if path == "/users/myInfo":
                    if not req.headers.get("authorization", "").startswith("Bearer "):
                        return route.fulfill(status=401, content_type="application/json", body='{"code":1006}')
                    return ok(
                        {
                            "id": "u-admin",
                            "username": "admin",
                            "active": True,
                            "roles": [{"name": "ADMIN", "description": "Admin", "permissions": []}],
                            "assignedZones": [],
                        }
                    )
                if path == "/rooms":
                    return ok({"content": [room_101], "page": 0, "size": 100, "totalElements": 1, "totalPages": 1, "last": True})
                if path == "/rooms/room-101":
                    return ok(room_101)
                if path == "/rooms/room-101/furniture":
                    return ok(
                        {
                            "roomId": "room-101",
                            "version": 1,
                            "updatedBy": "admin",
                            "updatedAt": "2026-12-02T09:00:00Z",
                            "items": api_items,
                            "auditHistory": [],
                        }
                    )
                if path.endswith("/furniture"):
                    return ok({"roomId": "other", "version": 1, "items": [], "auditHistory": []})
                if path == "/telemetry/room/room-101/latest":
                    return ok(mock_tel)
                if path == "/devices":
                    return ok(
                        {
                            "content": [
                                {
                                    "id": "dev-101",
                                    "name": "Cảm biến T1-101",
                                    "hardwareId": "ESP32-LIB-T1-01",
                                    "zoneId": "ZONE_HALL",
                                    "roomId": "room-101",
                                    "posX": 0.50,
                                    "posY": 0.56,
                                    "deviceType": "ESP32_MULTI_SENSOR",
                                    "active": True,
                                    "online": True,
                                    "connectionState": "ONLINE",
                                    "lastSeenAt": "2026-12-02T09:00:00Z",
                                    "lastOfflineAt": None,
                                }
                            ],
                            "page": 0,
                            "size": 100,
                            "totalElements": 1,
                            "totalPages": 1,
                            "last": True,
                        }
                    )
                if path == "/alerts/unread-count":
                    return ok(0)
                if path == "/alerts":
                    return ok({"content": [], "page": 0, "size": 10, "totalElements": 0, "totalPages": 1, "last": True})
                return ok({})

            page.route("**/api/v1/**", handle_api)
            page.goto(f"{base_url}/floorplan?floor=1&roomId=room-101", wait_until="networkidle")
            page.get_by_test_id("room-detail-drawer").wait_for(state="visible", timeout=15000)
            zoom_btn = page.get_by_test_id("room-detail-drawer").get_by_role("button", name="Phóng to")
            if zoom_btn.count() > 0:
                zoom_btn.click()
                page.wait_for_timeout(700)
            page.evaluate("() => document.fonts.ready")
            page.wait_for_timeout(500)
            page.screenshot(path=str(floorplan_png), full_page=False)
            ui_ctx.close()
            browser.close()
    finally:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            proc.wait(timeout=5)
        except Exception:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except Exception:
                pass

    return blueprint_png, floorplan_png

def main() -> int:
    parser = argparse.ArgumentParser(description="Generate & simulate 24-desk reading hall layout in TQB_101.")
    parser.add_argument(
        "--output-dir",
        default=str(Path(__file__).resolve().parent / "output"),
        help="Output directory for JSON payload and rendered PNG screenshots",
    )
    parser.add_argument("--port", type=int, default=3121, help="Isolated port for live UI capture")
    args = parser.parse_args()

    items = generate_reading_hall_layout()
    validation = validate_layout(items)
    print("VALIDATION:", json.dumps(validation, ensure_ascii=False))
    if not validation["valid"]:
        raise SystemExit("Layout failed geometry validation!")

    out_dir = Path(args.output_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    payload_path = out_dir / "tqb_101_furniture_payload.json"
    payload = {
        "expectedVersion": 1,
        "changeNote": "Bố trí 24 bàn dài 10m (cách nhau 1m) + 48 ghế dài 2 bên + 8 dãy giá sách + 1 bàn thủ thư tại TQB_101",
        "items": [it.to_api_dict() for it in items],
    }
    payload_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"PAYLOAD_JSON={payload_path}")

    repo_root = Path(__file__).resolve().parents[2]
    bp_png, ui_png = capture_visuals(items, validation, out_dir, repo_root / "frontend", port=args.port)
    print(f"BLUEPRINT_PNG={bp_png}")
    print(f"FLOORPLAN_UI_PNG={ui_png}")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
