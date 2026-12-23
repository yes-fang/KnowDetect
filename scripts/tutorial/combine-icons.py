#!/usr/bin/env python3
"""把 6 个候选拼成对比图：3 方向 × 2 变体，每格附 64/32px 小尺寸。"""
from PIL import Image, ImageDraw
import os

OUT = "/tmp/appicon"
labels = ["A1", "A2", "B1", "B2", "C1", "C2"]
titles = {
    "A1": "A1  OWL DETECTIVE / amber",
    "A2": "A2  OWL / teal",
    "B1": "B1  FOX DETECTIVE / blue",
    "B2": "B2  FOX / gold",
    "C1": "C1  BULB SPIRIT / violet",
    "C2": "C2  STAR SPIRIT / green",
}
CELL = 320          # 主图显示边
PAD = 26
SMALL = 64
TINY = 32
LABEL_H = 30
SMALL_H = 84
COLS, ROWS = 3, 2
W = COLS * (CELL + PAD) + PAD
H = ROWS * (CELL + LABEL_H + SMALL_H + PAD) + PAD

canvas = Image.new("RGB", (W, H), (16, 19, 28))
draw = ImageDraw.Draw(canvas)

for idx, label in enumerate(labels):
    r, c = divmod(idx, COLS)
    x0 = PAD + c * (CELL + PAD)
    y0 = PAD + r * (CELL + LABEL_H + SMALL_H + PAD)
    img = Image.open(os.path.join(OUT, f"cand-{label}.png")).convert("RGBA")
    main = img.resize((CELL, CELL), Image.LANCZOS)
    canvas.paste(main, (x0, y0), main)
    draw.text((x0, y0 + CELL + 6), titles[label], fill=(230, 237, 243))
    # 小尺寸
    sx = x0
    for s in (SMALL, TINY):
        th = img.resize((s, s), Image.LANCZOS)
        canvas.paste(th, (sx, y0 + CELL + LABEL_H + 8), th)
        sx += s + 20

out = os.path.join(OUT, "compare-6.png")
canvas.save(out)
print("saved", out, canvas.size)
