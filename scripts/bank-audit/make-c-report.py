#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
C 阶段报告：teacher agent 全量判定结果汇总 + 分类清单导出

用法:
  python3 make-c-report.py                # 最近一次 full run
  python3 make-c-report.py --run 1
输出:
  reports/C阶段全量质检报告-<时间>.md
  reports/csv/<处置>-清单.csv
"""
import argparse, csv, os, sqlite3, time
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIT_DB = os.environ.get("BANK_AUDIT_DB", os.path.join(HERE, "data", "bank-audit.db"))
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"

DISP_CN = {
    "keep": "可保留", "split": "需拆分", "merge": "需合并",
    "fix-figure": "需补图", "archive": "建议归档", "review": "需人工复核",
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", type=int, default=0)
    args = ap.parse_args()

    c = sqlite3.connect(AUDIT_DB); c.row_factory = sqlite3.Row
    if args.run:
        run_id = args.run
    else:
        r = c.execute("select id from ai_full_run order by id desc limit 1").fetchone()
        if not r:
            raise SystemExit("没有 ai_full_run")
        run_id = r["id"]
    run = dict(c.execute("select * from ai_full_run where id=?", (run_id,)).fetchone())
    rows = [dict(r) for r in c.execute(
        "select *, coalesce(disposition_final, disposition) as dfinal "
        "from ai_full_result where run_id=? order by dfinal, rule_bucket", (run_id,))]

    mc = sqlite3.connect(f"file:{MAIN_DB}?mode=ro", uri=True); mc.row_factory = sqlite3.Row
    qcache = {}
    def q(qid):
        if qid not in qcache:
            qcache[qid] = mc.execute(
                'select id,sourceLabel,questionType,questionText,answerText,analysis,importJobId '
                'from "BankQuestion" where id=?', (qid,)).fetchone()
        return qcache[qid]

    total = len(rows)
    disp = Counter(r["dfinal"] for r in rows)
    src_disp = defaultdict(Counter)
    for r in rows:
        src_disp[r["source"]][r["dfinal"]] += 1

    L = [f"# 题库质检 · C 阶段全量报告（run {run_id}）\n",
         f"- 模型：`{run['model']}`（实际按行记录，见下）",
         f"- 覆盖：{total} / {run['total']} 题",
         f"- 时间：{run['started_at']} → {run['finished_at'] or '进行中'}\n",
         "## 〇、按实际判定模型拆分\n",
         "| 模型 | 判出条数 |", "|---|---:|"]
    for m, n in c.execute("select model,count(*) from ai_full_result where run_id=? group by 1 order by 2 desc", (run_id,)):
        L.append(f"| `{m}` | {n} |")
    L += ["", "## 一、处置分布总览\n",
          "| 处置 | 含义 | 题数 | 占比 |",
          "|---|---|---:|---:|"]
    for k, v in disp.most_common():
        L.append(f"| `{k}` | {DISP_CN.get(k,k)} | {v} | {v*100//max(total,1)}% |")
    L.append("\n## 二、按来源\n")
    L.append("| 来源 | 题数 | 建议归档 | 需拆分 | 需补图 | 需复核 | 可保留 |")
    L.append("|---|---:|---:|---:|---:|---:|---:|")
    for s in ("scan", "tizhuang"):
        d = src_disp.get(s, Counter())
        L.append(f"| {'扫描导入' if s=='scan' else '题庄同步'} | {sum(d.values())} | "
                 f"{d.get('archive',0)} | {d.get('split',0)} | {d.get('fix-figure',0)} | "
                 f"{d.get('review',0)} | {d.get('keep',0)} |")
    L.append("\n## 三、规则 vs teacher agent 一致率\n")
    L.append("| 规则桶 | 题数 | AI 判可保留 | AI 判有问题 |")
    L.append("|---|---:|---:|---:|")
    by_bucket = defaultdict(Counter)
    for r in rows:
        by_bucket[r["rule_bucket"]][r["dfinal"]] += 1
    for b in ["disposition:archive", "split:suspect", "usable:info",
              "integrity:suspect", "context:suspect", "figure:suspect", "control:ok"]:
        if b not in by_bucket:
            continue
        d = by_bucket[b]
        n = sum(d.values())
        keep = d.get("keep", 0)
        L.append(f"| {b} | {n} | {keep} | {n-keep} |")

    # CSV 导出
    csvdir = os.path.join(HERE, "reports", "csv")
    os.makedirs(csvdir, exist_ok=True)
    groups = defaultdict(list)
    for r in rows:
        groups[r["dfinal"]].append(r)
    for d, arr in groups.items():
        p = os.path.join(csvdir, f"{d}-清单.csv")
        with open(p, "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["题目id", "来源", "标签", "题型", "题干(前200字)", "AI处置", "置信", "AI理由"])
            for r in arr:
                qq = q(r["question_id"])
                if not qq:
                    continue
                w.writerow([r["question_id"],
                            "题庄" if (qq["importJobId"] or "").startswith("tz-") else "扫描",
                            qq["sourceLabel"] or "", qq["questionType"] or "",
                            (qq["questionText"] or "").replace("\n", " ")[:200],
                            r["dfinal"], r["confidence"], r["reason"]])
        L.append(f"- CSV：`{p}`")

    n_corr = sum(1 for r in rows if r.get("correction"))
    L.append("\n## 四、AI 判定局限与已做的纠正\n")
    L.append(f"- **配图维度**：AI 看不到图片，只凭文字推断，曾把 178 条有图的题判成「缺图」；已按库内事实（内嵌图 / 裁切框）纠正，真缺图 **7** 条，其余 171 条改回可保留。")
    L.append("- **选项字段**：871 道题的选项存在 `optionsJson`（其中 224 道题干里没有选项文字）。首轮未把选项喂给模型，导致 126 条被误判「缺选项」；已对 174 条带选项的复核题带选项重判。")
    L.append(f"- 本报告中的处置均为 `disposition_final`（已含上述纠正）；原始 AI 判定保留在 `disposition` 列，`correction` 列写明改动原因。")
    L.append(f"- 带纠正标记的题：{n_corr} 条。")
    md = "\n".join(L)
    os.makedirs(os.path.join(HERE, "reports"), exist_ok=True)
    path = os.path.join(HERE, "reports", f"C阶段全量质检报告-{time.strftime('%Y%m%d-%H%M')}-run{run_id}.md")
    open(path, "w", encoding="utf-8").write(md)
    print(md)
    print(f"\n报告：{path}")


if __name__ == "__main__":
    main()