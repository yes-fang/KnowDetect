#!python3
# -*- coding: utf-8 -*-
"""M1 存量质量打标：给 BankQuestion 打 qualityStatus。
规则与 src/lib/bank/quality.ts computeQualityIssues 完全一致。
用法: python backfill-quality.py <db路径> [--apply]
默认 dry-run 只统计；--apply 才写库。
"""
import sqlite3, sys, json, datetime

FIG_MARKERS = ["如图","见图","下图","图示","右图","左图","看图","观察图"]
QUALITY_RULE_VERSION = 1

def has_figure(q):
    return bool(q["figuresJson"] not in (None,"","[]") or q["figureSvg"] not in (None,"") or q["figureImageUrl"] not in (None,""))

def is_choice(q):
    t = (q["questionType"] or "").lower()
    return "choice" in t or "选择" in t

def has_options(q):
    if q["optionsJson"] in (None,"","[]"):
        return False
    try:
        opts = json.loads(q["optionsJson"])
        if not isinstance(opts, list): return False
        valid = [o for o in opts if o and (isinstance(o.get("label"), str) or isinstance(o.get("text"), str))]
        return len(valid) >= 2
    except Exception:
        return False

def compute(q):
    issues = []
    if any(m in (q["questionText"] or "") for m in FIG_MARKERS) and not has_figure(q):
        issues.append("missing_figure")
    if is_choice(q) and not has_options(q):
        issues.append("missing_options")
    if not (q["answerText"] or "").strip():
        issues.append("missing_answer")
    if issues:
        return "QUARANTINED", issues
    if not (q["questionType"] or "").strip():
        return "NEEDS_REVIEW", ["missing_type"]
    return "PUBLISHED", []

def main():
    db = sys.argv[1]
    apply = "--apply" in sys.argv
    con = sqlite3.connect(db, timeout=120)
    c = con.cursor()

    # 先加列（幂等）
    c.execute("PRAGMA table_info(BankQuestion)")
    cols = [r[1] for r in c.fetchall()]
    for col, ddl in [
        ("qualityStatus","TEXT NOT NULL DEFAULT 'PENDING_AUDIT'"),
        ("qualityIssues","TEXT"),
        ("qualityCheckedAt","DATETIME"),
        ("qualityRuleVersion","INTEGER"),
    ]:
        if col not in cols:
            c.execute(f'ALTER TABLE "BankQuestion" ADD COLUMN "{col}" {ddl}')
            print(f"  加列 {col}")

    rows = c.execute('''SELECT id, questionText, questionType, answerText, optionsJson,
                               figuresJson, figureSvg, figureImageUrl, status
                        FROM "BankQuestion"''').fetchall()
    cols_i = {name:i for i,name in enumerate(["id","questionText","questionType","answerText","optionsJson","figuresJson","figureSvg","figureImageUrl","status"])}

    stats = {"PUBLISHED":0, "QUARANTINED":0, "NEEDS_REVIEW":0, "PENDING_AUDIT":0}
    by_issue = {}
    updates = []
    now = datetime.datetime.now(datetime.timezone.utc).isoformat() + "Z"

    for r in rows:
        q = {k: r[cols_i[k]] for k in cols_i}
        if q["status"] != "approved":
            stats["PENDING_AUDIT"] += 1
            continue
        status, issues = compute(q)
        stats[status] += 1
        for iss in issues:
            by_issue[iss] = by_issue.get(iss, 0) + 1
        updates.append((status, json.dumps(issues, ensure_ascii=False), now, QUALITY_RULE_VERSION, q["id"]))

    print(f"\n=== 结果（{'写库' if apply else 'dry-run'}）===")
    print(f"  PUBLISHED:    {stats['PUBLISHED']}")
    print(f"  QUARANTINED:  {stats['QUARANTINED']}")
    print(f"  NEEDS_REVIEW: {stats['NEEDS_REVIEW']}")
    print(f"  PENDING_AUDIT:{stats['PENDING_AUDIT']} (pending 题，不参与)")
    print(f"  问题分布: {by_issue}")

    if apply and updates:
        c.executemany('''UPDATE "BankQuestion" SET qualityStatus=?, qualityIssues=?, qualityCheckedAt=?, qualityRuleVersion=? WHERE id=?''', updates)
        con.commit()
        # 验证
        c.execute("SELECT qualityStatus, count(*) FROM BankQuestion GROUP BY qualityStatus")
        print("\n=== 写后验证 ===")
        for row in c.fetchall():
            print(f"  {row[0]}: {row[1]}")
    con.close()

if __name__ == "__main__":
    main()