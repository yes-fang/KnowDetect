#!/usr/bin/env python3
"""AI全科侦探 App 图标 · 6 候选批量生成（ip-as-logo 极简约束 + App 图标圆角底）"""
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
    "One complete square image, full bleed. Background: a solid soft rounded-square tile in {bg}. "
    "Subject: {subject}. Center the character and make it fill about 78% of the tile so it dominates. "
    "Complexity: build one continuous soft rounded silhouette from only 4-7 large basic shapes; at most two broad color regions on the character; "
    "two simple round eyes and one tiny mouth only when needed. Remove every nonessential line, outline, texture, highlight and decoration. "
    "Colors: exactly three semantic colors in total — two for the character ({c1}, {c2}) plus the single solid background color ({bgname}). "
    "Style: extremely simplified, cute, endearing baby-like proportions, large head, soft cheeks, thick rounded weighty contours, "
    "ultra-clean flat graphic vector look with a barely-there subtle depth. "
    "Finish: only the character on the flat solid background, with normal square outer corners. "
    "Constraints: no text, no letters, no watermark, no border, no frame, no card, no scenery, no gradient background, no vignette, "
    "no photorealistic material, no glossy hotspot, no strong 3D, no cast shadow; keep the background uniform; readable at 32x32."
)

CANDIDATES = {
    "A1": dict(
        bg="#FFC46B", bgname="warm amber orange",
        subject="one extremely simplified cute baby owl detective character: round compact body, big head, two large simple round eyes with tiny white highlights, a small round amber beak, two softly rounded ear tufts, wearing a simple deep-blue detective hat with a short brim",
        c1="warm chestnut brown", c2="deep navy blue",
    ),
    "A2": dict(
        bg="#3AA6A0", bgname="soft teal",
        subject="one extremely simplified cute baby owl character: round body, big head, two huge simple round eyes, a tiny round beak, two rounded ear tufts, a small cream-colored round belly patch",
        c1="cream ivory", c2="rich walnut brown",
    ),
    "B1": dict(
        bg="#4C7DD8", bgname="calm blue",
        subject="one extremely simplified cute baby fox detective character: round compact body, big head, two pointed-but-blunt rounded ears, two simple round eyes, a small dark nose, a fluffy rounded tail, wearing a tiny flat detective cap and holding one small round magnifying glass",
        c1="orange red", c2="cream white",
    ),
    "B2": dict(
        bg="#E8B04B", bgname="soft golden yellow",
        subject="one extremely simplified cute baby fox character: round head, two soft rounded ears, two big simple eyes, tiny dark nose, a big fluffy tail curled around the body",
        c1="warm coral orange", c2="milk white",
    ),
    "C1": dict(
        bg="#6B5BC4", bgname="soft violet",
        subject="one extremely simplified cute light-bulb character: a rounded glass bulb as the head with two simple round eyes and a tiny smile, a short rounded base, two tiny stubby arms, a small spark glint above suggesting an idea",
        c1="warm sunshine yellow", c2="soft cream",
    ),
    "C2": dict(
        bg="#3FA97B", bgname="soft fresh green",
        subject="one extremely simplified cute little star-shaped spirit character: a fat rounded five-point star body with blunt soft tips, two simple round eyes, tiny smile, two small stubby arms",
        c1="golden yellow", c2="cream white",
    ),
}


def gen(label: str, spec: dict) -> str:
    prompt = BASE.format(**spec)
    body = json.dumps({"model": MODEL, "prompt": prompt, "n": 1, "size": "1024x1024"}).encode()
    req = urllib.request.Request(API, data=body, headers={
        "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = json.loads(resp.read().decode())
    url = data["data"][0]["url"]
    path = os.path.join(OUT, f"cand-{label}.png")
    subprocess.run(["curl", "-s", "-o", path, url], check=True, timeout=120)
    size = os.path.getsize(path)
    print(f"{label}: {size} bytes -> {path}")
    return path


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for label, spec in CANDIDATES.items():
        try:
            gen(label, spec)
        except Exception as e:  # noqa: BLE001
            print(f"{label}: FAILED {e}")
