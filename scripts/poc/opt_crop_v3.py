"""选项切图 v3：选项归属按「垂直邻近 + 左对齐」投票（不再用列缝），并内置自检。

自检三条（任一不过就算失败，打印原因）：
  C1 每个选项块内必须含自己的得数（A→8940, B→8700, C→9600, D→9000）
  C2 四个框两两互不重叠（交叠面积 / 较小面积 < 10%）
  C3 宽度离散度：max/min ≤ 2.0
"""
import re
import numpy as np
from PIL import Image, ImageDraw
from rapidocr_onnxruntime import RapidOCR

IMG = "/tmp/ab/page_oriented.jpg"
EXPECT = {"A": "8940", "B": "8700", "C": "9600", "D": "9000"}

im = Image.open(IMG).convert("RGB")
W, H = im.size
eng = RapidOCR()
res, _ = eng(np.array(im))
lines = []
for box, txt, sc in (res or []):
    xs = [p[0] for p in box]; ys = [p[1] for p in box]
    lines.append({"x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys), "t": txt.strip()})
lines.sort(key=lambda l: (l["y0"], l["x0"]))

starts = [l for l in lines if l["x0"] <= W * 0.35 and re.match(r'^\s*\d{1,2}\s*[.．、]', l["t"]) and len(l["t"]) > 4]
blocks = [{"y0": s["y0"], "y1": starts[i + 1]["y0"] - 4 if i + 1 < len(starts) else H} for i, s in enumerate(starts)]
target = None
for b in blocks:
    inner = [l for l in lines if b["y0"] - 2 <= l["y0"] < b["y1"]]
    if any("诗集" in l["t"] for l in inner):
        target, inner_lines = b, inner
        break
if target is None:
    raise SystemExit("没找到诗集题块")

labels = [l for l in inner_lines if re.match(r'^\s*[A-D][．.、)）]', l["t"])]
labels.sort(key=lambda o: o["t"][0])
print("标签:", [(l["t"][:4], int(l["x0"]), int(l["y0"])) for l in labels])

# ── 归属：每条非标签行分配给「最近的标签」，代价 = 垂直距离 + 0.6*左边缘差 ──
owned = {l["t"][0]: [l] for l in labels}
for line in inner_lines:
    if line in labels or len(line["t"]) < 3:
        continue
    best, best_cost = None, 1e9
    for lb in labels:
        dy = line["y0"] - lb["y0"]
        if dy < -20:
            continue  # 在标签上方的不归它
        cost = dy + 0.6 * abs(line["x0"] - lb["x0"])
        if cost < best_cost:
            best, best_cost = lb["t"][0], cost
    if best:
        owned[best].append(line)

rects = {}
for lab, ls in owned.items():
    rects[lab] = (
        min(l["x0"] for l in ls), min(l["y0"] for l in ls),
        max(l["x1"] for l in ls), max(l["y1"] for l in ls),
    )

# ── 自检 ──
def text_in(box):
    x0, y0, x1, y1 = box
    return " ".join(l["t"] for l in lines if l["x0"] >= x0 - 6 and l["x1"] <= x1 + 6 and l["y0"] >= y0 - 6 and l["y1"] <= y1 + 6)

def overlap(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    small = min((a[2]-a[0])*(a[3]-a[1]), (b[2]-b[0])*(b[3]-b[1])) or 1
    return inter / small

print("\n── 自检 ──")
ok = True
for lab in "ABCD":
    box = rects[lab]
    txt = text_in(box)
    c1 = EXPECT[lab] in txt
    print(f"C1 {lab}: 含 {EXPECT[lab]} = {c1} | 尺寸 {int(box[2]-box[0])}x{int(box[3]-box[1])} | 文本 {txt[:40]}")
    ok = ok and c1
labs = list("ABCD")
for i in range(len(labs)):
    for j in range(i + 1, len(labs)):
        ov = overlap(rects[labs[i]], rects[labs[j]])
        bad = ov >= 0.10
        print(f"C2 {labs[i]}-{labs[j]} 交叠 {ov*100:.0f}% {'✗' if bad else '✓'}")
        ok = ok and not bad
ws = [rects[l][2] - rects[l][0] for l in labs]
ratio = max(ws) / min(ws)
print(f"C3 宽度 max/min = {ratio:.2f} {'✗' if ratio > 2.0 else '✓'}")
ok = ok and ratio <= 2.0
print("自检结果:", "全部通过" if ok else "未通过")

# ── 裁图（加 pad，clamp）──
pad = max(8, int(0.006 * W))
pal = []
for lab in "ABCD":
    x0, y0, x1, y1 = rects[lab]
    box = (max(0, int(x0 - pad)), max(0, int(y0 - pad)), min(W, int(x1 + pad)), min(H, int(y1 + pad)))
    p = f"/tmp/ab/v3_{lab}.png"
    im.crop(box).save(p)
    pal.append((lab, Image.open(p)))
    print(f"裁块 {lab}: {box} {box[2]-box[0]}x{box[3]-box[1]}")

w = max(p.width for _, p in pal); h = sum(p.height for _, p in pal) + 34 * len(pal)
canvas = Image.new("RGB", (w, h), "white"); d = ImageDraw.Draw(canvas); y = 0
for lab, p in pal:
    d.text((6, y + 6), f"{lab} ({p.width}x{p.height})", fill="red")
    canvas.paste(p, (0, y + 34)); y += p.height + 34
canvas.save("/tmp/ab/v3_montage.png")
print("拼图:", canvas.size)
