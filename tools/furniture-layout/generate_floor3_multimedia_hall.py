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

BUILDING_WIDTH_M = 76.0
BUILDING_DEPTH_M = 57.2
STRUCTURAL_COLUMN_SIZE_M = 0.60
GEOMETRY_EPS = 1e-4

TQB_301_POLYGON_NORM: list[tuple[float, float]] = [
    (0.301, 0.008),
    (0.699, 0.008),
    (0.699, 0.194),
    (0.654, 0.194),
    (0.654, 0.320),
    (0.346, 0.320),
    (0.346, 0.194),
    (0.301, 0.194),
]

TQB_301_COLUMNS_NORM: list[tuple[float, float]] = [
    (0.399, 0.032),
    (0.500, 0.032),
    (0.600, 0.032),
    (0.399, 0.186),
    (0.500, 0.186),
    (0.600, 0.186),
]

TQB_301_DOOR_NORM: tuple[float, float] = (0.430, 0.320)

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

    @property
    def x_norm(self) -> float:
        return round(self.cx_m / BUILDING_WIDTH_M, 5)

    @property
    def y_norm(self) -> float:
        return round(self.cy_m / BUILDING_DEPTH_M, 5)

    def obb_corners_m(self) -> list[tuple[float, float]]:
        hw = self.width_m * 0.5
        hd = self.depth_m * 0.5
        rad = math.radians(self.rotation_deg)
        ux, uy = math.cos(rad), math.sin(rad)
        vx, vy = -math.sin(rad), math.cos(rad)
        return [
            (self.cx_m - hw * ux - hd * vx, self.cy_m - hw * uy - hd * vy),
            (self.cx_m + hw * ux - hd * vx, self.cy_m + hw * uy - hd * vy),
            (self.cx_m + hw * ux + hd * vx, self.cy_m + hw * uy + hd * vy),
            (self.cx_m - hw * ux + hd * vx, self.cy_m - hw * uy + hd * vy),
        ]

    def to_api_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "typeId": self.type_id,
            "label": self.label,
            "x": self.x_norm,
            "y": self.y_norm,
            "widthM": round(self.width_m, 3),
            "depthM": round(self.depth_m, 3),
            "rotationDeg": self.rotation_deg,
            "locked": self.locked,
        }

def norm_to_m(pt: tuple[float, float]) -> tuple[float, float]:
    return (pt[0] * BUILDING_WIDTH_M, pt[1] * BUILDING_DEPTH_M)

def point_on_segment_m(p: tuple[float, float], a: tuple[float, float], b: tuple[float, float]) -> bool:
    cross = abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]))
    if cross > 1e-3:
        return False
    min_x, max_x = min(a[0], b[0]) - 1e-3, max(a[0], b[0]) + 1e-3
    min_y, max_y = min(a[1], b[1]) - 1e-3, max(a[1], b[1]) + 1e-3
    return min_x <= p[0] <= max_x and min_y <= p[1] <= max_y

