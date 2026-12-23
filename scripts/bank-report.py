#!/usr/bin/env python3
"""入库进度与质量报告：按台账 + DB 汇总，输出可直接贴给用户的中文摘要。

用法: python3 bank-report.py [--user <userId>]
"""
import argparse
import json
import os
import sqlite3
import time

SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LEDGER = os.path.join(SRC, "manifests", "bank-import-ledger.json")
QUEUE = os.path.join(SRC, "manifests", "bank-import-queue.tsv")
DB = "/path/to/knowdetect-app/data/knowdetect.db"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--user", default="cmw8ru2um0000yvrq2lw9hvpb")
    a = ap.parse_args()

    ledger = json.load(open(LEDGER)) if os.path.isfile(LEDGER) else {}
    queue = [l.split("\t") for l in open(QUEUE).read().splitlines()[1:]]
    paper = [r for r in queue if len(r) >= 5 and r[2] == "paper"]
    done_books = [r for r in paper if (ledger.get(r[4]) or {}).get("status") == "done"]
    running = [r for r in paper if (ledger.get(r[4]) or {}).get("status") == "running"]

    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=30)
    c = con.cursor()
    total_q = c.execute("select count(*) from BankQuestion where userId=?", (a.user,)).fetchone()[0]
    pending_q = c.execute("select count(*) from BankQuestion where userId=? and status='pending'", (a.user,)).fetchone()[0]
    with_ans = c.execute(
        "select count(*) from BankQuestion where userId=? and answerText is not null and answerText!=''", (a.user,)
    ).fetchone()[0]
    with_tag = c.execute(
        "select count(distinct bq.id) from BankQuestion bq join BankTagLink l on l.questionId=bq.id where bq.userId=?",
        (a.user,),
    ).fetchone()[0]
    by_subject = c.execute(
        "select coalesce(subjectKey,'?'), count(*) from BankQuestion where userId=? group by 1 order by 2 desc",
        (a.user,),
    ).fetchall()
    # 真实缺题：抽出题数少于 OCR 题号数
    missing_pages = c.execute(
        "select count(*) from BankImportPage where coalesce(extractedCount,0) < coalesce(ocrCount,0) and status='done'"
    ).fetchone()[0]
    done_pages = c.execute("select count(*) from BankImportPage where status='done'").fetchone()[0]
    failed_pages = c.execute("select count(*) from BankImportPage where status='failed'").fetchone()[0]
    con.close()

    pages_done = sum(int((ledger.get(r[4]) or {}).get("pagesProcessed") or 0) for r in done_books)
    pages_all = sum(int(r[0]) for r in paper)
    print(f"时间：{time.strftime('%F %H:%M')}")
    print(f"队列：{len(paper)} 本 / {pages_all} 页｜已完成 {len(done_books)} 本｜进行中 {len(running)} 本")
    print(f"页进度：已处理 {pages_done} / {pages_all} 页（{pages_done / max(1, pages_all) * 100:.1f}%）｜失败页 {failed_pages}")
    print(f"题库（你的账号）：{total_q} 题（本批待确认 {pending_q}）｜有答案 {with_ans}｜有标签 {with_tag}")
    print(f"页面缺题提示：{missing_pages} / {done_pages} 页抽出数少于 OCR 题号数（需复核）")
    print("分学科：" + "，".join(f"{s} {n}" for s, n in by_subject))
    print("\n已完成的书：")
    for r in sorted(done_books, key=lambda x: int(x[0])):
        e = ledger[r[4]]
        print(f"  {r[0]:>3} 页  {r[3]}：{e.get('created')} 题，重复 {e.get('duplicate')}，"
              f"需复核 {e.get('degradedPages')} 页，{e.get('elapsedSec')}s")


if __name__ == "__main__":
    main()