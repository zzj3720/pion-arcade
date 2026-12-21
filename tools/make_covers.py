#!/usr/bin/env python3
"""Generate cohesive, supersampled 560x315 dark editorial poster art for all 22 playable
games plus crisp 96x96 UI icon PNGs (search, star, close) stored inside assets/thumbs/."""

import json
import math
import os
import random
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
THUMBS = os.path.join(ASSETS, "thumbs")

# Supersample 2x for razor-sharp anti-aliased geometry
W, H = 1120, 630
OUT_W, OUT_H = 560, 315

FONT_CN_BOLD = "/System/Library/Fonts/STHeiti Medium.ttc"
FONT_CN_LIGHT = "/System/Library/Fonts/Hiragino Sans GB.ttc"
FONT_EN_MONO = "/System/Library/Fonts/Menlo.ttc"
FONT_EN_SANS = "/System/Library/Fonts/HelveticaNeue.ttc"


def load_font(path, size, idx=0):
    try:
        return ImageFont.truetype(path, size, index=idx)
    except Exception:
        return ImageFont.load_default()


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def lerp_rgb(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def make_bg(c1, c2, glow_rgb, glow_pos=(0.50, 0.50), glow_r=0.58):
    c1 = hex_rgb(c1)
    c2 = hex_rgb(c2)
    glow = hex_rgb(glow_rgb)
    # Build diagonal gradient at 1/4 res then smoothly upscale (fast & banding-free)
    sw, sh = W // 4, H // 4
    img = Image.new("RGB", (sw, sh))
    px = img.load()
    gx, gy = glow_pos[0] * sw, glow_pos[1] * sh
    gr = glow_r * max(sw, sh)
    for y in range(sh):
        ty = y / (sh - 1)
        for x in range(sw):
            tx = x / (sw - 1)
            t = max(0.0, min(1.0, 0.58 * ty + 0.42 * tx))
            base = lerp_rgb(c1, c2, t)
            dx, dy = x - gx, y - gy
            d = math.sqrt(dx * dx + dy * dy) / gr
            g = max(0.0, 1.0 - d) ** 2.2 * 0.42
            r = min(255, int(base[0] * (1 - g) + glow[0] * g + glow[0] * g * 0.25))
            gn = min(255, int(base[1] * (1 - g) + glow[1] * g + glow[1] * g * 0.25))
            b = min(255, int(base[2] * (1 - g) + glow[2] * g + glow[2] * g * 0.25))
            px[x, y] = (r, gn, b)
    base_img = img.resize((W, H), Image.Resampling.BICUBIC).convert("RGBA")
    # Subtle architectural grid
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for x in range(0, W, 56):
        od.line([(x, 0), (x, H)], fill=(255, 255, 255, 8), width=1)
    for y in range(0, H, 56):
        od.line([(0, y), (W, y)], fill=(255, 255, 255, 8), width=1)
    return Image.alpha_composite(base_img, ov)


def draw_motif(img, slug, accent_hex, seed):
    rng = random.Random(seed)
    ac = hex_rgb(accent_hex)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy = int(W * 0.50), int(H * 0.50)

    if slug == "paperclips":
        # Orbital wire rings + iconic bent paperclip
        for r, a in [(240, 48), (185, 70), (130, 95)]:
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=ac + (a,), width=3)
        for i in range(14):
            ang = rng.uniform(0, math.tau)
            rr = rng.uniform(135, 255)
            px, py = cx + math.cos(ang) * rr, cy + math.sin(ang) * rr
            d.ellipse([px - 4, py - 4, px + 4, py + 4], fill=ac + (140,))
        # Tilted stylized paperclip
        pts = [
            (cx - 32, cy - 110), (cx - 32, cy + 75),
            (cx - 10, cy + 108), (cx + 28, cy + 108), (cx + 50, cy + 75),
            (cx + 50, cy - 88), (cx + 32, cy - 118), (cx - 4, cy - 118), (cx - 22, cy - 88),
            (cx - 22, cy + 52), (cx - 8, cy + 72), (cx + 14, cy + 72), (cx + 28, cy + 52),
            (cx + 28, cy - 66),
        ]
        d.line(pts, fill=ac + (235,), width=14, joint="curve")

    elif slug == "adarkroom":
        # Horizon pines + warm campfire diamond embers
        for i in range(18):
            bx = int(W * 0.44 + i * 38 + rng.randint(-8, 8))
            bh = rng.randint(90, 210)
            base_y = H - 150
            d.polygon([(bx, base_y - bh), (bx - 24, base_y), (bx + 24, base_y)], fill=(12, 14, 18, 215))
        # Campfire glow rings
        for r, a in [(155, 36), (105, 65), (62, 110)]:
            d.ellipse([cx - r, cy + 30 - r, cx + r, cy + 30 + r], fill=ac + (a,))
        d.polygon([(cx, cy - 72), (cx + 46, cy + 40), (cx, cy + 70), (cx - 46, cy + 40)], fill=(255, 198, 102, 235))
        d.polygon([(cx, cy - 26), (cx + 22, cy + 38), (cx, cy + 56), (cx - 22, cy + 38)], fill=(255, 244, 210, 245))
        for _ in range(28):
            ex = cx + rng.randint(-150, 150)
            ey = cy - rng.randint(10, 190)
            sz = rng.randint(3, 8)
            d.ellipse([ex - sz, ey - sz, ex + sz, ey + sz], fill=(255, 190, 95, rng.randint(90, 210)))

    elif slug == "antimatter":
        # Starfield + concentric dimension rings + glowing core
        for _ in range(70):
            sx, sy = rng.randint(0, W), rng.randint(0, H)
            sz = rng.choice([2, 2, 3, 4])
            d.ellipse([sx, sy, sx + sz, sy + sz], fill=(220, 245, 255, rng.randint(50, 165)))
        for idx, (r, w) in enumerate([(225, 3), (175, 4), (128, 6), (82, 8)]):
            bbox = [cx - r, cy - r * 0.72, cx + r, cy + r * 0.72]
            d.arc(bbox, start=idx * 45, end=idx * 45 + 290, fill=ac + (80 + idx * 40,), width=w)
        d.ellipse([cx - 42, cy - 42, cx + 42, cy + 42], fill=ac + (210,))
        d.ellipse([cx - 20, cy - 20, cx + 20, cy + 20], fill=(235, 255, 250, 255))

    elif slug == "candybox2":
        # Crisp retro CRT ASCII castle silhouette + sparkling candies
        mono = load_font(FONT_EN_MONO, 26)
        ascii_art = [
            "        /\\          /\\",
            "       /  \\   /\\   /  \\",
            "  |---|    |_/  \\_|    |---|",
            "  | _ |  _  _    _  _  | _ |",
            "  || || | || |__| || | || ||",
            "  ||_|| |_||_|  |_||_| ||_||",
        ]
        y0 = 110
        for line in ascii_art:
            d.text((cx - 255, y0), line, fill=(255, 168, 218, 245), font=mono)
            y0 += 36
        # Floating candy icon accents
        for dx, dy, r in [(-140, 260, 14), (165, -80, 12), (210, 120, 10)]:
            d.ellipse([cx + dx - r, cy + dy - r, cx + dx + r, cy + dy + r], fill=(255, 196, 120, 220))
            d.polygon([(cx + dx - r, cy + dy), (cx + dx - r - 12, cy + dy - 9), (cx + dx - r - 12, cy + dy + 9)], fill=(255, 196, 120, 190))
            d.polygon([(cx + dx + r, cy + dy), (cx + dx + r + 12, cy + dy - 9), (cx + dx + r + 12, cy + dy + 9)], fill=(255, 196, 120, 190))

    elif slug == "cookieclicker":
        # Stylized golden cookie + chocolate chips + aura rings
        for r, a in [(210, 32), (168, 55)]:
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=ac + (a,), width=4)
        cr = 132
        d.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=(214, 152, 74, 245), outline=(245, 200, 122, 220), width=6)
        chips = [(-56, -42, 18), (28, -68, 16), (62, -12, 20), (-20, 18, 22), (44, 58, 17), (-66, 48, 15), (-4, -28, 13)]
        for dx, dy, r in chips:
            d.ellipse([cx + dx - r, cy + dy - r, cx + dx + r, cy + dy + r], fill=(74, 42, 22, 240))
        # Crumbs
        for _ in range(16):
            ang = rng.uniform(0, math.tau)
            rr = rng.uniform(155, 235)
            px, py = cx + math.cos(ang) * rr, cy + math.sin(ang) * rr
            sz = rng.randint(4, 10)
            d.rectangle([px - sz, py - sz, px + sz, py + sz], fill=(235, 185, 102, 165))

    elif slug == "calcevo":
        # Ascending green exponent bars + matrix grid
        heights = [52, 84, 120, 162, 208, 258]
        bx0 = cx - 180
        for i, bh in enumerate(heights):
            x = bx0 + i * 64
            y = cy + 128 - bh
            alpha = 90 + i * 28
            d.rounded_rectangle([x, y, x + 44, cy + 128], radius=6, fill=ac + (alpha,), outline=ac + (235,), width=2)

    elif slug == "evolve":
        # Double helix DNA strand
        pts1, pts2 = [], []
        for i in range(42):
            t = i / 41.0
            x = cx - 200 + t * 400
            y_off = math.sin(t * math.pi * 2.6) * 86
            y1 = cy + y_off
            y2 = cy - y_off
            pts1.append((x, y1))
            pts2.append((x, y2))
            if i % 3 == 0:
                d.line([(x, y1), (x, y2)], fill=ac + (95,), width=4)
                d.ellipse([x - 8, y1 - 8, x + 8, y1 + 8], fill=(165, 245, 235, 230))
                d.ellipse([x - 8, y2 - 8, x + 8, y2 + 8], fill=ac + (230,))
        d.line(pts1, fill=(165, 245, 235, 220), width=7)
        d.line(pts2, fill=ac + (220,), width=7)

    elif slug == "gooboo":
        # Layered tilted cards & geometric shard emblem
        for dx, dy, col in [(-76, 16, (95, 118, 200, 175)), (0, -6, (230, 102, 92, 200)), (76, 20, (242, 185, 82, 185))]:
            d.rounded_rectangle([cx + dx - 68, cy + dy - 98, cx + dx + 68, cy + dy + 98], radius=16, fill=col, outline=(255, 255, 255, 110), width=3)
            d.ellipse([cx + dx - 22, cy + dy - 22, cx + dx + 22, cy + dy + 22], outline=(255, 255, 255, 180), width=4)

    elif slug == "shark":
        # Abyssal ocean waves + crisp shark fin crest
        for row, a in [(0, 180), (42, 125), (84, 78)]:
            pts = []
            for x in range(0, W + 20, 20):
                y = cy + 68 + row + math.sin(x * 0.012 + row) * 16
                pts.append((x, y))
            pts += [(W, H), (0, H)]
            d.polygon(pts, fill=(18, 86, 122, a))
        # Iconic dorsal fin
        d.polygon([(cx - 105, cy + 70), (cx + 12, cy - 110), (cx + 28, cy - 10), (cx + 95, cy + 70)], fill=(140, 222, 250, 225))
        d.arc([cx - 190, cy - 120, cx + 190, cy + 200], 200, 340, fill=ac + (90,), width=4)

    elif slug == "god-tree":
        # Radiant concentric sacred sun-mandala halo + central golden spire/crown
        for r, w, a in [(228, 3, 55), (178, 5, 110), (124, 7, 165)]:
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=ac + (a,), width=w)
        for i in range(12):
            ang = i * math.tau / 12
            r0 = 84 if i % 2 == 0 else 108
            r1 = 216 if i % 2 == 0 else 182
            d.line(
                [(cx + math.cos(ang) * r0, cy + math.sin(ang) * r0),
                 (cx + math.cos(ang) * r1, cy + math.sin(ang) * r1)],
                fill=ac + (195 if i % 2 == 0 else 115,), width=6 if i % 2 == 0 else 3,
            )
        # Central spire / crown
        d.polygon([(cx, cy - 118), (cx + 40, cy + 88), (cx, cy + 128), (cx - 40, cy + 88)], fill=(255, 224, 128, 235), outline=(255, 248, 220, 240), width=4)
        d.ellipse([cx - 28, cy - 28, cx + 28, cy + 28], fill=(255, 246, 200, 250))

    elif slug == "plant-tree":
        # Organic curved emerald leaf fronds radiating along a central botanical stem
        d.line([(cx, cy + 185), (cx, cy - 135)], fill=ac + (225,), width=10)
        fronds = [
            (cx, cy + 115, -1, 138, 56, 0.35),
            (cx, cy + 115,  1, 138, 56, 0.35),
            (cx, cy + 32,  -1, 160, 62, 0.42),
            (cx, cy + 32,   1, 160, 62, 0.42),
            (cx, cy - 52,  -1, 118, 48, 0.50),
            (cx, cy - 52,   1, 118, 48, 0.50),
        ]
        for bx, by, side, flen, fw, tilt in fronds:
            tip_x = bx + side * flen
            tip_y = by - flen * tilt
            mid1_x = bx + side * flen * 0.42
            mid1_y = by - fw * 0.92
            mid2_x = bx + side * flen * 0.58
            mid2_y = by + fw * 0.25 - flen * tilt * 0.28
            d.polygon([(bx, by), (mid1_x, mid1_y), (tip_x, tip_y), (mid2_x, mid2_y)], fill=ac + (185,), outline=(210, 255, 220, 220), width=3)
            d.line([(bx, by), (tip_x, tip_y)], fill=(220, 255, 230, 180), width=3)
        # Crown bud leaf
        d.polygon([(cx, cy - 120), (cx - 42, cy - 160), (cx, cy - 220), (cx + 42, cy - 160)], fill=(158, 248, 186, 235), outline=(228, 255, 235, 235), width=3)

    elif slug == "prestige-tree":
        # Radiant branching constellation node tree
        root_pt = (cx, cy + 150)
        l1 = [(cx - 135, cy + 32), (cx, cy + 10), (cx + 135, cy + 32)]
        l2 = [(cx - 205, cy - 92), (cx - 88, cy - 118), (cx + 88, cy - 118), (cx + 205, cy - 92)]
        l3 = [(cx, cy - 188)]
        for p in l1:
            d.line([root_pt, p], fill=ac + (165,), width=7)
        for i, p in enumerate(l2):
            src = l1[min(len(l1) - 1, i * len(l1) // len(l2))]
            d.line([src, p], fill=ac + (135,), width=6)
        for p in l2[1:3]:
            d.line([p, l3[0]], fill=ac + (165,), width=6)
        for grp, r in [([root_pt], 32), (l1, 25), (l2, 20), (l3, 28)]:
            for px, py in grp:
                d.ellipse([px - r - 10, py - r - 10, px + r + 10, py + r + 10], fill=ac + (52,))
                d.ellipse([px - r, py - r, px + r, py + r], fill=ac + (235,), outline=(255, 255, 255, 195), width=4)

    elif slug == "synergism":
        # Concentric golden/violet orbital rings + glowing diamond cube
        for idx, r in enumerate([215, 160, 108]):
            d.ellipse([cx - r, cy - r * 0.56, cx + r, cy + r * 0.56], outline=ac + (95 + idx * 45,), width=4)
        s = 72
        d.polygon([(cx, cy - s), (cx + s, cy), (cx, cy + s), (cx - s, cy)], fill=(255, 206, 98, 225), outline=(255, 244, 210, 235), width=4)
        d.polygon([(cx, cy - 36), (cx + 36, cy), (cx, cy + 36), (cx - 36, cy)], fill=ac + (200,))

    elif slug == "theresmore":
        # Medieval keep silhouette + glowing banner chevron
        d.rectangle([cx - 88, cy - 75, cx + 88, cy + 160], fill=(22, 24, 30, 230), outline=ac + (140,), width=3)
        for mx in range(cx - 88, cx + 90, 36):
            d.rectangle([mx, cy - 102, mx + 22, cy - 75], fill=(22, 24, 30, 230))
        d.rectangle([cx - 24, cy + 68, cx + 24, cy + 160], fill=ac + (200,))
        d.polygon([(cx, cy - 175), (cx + 12, cy - 105), (cx - 12, cy - 105)], fill=ac + (230,))
        d.polygon([(cx - 140, cy + 160), (cx - 140, cy - 22), (cx - 100, cy - 22), (cx - 100, cy + 160)], fill=(28, 30, 38, 210))
        d.polygon([(cx + 100, cy + 160), (cx + 100, cy - 22), (cx + 140, cy - 22), (cx + 140, cy + 160)], fill=(28, 30, 38, 210))

    elif slug == "trimps":
        # Formation of geometric chevrons + shield crest
        for row in range(3):
            for col in range(4 - row):
                px = cx - 95 + col * 62 + row * 31
                py = cy - 60 + row * 64
                d.polygon([(px, py - 24), (px + 24, py + 18), (px, py + 6), (px - 24, py + 18)], fill=ac + (140 + row * 35,))
        d.ellipse([cx - 155, cy - 155, cx + 155, cy + 155], outline=ac + (75,), width=4)

    elif slug == "dodecadragons":
        # Faceted dodecahedron wireframe + ruby ember sparks
        outer = [(cx + math.cos(i * math.tau / 10 - math.pi / 2) * 145, cy + math.sin(i * math.tau / 10 - math.pi / 2) * 145) for i in range(10)]
        inner = [(cx + math.cos(i * math.tau / 5 - math.pi / 2) * 76, cy + math.sin(i * math.tau / 5 - math.pi / 2) * 76) for i in range(5)]
        d.polygon(outer, outline=ac + (210,), width=6)
        d.polygon(inner, fill=ac + (80,), outline=(255, 224, 150, 230), width=5)
        for i in range(5):
            d.line([inner[i], outer[i * 2]], fill=ac + (190,), width=4)
            d.line([inner[i], outer[(i * 2 + 1) % 10]], fill=ac + (120,), width=3)

    elif slug == "imr":
        # Cosmic gravitational singularity + tilted accretion disk
        for r, w, a in [(225, 16, 48), (185, 12, 85), (145, 9, 130)]:
            d.ellipse([cx - r, cy - r * 0.34, cx + r, cy + r * 0.34], outline=ac + (a,), width=w)
        d.ellipse([cx - 68, cy - 68, cx + 68, cy + 68], fill=(6, 8, 14, 255), outline=ac + (245,), width=6)
        d.ellipse([cx - 210, cy - 210, cx + 210, cy + 210], outline=(180, 145, 255, 40), width=2)

    elif slug == "kittens":
        # True alpha-carved crescent moon (zero dark halo against gradient sky)
        moon_mask = Image.new("L", (W, H), 0)
        md = ImageDraw.Draw(moon_mask)
        md.ellipse([cx - 120, cy - 155, cx + 48, cy + 13], fill=235)
        cut_mask = Image.new("L", (W, H), 0)
        cd = ImageDraw.Draw(cut_mask)
        cd.ellipse([cx - 78, cy - 168, cx + 76, cy - 14], fill=255)
        crescent_a = ImageChops.subtract(moon_mask, cut_mask)
        moon_layer = Image.new("RGBA", (W, H), (248, 220, 146, 0))
        moon_layer.putalpha(crescent_a)
        layer = Image.alpha_composite(layer, moon_layer)
        d = ImageDraw.Draw(layer)
        # Cat head + ears
        d.ellipse([cx - 32, cy + 10, cx + 108, cy + 146], fill=(24, 26, 36, 248), outline=ac + (185,), width=5)
        d.polygon([(cx - 24, cy + 44), (cx - 18, cy - 30), (cx + 26, cy + 20)], fill=(24, 26, 36, 248), outline=ac + (185,))
        d.polygon([(cx + 98, cy + 44), (cx + 94, cy - 30), (cx + 50, cy + 20)], fill=(24, 26, 36, 248), outline=ac + (185,))
        d.ellipse([cx + 4, cy + 58, cx + 22, cy + 78], fill=ac + (245,))
        d.ellipse([cx + 54, cy + 58, cx + 72, cy + 78], fill=ac + (245,))

    elif slug == "pylon-mass":
        # Towering electric monolith pylons
        for dx, bh, bw, a in [(-115, 190, 48, 150), (0, 290, 62, 225), (115, 175, 44, 140)]:
            d.polygon([(cx + dx, cy + 150 - bh), (cx + dx + bw // 2, cy + 150), (cx + dx - bw // 2, cy + 150)], fill=(18, 28, 42, 235), outline=ac + (a,), width=4)
            d.ellipse([cx + dx - 12, cy + 150 - bh - 12, cx + dx + 12, cy + 150 - bh + 12], fill=ac + (245,))
        d.line([(cx - 115, cy - 40), (cx, cy - 140), (cx + 115, cy - 25)], fill=ac + (180,), width=4)

    elif slug == "swarmsim":
        # Hexagonal honeycomb cluster
        hr = 46
        coords = [(0, 0), (1, 0), (-1, 0), (0.5, 1), (-0.5, 1), (0.5, -1), (-0.5, -1), (1.5, -1), (-1.5, 1)]
        for q, r in coords:
            hx = cx + q * hr * 1.82
            hy = cy + r * hr * 1.58
            pts = [(hx + math.cos(i * math.tau / 6 + math.pi / 6) * hr, hy + math.sin(i * math.tau / 6 + math.pi / 6) * hr) for i in range(6)]
            fill_a = 185 if (q, r) == (0, 0) else rng.randint(55, 125)
            d.polygon(pts, fill=ac + (fill_a,), outline=ac + (225,), width=4)

    elif slug == "gods-inc":
        # Celestial astrolabe rings + twin temple columns
        for r, w in [(165, 5), (118, 3), (62, 6)]:
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=ac + (185,), width=w)
        d.line([(cx - 210, cy), (cx + 210, cy)], fill=ac + (120,), width=3)
        d.line([(cx, cy - 195), (cx, cy + 195)], fill=ac + (120,), width=3)
        d.polygon([(cx, cy - 38), (cx + 38, cy), (cx, cy + 38), (cx - 38, cy)], fill=(255, 224, 150, 235))

    else:  # primordial
        # Minimalist cracked obsidian ring & dust motes
        for r, a in [(150, 75), (104, 115)]:
            d.arc([cx - r, cy - r, cx + r, cy + r], 20, 315, fill=ac + (a,), width=8)
        for _ in range(24):
            px = cx + rng.randint(-180, 180)
            py = cy + rng.randint(-140, 140)
            sz = rng.randint(4, 12)
            d.rectangle([px, py, px + sz, py + sz], fill=ac + (rng.randint(50, 140),))

    # Soft glow copy behind crisp motif
    glow_layer = layer.filter(ImageFilter.GaussianBlur(10))
    out = Image.alpha_composite(img, glow_layer)
    return Image.alpha_composite(out, layer)


THEMES = {
    "paperclips":    ("#141922", "#0D1117", "#67E8F9", "CLIPS"),
    "adarkroom":     ("#221912", "#0F0C0A", "#F59E0B", "SURVIVAL"),
    "antimatter":    ("#10142A", "#090B16", "#38BDF8", "INFINITY"),
    "candybox2":     ("#261A2E", "#120C18", "#F9A8D4", "ASCII RPG"),
    "cookieclicker": ("#241911", "#120D09", "#F59E0B", "CLICKER"),
    "calcevo":       ("#0F1E18", "#08110E", "#4ADE80", "EXPONENT"),
    "evolve":        ("#102026", "#0A1317", "#2DD4BF", "CIVILIZATION"),
    "gooboo":        ("#1F1624", "#110D14", "#FB7185", "MULTI-IDLE"),
    "shark":         ("#0E2030", "#08131E", "#38BDF8", "OCEAN"),
    "synergism":     ("#1B142E", "#0E0B1A", "#A78BFA", "PRESTIGE"),
    "prestige-tree": ("#141E2E", "#0B111B", "#FACC15", "NODE TREE"),
    "theresmore":    ("#221C1A", "#120F0E", "#FB923C", "KINGDOM"),
    "trimps":        ("#13211B", "#0A130F", "#34D399", "STRATEGY"),
    "dodecadragons": ("#27131A", "#140A0E", "#F87171", "POLYHEDRA"),
    "imr":           ("#171430", "#0B0A18", "#818CF8", "MASS"),
    "kittens":       ("#1C1A28", "#0E0D15", "#FBBF24", "COLONY"),
    "pylon-mass":    ("#101E2B", "#081018", "#22D3EE", "PYLON"),
    "swarmsim":      ("#231B11", "#120E08", "#F59E0B", "SWARM"),
    "god-tree":      ("#241F12", "#120F09", "#FCD34D", "DIVINE TREE"),
    "gods-inc":      ("#281416", "#140A0B", "#FCA5A5", "MYTHOS"),
    "plant-tree":    ("#132418", "#0A130D", "#86EFAC", "BOTANY"),
    "primordial":    ("#1E1826", "#100D14", "#C084FC", "MINIMAL"),
}


def build_poster(g):
    slug = g["slug"]
    c1, c2, ac, eyebrow = THEMES.get(slug, ("#171A24", "#0D1017", "#B4F566", "ARCADE"))
    img = make_bg(c1, c2, ac)
    img = draw_motif(img, slug, ac, hash(slug) & 0xFFFF)

    # Pure textless atmospheric key art scaled cleanly so ANY aspect crop (16:9 to 2.5:1) frames nicely
    # Soft edge vignette for polished console framing
    vig = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    vd = ImageDraw.Draw(vig)
    for y in range(H):
        ty = abs((y / (H - 1)) * 2.0 - 1.0)
        a = int(115 * (max(0.0, ty - 0.35) / 0.65) ** 1.6)
        if a > 0:
            vd.line([(0, y), (W, y)], fill=(8, 10, 14, a))
    img = Image.alpha_composite(img, vig)

    # Slight vertical safe-margin rescale so wide-crop containers never touch top/bottom edges
    inner = img.resize((int(W * 0.86), int(H * 0.86)), Image.Resampling.LANCZOS)
    canvas = make_bg(c1, c2, ac, glow_pos=(0.50, 0.50), glow_r=0.55)
    ox = (W - inner.width) // 2
    oy = (H - inner.height) // 2
    # Fade inner edges softly
    mask = Image.new("L", inner.size, 255)
    md = ImageDraw.Draw(mask)
    fe = 56
    for i in range(fe):
        val = int(255 * (i / fe))
        md.rectangle([i, i, inner.width - 1 - i, inner.height - 1 - i], outline=val)
    canvas.paste(inner, (ox, oy), mask)

    out = canvas.convert("RGB").resize((OUT_W, OUT_H), Image.Resampling.LANCZOS)
    dest = os.path.join(ASSETS, g["thumb"])
    out.save(dest, "JPEG", quality=84, optimize=True)
    return os.path.getsize(dest)


def make_ui_icons():
    sz = 96
    # Search magnifying glass
    for name, color in [("ui_search.png", (200, 210, 226, 255)), ("ui_search_on.png", (180, 245, 102, 255))]:
        im = Image.new("RGBA", (sz * 2, sz * 2), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        cx, cy, r = 82, 82, 42
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=14)
        d.line([(cx + 30, cy + 30), (cx + 68, cy + 68)], fill=color, width=15)
        # Round endcap on handle
        d.ellipse([cx + 61, cy + 61, cx + 75, cy + 75], fill=color)
        im.resize((sz, sz), Image.Resampling.LANCZOS).save(os.path.join(THUMBS, name))

    # Crisp 5-point star (filled & outline)
    def star_pts(cx, cy, r_out, r_in):
        pts = []
        for i in range(10):
            ang = i * math.tau / 10 - math.pi / 2
            rr = r_out if i % 2 == 0 else r_in
            pts.append((cx + math.cos(ang) * rr, cy + math.sin(ang) * rr))
        return pts

    im = Image.new("RGBA", (sz * 2, sz * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon(star_pts(96, 98, 66, 29), fill=(244, 196, 78, 255))
    im.resize((sz, sz), Image.Resampling.LANCZOS).save(os.path.join(THUMBS, "ui_star_on.png"))

    im = Image.new("RGBA", (sz * 2, sz * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon(star_pts(96, 98, 62, 27), outline=(188, 198, 216, 255), width=11)
    im.resize((sz, sz), Image.Resampling.LANCZOS).save(os.path.join(THUMBS, "ui_star_off.png"))

    # Crisp centered close X icon
    im = Image.new("RGBA", (sz * 2, sz * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    c = (232, 238, 248, 255)
    d.line([(60, 60), (132, 132)], fill=c, width=15)
    d.line([(132, 60), (60, 132)], fill=c, width=15)
    for px, py in [(60, 60), (132, 132), (132, 60), (60, 132)]:
        d.ellipse([px - 7, py - 7, px + 7, py + 7], fill=c)
    im.resize((sz, sz), Image.Resampling.LANCZOS).save(os.path.join(THUMBS, "ui_close.png"))

    # Crisp circular refresh arrow icon
    im = Image.new("RGBA", (sz * 2, sz * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rc = (200, 210, 226, 255)
    cx, cy, r = 96, 96, 52
    d.arc([cx - r, cy - r, cx + r, cy + r], start=25, end=315, fill=rc, width=14)
    # Arrowhead at ~315 deg (top-right)
    ax, ay = cx + math.cos(math.radians(-45)) * r, cy + math.sin(math.radians(-45)) * r
    d.polygon([
        (ax + 16, ay + 14),
        (ax + 14, ay - 22),
        (ax - 22, ay + 8),
    ], fill=rc)
    im.resize((sz, sz), Image.Resampling.LANCZOS).save(os.path.join(THUMBS, "ui_refresh.png"))


def main():
    cat = json.load(open(os.path.join(ASSETS, "catalog.json"), encoding="utf-8"))
    total = 0
    cnt = 0
    for g in cat:
        if g.get("playable"):
            total += build_poster(g)
            cnt += 1
    make_ui_icons()
    print(f"Generated {cnt} poster covers ({total / 1024:.1f} KB total) + 5 crisp UI icons.")


if __name__ == "__main__":
    main()
