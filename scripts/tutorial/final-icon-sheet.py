#!/usr/bin/env python3
"""最终交付图：D4 全尺寸 + S3 小尺寸，按实际使用尺寸排。"""
from PIL import Image, ImageDraw
import os

OUT = "/tmp/appicon"
full = Image.open(os.path.join(OUT, "deep-D4.png")).convert("RGBA")
simple = Image.open(os.path.join(OUT, "simple-S3.png")).convert("RGBA")

items = [(512, full), (256, full), (128, full), (64, simple), (48, simple), (32, simple), (16, simple)]
W, H = 1180, 640
canvas = Image.new("RGB", (W, H), (16, 19, 28))
d = ImageDraw.Draw(canvas)
d.text((28, 20), "AI Quantum Detective  —  final icon set", fill=(235, 240, 246))
d.text((28, 44), "512/256/128: full artwork (hat + magnifier)      64/48/32/16: simplified head (S3)", fill=(150, 160, 175))

x = 28
base = 330
for size, src in items:
    disp = size if size <= 128 else 160
    if size == 512:
        disp = 180
    im = src.resize((disp, disp), Image.LANCZOS)
    y = base - disp
    canvas.paste(im, (x, y), im)
    d.text((x, base + 8), f"{size}px", fill=(210, 220, 232))
    x += disp + 32

out = os.path.join(OUT, "final-set.png")
canvas.save(out)
print("saved", out, canvas.size)
