"""选项级切图 PoC：题块切分 → 选项聚合 → pad/膨胀/连通域 QC → 裁块

输入：/tmp/ab/page_oriented.jpg（已定向）
输出：/tmp/ab/opt5_A.png ... opt5_D.png + 控制台报告
"""
import re
import numpy as np
import cv2
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

IMG = "/tmp/ab/page_oriented.jpg"
im = Image.open(IMG).convert("RGB")
W, H = im.size
arr = np.array(im)

eng = RapidOCR()
res, _ = eng(arr)
lines = []
for box, txt, sc in (res or []):
    xs = [p[0] for p in box]
    ys = [p[1] for p in box]
    lines.append({"x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys), "t": txt.strip(), "sc": float(sc)})
lines.sort(key=lambda l: (l["y0"], l["x0"]))

# ── 一级：题块切分（行首题号，且靠左）──
starts = []
for l in lines:
    if l["x0"] > W * 0.35:
        continue
    if re.match(r'^\s*\d{1,2}\s*[.．、]', l["t"]) and len(l["t"]) > 4:
        starts.append(l)
blocks = []
for i, s in enumerate(starts):
    y_end = starts[i + 1]["y0"] - 4 if i + 1 < len(starts) else H
    blocks.append({"label": re.match(r'^\s*(\d{1,2})', s["t"]).group(1), "y0": s["y0"], "y1": y_end, "head": s["t"][:30]})
print("题块:", len(blocks))
for b in blocks:
    print(f"  第{b['label']}题 y{int(b['y0'])}-{int(b['y1'])} | {b['head']}")

# 找诗集题所在块
target = None
for b in blocks:
    inside = [l for l in lines if b["y0"] - 2 <= l["y0"] < b["y1"]]
    if any("诗集" in l["t"] for l in inside):
        target = b
        print(f"\n目标块: 第{b['label']}题 y{int(b['y0'])}-{int(b['y1'])}")
        break
if target is None:
    raise SystemExit("没找到含「诗集」的题块")

inside = [l for l in lines if target["y0"] - 2 <= l["y0"] < target["y1"]]
opts = [l for l in inside if re.match(r'^\s*[A-D][．.、)）]', l["t"])]
print("块内选项行:", [(o["t"][:6], int(o["y0"])) for o in opts])
if len(opts) < 4:
    raise SystemExit("选项不足 4 个，先看 OCR 输出")

# ── 二级：块内选项聚合（含下方算式/↓标注）──
opts.sort(key=lambda o: (o["y0"], o["x0"]))
rects = {}
for idx, o in enumerate(opts[:4]):
    lab = o["t"][0]
    r = [o["x0"], o["y0"], o["x1"], o["y1"]]
    y_limit = opts[idx + 1]["y0"] - 4 if idx + 1 < len(opts) else target["y1"]
    for l in inside:
        if l is o or l["y0"] <= o["y1"] - 6 or l["y0"] >= y_limit:
            continue
        ov = min(r[2], l["x1"]) - max(r[0], l["x0"])
        if ov > max(30, (r[2] - r[0]) * 0.3):
            r = [min(r[0], l["x0"]), r[1], max(r[2], l["x1"]), max(r[3], l["y1"])]
    rects[lab] = r

# ── QC：pad → 膨胀 → 连通域跨边界 ──
gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
ink = (gray < 200).astype(np.uint8)
ink = cv2.dilate(ink, np.ones((3, 3), np.uint8), iterations=1)
n, labels, stats, _ = cv2.connectedComponentsWithStats(ink, 8)
MIN_AREA = 12

def crosses(box, pad):
    x0, y0, x1, y1 = [int(v) for v in box]
    C = (max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad))
    sub = labels[C[1]:C[3], C[0]:C[2]]
    # 框内出现的标签
    inner = set(np.unique(sub)) - {0}
    broken = False
    for lb in inner:
        if stats[lb, cv2.CC_STAT_AREA] < MIN_AREA:
            continue
        ys, xs = np.where(labels == lb)
        if xs.min() < C[0] or xs.max() >= C[2] or ys.min() < C[1] or ys.max() >= C[3]:
            broken = True
            break
    return broken, C

print("\n── 裁块与 QC ──")
for lab, r in sorted(rects.items()):
    pad = max(6, int(0.008 * W))
    for attempt in range(3):
        broken, C = crosses(r, pad)
        if not broken:
            break
        pad = int(pad * 1.8)
    out = f"/tmp/ab/opt5_{lab}.png"
    im.crop(C).save(out)
    print(f"  {lab}: {C} 尺寸 {C[2]-C[0]}x{C[3]-C[1]} | 重裁 {attempt} 次 | 跨边界={'是' if broken else '否'}")
