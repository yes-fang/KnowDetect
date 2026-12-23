#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
C 阶段修正：① 配图维度按库内事实纠正（AI 看不到图）② 带 optionsJson 的复核题重判

用法:
  python3 apply-corrections.py --figure-only     # 只做配图纠正
  python3 apply-corrections.py --rejudge         # 重判带选项的 review 题
  python3 apply-corrections.py --all             # 两步都做
"""
import argparse, importlib.util, json, os, sqlite3, sys, time
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIT_DB = os.environ.get("BANK_AUDIT_DB", os.path.join(HERE, "data", "bank-audit.db"))
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"
MODEL = "group/never-stuck"


def load(name, fname):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, fname))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


rules = load("auditmod", "run-rules-audit.py")
smp = load("smpmod", "sample-teacher-audit.py")

PROMPT_OPT = """你是资深小学四年级教师兼题库质检员。下面是从题库里抽出的一道题目记录。

【来源】{source}
【标签】{label}
【题型】{qtype}
【题干】
{stem}

【选项】（单独存放，属于题干的一部分）
{options}

【答案】
{answer}

【解析】
{analysis}

【机器可判定的配图事实】题干是否要求看图={need_fig}；库内是否有内嵌图={has_img}；是否有原页裁切依据={has_crop}
注意：你看不到图片本身。只要 has_img 或 has_crop 为「是」，就不要判 figure=missing；只有两者都为「否」且题干明确要求看图时才判 missing。

请判断这道题作为「可独立使用的题目」是否合格，只输出一个 JSON 对象，不要任何解释文字：

{{
  "integrity": "complete|truncated|fragment|unknown",
  "split": "ok|merged|split|unknown",
  "context": "self-contained|needs-prev|needs-next|unknown",
  "figure": "ok|missing|unknown",
  "usable": "usable|unusable",
  "disposition": "keep|split|merge|fix-figure|archive|review",
  "confidence": "high|mid|low",
  "reason": "一句话中文理由"
}}

判定标准：
- integrity：complete=题干自洽完整；truncated=明显断句/缺内容；fragment=只是片段（名句赏析、知识点卡片），不是独立题目
- split：ok=一道完整题；merged=一条里装了多道独立题；split=本身是某题的一部分
- context：self-contained=不依赖其他条目；needs-prev=必须看上文/上表/上一题
- figure：ok=不需要图或有图；missing=题干要求看图且库里确实没有任何图
- usable：usable=能直接做题；unusable=不能做
- disposition：keep/split/merge/fix-figure/archive/review"""


def ensure_cols(c):
    cols = {r[1] for r in c.execute("pragma table_info('ai_full_result')")}
    for col in ("disposition_final", "correction"):
        if col not in cols:
            c.execute(f"alter table ai_full_result add column {col} TEXT")
    c.commit()


def figure_correction(c, mc):
    """AI 看不到图：有图/有裁切框却判 fix-figure 的，按事实改成 keep"""
    n_fix = n_ok = 0
    for r in c.execute("select id,question_id,disposition from ai_full_result "
                       "where disposition='fix-figure'").fetchall():
        q = mc.execute('select figureImageUrl,bboxJson,pageIndex,figuresJson from "BankQuestion" where id=?',
                       (r[1],)).fetchone()
        has = bool(q["figureImageUrl"]) or bool(q["bboxJson"] and q["pageIndex"] is not None) \
            or bool(q["figuresJson"] and q["figuresJson"] not in ("", "[]"))
        if has:
            c.execute("update ai_full_result set disposition_final='keep', correction=? where id=?",
                      ("库内有配图（内嵌图/裁切框），AI 看不到图误判为缺图", r[0]))
            n_ok += 1
        else:
            c.execute("update ai_full_result set disposition_final='fix-figure', correction='确认无任何配图' where id=?",
                      (r[0],))
            n_fix += 1
    # 其余行 final = 原判定
    c.execute("update ai_full_result set disposition_final=disposition where disposition_final is null")
    c.commit()
    print(f"配图纠正：真缺图 {n_fix} 条，误判改回可保留 {n_ok} 条")


def rejudge(c, mc):
    """带 optionsJson 的 review 题，带选项重判"""
    key = smp.read_env_key()
    targets = [dict(r) for r in c.execute(
        "select * from ai_full_result where disposition='review' "
        "and (correction is null or correction<>'带选项重判')")]
    todo = []
    for r in targets:
        q = mc.execute('select * from "BankQuestion" where id=?', (r["question_id"],)).fetchone()
        if q and q["optionsJson"] and q["optionsJson"] not in ("", "[]"):
            todo.append((r, q))
    print(f"带选项需重判：{len(todo)} 条")

    def work(item):
        r, q = item
        opts = []
        try:
            for o in json.loads(q["optionsJson"] or "[]"):
                opts.append(f"{o.get('label','')}. {o.get('text','')}")
        except Exception:
            opts = [q["optionsJson"]]
        prompt = PROMPT_OPT.format(
            source="题庄同步" if (q["importJobId"] or "").startswith("tz-") else "扫描导入",
            label=(q["sourceLabel"] or "")[:60], qtype=q["questionType"] or "",
            stem=(q["questionText"] or "")[:3000], options="\n".join(opts)[:1500],
            answer=(q["answerText"] or "")[:800], analysis=(q["analysis"] or "")[:800],
            need_fig="是" if rules.NEED_FIG_RE.search(q["questionText"] or "") else "否",
            has_img="是" if q["figureImageUrl"] else "否",
            has_crop="是" if (q["bboxJson"] and rules.page_files_ok(q["importJobId"], q["pageIndex"])) else "否")
        text, err = smp.call_magpie(key, MODEL, prompt, max_tokens=2500)
        return r, text, err

    ok = fail = 0
    with ThreadPoolExecutor(max_workers=3) as ex:
        futs = [ex.submit(work, it) for it in todo]
        for f in as_completed(futs):
            r, text, err = f.result()
            if err:
                fail += 1; print("  FAIL", r["question_id"], err[:80]); continue
            d = smp.parse_json_block(text or "")
            if not d:
                fail += 1; print("  BADJSON", r["question_id"]); continue
            c.execute("update ai_full_result set disposition=?, integrity=?, split=?, context=?, "
                      "figure=?, usable=?, confidence=?, reason=?, disposition_final=?, correction=? where id=?",
                      (d.get("disposition"), d.get("integrity"), d.get("split"), d.get("context"),
                       d.get("figure"), d.get("usable"), d.get("confidence"),
                       ("[带选项重判] " + (d.get("reason") or ""))[:300],
                       d.get("disposition"), "带选项重判", r["id"]))
            c.commit(); ok += 1
            if ok % 20 == 0:
                print(f"  重判进度 {ok}/{len(todo)}", flush=True)
    print(f"重判完成：ok={ok} fail={fail}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--figure-only", action="store_true")
    ap.add_argument("--rejudge", action="store_true")
    ap.add_argument("--all", action="store_true")
    args = ap.parse_args()
    c = sqlite3.connect(AUDIT_DB); c.row_factory = sqlite3.Row
    mc = sqlite3.connect(f"file:{MAIN_DB}?mode=ro", uri=True); mc.row_factory = sqlite3.Row
    ensure_cols(c)
    if args.all or args.figure_only:
        figure_correction(c, mc)
    if args.all or args.rejudge:
        rejudge(c, mc)
        c.execute("update ai_full_result set disposition_final=disposition where disposition_final is null")
        c.commit()


if __name__ == "__main__":
    main()