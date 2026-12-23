#!/usr/bin/env python3
"""教辅 PDF → 题库导入任务（页图 + 文字层），供服务端夜间执行器使用。

不做任何 AI 调用，只做「拆页」：把 PDF 每一页渲染成 jpg 写进 bank-import/<jobId>/，
把文字层写进 BankImportPage.textLayer，然后建 BankImportJob 行。
AI 抽取由服务端执行器（/api/bank/admin/next-page）逐页完成。

两个必须处理的版式问题（实测这批教辅普遍存在）：
  1) 横版双页拼一张 → 左右各是一页，整张送去抽取会把两页题混在一起、题号冲突。
     处理：按页面宽高比识别横版，沿中线切成左右两张，各自成为一条 page。
  2) 页面物理尺寸很小（如 480x328 pt）→ 150dpi 渲染只有 1000px 宽，密排文字糊。
     处理：按「目标半页宽度 ≥1600px」反算 dpi，限制在 150~400 之间。

用法:
  python3 bank-ingest-pdf.py --pdf <文件> --source "24秋 53天天练" --subject math --user <userId> \
      [--grade 四年级上册] [--target-width 1600] [--skip-answer-pages] [--db <sqlite>] [--import-dir <dir>]

输出: jobId=… / 页数=… / 页图目录=…
"""
import argparse
import os
import secrets
import sqlite3
import sys
import time

import pymupdf  # PyMuPDF；`import fitz` 已弃用

DEFAULT_DB = "/path/to/knowdetect-app/data/knowdetect.db"
DEFAULT_IMPORT_DIR = "/path/to/knowdetect-app/data/bank-import"

# 出现这些词且不是第一页，视为答案页（用户要求：答案不用导）
ANSWER_MARKERS = ("参考答案", "答案与解析", "答案全解", "答案速查", "答案专区")
# 宽高比超过该值视为横版双页
SPREAD_RATIO = 1.15


def new_id(prefix: str = "cmi") -> str:
    return prefix + secrets.token_hex(12)


def dpi_for(width_pt: float, target_px: int) -> int:
    """按目标像素宽度反算 dpi（pymupdf dpi 基于 72dpi=1:1）"""
    dpi = int(round(target_px / max(1.0, width_pt / 72.0)))
    return max(150, min(400, dpi))


