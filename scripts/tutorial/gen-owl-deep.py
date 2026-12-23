#!/usr/bin/env python3
"""A2 猫头鹰深化：同一款造型（青绿底、棕+奶油、正面圆润扁平）做 4 个深化变体。"""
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
    "One complete square image, full bleed. Background: a solid soft rounded-square tile in soft muted teal (#3AA6A0). "
    "Subject: {subject} "
    "The character stands upright facing the viewer, centered, filling about 76% of the tile so it dominates. "
    "Two simple round eyes with tiny white highlight dots, a small blunt rounded beak, two softly rounded ear tufts, "
    "a cream face mask and a big cream oval belly, two rounded wings held close to the body, two tiny rounded three-toed feet. "
    "Complexity: one continuous soft rounded silhouette built from only 4-7 large basic shapes; at most two broad color regions "
    "(warm chestnut brown + cream ivory); reuse the brown for the beak, pupils and feet. Remove every nonessential line, outline, "
    "texture, feather detail and decoration. Keep it readable at 32x32. "
    "Style: extremely simplified, cute, endearing baby-like proportions, big head, wide-set eyes, calm friendly expression, "
    "thick rounded weighty contours, ultra-clean flat vector graphic with a barely-there subtle depth. "
    "Finish: only the character on the flat solid background, normal square outer corners. "
    "Constraints: no text, no letters, no watermark, no border, no frame, no card, no scenery, no gradient background, no vignette, "
    "no photorealistic material, no glossy hotspot, no strong 3D, no cast shadow; keep the background uniform."
)

VARIANTS = {
    "D1": dict(subject="one extremely simplified cute baby owl character with a calm friendly expression, no props at all."),
    "D2": dict(subject=(
        "one extremely simplified cute baby owl detective character wearing a simple deep-navy detective hat with a short flat brim, "
        "the hat sitting neatly between the two rounded ear tufts."
    )),
    "D3": dict(subject=(
        "one extremely simplified cute baby owl detective character; its right wing is raised and holds one small round magnifying glass "
        "with a thin pale frame and a pale lens, lifted beside its face."
    )),
    "D4": dict(subject=(
        "one extremely simplified cute baby owl detective character wearing a simple deep-navy detective hat with a short flat brim, "
        "and its right wing holds one small round magnifying glass with a thin pale frame beside its face."
    )),
}


def gen(label: str, spec: dict) -> None:
    prompt = BASE.format(**spec)
    body = json.dumps({"model": MODEL, "prompt": prompt, "n": 1, "size": "1024x1024"}).encode()
    req = urllib.request.Request(API, data=body, headers={
        "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=150) as resp:
        data = json.loads(resp.read().decode())
    url = data["data"][0]["url"]
    path = os.path.join(OUT, f"deep-{label}.png")
    subprocess.run(["curl", "-s", "-o", path, url], check=True, timeout=120)
    print(f"{label}: {os.path.getsize(path)} bytes -> {path}")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for label, spec in VARIANTS.items():
        try:
            gen(label, spec)
        except Exception as e:  # noqa: BLE001
            print(f"{label}: FAILED {e}")
