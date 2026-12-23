#!/usr/bin/env python3
"""替换 AI全科侦探 图标：大尺寸用 D4，64px 用 S3 简化版。先备份。"""
from PIL import Image
import os
import shutil
import time

SRC = "/tmp/appicon"
APP = "/path/to/knowdetect-app"
REPO = "/path/to/knowdetect-src"
STAMP = time.strftime("%Y%m%d_%H%M%S")
BK = os.path.join(APP, f".backup-icon-{STAMP}")

full = Image.open(os.path.join(SRC, "deep-D4.png")).convert("RGBA")
simple = Image.open(os.path.join(SRC, "simple-S3.png")).convert("RGBA")

TARGETS = [
    # (目标路径, 源图, 尺寸, 是否RGB)
    (f"{APP}/ui/images/icon_64.png", simple, 64, False),
    (f"{APP}/ui/images/icon_128.png", full, 128, False),
    (f"{APP}/ui/images/icon_256.png", full, 256, False),
    (f"{REPO}/packaging/fnos/ICON.PNG", simple, 64, False),
    (f"{REPO}/packaging/fnos/ICON_256.PNG", full, 256, False),
    (f"{REPO}/packaging/fnos/app/ui/images/icon_64.png", simple, 64, False),
    (f"{REPO}/packaging/fnos/app/ui/images/icon_128.png", full, 128, False),
    (f"{REPO}/packaging/fnos/app/ui/images/icon_256.png", full, 256, False),
    (f"{REPO}/public/icons/icon-192.png", full, 192, True),
    (f"{REPO}/public/icons/icon-512.png", full, 512, True),
    (f"{REPO}/public/icons/apple-touch-icon.png", full, 180, True),
    (f"{REPO}/public/icons/icon.png", full, 512, False),
    (f"{REPO}/public/icons/icon-maskable-512.png", full, 512, True),
]

os.makedirs(BK, exist_ok=True)
for path, img, size, as_rgb in TARGETS:
    if os.path.exists(path):
        rel = path.replace("/", "_").strip("_")
        shutil.copy2(path, os.path.join(BK, rel))
        print("备份", os.path.basename(path))
    out = img.resize((size, size), Image.LANCZOS)
    if as_rgb:
        out = out.convert("RGB")
    out.save(path, "PNG", optimize=True)
    print(f"写入 {size}x{size} -> {path} ({os.path.getsize(path)} bytes)")

print("备份目录:", BK)
