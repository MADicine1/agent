# -*- coding: utf-8 -*-
"""生成任务墙的 PWA 图标（纯标准库，SDF 抗锯齿）。
用法: python deploy/gen_pwa_icons.py
输出到项目根目录 icons/
"""
import math
import os
import struct
import zlib

WARM_TOP = (198, 122, 76)
WARM_BOT = (166, 84, 47)
CARD = (253, 248, 241)
CARD_DIM = (247, 236, 224)
CHECK = (185, 102, 58)
INK = (35, 33, 30)

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")


def sd_round_rect(px, py, cx, cy, hw, hh, r):
    qx = abs(px - cx) - (hw - r)
    qy = abs(py - cy) - (hh - r)
    ax = qx if qx > 0 else 0.0
    ay = qy if qy > 0 else 0.0
    return math.hypot(ax, ay) + (min(max(qx, qy), 0.0)) - r


def sd_segment(px, py, ax, ay, bx, by):
    pax, pay = px - ax, py - ay
    bax, bay = bx - ax, by - ay
    denom = bax * bax + bay * bay
    h = 0.0 if denom == 0 else max(0.0, min(1.0, (pax * bax + pay * bay) / denom))
    return math.hypot(pax - bax * h, pay - bay * h)


def blend(dst, idx, color, a):
    if a <= 0:
        return
    if a > 1:
        a = 1.0
    r, g, b = color
    inv = 1.0 - a
    dst[idx] = int(dst[idx] * inv + r * a)
    dst[idx + 1] = int(dst[idx + 1] * inv + g * a)
    dst[idx + 2] = int(dst[idx + 2] * inv + b * a)
    dst[idx + 3] = int(dst[idx + 3] * inv + 255 * a)


def draw(size, scale, maskable_bg=True):
    """返回 RGBA bytearray。scale 用于缩小内容以适应 maskable / iOS 圆角。"""
    buf = bytearray(size * size * 4)
    # 背景：竖向渐变，满幅
    for y in range(size):
        t = y / max(1, size - 1)
        col = (
            WARM_TOP[0] + (WARM_BOT[0] - WARM_TOP[0]) * t,
            WARM_TOP[1] + (WARM_BOT[1] - WARM_TOP[1]) * t,
            WARM_TOP[2] + (WARM_BOT[2] - WARM_TOP[2]) * t,
        )
        row = y * size * 4
        for x in range(size):
            i = row + x * 4
            buf[i] = int(col[0])
            buf[i + 1] = int(col[1])
            buf[i + 2] = int(col[2])
            buf[i + 3] = 255

    # 以 1.0 为基准的卡片布局（九宫格错落）
    cards = [
        (0.205, 0.200, 0.495, 0.520, CARD),   # 左上（高）
        (0.205, 0.550, 0.495, 0.795, CARD_DIM),  # 左下（矮）
        (0.520, 0.200, 0.810, 0.430, CARD_DIM),  # 右上（矮）
        (0.520, 0.460, 0.810, 0.795, CARD),   # 右下（高，带勾）
    ]
    center = size / 2.0
    radius = 0.052
    for (x0, y0, x1, y1, col) in cards:
        cx = center + ((x0 + x1) / 2 * size - center) * scale
        cy = center + ((y0 + y1) / 2 * size - center) * scale
        hw = (x1 - x0) * size / 2 * scale
        hh = (y1 - y0) * size / 2 * scale
        r = radius * size * scale
        for y in range(size):
            py = y + 0.5
            if abs(py - cy) > hh + 2:
                continue
            row = y * size * 4
            for x in range(size):
                d = sd_round_rect(x + 0.5, py, cx, cy, hw, hh, r)
                a = 0.5 - d
                if a > 0:
                    blend(buf, row + x * 4, col, a if a < 1 else 1.0)

    # 右下卡片里的对勾
    p1 = (0.585, 0.625)
    p2 = (0.640, 0.685)
    p3 = (0.750, 0.560)
    lw = 0.028 * size * scale

    def tx(v):
        return center + (v * size - center) * scale

    a1 = (tx(p1[0]), tx(p1[1]))
    b1 = (tx(p2[0]), tx(p2[1]))
    c1 = (tx(p3[0]), tx(p3[1]))
    for y in range(size):
        py = y + 0.5
        row = y * size * 4
        for x in range(size):
            px = x + 0.5
            d = min(sd_segment(px, py, a1[0], a1[1], b1[0], b1[1]),
                    sd_segment(px, py, b1[0], b1[1], c1[0], c1[1]))
            a = 0.5 - (d - lw / 2)
            if a > 0:
                blend(buf, row + x * 4, CHECK, a if a < 1 else 1.0)
    return buf


def write_png(path, size, rgba):
    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw += rgba[y * stride:(y + 1) * stride]

    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def main():
    if not os.path.isdir(OUT):
        os.makedirs(OUT)
    jobs = [
        ("icon-192.png", 192, 1.0),
        ("icon-512.png", 512, 1.0),
        ("icon-maskable-192.png", 192, 0.70),
        ("icon-maskable-512.png", 512, 0.70),
        ("apple-touch-icon.png", 180, 0.74),
        ("favicon-32.png", 32, 1.0),
        ("favicon-16.png", 16, 1.0),
    ]
    for name, size, scale in jobs:
        data = draw(size, scale)
        write_png(os.path.join(OUT, name), size, data)
        print("wrote", name, size)


if __name__ == "__main__":
    main()