def _gray_stats(samples: bytes, w: int, h: int, stride: int):
    """采样估计灰度分布，返回墨迹阈值（取 10% 分位，适应偏亮扫描件）"""
    vals = sorted(samples[i] for i in range(0, min(len(samples), stride * h), 53))
    thr = vals[max(0, len(vals) // 10)] if vals else 200
    return max(120, min(238, thr))


def detect_gutter(page: "pymupdf.Page") -> float | None:
    """找双页拼版的中缝，返回中缝在页面坐标里的 x；找不到就返回 None（宁可不切）。

    两条判据，按可靠性排序：
      1) **装订虚线**：这批教辅的拼版中缝是一条粉色虚线，按列统计粉色像素，
         取 30%~80% 区间内粉色最多的列 —— 实测中缝常偏到 66.7%，几何中点会切错。
      2) **墨迹空白带**：没有粉色线时，按列统计深色像素（阈值按扫描件亮度自适应），
         在 40%~78% 找最宽的连续空白带。
    都失败则返回 None，调用方整页保留（切错比不切更糟：会把字切开、把邻页题干带进来）。
    """
    rect = page.rect

    # ① 粉色装订线
    rgb = page.get_pixmap(dpi=72)
    w, h, stride = rgb.width, rgb.height, rgb.stride
    s = rgb.samples
    best_pink, best_x = 0, None
    for x in range(int(w * 0.30), int(w * 0.80)):
        pink = 0
        for y in range(0, h, 2):
            i = y * stride + x * 3
            r, g, b = s[i], s[i + 1], s[i + 2]
            if r > 170 and r - g > 25 and r - b > 5 and g > 90:
                pink += 1
        if pink > best_pink:
            best_pink, best_x = pink, x
    if best_x is not None and best_pink >= (h / 2) * 0.12:
        return rect.x0 + rect.width * best_x / w

    # ② 墨迹空白带
    gray = page.get_pixmap(dpi=72, colorspace=pymupdf.csGRAY)
    gw, gh, gstride = gray.width, gray.height, gray.stride
    gs = gray.samples
    thr = _gray_stats(gs, gw, gh, gstride)
    col_dark = [0] * gw
    for y in range(0, gh, 2):
        row = y * gstride
        for x in range(gw):
            if gs[row + x] < thr:
                col_dark[x] += 1
    limit = max(1, int(gh / 2 * 0.01))
    lo, hi = int(gw * 0.40), int(gw * 0.78)
    best_len, best_start, run_start = 0, None, None
    for x in range(lo, hi + 1):
        if col_dark[x] <= limit:
            if run_start is None:
                run_start = x
            if x - run_start + 1 > best_len:
                best_len, best_start = x - run_start + 1, run_start
        else:
            run_start = None
    if best_start is None or best_len < max(5, int(gw * 0.015)):
        return None
    center_px = best_start + best_len / 2
    return rect.x0 + rect.width * center_px / gw


def page_text_by_side(page: "pymupdf.Page", mid_x: float | None) -> tuple[str, str]:
    """按行 bbox 把文字分到左右（mid_x=None 表示整页）"""
    data = page.get_text("dict")
    left, right = [], []
    for block in data.get("blocks", []):
        for line in block.get("lines", []):
            text = "".join(span.get("text", "") for span in line.get("spans", [])).strip()
            if not text:
                continue
            x0, _, x1, _ = line.get("bbox", (0, 0, 0, 0))
            center = (x0 + x1) / 2
            (left if mid_x is None or center < mid_x else right).append((round(line["bbox"][1], 1), text))
    # 按 y 排序，保持阅读顺序
    left.sort(key=lambda t: t[0])
    right.sort(key=lambda t: t[0])
    return "\n".join(t for _, t in left), "\n".join(t for _, t in right)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True)
    ap.add_argument("--source", required=True, help="题库里显示的书名，如「24秋 53天天练」")
    ap.add_argument("--subject", required=True, choices=["math", "chinese", "english", "science"])
    ap.add_argument("--user", required=True, help="写入哪个账号的题库")
    ap.add_argument("--grade", default="四年级上册")
    ap.add_argument("--target-width", type=int, default=1600, help="每个半页渲染后的目标像素宽度")
    ap.add_argument("--skip-answer-pages", action="store_true", help="跳过文末答案页")
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--import-dir", default=DEFAULT_IMPORT_DIR)
    args = ap.parse_args()

    if not os.path.isfile(args.pdf):
        sys.exit(f"找不到 PDF: {args.pdf}")

    job_id = new_id()
    out_dir = os.path.join(args.import_dir, job_id)
    os.makedirs(out_dir, exist_ok=True)

    doc = pymupdf.open(args.pdf)
    pages: list[tuple[int, str]] = []   # (顺序号, 文字层)
    splits = 0
    no_gutter: list[str] = []
    skipped_answer = 0
    lo_px = 10 ** 9

    for i in range(doc.page_count):
        page = doc.load_page(i)
        rect = page.rect
        full_text = page.get_text("text") or ""
        if args.skip_answer_pages and i > 0 and any(m in full_text for m in ANSWER_MARKERS):
            skipped_answer += 1
            continue

        is_spread = rect.height > 0 and rect.width / rect.height > SPREAD_RATIO
        mid = detect_gutter(page) if is_spread else None
        if is_spread and mid is None:
            no_gutter.append(os.path.basename(args.pdf) + f" 第{i+1}页")
        if mid is not None:
            splits += 1
            for side, (x0, x1) in enumerate(((rect.x0, mid), (mid, rect.x1))):
                clip = pymupdf.Rect(x0, rect.y0, x1, rect.y1)
                half_pt = clip.width
                dpi = dpi_for(half_pt, args.target_width)
                pix = page.get_pixmap(dpi=dpi, clip=clip)
                lo_px = min(lo_px, pix.width)
                idx = len(pages)
                pix.save(os.path.join(out_dir, f"p{idx + 1:03d}.jpg"), jpg_quality=85)
                left_text, right_text = page_text_by_side(page, mid)
                pages.append((idx, left_text if side == 0 else right_text))
        else:
            dpi = dpi_for(rect.width, args.target_width)
            pix = page.get_pixmap(dpi=dpi)
            lo_px = min(lo_px, pix.width)
            idx = len(pages)
            pix.save(os.path.join(out_dir, f"p{idx + 1:03d}.jpg"), jpg_quality=85)
            text, _ = page_text_by_side(page, None)
            pages.append((idx, text))
    doc.close()

    now = int(time.time() * 1000)
    con = sqlite3.connect(args.db, timeout=30)
    try:
        with con:  # 事务
            con.execute(
                "insert into BankImportJob (id,userId,fileName,fileType,totalPages,donePages,failedPages,status,subjectKey,gradeSemester,createdAt,updatedAt)"
                " values (?,?,?,?,?,0,0,'running',?,?,?,?)",
                (job_id, args.user, args.source, "scan", len(pages), args.subject, args.grade, now, now),
            )
            con.executemany(
                "insert into BankImportPage (id,jobId,pageIndex,status,itemsCount,textLayer) values (?,?,?,'pending',0,?)",
                [(new_id("cmp"), job_id, idx, text) for idx, text in pages],
            )
    finally:
        con.close()

    print(f"jobId={job_id}")
    print(f"页数={len(pages)}（原 PDF {i + 1} 页；双页拆分 {splits} 张；跳过答案页 {skipped_answer}）")
    print(f"页图目录={out_dir}（最小宽度 {lo_px}px）")
    if no_gutter:
        print("横版但未找到中缝（整页保留，需人工看一眼）: " + "；".join(no_gutter[:5]))


if __name__ == "__main__":
    main()