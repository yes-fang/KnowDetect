#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
B 阶段校准报告：规则判定 vs teacher agent 判定，逐类对比一致率

用法:
  python3 make-b-report.py            # 取最近一次 ai_sample_run
  python3 make-b-report.py --run 2    # 指定 run_id
输出:
  控制台摘要 + reports/B阶段校准报告-<时间>.md
"""
import argparse, json, os, sqlite3, time
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIT_DB = os.environ.get("BANK_AUDIT_DB", os.path.join(HERE, "data", "bank-audit.db"))
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"

# 规则桶 → AI 处置的「预期一致」映射
EXPECT = {
    "disposition:archive": {"archive"},
    "split:suspect":       {"split", "merge"},
    "usable:suspect":      {"keep", "review"},      # 缺答案/解析不一定不可用，看题型
    "integrity:suspect":   {"archive", "split", "review"},
    "context:suspect":     {"review", "split", "merge"},
    "figure:suspect":      {"keep", "fix-figure"},
    "control:ok":          {"keep"},
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", type=int, default=0)
    args = ap.parse_args()

    c = sqlite3.connect(AUDIT_DB)
    c.row_factory = sqlite3.Row
    if args.run:
        run_id = args.run
    else:
        row = c.execute("select id from ai_sample_run order by id desc limit 1").fetchone()
        if not row:
            raise SystemExit("没有 ai_sample_run 记录")
        run_id = row["id"]
    run = dict(c.execute("select * from ai_sample_run where id=?", (run_id,)).fetchone())
    rows = [dict(r) for r in c.execute(
        "select * from ai_sample_result where run_id=? order by bucket, id", (run_id,))]

    mc = sqlite3.connect(f"file:{MAIN_DB}?mode=ro", uri=True)
    mc.row_factory = sqlite3.Row

    by_bucket = defaultdict(list)
    for r in rows:
        by_bucket[r["bucket"]].append(r)

    lines = []
    lines.append(f"# 题库质检 · B 阶段校准报告（run {run_id}）\n")
    lines.append(f"- 模型：`{run['model']}`（auto/glm-5.2 路由组当时无实例，改用同模型直达渠道 zhipu/glm-5.2）")
    lines.append(f"- 抽样：每类 {run['per_class']} 条 + 正常对照 10 条")
    lines.append(f"- 开始/结束：{run['started_at']} → {run['finished_at']}\n")

    total = 0
    agree = 0
    lines.append("## 一、按桶的一致率\n")
    lines.append("| 抽样桶 | 条数 | AI 处置分布 | 规则-AI 一致 | 一致率 |")
    lines.append("|---|---:|---|---:|---:|")
    for bucket in ["disposition:archive", "split:suspect", "usable:suspect",
                   "integrity:suspect", "context:suspect", "figure:suspect", "control:ok"]:
        arr = by_bucket.get(bucket, [])
        if not arr:
            continue
        dist = Counter(r["disposition"] for r in arr)
        exp = EXPECT.get(bucket, set())
        a = sum(1 for r in arr if r["disposition"] in exp)
        total += len(arr)
        agree += a
        dist_txt = ", ".join(f"{k}×{v}" for k, v in dist.most_common())
        lines.append(f"| {bucket} | {len(arr)} | {dist_txt} | {a}/{len(arr)} | {a*100//len(arr)}% |")
    lines.append(f"\n**总体一致率：{agree}/{total} = {agree*100//max(total,1)}%**\n")

    lines.append("## 二、逐条明细（含规则命中 / AI 理由）\n")
    for bucket in ["disposition:archive", "split:suspect", "usable:suspect",
                   "integrity:suspect", "context:suspect", "figure:suspect", "control:ok"]:
        arr = by_bucket.get(bucket, [])
        if not arr:
            continue
        lines.append(f"### {bucket}（{len(arr)} 条）\n")
        for r in arr:
            q = mc.execute('select questionText,answerText,sourceLabel,importJobId,questionType '
                           'from "BankQuestion" where id=?', (r["question_id"],)).fetchone()
            if not q:
                continue
            src = "题庄" if (q["importJobId"] or "").startswith("tz-") else "扫描"
            stem = (q["questionText"] or "").replace("\n", " / ")[:180]
            lines.append(f"- **{r['question_id'][:10]}** [{src}|{q['questionType']}] "
                         f"AI=`{r['disposition']}` ({r['confidence']}) 规则=`{r['bucket']}`")
            lines.append(f"  - 题干：{stem}")
            lines.append(f"  - AI 理由：{r['reason']}")
        lines.append("")

    lines.append("## 三、结论与下一步\n")
    lines.append("- 规则与 AI 分歧集中的桶，说明规则口径需要按 AI 判定修正，再进 C 阶段全量。")
    lines.append("- 一致率高的桶可以直接进 C 阶段批量判（省 token）。")
    lines.append("- 全部只标记不删，处置留人工。")

    md = "\n".join(lines)
    os.makedirs(os.path.join(HERE, "reports"), exist_ok=True)
    path = os.path.join(HERE, "reports", f"B阶段校准报告-{time.strftime('%Y%m%d-%H%M')}-run{run_id}.md")
    open(path, "w", encoding="utf-8").write(md)
    print(md[:4000])
    print(f"\n报告已写入: {path}")


if __name__ == "__main__":
    main()