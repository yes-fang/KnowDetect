#!/usr/bin/env python3
"""D4 出全套尺寸 + 小尺寸预览检查。"""
from PIL import Image
import os

OUT = "/tmp/appicon"
SRC = os.path.join(OUT, "deep-D4.png")
img = Image.open(SRC).convert("RGBA")
print("原图:", img.size)

sizes = [512, 256, 128, 64, 48, 32, 16]
for s in sizes:
    out = img.resize((s, s), Image.LANCZOS)
    path = os.path.join(OUT, f"d4-{s}.png")
    out.save(path)
    print(f"{s}px -> {os.path.getsize(path)} bytes  {path}")

# 小尺寸预览拼图（放大到 128 显示，看细节是否糊）
preview = Image.new("RGB", (760, 200), (16, 19, 28))
x = 20
from PIL import ImageDraw
dr = ImageDraw.Draw(preview)
for s in [64, 48, 32, 16]:
    im = img.resize((s, s), Image.LANCZOS)
    # 放大 2 倍显示便于观察
    disp = im.resize((s * 3, s * 3), Image.NEAREST)
    preview.paste(disp, (x, 30), disp)
    dr.text((x, 12), f"{s}px", fill=(220, 228, 238))
    x += s * 3 + 30
preview.save(os.path.join(OUT, "d4-small-preview.png"))
print("preview saved")
