#!/usr/bin/env python3
"""32px 专用简化版：只保留「戴帽子的猫头鹰头」，去掉放大镜与所有细节。"""
import json
import os
import subprocess
import urllib.request

ENV = "/path/to/data/.env"
OUT = "/tmp/appicon"
API = "http://localhost:3430/v1/images/generations"
MODEL = "agnes/agnes-image-2.5-flash"

key = ""
for line in open(ENV, encoding="utf-8"):
    if line.startswith("CUSTOM_MAGPIE_API_KEY="):
        key = line.split("=", 1)[1].strip()
        break

BASE = (
    "One complete square image, full bleed. Background: a solid soft rounded-square tile in muted teal (#3AA6A0). "
    "Subject: {subject} "
    "The character is centered and fills about 82% of the tile. "
    "Complexity: only 3-4 very large shapes in total, one continuous soft rounded silhouette; at most two broad color regions "
    "(warm chestnut brown + cream ivory) plus the background; reuse the brown for the beak and pupils. "
    "Absolutely no other details: no magnifying glass, no body, no feet, no wings, no texture, no outlines inside, no highlights. "
    "Style: extremely simplified, cute, chunky, thick rounded weighty contours, ultra-clean flat vector graphic, "
    "designed to stay legible at 32x32. "
    "Constraints: no text, no letters, no watermark, no border, no frame, no scenery, no gradient background, no shadow; "
    "keep the background perfectly uniform."
)

VARIANTS = {
    "S1": "one very simple cute baby owl HEAD only: a wide rounded brown head, a big cream face mask covering the lower front, two very large round eyes with small dark pupils, one tiny blunt brown beak, and a simple deep-navy detective hat sitting on top with a short flat brim.",
    "S2": "one very simple cute baby owl HEAD only: a round brown head with two softly rounded ear tufts, two huge round eyes, a tiny beak, and a plain deep-navy detective hat with a narrow brim resting between the ear tufts.",
    "S3": "one very simple cute baby owl HEAD only: a chunky brown head, a large cream oval face, two oversized round eyes, a small round beak, and a deep-navy detective hat tilted slightly, with a short brim.",
}


def gen(label: str, subject: str) -> None:
    body = json.dumps({"model": MODEL, "prompt": BASE.format(subject=subject), "n": 1, "size": "1024x1024"}).encode()
    req = urllib.request.Request(API, data=body, headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=150) as resp:
        data = json.loads(resp.read().decode())
    url = data["data"][0]["url"]
    path = os.path.join(OUT, f"simple-{label}.png")
    subprocess.run(["curl", "-s", "-o", path, url], check=True, timeout=120)
    print(f"{label}: {os.path.getsize(path)} bytes -> {path}")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for label, subject in VARIANTS.items():
        try:
            gen(label, subject)
        except Exception as e:  # noqa: BLE001
            print(f"{label}: FAILED {e}")
