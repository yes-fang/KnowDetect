#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
题库质检 · C 阶段：teacher agent 全量逐题判定（glm-5.2）

用法:
  python3 full-teacher-audit.py --limit 5              # 冒烟
  python3 full-teacher-audit.py --workers 4            # 全量（断点续跑）
  python3 full-teacher-audit.py --resume               # 续跑：跳过本 run 已判过的
  python3 full-teacher-audit.py --new-run              # 开一个新 run 从头跑

行为:
  - 逐题读主库（只读），结果写 bank-audit.db 的 ai_full_result
  - 默认复用最近一次 kind='full' 的 run，崩溃/重启后自动跳过已判题
  - 只标记不删，不动线上库
"""
import argparse, importlib.util, json, os, sqlite3, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIT_DB = os.environ.get("BANK_AUDIT_DB", os.path.join(HERE, "data", "bank-audit.db"))
ENV_FILE = "/path/to/data/.env"
MAGPIE_URL = os.environ.get("MAGPIE_URL", "http://localhost:3430/v1/chat/completions")


def load(name, fname):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, fname))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


# 余额不足/欠费类错误：重试无意义，必须立刻停，否则会「快速失败」几千条还报完成
FATAL_PATTERNS = ("余额不足", "balance is insufficient", "无可用资源包", "insufficient_quota")


def classify_error(err: str) -> str:
    """返回 fatal / ratelimit / transient"""
    e = (err or "").lower()
    if any(p.lower() in e for p in FATAL_PATTERNS):
        return "fatal"
    if "429" in e or "too many requests" in e:
        return "ratelimit"
    return "transient"


rules = load("auditmod", "run-rules-audit.py")
smp = load("smpmod", "sample-teacher-audit.py")

PRIORITY = ["disposition:archive", "split:suspect", "usable:info",
            "integrity:suspect", "context:suspect", "figure:suspect"]


def ensure(c):
    c.executescript("""
    CREATE TABLE IF NOT EXISTS ai_full_run(
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, model TEXT, note TEXT,
      total INTEGER, started_at TEXT, finished_at TEXT);
    CREATE TABLE IF NOT EXISTS ai_full_result(
      id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL,
      question_id TEXT NOT NULL, source TEXT, rule_bucket TEXT,
      integrity TEXT, split TEXT, context TEXT, figure TEXT, usable TEXT,
      disposition TEXT, confidence TEXT, reason TEXT, raw_json TEXT, created_at TEXT,
      model TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_full_q ON ai_full_result(question_id, run_id);
    CREATE INDEX IF NOT EXISTS idx_full_run ON ai_full_result(run_id);
    """)
    # 老库补 model 列
    cols = {r[1] for r in c.execute("pragma table_info('ai_full_result')")}
    if "model" not in cols:
        c.execute("alter table ai_full_result add column model TEXT")
    c.commit()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="zhipu/glm-5.2")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--new-run", action="store_true")
    ap.add_argument("--sleep", type=float, default=0.0)
    ap.add_argument("--max-tokens", type=int, default=2500,
                    help="重试被截断的题时调到 4000")
    ap.add_argument("--stop-after-fails", type=int, default=10,
                    help="连续失败多少条就主动停止（防欠费/限流空打）")
    args = ap.parse_args()

    mc = rules.connect_main()
    rows = [dict(r) for r in mc.execute(
        'select id,importJobId,pageIndex,questionText,answerText,analysis,sourceLabel,'
        'questionType,fingerprint,figureSvg,figureImageUrl,figuresJson,bboxJson from "BankQuestion"')]
    mc.close()
    if args.limit:
        rows = rows[: args.limit]

    ac = sqlite3.connect(AUDIT_DB, timeout=30)
    ensure(ac)

    run_id = None
    if not args.new_run:
        r = ac.execute("select id from ai_full_run where kind='full' order by id desc limit 1").fetchone()
        if r:
            run_id = r[0]
    if run_id is None:
        cur = ac.execute(
            "insert into ai_full_run(kind,model,note,total,started_at) values('full',?,?,?,?)",
            (args.model, f"C 阶段全量 {len(rows)} 题", len(rows), time.strftime("%Y-%m-%dT%H:%M:%S")))
        run_id = cur.lastrowid
        ac.commit()
    done = {r[0] for r in ac.execute("select question_id from ai_full_result where run_id=?", (run_id,))}
    ac.execute("update ai_full_run set total=? where id=?", (len(rows), run_id))
    ac.commit()
    todo = [r for r in rows if r["id"] not in done]
    print(f"run_id={run_id} 总 {len(rows)} 已判 {len(done)} 待判 {len(todo)}", flush=True)
    if not todo:
        ac.execute("update ai_full_run set finished_at=? where id=? and finished_at is null",
                   (time.strftime("%Y-%m-%dT%H:%M:%S"), run_id))
        ac.commit()
        return

    key = smp.read_env_key()

    def bucket_of(r):
        vs = {res["rule"] + ":" + res["verdict"] for res in rules.run_rules(r)}
        for p in PRIORITY:
            if p in vs:
                return p
        return "control:ok"

    def judge(r):
        need_fig = "是" if rules.NEED_FIG_RE.search(r["questionText"] or "") else "否"
        has_img = "是" if r["figureImageUrl"] else "否"
        has_crop = "是" if (r["bboxJson"] and rules.page_files_ok(r["importJobId"], r["pageIndex"])) else "否"
        prompt = smp.PROMPT.format(
            source="题庄同步" if (r["importJobId"] or "").startswith("tz-") else "扫描导入",
            label=(r["sourceLabel"] or "")[:60], qtype=r["questionType"] or "",
            stem=(r["questionText"] or "")[:3000],
            answer=(r["answerText"] or "")[:800], analysis=(r["analysis"] or "")[:800],
            need_fig=need_fig, has_img=has_img, has_crop=has_crop)
        text, err = smp.call_magpie(key, args.model, prompt, max_tokens=args.max_tokens)
        return r, text, err

    ok = fail = 0
    consec_fail = 0
    fatal = None
    t0 = time.time()
    ex = ThreadPoolExecutor(max_workers=args.workers)
    try:
        futs = {ex.submit(judge, r): r for r in todo}
        for fut in as_completed(futs):
            if fatal:
                break
            r, text, err = fut.result()
            if err:
                fail += 1
                consec_fail += 1
                kind = classify_error(err)
                print(f"FAIL[{kind}] {r['id']} {err[:120]}", flush=True)
                if kind == "fatal":
                    fatal = err
                    break
                if kind == "ratelimit":
                    print("  429 限流，按 Retry-After 等 60 秒", flush=True)
                    time.sleep(60)
                if consec_fail >= args.stop_after_fails:
                    fatal = f"连续失败 {consec_fail} 条，主动停止（最后错误：{err[:100]}）"
                    break
                continue
            consec_fail = 0
            d = smp.parse_json_block(text or "")
            if not d:
                fail += 1
                print(f"BADJSON {r['id']} :: {(text or '')[:80]!r}", flush=True)
                continue
            ac.execute(
                "insert or replace into ai_full_result(run_id,question_id,source,rule_bucket,"
                "integrity,split,context,figure,usable,disposition,confidence,reason,raw_json,created_at,model) "
                "values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (run_id, r["id"],
                 "tizhuang" if (r["importJobId"] or "").startswith("tz-") else "scan",
                 bucket_of(r), d.get("integrity"), d.get("split"), d.get("context"),
                 d.get("figure"), d.get("usable"), d.get("disposition"), d.get("confidence"),
                 (d.get("reason") or "")[:300], json.dumps(d, ensure_ascii=False),
                 time.strftime("%Y-%m-%dT%H:%M:%S"), args.model))
            ac.commit()
            ok += 1
            if ok % 25 == 0:
                el = time.time() - t0
                rate = ok / el if el else 0
                left = (len(todo) - ok - fail) / rate if rate else 0
                print(f"[{ok+len(done)}/{len(rows)}] ok={ok} fail={fail} "
                      f"速率={rate:.2f}/s 预计剩余={left/3600:.1f}h", flush=True)
            if args.sleep:
                time.sleep(args.sleep)
    finally:
        # 致命错误时立刻取消排队中的请求，避免继续空打
        ex.shutdown(wait=False, cancel_futures=True)

    if fatal:
        print(f"\n>>> 已中止：{fatal}", flush=True)
        print(f">>> 本次已判 {ok} 条，累计 {len(done)+ok}/{len(rows)}；run 未标记完成，重跑会自动续上", flush=True)
        sys.exit(3)

    ac.execute("update ai_full_run set finished_at=? where id=?",
               (time.strftime("%Y-%m-%dT%H:%M:%S"), run_id))
    ac.commit()
    print(f"完成: ok={ok} fail={fail} 总耗时={(time.time()-t0)/3600:.2f}h (run_id={run_id})", flush=True)


if __name__ == "__main__":
    main()