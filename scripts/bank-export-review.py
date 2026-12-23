#!/usr/bin/env python3
"""导出「需复核页」清单：抽出题数少于 OCR 题号数的页，按书汇总。

输出 CSV + Markdown 到 AI全科侦探/复核清单/ 下，供人工抽查。
用法: python3 bank-export-review.py [--out-dir <dir>]
"""
import argparse
import csv
import json
import os
import sqlite3
import time

DB = "/path/to/knowdetect-app/data/knowdetect.db"
DEFAULT_OUT = "/path/to/knowdetect-docs/复核清单"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", default=DEFAULT_OUT)
    ap.add_argument("--max-extracted", type=int, default=0,
                    help="只导出抽出条数 <= N 的页（0=不限；建议 1，用于挑真漏题）")
    a = ap.parse_args()
    os.makedirs(a.out_dir, exist_ok=True)

    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=30)
    c = con.cursor()
    rows = c.execute(
        "select j.fileName, j.subjectKey, p.pageIndex, coalesce(p.ocrCount,0),"
        " coalesce(p.extractedCount,0), p.itemsCount, p.verifyJson, p.error"
        " from BankImportPage p join BankImportJob j on j.id = p.jobId"
        " where p.jobId like 'cmi%' and p.status='done'"
        "   and coalesce(p.extractedCount,0) < coalesce(p.ocrCount,0)"
        + (" and coalesce(p.extractedCount,0) <= ?" if a.max_extracted else "")
        + " order by j.createdAt desc, p.pageIndex",
        (a.max_extracted,) if a.max_extracted else (),
    ).fetchall()

    tag = f"高危" if a.max_extracted else "全部"
    stamp = time.strftime("%Y%m%d_%H%M")
    csv_path = os.path.join(a.out_dir, f"需复核页_{tag}_{stamp}.csv")
    md_path = os.path.join(a.out_dir, f"需复核页_{tag}_{stamp}.md")
    with open(csv_path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["书名", "学科", "页序(从1)", "OCR题号数", "抽出条数", "入库条数", "缺的题号", "备注"])
        for name, subject, page_index, ocr, extracted, items, verify_json, error in rows:
            missing = ""
            try:
                missing = ",".join((json.loads(verify_json or "{}").get("missing") or [])[:20])
            except Exception:
                pass
            w.writerow([name, subject, (page_index or 0) + 1, ocr, extracted, items, missing, (error or "")[:60]])

    by_book: dict[str, list] = {}
    for r in rows:
        by_book.setdefault(f"{r[0]}（{r[1]}）", []).append(r)
    title = "高危页（抽出≤%d 条，疑似整页漏题）" % a.max_extracted if a.max_extracted else "需复核页清单"
    lines = [f"# {title}（{time.strftime('%Y-%m-%d %H:%M')}）", "",
             f"共 {len(rows)} 页抽出数少于 OCR 题号数，分布 {len(by_book)} 本书。", "",
             "说明：OCR 会把小节号（1.2.3.）也算成题号，AI 可能把一组小题合成一条，"
             "所以这份清单包含两类：**真漏题** 与 **合并导致的误报**。请按页对照原书判断。", ""]
    for book, items_list in by_book.items():
        lines.append(f"## {book} — {len(items_list)} 页")
        lines.append("")
        lines.append("| 页 | OCR题号 | 抽出 | 入库 | 缺的题号 |")
        lines.append("|---|---|---|---|---|")
        for _, _, page_index, ocr, extracted, items, verify_json, _err in items_list:
            missing = ""
            try:
                missing = ",".join((json.loads(verify_json or "{}").get("missing") or [])[:12])
            except Exception:
                pass
            lines.append(f"| {(page_index or 0) + 1} | {ocr} | {extracted} | {items} | {missing} |")
        lines.append("")
    open(md_path, "w").write("\n".join(lines))

    print(f"CSV: {csv_path}")
    print(f"Markdown: {md_path}")
    print(f"共 {len(rows)} 页 / {len(by_book)} 本书")
    con.close()


if __name__ == "__main__":
    main()