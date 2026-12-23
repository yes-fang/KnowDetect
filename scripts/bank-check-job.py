#!/usr/bin/env python3
"""题库入库质检：按任务打印进度与抽样题目，用于人工验收。

用法: python3 bank-check-job.py <jobId> [--samples 5]
"""
import argparse
import sqlite3
import sys

DB = "/path/to/knowdetect-app/data/knowdetect.db"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("job_id")
    ap.add_argument("--samples", type=int, default=5)
    a = ap.parse_args()

    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=30)
    c = con.cursor()
    job = c.execute(
        "select id,fileName,subjectKey,totalPages,donePages,failedPages,status from BankImportJob where id=?",
        (a.job_id,),
    ).fetchone()
    if not job:
        sys.exit("任务不存在")
    print(f"任务 {job[1]} | {job[2]} | 进度 {job[4]}/{job[3]} 完成，{job[5]} 失败，状态 {job[6]}")

    rows = c.execute(
        "select status,count(*) from BankImportPage where jobId=? group by status", (a.job_id,)
    ).fetchall()
    print("页状态:", dict(rows))
    degraded = c.execute(
        "select count(*) from BankImportPage where jobId=? and degraded=1", (a.job_id,)
    ).fetchone()[0]
    print(f"需复核页（degraded）: {degraded}")

    q_total = c.execute("select count(*) from BankQuestion where importJobId=?", (a.job_id,)).fetchone()[0]
    q_with_answer = c.execute(
        "select count(*) from BankQuestion where importJobId=? and answerText is not null and answerText!=''",
        (a.job_id,),
    ).fetchone()[0]
    q_with_tags = c.execute(
        "select count(distinct questionId) from BankTagLink where questionId in (select id from BankQuestion where importJobId=?)",
        (a.job_id,),
    ).fetchone()[0]
    print(f"题目 {q_total} 道 | 有答案 {q_with_answer} | 有标签 {q_with_tags}")

    print("\n抽样:")
    for i, (qt, at, an, lab, pi) in enumerate(
        c.execute(
            "select questionText,answerText,analysis,sourceLabel,pageIndex from BankQuestion"
            " where importJobId=? order by pageIndex,id limit ?",
            (a.job_id, a.samples),
        ),
        1,
    ):
        print(f"\n[{i}] 页{pi} 题号{lab}")
        print("  题干:", (qt or "").replace("\n", " ")[:110])
        print("  答案:", (at or "(空)").replace("\n", " ")[:80])
        print("  解析:", (an or "(空)").replace("\n", " ")[:80])
    con.close()


if __name__ == "__main__":
    main()