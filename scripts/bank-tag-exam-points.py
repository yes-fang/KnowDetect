#!/usr/bin/env python3
"""给题库题目打「考点」标签（标签体系 v2 的 exam_point 维度）。

背景：TaxonomyValue 里已有 59 个考点值，但 QuestionTaxon 是空的，
所以选题弹窗的「考点」筛选点了没结果。这个脚本用 AI 批量打标填上。

用法:
  python3 bank-tag-exam-points.py [--limit 0] [--batch 8] [--sleep 2] [--dry-run]
"""
import argparse
import json
import os
import re
import sqlite3
import time
import urllib.request

DB = "/path/to/knowdetect-app/data/knowdetect.db"
CONFIG = "/path/to/knowdetect-app/data/config/app-config.json"
TAGGER_VERSION = "ep-v1"

SYSTEM = """你是小学教辅题目分析助手。给你一份「考点清单」（code｜考点名）和若干道题目，
请为每道题选出 1~3 个最匹配的考点 code（必须是清单里出现过的 code，不要编造）。

只输出 JSON 数组，形如：
[{"i":1,"codes":["EP-CHN-PRON"]},{"i":2,"codes":["EP-CHN-IDIOM","EP-CHN-WORDMEAN"]}]
不要输出解释、不要加代码块围栏。"""


def load_ai():
    cfg = json.load(open(CONFIG))
    inst = cfg["openai"]["instances"][0]
    return inst["baseUrl"].rstrip("/"), inst["model"], inst.get("apiKey") or ""


def call(base, model, key, messages, timeout=180):
    payload = {"model": model, "temperature": 0.1, "max_tokens": 800, "messages": messages}
    req = urllib.request.Request(
        base + "/chat/completions",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode())
    return data["choices"][0]["message"]["content"], data.get("usage", {})


def parse_codes(text, allowed):
    text = text.strip()
    text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.M).strip()
    match = re.search(r"\[[\s\S]*\]", text)
    if not match:
        return []
    try:
        rows = json.loads(match.group(0))
    except Exception:
        return []
    out = []
    for row in rows:
        codes = [code for code in (row.get("codes") or []) if code in allowed]
        out.append((int(row.get("i", 0)), codes[:3]))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--sleep", type=float, default=2.0)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    base, model, key = load_ai()
    con = sqlite3.connect(DB, timeout=60)
    con.execute("PRAGMA busy_timeout=60000")
    c = con.cursor()

    dim = c.execute("select id from TaxonomyDimension where key='exam_point'").fetchone()
    if not dim:
        raise SystemExit("找不到 exam_point 维度")
    dim_id = dim[0]
    values = c.execute(
        "select id, code, name, coalesce(subjectScope,'all') from TaxonomyValue"
        " where dimensionId=? and isActive=1 order by code",
        (dim_id,),
    ).fetchall()
    by_subject = {}
    for vid, code, name, scope in values:
        by_subject.setdefault(scope, []).append((vid, code, name))

    questions = c.execute(
        "select id, subjectKey, questionText from BankQuestion"
        " where importJobId like 'cmi%' and id not in"
        "   (select ownerId from QuestionTaxon where ownerType='bank')"
        " order by createdAt"
    ).fetchall()
    if args.limit:
        questions = questions[: args.limit]
    print(f"待打标 {len(questions)} 题；考点值 {len(values)} 个")

    total_tagged = 0
    t0 = time.time()
    for start in range(0, len(questions), args.batch):
        chunk = questions[start : start + args.batch]
        subject = chunk[0][1] or "chinese"
        pool = by_subject.get(subject, []) + by_subject.get("all", [])
        if not pool:
            continue
        allowed = {code for _, code, _ in pool}
        catalog = "\n".join(f"{code}｜{name}" for _, code, name in pool)
        lines = []
        for idx, (qid, _subject, text) in enumerate(chunk, 1):
            lines.append(f"[{idx}] {(text or '')[:220]}")
        messages = [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": f"考点清单：\n{catalog}\n\n题目：\n" + "\n\n".join(lines)},
        ]
        try:
            content, _usage = call(base, model, key, messages)
            rows = parse_codes(content, allowed)
        except Exception as exc:
            print(f"  批次 {start // args.batch + 1} 失败: {exc}")
            time.sleep(5)
            continue

        id_by_code = {code: vid for vid, code, _ in pool}
        inserts = []
        for i, codes in rows:
            if not (1 <= i <= len(chunk)):
                continue
            qid = chunk[i - 1][0]
            for rank, code in enumerate(codes):
                inserts.append((f"qt{os.urandom(6).hex()}", "bank", qid, dim_id, id_by_code[code],
                                1 if rank == 0 else 0, 0.8 if rank == 0 else 0.5,
                                "ai", model, TAGGER_VERSION, int(time.time() * 1000), int(time.time() * 1000)))
        if inserts and not args.dry_run:
            with con:
                con.executemany(
                    "insert into QuestionTaxon (id,ownerType,ownerId,dimensionId,valueId,isPrimary,confidence,source,model,taggerVersion,createdAt,updatedAt)"
                    " values (?,?,?,?,?,?,?,?,?,?,?,?)",
                    inserts,
                )
        total_tagged += len({row[2] for row in inserts})
        done = start + len(chunk)
        rate = done / max(1, time.time() - t0)
        print(f"  {done}/{len(questions)} 题，已标 {total_tagged} 题，{rate:.2f} 题/秒", flush=True)
        time.sleep(args.sleep)

    print(f"完成：{total_tagged} 题打上考点，用时 {time.time() - t0:.0f}s")
    con.close()


if __name__ == "__main__":
    main()