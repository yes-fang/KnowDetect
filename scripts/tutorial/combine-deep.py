#!/usr/bin/env python3
"""A2 深化对比图：原版 A2 + 四个深化变体，每格附 64/32px。"""
from PIL import Image, ImageDraw
import os

OUT = "/tmp/appicon"
items = [
    ("cand-A2.png", "A2  ORIGINAL / plain"),
    ("deep-D1.png", "D1  REFINED / plain"),
    ("deep-D2.png", "D2  + DETECTIVE HAT"),
    ("deep-D3.png", "D3  + MAGNIFIER"),
    ("deep-D4.png", "D4  HAT + MAGNIFIER"),
]
CELL, PAD, SMALL, TINY = 300, 24, 72, 36
LABEL_H, SMALL_H = 28, 90
COLS = 3
ROWS = 2
W = COLS * (CELL + PAD) + PAD
H = ROWS * (CELL + LABEL_H + SMALL_H + PAD) + PAD

canvas = Image.new("RGB", (W, H), (16, 19, 28))
d = ImageDraw.Draw(canvas)

for i, (fn, label) in enumerate(items):
    r, c = divmod(i, COLS)
    x = PAD + c * (CELL + PAD)
    y = PAD + r * (CELL + LABEL_H + SMALL_H + PAD)
    img = Image.open(os.path.join(OUT, fn)).convert("RGBA")
    main = img.resize((CELL, CELL), Image.LANCZOS)
    canvas.paste(main, (x, y), main)
    d.text((x, y + CELL + 6), label, fill=(230, 237, 243))
    sx = x
    for s in (SMALL, TINY):
        canvas.paste(img.resize((s, s), Image.LANCZOS), (sx, y + CELL + LABEL_H + 6))
        sx += s + 18

out = os.path.join(OUT, "compare-deep.png")
canvas.save(out)
print("saved", out, canvas.size)
