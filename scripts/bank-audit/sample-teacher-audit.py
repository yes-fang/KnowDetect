#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
题库质检 · B 阶段：teacher agent 抽样校准（走 magpie 网关）

用法:
  python3 sample-teacher-audit.py --model auto/glm-5.2
  python3 sample-teacher-audit.py --dry            # 只抽样不调 AI
  python3 sample-teacher-audit.py --per-class 5    # 每类抽 5 条
  python3 sample-teacher-audit.py --resume         # 跳过已判过的题

设计:
  - 只抽 A 阶段判为可疑的题（默认每类 10 条）+ 正常题 10 条对照组
  - 固定随机种子 42，可复现
  - 结果写 bank-audit.db 的 ai_sample_result，断点续跑
  - 只标记不删，不动主库
"""
import argparse, importlib.util, json, os, random, sqlite3, sys, time, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIT_DB = os.environ.get("BANK_AUDIT_DB", os.path.join(HERE, "data", "bank-audit.db"))
ENV_FILE = "/path/to/data/.env"
MAGPIE_URL = os.environ.get("MAGPIE_URL", "http://localhost:3430/v1/chat/completions")
SEED = 42

# 类别优先级（一题多命中时归到最严重的一类，保证抽样分桶不重叠）
CLASS_PRIORITY = ["disposition:archive", "split:suspect", "usable:info",
                  "integrity:suspect", "context:suspect", "figure:suspect"]

PROMPT = """你是资深小学四年级教师兼题库质检员。下面是从题库里抽出的一道题目记录。

【来源】{source}
【标签】{label}
【题型】{qtype}
【题干】
{stem}

【答案】
{answer}

【解析】
{analysis}

【机器可判定的配图事实】题干是否要求看图={need_fig}；库内是否有内嵌图={has_img}；是否有原页裁切依据={has_crop}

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
- integrity：complete=题干自洽完整；truncated=明显断句/缺内容；fragment=只是片段（名句赏析、知识点卡片、目录条目），不是独立题目
- split：ok=一道完整题；merged=一条里装了多道独立题；split=本身是某题的一部分（残片）
- context：self-contained=不依赖其他条目；needs-prev=必须看上文/上表/上一题才能做；needs-next=依赖下文
- figure：ok=不需要图或有图；missing=题干明确要求看图但没有任何图
- usable：usable=能直接做题；unusable=不能做（没题干/没答案且无法作答/是答案页）
- disposition：keep=保留；split=拆分；merge=合并；fix-figure=补图；archive=归档；review=人工复核"""


def read_env_key():
    for line in open(ENV_FILE, encoding="utf-8", errors="ignore"):
        if line.startswith("CUSTOM_MAGPIE_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("未找到 CUSTOM_MAGPIE_API_KEY")


def load_rules_module():
    spec = importlib.util.spec_from_file_location(
        "auditmod", os.path.join(HERE, "run-rules-audit.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def ensure_ai_tables(c):
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS ai_sample_run(
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          model TEXT NOT NULL,
          per_class INTEGER,
          note TEXT,
          started_at TEXT,
          finished_at TEXT
        );
        CREATE TABLE IF NOT EXISTS ai_sample_result(
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          run_id INTEGER NOT NULL,
          question_id TEXT NOT NULL,
          bucket TEXT NOT NULL,
          rule_verdict TEXT,
          source TEXT,
          integrity TEXT, split TEXT, context TEXT, figure TEXT,
          usable TEXT, disposition TEXT,
          confidence TEXT, reason TEXT, raw_json TEXT, created_at TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_q ON ai_sample_result(question_id, run_id);
        """
    )
    c.commit()


