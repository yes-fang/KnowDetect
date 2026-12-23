"""选项级切图 PoC v2：题块 → 单元格（列带 × 行带）→ 裁块

修正点：不按「标签行水平重叠」聚合（会把宽算式漏掉），
改为先由 4 个标签定出 2 个行带、2 个列带，再取单元格并集。
"""
import re
import numpy as np
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

IMG = "/tmp/ab/page_oriented.jpg"
im = Image.open(IMG).convert("RGB")
W, H = im.size
eng = RapidOCR()
res, _ = eng(np.array(im))

lines = []
for box, txt, sc in (res or []):
    xs = [p[0] for p in box]; ys = [p[1] for p in box]
    lines.append({"x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys), "t": txt.strip()})
lines.sort(key=lambda l: (l["y0"], l["x0"]))

# 题块
starts = [l for l in lines if l["x0"] <= W * 0.35 and re.match(r'^\s*\d{1,2}\s*[.．、]', l["t"]) and len(l["t"]) > 4]
blocks = []
for i, s in enumerate(starts):
    y_end = starts[i + 1]["y0"] - 4 if i + 1 < len(starts) else H
    blocks.append({"label": re.match(r'^\s*(\d{1,2})', s["t"]).group(1), "y0": s["y0"], "y1": y_end})

target = None
for b in blocks:
    inner = [l for l in lines if b["y0"] - 2 <= l["y0"] < b["y1"]]
    if any("诗集" in l["t"] for l in inner):
        target = b; inner_lines = inner; break
if target is None:
    raise SystemExit("没找到诗集题块")

opts = [l for l in inner_lines if re.match(r'^\s*[A-D][．.、)）]', l["t"])]
opts.sort(key=lambda o: (o["y0"], o["x0"]))
print("选项标签:", [(o["t"][:5], int(o["x0"]), int(o["y0"])) for o in opts])

# 行带：y 相近（<60px）的标签属同一行
rows = []
for o in opts:
    if rows and abs(o["y0"] - rows[-1][0]["y0"]) < 60:
        rows[-1].append(o)
    else:
        rows.append([o])
print("行带:", [[o["t"][0] for o in r] for r in rows])

# 列边界：所有标签的 x0 排序后，用相邻中点做列缝
xs = sorted({round(o["x0"]) for o in opts})
seams = [(xs[i] + xs[i + 1]) / 2 for i in range(len(xs) - 1)]
col_of = lambda x: sum(1 for s in seams if x > s)  # 0..n
right_edge = max(l["x1"] for l in inner_lines)

# 行边界
row_tops = [r[0]["y0"] for r in rows]
crops = {}
for ri, row in enumerate(rows):
    y_top = row_tops[ri] - 6
    y_bot = (row_tops[ri + 1] - 6) if ri + 1 < len(row_tops) else target["y1"]
    for o in row:
        ci = col_of(o["x0"])
        x_left = o["x0"] - 14 if ci == 0 else seams[ci - 1] + 4
        x_right = (seams[ci] - 4) if ci < len(seams) else right_edge
        # 用单元格内的实际墨迹行再收紧/放宽
        cell = [l for l in inner_lines if x_left - 2 <= l["x0"] < x_right and y_top - 2 <= l["y0"] < y_bot]
        if cell:
            x_left = min(x_left, min(l["x0"] for l in cell)) - 8
            x_right = max(x_right, max(l["x1"] for l in cell)) + 8
            y_bot = max(y_bot, max(l["y1"] for l in cell)) + 8
        crops[o["t"][0]] = (max(0, int(x_left)), max(0, int(y_top)), min(W, int(x_right)), min(H, int(y_bot)))

for lab, box in sorted(crops.items()):
    im.crop(box).save(f"/tmp/ab/v2_{lab}.png")
    print(f"  {lab}: {box} 尺寸 {box[2]-box[0]}x{box[3]-box[1]}")

# 拼图
from PIL import ImageDraw
pal = [Image.open(f"/tmp/ab/v2_{l}.png") for l in "ABCD"]
w = max(p.width for p in pal); h = sum(p.height for p in pal) + 34 * len(pal)
canvas = Image.new("RGB", (w, h), "white"); d = ImageDraw.Draw(canvas); y = 0
for lab, p in zip("ABCD", pal):
    d.text((6, y + 6), f"{lab} ({p.width}x{p.height})", fill="red")
    canvas.paste(p, (0, y + 34)); y += p.height + 34
canvas.save("/tmp/ab/v2_montage.png")
print("拼图:", canvas.size)
