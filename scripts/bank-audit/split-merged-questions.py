#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把「多道独立题合并成一条」的题库记录拆开（保守策略：材料题/一题多问不拆）

策略：
  - 只处理 C 阶段判 split 的题，且题型不是 reading/cloze/writing
  - 由模型判断哪些小题是「独立题」（各有完整题干和独立答案）；共享材料/共用题干的不拆
  - 新题 status=pending（待人工确认），原题 status=pending（保留可回滚，不删）
  - 全部操作记入 audit 库 split_log，可按 run 回滚

用法:
  python3 split-merged-questions.py --limit 10 --dry     # 试跑 10 条，不写库
  python3 split-merged-questions.py --limit 10 --apply   # 试跑 10 条并写库
  python3 split-merged-questions.py --apply              # 全量
"""
import argparse, json, os, sqlite3, time, uuid
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIT_DB = os.path.join(HERE, "data", "bank-audit.db")
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"
MODEL = "group/never-stuck"


def load(name, fname):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, fname))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


smp = load("smpmod", "sample-teacher-audit.py")

PROMPT = """你是资深小学教师，负责把题库里「一条记录装了多道题」的内容拆成独立题目。

【原记录】
标签：{label}
题型：{qtype}

【题干】
{stem}

【答案】
{answer}

【解析】
{analysis}

拆分规则（务必严格遵守）：
1. **拆分粒度 = 题号级**：以 1. / 2. / 3. 这样的题号为单位拆，**不要**再把同一题号下面的多个算式、多个空格、多个小问继续拆开。
   例：「三、计算下面各题。1. 直接写出得数。（4个算式）2. 笔算下面各题。（6个算式）」→ 只拆成 2 条，每条保留该组全部算式。
2. 只有当每个题号都有【自己完整的题干】和【自己独立的答案】时才算独立题。
3. 【小节标题不算共享题干】：「一、填一填」「二、选一选」「三、计算下面各题」「四、解决问题」只是分区标题，下面的各题号应当拆开。
4. 真正的「不拆」只有三种：① 共用一段材料（短文、表格、海报等）后跟若干小问；② 共用一幅图后跟若干小问；③ 一道题的连续小问（(1)(2)(3) 层层递进、后一问依赖前一问）。
5. 拆出来的每道题必须能单独作答，不能依赖同组里其他题。
6. **每条的题干必须互不相同**；如果你发现拆出来的多条题干一模一样，说明那不是多道题，应当返回 keep。
7. 题干逐字保留，不要改写、不要补全、不要删减；保留 LaTeX（$...$）原样；行首原有的题号可以保留。
8. 答案按题号拆分；解析能对应就带上，对应不上留空。
9. 选择题如果有选项，放进 options（label/text 数组），题干里不要再重复选项行。

只输出 JSON，不要解释：
{{
  "decision": "split" | "keep",
  "reason": "一句话",
  "items": [
    {{"questionText": "…", "answerText": "…", "analysis": "…", "options": [{{"label":"A","text":"…"}}]}}
  ]
}}

