#!/usr/bin/env python3
"""简化版对比：S1-S3 + D4 原版，各显示 256 与 32/16px 实际效果。"""
from PIL import Image, ImageDraw
import os

OUT = "/tmp/appicon"
items = [("deep-D4.png", "D4  FULL"), ("simple-S1.png", "S1  SIMPLE"), ("simple-S2.png", "S2  SIMPLE"), ("simple-S3.png", "S3  SIMPLE")]
CELL, PAD = 230, 20
SMALL_H = 100
W = len(items) * (CELL + PAD) + PAD
H = PAD + CELL + 26 + SMALL_H + PAD

canvas = Image.new("RGB", (W, H), (16, 19, 28))
d = ImageDraw.Draw(canvas)
for i, (fn, label) in enumerate(items):
    x = PAD + i * (CELL + PAD)
    y = PAD
    img = Image.open(os.path.join(OUT, fn)).convert("RGBA")
    main = img.resize((CELL, CELL), Image.LANCZOS)
    canvas.paste(main, (x, y), main)
    d.text((x, y + CELL + 5), label, fill=(230, 237, 243))
    sx = x
    for s in (48, 32, 16):
        disp = img.resize((s, s), Image.LANCZOS).resize((s * 2, s * 2), Image.NEAREST)
        canvas.paste(disp, (sx, y + CELL + 26), disp)
        sx += s * 2 + 6
out = os.path.join(OUT, "compare-simple.png")
canvas.save(out)
print("saved", out, canvas.size)