def call_magpie(key, model, prompt, timeout=90, retries=2, max_tokens=2500):
    body = json.dumps({
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.2,
        "max_tokens": max_tokens,   # glm-5.2 是推理模型，reasoning 计入输出，给太小会把 JSON 挤没
        "stream": False,
    }).encode()
    last = None
    for i in range(retries + 1):
        try:
            req = urllib.request.Request(
                MAGPIE_URL, data=body,
                headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = json.loads(r.read().decode())
            return data["choices"][0]["message"]["content"], None
        except Exception as e:
            last = f"{type(e).__name__}: {e}"
            time.sleep(1.5 * (i + 1))
    return None, last


def parse_json_block(text):
    """模型可能包 ```json 或前后有字，抠出第一个 {...}"""
    if not text:
        return None
    t = text.strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1] if "\n" in t else t
        t = t.rsplit("```", 1)[0]
    i, j = t.find("{"), t.rfind("}")
    if i < 0 or j <= i:
        return None
    try:
        return json.loads(t[i:j + 1])
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="auto/glm-5.2")
    ap.add_argument("--per-class", type=int, default=10)
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--sleep", type=float, default=0.8)
    ap.add_argument("--workers", type=int, default=3, help="并发数；网络等待为主，本地 CPU 几乎不耗")
    args = ap.parse_args()

    m = load_rules_module()
    mc = m.connect_main()
    rows = [dict(r) for r in mc.execute(
        'select id,importJobId,pageIndex,questionText,answerText,analysis,sourceLabel,'
        'questionType,fingerprint,figureSvg,figureImageUrl,figuresJson,bboxJson from "BankQuestion"')]
    mc.close()

    # 分桶
    buckets = {k: [] for k in CLASS_PRIORITY}
    buckets["control:ok"] = []
    for r in rows:
        verdicts = {res["rule"] + ":" + res["verdict"] for res in m.run_rules(r)}
        cls = None
        for p in CLASS_PRIORITY:
            if p in verdicts:
                cls = p
                break
        if cls:
            buckets[cls].append(r)
        else:
            buckets["control:ok"].append(r)

    rnd = random.Random(SEED)
    picked = []
    for cls, arr in buckets.items():
        n = args.per_class if cls != "control:ok" else min(10, args.per_class)
        if cls == "figure:suspect":
            n = min(len(arr), args.per_class)   # 只有 7 条，全抽
        sample = rnd.sample(arr, min(n, len(arr)))
        for r in sample:
            picked.append((cls, r))
        print(f"  {cls:<22} 池 {len(arr):>5}  抽 {len(sample)}")

    print(f"\n共抽 {len(picked)} 条")
    if args.dry:
        return

    key = read_env_key()
    ac = sqlite3.connect(AUDIT_DB)
    ensure_ai_tables(ac)
    cur = ac.execute(
        "insert into ai_sample_run(model, per_class, note, started_at) values(?,?,?,?)",
        (args.model, args.per_class, f"B 阶段抽样 {len(picked)} 条", time.strftime("%Y-%m-%dT%H:%M:%S")))
    run_id = cur.lastrowid
    ac.commit()
    print(f"ai_run_id={run_id}  model={args.model}")

    done = set()
    if args.resume:
        done = {r[0] for r in ac.execute("select question_id from ai_sample_result")}

    ok_n = fail_n = skip_n = 0
    from concurrent.futures import ThreadPoolExecutor, as_completed

    def work(item):
        idx, cls, r = item
        need_fig = "是" if m.NEED_FIG_RE.search(r["questionText"] or "") else "否"
        has_img = "是" if r["figureImageUrl"] else "否"
        has_crop = "是" if (r["bboxJson"] and m.page_files_ok(r["importJobId"], r["pageIndex"])) else "否"
        prompt = PROMPT.format(
            source="题庄同步" if (r["importJobId"] or "").startswith("tz-") else "扫描导入",
            label=(r["sourceLabel"] or "")[:60],
            qtype=r["questionType"] or "",
            stem=(r["questionText"] or "")[:3000],
            answer=(r["answerText"] or "")[:800],
            analysis=(r["analysis"] or "")[:800],
            need_fig=need_fig, has_img=has_img, has_crop=has_crop,
        )
        text, err = call_magpie(key, args.model, prompt)
        return idx, cls, r, text, err

    todo = [(i, c, r) for i, (c, r) in enumerate(picked, 1) if r["id"] not in done]
    skip_n = len(picked) - len(todo)
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = [ex.submit(work, it) for it in todo]
        for fut in as_completed(futs):
            idx, cls, r, text, err = fut.result()
            if err:
                print(f"  [{idx}] FAIL {r['id']} {err}")
                fail_n += 1
                continue
            d = parse_json_block(text)
            if not d:
                print(f"  [{idx}] BADJSON {r['id']} :: {(text or '')[:120]!r}")
                fail_n += 1
                continue
            ac.execute(
                "insert or replace into ai_sample_result(run_id,question_id,bucket,rule_verdict,source,"
                "integrity,split,context,figure,usable,disposition,confidence,reason,raw_json,created_at) "
                "values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (run_id, r["id"], cls, cls,
                 "tizhuang" if (r["importJobId"] or "").startswith("tz-") else "scan",
                 d.get("integrity"), d.get("split"), d.get("context"), d.get("figure"),
                 d.get("usable"), d.get("disposition"), d.get("confidence"),
                 (d.get("reason") or "")[:300], json.dumps(d, ensure_ascii=False),
                 time.strftime("%Y-%m-%dT%H:%M:%S")))
            ac.commit()
            ok_n += 1
            print(f"  [{idx}] {cls:<20} {str(d.get('disposition')):<10} {str(d.get('reason'))[:70]}")

    ac.execute("update ai_sample_run set finished_at=? where id=?",
               (time.strftime("%Y-%m-%dT%H:%M:%S"), run_id))
    ac.commit()
    print(f"\n完成: ok={ok_n} fail={fail_n} skip={skip_n}  (run_id={run_id})")
    ac.close()


if __name__ == "__main__":
    main()