decision=keep 时 items 必须为空数组。"""


def ensure(c):
    c.executescript("""
    CREATE TABLE IF NOT EXISTS split_log(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      origin_id TEXT NOT NULL, new_id TEXT NOT NULL,
      idx INTEGER, note TEXT, created_at TEXT);
    CREATE INDEX IF NOT EXISTS idx_split_origin ON split_log(origin_id);
    """)
    c.commit()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--model", default=MODEL)
    args = ap.parse_args()

    ac = sqlite3.connect(AUDIT_DB); ac.row_factory = sqlite3.Row
    ensure(ac)
    mc = sqlite3.connect(MAIN_DB, timeout=60); mc.row_factory = sqlite3.Row

    cand = [dict(r) for r in ac.execute(
        "select question_id from ai_full_result "
        "where coalesce(disposition_final,disposition)='split'")]
    todo = []
    for r in cand:
        q = mc.execute('select * from "BankQuestion" where id=?', (r["question_id"],)).fetchone()
        if not q:
            continue
        if (q["questionType"] or "") in ("reading", "cloze", "writing"):
            continue                      # 材料题/写作不拆
        if ac.execute("select 1 from split_log where origin_id=? limit 1", (q["id"],)).fetchone():
            continue                      # 已处理过
        todo.append(dict(q))
    if args.limit:
        todo = todo[: args.limit]
    print(f"候选 {len(todo)} 条（已排除阅读/完形/写作）")

    key = smp.read_env_key()

    def work(q):
        opts = ""
        if q["optionsJson"]:
            try:
                opts = "\n".join(f"{o['label']}. {o['text']}" for o in json.loads(q["optionsJson"]))
            except Exception:
                opts = q["optionsJson"]
        prompt = PROMPT.format(label=(q["sourceLabel"] or "")[:60], qtype=q.get("questionType") or "",
                               stem=(q["questionText"] or "")[:3000],
                               answer=(q["answerText"] or "")[:1500],
                               analysis=(q["analysis"] or "")[:800])
        if opts:
            prompt += f"\n\n【原记录里的选项】\n{opts[:1500]}"
        text, err = smp.call_magpie(key, args.model, prompt, max_tokens=4200, timeout=200)
        if not err and not smp.parse_json_block(text or ""):
            # 输出被截断：重试一次，要求压缩输出（不带解析）
            short = prompt.replace('只输出 JSON，不要解释：',
                                   '只输出 JSON，不要解释；**不要输出 analysis 字段**；题干照录但不要多余空格：')
            text2, err2 = smp.call_magpie(key, args.model, short, max_tokens=9000, timeout=240)
            if not err2:
                text, err = text2, None
        return q, text, err

    n_split = n_keep = n_new = 0
    done_i = 0

    def write_one(q, d):
        nonlocal n_split, n_keep, n_new
        items = d.get("items") or []
        dec = d.get("decision")
        stems = [(it.get("questionText") or "").strip() for it in items]
        if dec == "split" and len(set(stems)) < len(stems):
            n_keep += 1
            print(f"  KEEP {q['id'][:10]} [{ (q['sourceLabel'] or '')[:16] }] 拆出的题干重复，判定无效", flush=True)
            return
        if dec != "split" or len(items) < 2:
            n_keep += 1
            print(f"  KEEP {q['id'][:10]} [{ (q['sourceLabel'] or '')[:16] }] {d.get('reason','')[:50]}", flush=True)
            return
        n_split += 1; n_new += len(items)
        print(f"  SPLIT {q['id'][:10]} [{ (q['sourceLabel'] or '')[:16] }] → {len(items)} 条", flush=True)
        ts = time.strftime("%Y-%m-%dT%H:%M:%S")
        for i, it in enumerate(items, 1):
            nid = "cq" + uuid.uuid4().hex[:24]
            mc.execute(
                'insert into "BankQuestion"(id,userId,subjectKey,gradeSemester,questionText,answerText,analysis,'
                'questionType,difficulty,figureSvg,figureImageUrl,fingerprint,sourceId,createdAt,updatedAt,status,'
                'importJobId,pageIndex,sourceImageUrl,sourceLabel,bboxJson,optionsJson,blanksJson,figuresJson,'
                'structureVer,answerSource) '
                'values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                (nid, q["userId"], q["subjectKey"], q["gradeSemester"],
                 it.get("questionText") or "", it.get("answerText") or "", it.get("analysis") or "",
                 q["questionType"], q["difficulty"], None,
                 q["figureImageUrl"] if i == 1 else None,
                 None, None, ts, ts, "pending",
                 q["importJobId"], q["pageIndex"], None,
                 f"{q['sourceLabel'] or ''}#{i}",
                 q["bboxJson"] if i == 1 else None,
                 json.dumps(it.get("options"), ensure_ascii=False) if it.get("options") else None,
                 None, None, None, q["answerSource"]))
            ac.execute("insert into split_log(origin_id,new_id,idx,note,created_at) values(?,?,?,?,?)",
                       (q["id"], nid, i, d.get("reason", "")[:200], ts))
        mc.execute('update "BankQuestion" set status=?, updatedAt=? where id=?',
                   ("pending", ts, q["id"]))
        mc.commit(); ac.commit()

    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = [ex.submit(work, q) for q in todo]
        for f in as_completed(futs):
            q, text, err = f.result()
            done_i += 1
            if err:
                print(f"  FAIL {q['id'][:10]} {err[:70]}", flush=True); continue
            d = smp.parse_json_block(text or "")
            if not d:
                print(f"  BADJSON {q['id'][:10]}", flush=True); continue
            if args.apply:
                write_one(q, d)
            else:
                # dry：只打印不写库
                items = d.get("items") or []
                dec = d.get("decision")
                if dec == "split" and len(items) >= 2:
                    n_split += 1; n_new += len(items)
                    print(f"  SPLIT {q['id'][:10]} → {len(items)} 条：{d.get('reason','')[:40]}", flush=True)
                else:
                    n_keep += 1
                    print(f"  KEEP {q['id'][:10]} {d.get('reason','')[:50]}", flush=True)
            if done_i % 20 == 0:
                print(f"  进度 {done_i}/{len(todo)}  可拆 {n_split} 新题 {n_new}", flush=True)

    print(f"\n汇总：判可拆 {n_split} 条 → 生成 {n_new} 条新题；判不拆 {n_keep} 条")
    if not args.apply:
        print("（dry 运行，未写库）")


if __name__ == "__main__":
    main()