#!/usr/bin/env python3
"""给已入库但没有配图的题目补裁原页图（按 bboxJson 的题号区间）。

只处理：题干/小题头提到 图/图片/看图/表/数轴/钟面，且 figureImageUrl 为空，且有 bboxJson。
用法: python3 bank-backfill-figures.py [--job 前缀] [--limit 0] [--dry-run]
"""
import argparse
import json
import os
import re
import sqlite3
import time

from PIL import Image

DB = "/path/to/knowdetect-app/data/knowdetect.db"
IMPORT_DIR = "/path/to/knowdetect-app/data/bank-import"
NEED = re.compile(r"图|图片|看图|下图|如图|表|数轴|钟面")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--job-prefix", default="cmi")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    con = sqlite3.connect(DB, timeout=60)
    con.execute("PRAGMA busy_timeout=60000")
    c = con.cursor()
    rows = c.execute(
        "select id,importJobId,pageIndex,bboxJson,questionText from BankQuestion"
        " where importJobId like ? and (figureImageUrl is null or figureImageUrl='')",
        (a.job_prefix + "%",),
    ).fetchall()
    todo = [r for r in rows if r[3] and NEED.search((r[4] or "")[:60])]
    if a.limit:
        todo = todo[: a.limit]
    print(f"候选 {len(todo)} 题（无配图且题干提到图）")

    done = missing = 0
    t0 = time.time()
    for qid, job, page_index, bbox_json, text in todo:
        img_path = os.path.join(IMPORT_DIR, job, f"p{(page_index or 0) + 1:03d}.jpg")
        if not os.path.isfile(img_path):
            missing += 1
            continue
        try:
            box = json.loads(bbox_json)
            with Image.open(img_path) as im:
                w, h = im.size
                top = max(0, int(box["y"] * h))
                bottom = min(h, int((box["y"] + box["height"]) * h))
                if bottom - top < 40:
                    missing += 1
                    continue
                crop = im.crop((0, top, w, bottom)).convert("RGB")
                crop.thumbnail((1400, 1400))
                out = os.path.join("/tmp/ab/figs", f"{qid}.jpg")
                os.makedirs("/tmp/ab/figs", exist_ok=True)
                crop.save(out, "JPEG", quality=82)
            if not a.dry_run:
                # 用文件路径而不是 base64 太大，这里转 data URL 写库（与应用一致）
                import base64
                data = base64.b64encode(open(out, "rb").read()).decode()
                with con:
                    con.execute("update BankQuestion set figureImageUrl=? where id=?",
                                (f"data:image/jpeg;base64,{data}", qid))
                os.remove(out)
            done += 1
        except Exception as e:
            print("  失败", qid, e)
            missing += 1
    print(f"补图完成 {done} 题，跳过 {missing} 题，用时 {time.time() - t0:.0f}s")
    con.close()


if __name__ == "__main__":
    main()