#!/usr/bin/env python3
import argparse
from pathlib import Path
import pymupdf

SVG_WIDTH = 1000.0
SVG_HEIGHT = 752.6
SVG_CENTER_X = 499.8
SVG_CENTER_Y = 355.6
PDF_TO_SVG_SCALE = 0.4310345

LAYER_STYLES = [
    ("9", 'fill="none" stroke="#94A3B8" stroke-width="0.65" opacity="0.85"'),
    ("11111111", 'fill="none" stroke="#64748B" stroke-width="0.5" opacity="0.65"'),
    ("NETTHAY", 'fill="none" stroke="#475569" stroke-width="0.45" opacity="0.55"'),
    ("DO", 'fill="none" stroke="#64748B" stroke-width="0.5" opacity="0.6"'),
    ("MAY", 'fill="none" stroke="#64748B" stroke-width="0.5" opacity="0.6"'),
    ("NOITHAT", 'fill="none" stroke="#64748B" stroke-width="0.45" opacity="0.6"'),
    ("THANG", 'fill="none" stroke="#94A3B8" stroke-width="0.65" opacity="0.85"'),
    ("CUA", 'fill="none" stroke="#94A3B8" stroke-width="0.6" opacity="0.8"'),
    ("TUONG", 'fill="none" stroke="#CBD5E1" stroke-width="0.95" opacity="0.95"'),
    ("BTCT", 'fill="rgba(226,232,240,0.18)" stroke="#E2E8F0" stroke-width="1.2" opacity="0.95"'),
]

ALLOWED_LAYERS = {name for name, _ in LAYER_STYLES}


def fmt(val: float) -> str:
    s = f"{val:.1f}"
    return s[:-2] if s.endswith(".0") else s


def find_page_center(page: pymupdf.Page) -> tuple[float, float]:
    rot = page.rotation_matrix
    xs, ys = [], []
    for d in page.get_drawings(extended=True):
        if (d.get("layer") or "") != "BTCT":
            continue
        r = d.get("rect")
        if not r or r.is_empty:
            continue
        rr = r * rot
        if rr.y1 > 2080 or rr.x0 < 300 or rr.x1 > 3050:
            continue
        xs.extend([rr.x0, rr.x1])
        ys.extend([rr.y0, rr.y1])
    return ((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5)


def extract_floor_svg(doc: pymupdf.Document, page_index: int) -> str:
    page = doc[page_index]
    rot = page.rotation_matrix
    cx, cy = find_page_center(page)

    def to_svg(pt: pymupdf.Point) -> tuple[float, float]:
        rp = pt * rot
        sx = SVG_CENTER_X + (rp.x - cx) * PDF_TO_SVG_SCALE
        sy = SVG_CENTER_Y + (rp.y - cy) * PDF_TO_SVG_SCALE
        return (sx, sy)

    layer_paths: dict[str, list[str]] = {name: [] for name, _ in LAYER_STYLES}

    for d in page.get_drawings(extended=True):
        layer = d.get("layer") or ""
        if layer not in ALLOWED_LAYERS:
            continue
        rect = d.get("rect")
        if rect is None:
            continue
        rr = rect * rot
        if rr.y1 > 1925 or rr.x0 < 250 or rr.x1 > 3120 or rr.y0 < 120:
            continue

        segs: list[str] = []
        last_pt: tuple[float, float] | None = None
        for item in d.get("items") or []:
            op = item[0]
            if op == "l":
                p1 = to_svg(item[1])
                p2 = to_svg(item[2])
                if not (-5 <= p1[0] <= 1005 and -5 <= p1[1] <= 715 and -5 <= p2[0] <= 1005 and -5 <= p2[1] <= 715):
                    continue
                if last_pt is None or abs(last_pt[0] - p1[0]) > 0.15 or abs(last_pt[1] - p1[1]) > 0.15:
                    segs.append(f"M{fmt(p1[0])} {fmt(p1[1])}L{fmt(p2[0])} {fmt(p2[1])}")
                else:
                    segs.append(f"L{fmt(p2[0])} {fmt(p2[1])}")
                last_pt = p2
            elif op == "re":
                r = item[1]
                c1 = to_svg(pymupdf.Point(r.x0, r.y0))
                c2 = to_svg(pymupdf.Point(r.x1, r.y0))
                c3 = to_svg(pymupdf.Point(r.x1, r.y1))
                c4 = to_svg(pymupdf.Point(r.x0, r.y1))
                if not all(-5 <= c[0] <= 1005 and -5 <= c[1] <= 715 for c in (c1, c2, c3, c4)):
                    continue
                segs.append(
                    f"M{fmt(c1[0])} {fmt(c1[1])}L{fmt(c2[0])} {fmt(c2[1])}L{fmt(c3[0])} {fmt(c3[1])}L{fmt(c4[0])} {fmt(c4[1])}Z"
                )
                last_pt = c1
            elif op == "c":
                p1 = to_svg(item[1])
                p2 = to_svg(item[2])
                p3 = to_svg(item[3])
                p4 = to_svg(item[4])
                if not all(-5 <= c[0] <= 1005 and -5 <= c[1] <= 715 for c in (p1, p4)):
                    continue
                if last_pt is None or abs(last_pt[0] - p1[0]) > 0.15 or abs(last_pt[1] - p1[1]) > 0.15:
                    segs.append(
                        f"M{fmt(p1[0])} {fmt(p1[1])}C{fmt(p2[0])} {fmt(p2[1])} {fmt(p3[0])} {fmt(p3[1])} {fmt(p4[0])} {fmt(p4[1])}"
                    )
                else:
                    segs.append(
                        f"C{fmt(p2[0])} {fmt(p2[1])} {fmt(p3[0])} {fmt(p3[1])} {fmt(p4[0])} {fmt(p4[1])}"
                    )
                last_pt = p4
            elif op == "qu":
                q = item[1]
                pts = [to_svg(q.ul), to_svg(q.ur), to_svg(q.lr), to_svg(q.ll)]
                if not all(-5 <= c[0] <= 1005 and -5 <= c[1] <= 715 for c in pts):
                    continue
                segs.append(
                    f"M{fmt(pts[0][0])} {fmt(pts[0][1])}L{fmt(pts[1][0])} {fmt(pts[1][1])}L{fmt(pts[2][0])} {fmt(pts[2][1])}L{fmt(pts[3][0])} {fmt(pts[3][1])}Z"
                )
                last_pt = pts[0]
        if segs:
            layer_paths[layer].append("".join(segs))

    lines = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {fmt(SVG_WIDTH)} {fmt(SVG_HEIGHT)}" width="100%" height="100%">']
    for layer_name, style in LAYER_STYLES:
        parts = layer_paths[layer_name]
        if not parts:
            continue
        lines.append(f'  <g id="layer-{layer_name}" {style}>')
        lines.append(f'    <path d="{"".join(parts)}"/>')
        lines.append("  </g>")
    lines.append("</svg>")
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pdf", default="Mat bang Thu vien TQB.pdf")
    parser.add_argument("--out-dir", default="frontend/public/floorplans")
    parser.add_argument("--floors", default="6,7,8,9,10")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(args.pdf)
    for raw in args.floors.split(","):
        floor_num = int(raw.strip())
        svg_text = extract_floor_svg(doc, floor_num - 1)
        out_path = out_dir / f"tqb-floor-{floor_num}.svg"
        out_path.write_text(svg_text, encoding="utf-8")
        print(f"WROTE {out_path} ({len(svg_text)} bytes)")


if __name__ == "__main__":
    main()