def point_in_polygon_m(p: tuple[float, float], poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    for i in range(n):
        a = poly[i]
        b = poly[(i + 1) % n]
        if point_on_segment_m(p, a, b):
            return True
        if (a[1] > p[1]) != (b[1] > p[1]):
            x_int = a[0] + (p[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
            if p[0] < x_int:
                inside = not inside
    return inside

def polygons_overlap_sat(a: list[tuple[float, float]], b: list[tuple[float, float]], eps: float = 1e-3) -> bool:
    for poly in (a, b):
        n = len(poly)
        for i in range(n):
            p1 = poly[i]
            p2 = poly[(i + 1) % n]
            ax, ay = -(p2[1] - p1[1]), p2[0] - p1[0]
            length = math.hypot(ax, ay)
            if length < GEOMETRY_EPS:
                continue
            ax /= length
            ay /= length
            proj_a = [p[0] * ax + p[1] * ay for p in a]
            proj_b = [p[0] * ax + p[1] * ay for p in b]
            if max(proj_a) <= min(proj_b) + eps or max(proj_b) <= min(proj_a) + eps:
                return False
    return True

def build_tqb_301_layout() -> list[PlacedItem]:
    items: list[PlacedItem] = []

    desk_len_m = 3.60
    desk_depth_m = 0.80
    bench_len_m = 3.60
    bench_depth_m = 0.40
    bench_gap_m = 0.08
    bench_offset_x = desk_depth_m * 0.5 + bench_gap_m + bench_depth_m * 0.5

    desk_xs = [27.20, 32.60, 35.72, 40.28, 43.36, 48.80]
    desk_row_ys = [2.95, 8.05]

    desk_idx = 0
    for row_idx, cy in enumerate(desk_row_ys, start=1):
        for col_idx, cx in enumerate(desk_xs, start=1):
            desk_idx += 1
            code = f"{desk_idx:02d}"
            items.append(
                PlacedItem(
                    id=f"desk-{code}",
                    type_id="DESK",
                    label=f"Bàn đọc {code}",
                    cx_m=cx,
                    cy_m=cy,
                    width_m=desk_len_m,
                    depth_m=desk_depth_m,
                    rotation_deg=90.0,
                )
            )
            items.append(
                PlacedItem(
                    id=f"bench-{code}-w",
                    type_id="BENCH",
                    label=f"Ghế dài {code}T",
                    cx_m=cx - bench_offset_x,
                    cy_m=cy,
                    width_m=bench_len_m,
                    depth_m=bench_depth_m,
                    rotation_deg=90.0,
                )
            )
            items.append(
                PlacedItem(
                    id=f"bench-{code}-e",
                    type_id="BENCH",
                    label=f"Ghế dài {code}Đ",
                    cx_m=cx + bench_offset_x,
                    cy_m=cy,
                    width_m=bench_len_m,
                    depth_m=bench_depth_m,
                    rotation_deg=90.0,
                )
            )

    pc_width_m = 1.20
    pc_depth_m = 0.70
    wall_west_x = 0.301 * BUILDING_WIDTH_M
    wall_east_x = 0.699 * BUILDING_WIDTH_M
    pc_west_x = wall_west_x + 0.15 + pc_depth_m * 0.5
    pc_east_x = wall_east_x - 0.15 - pc_depth_m * 0.5
    pc_ys = [2.48, 4.13, 5.78, 7.43, 9.08]

    for idx, py in enumerate(pc_ys, start=1):
        items.append(
            PlacedItem(
                id=f"pc-{idx:02d}",
                type_id="PC_TERMINAL",
                label=f"Máy tính {idx:02d}",
                cx_m=pc_west_x,
                cy_m=py,
                width_m=pc_width_m,
                depth_m=pc_depth_m,
                rotation_deg=90.0,
            )
        )
    for idx, py in enumerate(pc_ys, start=6):
        items.append(
            PlacedItem(
                id=f"pc-{idx:02d}",
                type_id="PC_TERMINAL",
                label=f"Máy tính {idx:02d}",
                cx_m=pc_east_x,
                cy_m=py,
                width_m=pc_width_m,
                depth_m=pc_depth_m,
                rotation_deg=270.0,
            )
        )

    shelf_w_m = 4.80
    shelf_d_m = 0.55
    shelf_ys = [12.40, 13.95, 15.50, 17.05]
    shelf_xs = [29.30, 46.70]

    shelf_idx = 0
    for sx in shelf_xs:
        for sy in shelf_ys:
            shelf_idx += 1
            items.append(
                PlacedItem(
                    id=f"shelf-{shelf_idx:02d}",
                    type_id="BOOKSHELF",
                    label=f"Giá sách {shelf_idx:02d}",
                    cx_m=sx,
                    cy_m=sy,
                    width_m=shelf_w_m,
                    depth_m=shelf_d_m,
                    rotation_deg=0.0,
                )
            )

    items.append(
        PlacedItem(
            id="librarian-counter-01",
            type_id="COUNTER",
            label="Bàn thủ thư 301",
            cx_m=38.00,
            cy_m=15.80,
            width_m=3.60,
            depth_m=0.90,
            rotation_deg=0.0,
        )
    )

    return items

def validate_layout(items: list[PlacedItem]) -> dict[str, Any]:
    poly_m = [norm_to_m(p) for p in TQB_301_POLYGON_NORM]
    col_boxes = []
    half_c = STRUCTURAL_COLUMN_SIZE_M * 0.5
    for col_norm in TQB_301_COLUMNS_NORM:
        cx, cy = norm_to_m(col_norm)
        col_boxes.append(
            [
                (cx - half_c, cy - half_c),
                (cx + half_c, cy - half_c),
                (cx + half_c, cy + half_c),
                (cx - half_c, cy + half_c),
            ]
        )

    out_of_bounds: list[str] = []
    column_hits: list[str] = []
    overlaps: list[tuple[str, str]] = []
    obbs = [it.obb_corners_m() for it in items]

    for idx, it in enumerate(items):
        if not all(point_in_polygon_m(pt, poly_m) for pt in obbs[idx]):
            out_of_bounds.append(it.id)
        for cbox in col_boxes:
            if polygons_overlap_sat(obbs[idx], cbox, eps=1e-3):
                column_hits.append(it.id)
                break

    for i in range(len(items)):
        for j in range(i + 1, len(items)):
            if polygons_overlap_sat(obbs[i], obbs[j], eps=1e-3):
                overlaps.append((items[i].id, items[j].id))

    counts: dict[str, int] = {}
    for it in items:
        counts[it.type_id] = counts.get(it.type_id, 0) + 1

    return {
        "valid": not out_of_bounds and not column_hits and not overlaps,
        "totalItems": len(items),
        "counts": counts,
        "outOfBounds": out_of_bounds,
        "columnHits": column_hits,
        "overlaps": overlaps,
    }

def render_blueprint_svg(items: list[PlacedItem], validation: dict[str, Any]) -> str:
    poly_m = [norm_to_m(p) for p in TQB_301_POLYGON_NORM]
    min_x = min(p[0] for p in poly_m)
    max_x = max(p[0] for p in poly_m)
    min_y = min(p[1] for p in poly_m)
    max_y = max(p[1] for p in poly_m)

    scale = 44.0
    pad_left = 108
    pad_top = 136
    pad_bottom = 90
    panel_w = 450

    room_w_px = (max_x - min_x) * scale
    room_h_px = (max_y - min_y) * scale
    svg_w = int(pad_left + room_w_px + 54 + panel_w + 40)
    svg_h = int(pad_top + room_h_px + pad_bottom)

    def tx(xm: float) -> float:
        return pad_left + (xm - min_x) * scale

    def ty(ym: float) -> float:
        return pad_top + (ym - min_y) * scale

    parts: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{svg_w}" height="{svg_h}" viewBox="0 0 {svg_w} {svg_h}" style="font-family: Inter, system-ui, sans-serif; background:#F7F8F9;">',
        "<defs>",
        '<pattern id="grid1m" width="44" height="44" patternUnits="userSpaceOnUse">',
        '<path d="M 44 0 L 0 0 0 44" fill="none" stroke="#E5E9EE" stroke-width="1"/>',
        "</pattern>",
        "</defs>",
        f'<rect x="0" y="0" width="{svg_w}" height="{svg_h}" fill="#F7F8F9"/>',
        f'<text x="{pad_left}" y="50" font-size="27" font-weight="700" fill="#1F2933">Mô phỏng Phòng Đa Phương Tiện &amp; Đọc Sách — TQB_301 (Tầng 3 · 570,57 m²)</text>',
        f'<text x="{pad_left}" y="80" font-size="15.5" fill="#5B6770">Tỷ lệ thực 1:100 · 12 bàn dọc (3,6×0,8 m) · 24 ghế dài dọc · 8 giá sách ngang (4,8×0,55 m) · 1 bàn thủ thư · 10 máy tính cạnh tường · 0 va chạm</text>',
    ]

    poly_pts = " ".join(f"{tx(x):.1f},{ty(y):.1f}" for x, y in poly_m)
    parts.append(
        f'<rect x="{pad_left}" y="{pad_top}" width="{room_w_px:.1f}" height="{room_h_px:.1f}" fill="url(#grid1m)"/>'
    )
    parts.append(
        f'<polygon points="{poly_pts}" fill="#FFFFFF" stroke="#2F5D7C" stroke-width="3.2" stroke-linejoin="miter"/>'
    )

    parts.append(
        f'<rect x="{tx(24.3):.1f}" y="{ty(4.85):.1f}" width="{(51.7 - 24.3) * scale:.1f}" height="{1.30 * scale:.1f}" rx="4" fill="#F1F5F9" opacity="0.72"/>'
    )
    parts.append(
        f'<text x="{tx(38.0):.1f}" y="{ty(5.53):.1f}" text-anchor="middle" font-size="13.5" font-weight="600" fill="#475569">HÀNH LANG NGANG TRUNG TÂM (RỘNG 1,50 m)</text>'
    )

    dx, dy = norm_to_m(TQB_301_DOOR_NORM)
    parts.append(
        f'<line x1="{tx(dx - 0.9):.1f}" y1="{ty(dy):.1f}" x2="{tx(dx + 0.9):.1f}" y2="{ty(dy):.1f}" stroke="#FFFFFF" stroke-width="6"/>'
    )
    parts.append(
        f'<path d="M {tx(dx - 0.9):.1f} {ty(dy):.1f} A {0.9 * scale:.1f} {0.9 * scale:.1f} 0 0 1 {tx(dx):.1f} {ty(dy - 0.9):.1f}" fill="none" stroke="#2F5D7C" stroke-width="1.6" stroke-dasharray="4 3"/>'
    )
    parts.append(
        f'<path d="M {tx(dx + 0.9):.1f} {ty(dy):.1f} A {0.9 * scale:.1f} {0.9 * scale:.1f} 0 0 0 {tx(dx):.1f} {ty(dy - 0.9):.1f}" fill="none" stroke="#2F5D7C" stroke-width="1.6" stroke-dasharray="4 3"/>'
    )
    parts.append(
        f'<text x="{tx(dx):.1f}" y="{ty(dy) + 22:.1f}" text-anchor="middle" font-size="13" font-weight="600" fill="#2F5D7C">CỬA VÀO CHÍNH (1,8 m)</text>'
    )

    for it in items:
        cx, cy = tx(it.cx_m), ty(it.cy_m)
        w = it.width_m * scale
        h = it.depth_m * scale
        hw, hh = w * 0.5, h * 0.5
        parts.append(f'<g transform="translate({cx:.1f},{cy:.1f}) rotate({it.rotation_deg:.1f})">')
        if it.type_id == "DESK":
            parts.append(
                f'<rect x="{-hw:.1f}" y="{-hh:.1f}" width="{w:.1f}" height="{h:.1f}" rx="3" fill="#F1F5F9" stroke="#334155" stroke-width="1.5"/>'
            )
            parts.append(
                f'<line x1="{-hw + 4:.1f}" y1="0" x2="{hw - 4:.1f}" y2="0" stroke="#94A3B8" stroke-width="1" stroke-dasharray="4 3"/>'
            )
            code = it.id.replace("desk-", "B")
            parts.append(
                f'<text x="0" y="4" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1E293B" transform="rotate(-90)">{code}</text>'
            )
        elif it.type_id == "BENCH":
            parts.append(
                f'<rect x="{-hw:.1f}" y="{-hh:.1f}" width="{w:.1f}" height="{h:.1f}" rx="2.5" fill="#DCEBF7" stroke="#2F5D7C" stroke-width="1.15"/>'
            )
            for s in range(1, 5):
                lx = -hw + s * (w / 5.0)
                parts.append(
                    f'<line x1="{lx:.1f}" y1="{-hh + 2:.1f}" x2="{lx:.1f}" y2="{hh - 2:.1f}" stroke="#2F5D7C" stroke-opacity="0.32" stroke-width="0.9"/>'
                )
        elif it.type_id == "BOOKSHELF":
            parts.append(
                f'<rect x="{-hw:.1f}" y="{-hh:.1f}" width="{w:.1f}" height="{h:.1f}" rx="2.5" fill="#EFE6D8" stroke="#8B5E34" stroke-width="1.6"/>'
            )
            parts.append(
                f'<line x1="{-hw + 3:.1f}" y1="0" x2="{hw - 3:.1f}" y2="0" stroke="#8B5E34" stroke-opacity="0.65" stroke-width="1.1"/>'
            )
            for s in range(1, 6):
                lx = -hw + s * (w / 6.0)
                parts.append(
                    f'<line x1="{lx:.1f}" y1="{-hh + 2:.1f}" x2="{lx:.1f}" y2="{hh - 2:.1f}" stroke="#8B5E34" stroke-opacity="0.35" stroke-width="0.8"/>'
                )
            parts.append(
                f'<text x="0" y="4" text-anchor="middle" font-size="11" font-weight="600" fill="#5C3A1B">{it.label}</text>'
            )
        elif it.type_id == "COUNTER":
            parts.append(
                f'<rect x="{-hw:.1f}" y="{-hh:.1f}" width="{w:.1f}" height="{h:.1f}" rx="6" fill="#D6E8F5" stroke="#1E4E6E" stroke-width="2.1"/>'
            )
            parts.append(
                f'<rect x="{-hw + 8:.1f}" y="{-hh + 5:.1f}" width="{w - 16:.1f}" height="8" rx="2" fill="#2F5D7C" opacity="0.28"/>'
            )
            parts.append(
                f'<text x="0" y="7" text-anchor="middle" font-size="13" font-weight="700" fill="#0F2D42">Bàn thủ thư</text>'
            )
        elif it.type_id == "PC_TERMINAL":
            parts.append(
                f'<rect x="{-hw:.1f}" y="{-hh:.1f}" width="{w:.1f}" height="{h:.1f}" rx="3" fill="#E6F4EA" stroke="#2F6F4E" stroke-width="1.5"/>'
            )
            parts.append(
                f'<rect x="{-11:.1f}" y="{hh - 9:.1f}" width="22" height="5.5" rx="1.5" fill="#1E4631"/>'
            )
            parts.append(
                f'<rect x="{-9:.1f}" y="{-hh + 6:.1f}" width="18" height="5" rx="1" fill="#2F6F4E" opacity="0.45"/>'
            )
            num = it.id.replace("pc-", "PC")
            text_rot = -90 if abs(it.rotation_deg - 90.0) < 1 else 90
            label_y = -hh - 15.0
            parts.append(
                f'<text x="0" y="{label_y:.1f}" text-anchor="middle" dominant-baseline="middle" font-size="10.5" font-weight="700" fill="#1E4631" transform="rotate({text_rot} 0 {label_y:.1f})">{num}</text>'
            )
        parts.append("</g>")

    col_px = STRUCTURAL_COLUMN_SIZE_M * scale
    for col_norm in TQB_301_COLUMNS_NORM:
        cx, cy = norm_to_m(col_norm)
        x0, y0 = tx(cx) - col_px * 0.5, ty(cy) - col_px * 0.5
        parts.append(
            f'<rect x="{x0:.1f}" y="{y0:.1f}" width="{col_px:.1f}" height="{col_px:.1f}" fill="#FFF7ED" stroke="#B45309" stroke-width="2"/>'
        )
        parts.append(
            f'<line x1="{x0:.1f}" y1="{y0:.1f}" x2="{x0 + col_px:.1f}" y2="{y0 + col_px:.1f}" stroke="#B45309" stroke-width="1.4"/>'
        )
        parts.append(
            f'<line x1="{x0 + col_px:.1f}" y1="{y0:.1f}" x2="{x0:.1f}" y2="{y0 + col_px:.1f}" stroke="#B45309" stroke-width="1.4"/>'
        )

    dim_x = pad_left - 34
    y_d1, y_d2 = ty(1.15), ty(4.75)
    parts.append(f'<line x1="{dim_x}" y1="{y_d1:.1f}" x2="{dim_x}" y2="{y_d2:.1f}" stroke="#2F5D7C" stroke-width="1.8"/>')
    parts.append(f'<line x1="{dim_x - 6}" y1="{y_d1:.1f}" x2="{dim_x + 6}" y2="{y_d1:.1f}" stroke="#2F5D7C" stroke-width="1.8"/>')
    parts.append(f'<line x1="{dim_x - 6}" y1="{y_d2:.1f}" x2="{dim_x + 6}" y2="{y_d2:.1f}" stroke="#2F5D7C" stroke-width="1.8"/>')
    parts.append(
        f'<text x="{dim_x - 14}" y="{(y_d1 + y_d2) * 0.5:.1f}" text-anchor="middle" font-size="13.5" font-weight="600" fill="#2F5D7C" transform="rotate(-90 {dim_x - 14} {(y_d1 + y_d2) * 0.5:.1f})">Bàn dọc 3,6 m</text>'
    )

    parts.append(
        f'<text x="{tx(38.0):.1f}" y="{pad_top - 18:.1f}" text-anchor="middle" font-size="14" font-weight="600" fill="#1F2933">Chiều rộng phòng TQB_301: 30,25 m · 5 PC sát tường Tây + 12 bàn dọc (4 nhịp cột) + 5 PC sát tường Đông</text>'
    )

    px0 = pad_left + room_w_px + 42
    py0 = pad_top
    parts.append(
        f'<rect x="{px0:.1f}" y="{py0:.1f}" width="{panel_w:.1f}" height="{room_h_px:.1f}" rx="8" fill="#FFFFFF" stroke="#E3E7EA" stroke-width="1.5"/>'
    )
    lx = px0 + 26
    parts.append(f'<text x="{lx:.1f}" y="{py0 + 38:.1f}" font-size="19.5" font-weight="700" fill="#1F2933">Thông số mô phỏng TQB_301</text>')

    specs = [
        ("Phòng được chọn", "TQB_301 · Tầng 3 (Multimedia 301)"),
        ("Diện tích thực tế", "570,57 m² (30,25 × 17,85 m)"),
        ("Bàn đọc (chiều dọc)", "12 bàn · 3,60 × 0,80 m (xoay 90°)"),
        ("Ghế dài (chiều dọc)", "24 ghế · 3,60 × 0,40 m (2 bên mỗi bàn)"),
        ("Giá sách (chiều ngang)", "8 dãy · 4,80 × 0,55 m (lối đi 1,0 m)"),
        ("Máy tính cạnh tường", "10 trạm PC · 1,20 × 0,70 m (5 Tây + 5 Đông)"),
        ("Bàn thủ thư", "1 quầy · 3,60 × 0,90 m (khu kiểm soát cửa)"),
        ("Kiểm toán va chạm", "Hợp lệ · 0 chồng lấn · 0 đè cột · 0 vượt tường"),
    ]
    cur_y = py0 + 72
    for label, val in specs:
        parts.append(f'<text x="{lx:.1f}" y="{cur_y:.1f}" font-size="13.5" fill="#5B6770">{label}</text>')
        parts.append(f'<text x="{lx:.1f}" y="{cur_y + 19:.1f}" font-size="14.5" font-weight="600" fill="#1F2933">{val}</text>')
        cur_y += 49

    cur_y += 8
    parts.append(f'<line x1="{lx:.1f}" y1="{cur_y:.1f}" x2="{px0 + panel_w - 26:.1f}" y2="{cur_y:.1f}" stroke="#E3E7EA" stroke-width="1.5"/>')
    cur_y += 32
    parts.append(f'<text x="{lx:.1f}" y="{cur_y:.1f}" font-size="17.5" font-weight="700" fill="#1F2933">Chú giải ký hiệu</text>')
    cur_y += 28

    legend_items = [
        ("#F1F5F9", "#334155", "Bàn đọc dọc 3,6 × 0,8 m (12 bàn)"),
        ("#DCEBF7", "#2F5D7C", "Ghế dài dọc 3,6 × 0,4 m (24 ghế)"),
        ("#E6F4EA", "#2F6F4E", "Trạm máy tính sát tường 1,2 × 0,7 m (10 máy)"),
        ("#EFE6D8", "#8B5E34", "Giá sách ngang 4,8 × 0,55 m (8 dãy)"),
        ("#D6E8F5", "#1E4E6E", "Bàn thủ thư kiểm soát 3,6 × 0,9 m (1 bàn)"),
        ("#FFF7ED", "#B45309", "Cột kết cấu BTCT 0,6 × 0,6 m (6 cột)"),
    ]
    for fill, stroke, text in legend_items:
        parts.append(
            f'<rect x="{lx:.1f}" y="{cur_y - 13:.1f}" width="24" height="17" rx="3" fill="{fill}" stroke="{stroke}" stroke-width="1.6"/>'
        )
        parts.append(f'<text x="{lx + 34:.1f}" y="{cur_y:.1f}" font-size="13.5" fill="#1F2933">{text}</text>')
        cur_y += 33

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
    port: int = 3123,
) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    svg_text = render_blueprint_svg(items, validation)
    svg_path = out_dir / "tqb_301_multimedia_blueprint.svg"
    svg_path.write_text(svg_text, encoding="utf-8")

    blueprint_png = out_dir / "tqb_301_multimedia_blueprint.png"
    floorplan_png = out_dir / "tqb_301_floorplan_ui_simulation.png"

    api_items = [it.to_api_dict() for it in items]
    poly_dicts = [{"x": x, "y": y} for x, y in TQB_301_POLYGON_NORM]
    mock_jwt = make_jwt()

    room_301 = {
        "id": "room-301",
        "code": "TQB_301",
        "name": "Phòng Đa Phương Tiện (Multimedia 301)",
        "floor": 3,
        "type": "STUDY_ROOM",
        "capacity": 200,
        "targetComfortScore": 85,
        "boundaryPolygon": poly_dicts,
    }
    mock_tel = {
        "id": "tel-301",
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "metadata": {"deviceId": "dev-301", "hardwareId": "ESP32-LIB-T3-01", "roomId": "room-301"},
        "environment": {"temperature": 23.6, "humidity": 52.0, "lux": 480},
        "acoustics": {"noiseAvg": 41.5, "noisePeak": 48.2},
        "airQuality": {"pm1_0": 7.5, "pm2_5": 11.8, "pm4_0": 13.4, "pm10": 16.0},
        "comfortScore": {"overall": 91, "grade": "Platinum", "acousticScore": 92, "airScore": 91, "thermalScore": 90, "lightScore": 90},
        "wifiRssi": -49,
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

            bp_ctx = browser.new_context(viewport={"width": 1950, "height": 1100}, device_scale_factor=1)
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
                            "email": "admin@tqb.hust.edu.vn",
                            "fullName": "Quản trị hệ thống",
                            "active": True,
                            "roles": [{"name": "ADMIN", "description": "Admin", "permissions": []}],
                            "assignedZones": [],
                        }
                    )
                if path == "/rooms":
                    return ok({"content": [room_301], "page": 0, "size": 100, "totalElements": 1, "totalPages": 1, "last": True})
                if path == "/rooms/room-301":
                    return ok(room_301)
                if path == "/rooms/room-301/furniture":
                    return ok(
                        {
                            "roomId": "room-301",
                            "version": 1,
                            "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                            "updatedBy": "admin",
                            "items": api_items,
                            "auditHistory": [],
                        }
                    )
                if path.endswith("/furniture"):
                    return ok({"roomId": "other", "version": 1, "items": [], "auditHistory": []})
                if path == "/devices":
                    return ok(
                        {
                            "content": [
                                {
                                    "id": "dev-301",
                                    "hardwareId": "ESP32-LIB-T3-01",
                                    "name": "Cảm biến P.301 Trung tâm",
                                    "roomId": "room-301",
                                    "zoneId": "ZONE_A",
                                    "deviceType": "ESP32_MULTI_SENSOR",
                                    "active": True,
                                    "connectionState": "ONLINE",
                                    "online": True,
                                    "posX": 0.50,
                                    "posY": 0.095,
                                    "lastSeenAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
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
                if path == "/telemetry/latest":
                    return ok([mock_tel])
                if path == "/telemetry/room/room-301/latest":
                    return ok(mock_tel)
                if path.startswith("/telemetry/history"):
                    return ok([mock_tel])
                if path == "/alerts/unread-count":
                    return ok(0)
                if path.startswith("/alerts"):
                    return ok({"content": [], "page": 0, "size": 20, "totalElements": 0, "totalPages": 1, "last": True})
                return ok({})

            page.route("**/api/v1/**", handle_api)
            page.route("**/ws/**", lambda r: r.abort())

            page.goto(f"{base_url}/floorplan?floor=3&roomId=room-301", wait_until="networkidle")
            page.get_by_test_id("room-detail-drawer").wait_for(state="visible", timeout=15000)
            page.wait_for_selector('[data-testid="furniture-architectural-layer"]', timeout=15000)
            zoom_btn = page.get_by_test_id("room-detail-drawer").get_by_role("button", name="Phóng to")
            if zoom_btn.count() > 0:
                zoom_btn.click()
                page.wait_for_timeout(700)
            page.evaluate("() => document.fonts.ready")
            page.wait_for_timeout(600)
            page.screenshot(path=str(floorplan_png), full_page=False)
            ui_ctx.close()
            browser.close()
    finally:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except Exception:
            proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()

    return blueprint_png, floorplan_png

def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Floor 3 TQB_301 Multimedia Reading Hall layout & visuals.")
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("tools/furniture-layout/output_floor3"),
        help="Output directory for JSON payload, blueprint SVG/PNG, and Floorplan UI screenshot.",
    )
    parser.add_argument("--port", type=int, default=3123, help="Local port for Next.js preview capture.")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parents[2]
    frontend_dir = repo_root / "frontend"

    items = build_tqb_301_layout()
    validation = validate_layout(items)
    print("VALIDATION:", json.dumps(validation, ensure_ascii=False))
    if not validation["valid"]:
        raise SystemExit(f"Layout validation failed: {validation}")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    payload = {
        "roomId": "room-301",
        "roomCode": "TQB_301",
        "roomName": "Phòng Đa Phương Tiện (Multimedia 301)",
        "floor": 3,
        "areaM2": 570.57,
        "validation": validation,
        "items": [it.to_api_dict() for it in items],
    }
    payload_path = args.output_dir / "tqb_301_furniture_payload.json"
    payload_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

    blueprint_png, floorplan_png = capture_visuals(
        items=items,
        validation=validation,
        out_dir=args.output_dir,
        frontend_dir=frontend_dir,
        port=args.port,
    )
    print(f"PAYLOAD_JSON={payload_path}")
    print(f"BLUEPRINT_PNG={blueprint_png}")
    print(f"FLOORPLAN_UI_PNG={floorplan_png}")

if __name__ == "__main__":
    main()
