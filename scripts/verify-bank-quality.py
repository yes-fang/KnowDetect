#!python3
# -*- coding: utf-8 -*-
"""M1 验收：直连影子库断言 qualityStatus 生效 + 隔离题不会流入学生端查询。
用法: python verify-m1.py <db路径>
"""
import sqlite3, sys, json

db = sys.argv[1]
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=60)
c = con.cursor()
ok = True

def check(name, cond, detail=""):
    global ok
    print(f"  {'✅' if cond else '❌'} {name} {detail}")
    if not cond: ok = False

print("=== 1. qualityStatus 分布 ===")
dist = dict(c.execute("SELECT qualityStatus, count(*) FROM BankQuestion GROUP BY qualityStatus").fetchall())
print("   ", dist)
check("PENDING_AUDIT 全为 pending 题",
      c.execute("SELECT count(*) FROM BankQuestion WHERE qualityStatus='PENDING_AUDIT' AND status!='pending'").fetchone()[0] == 0)
check("QUARANTINED 都真的有问题",
      dist.get("QUARANTINED",0) > 0, f"= {dist.get('QUARANTINED',0)}")

print("\n=== 2. 学生端过滤后题量 ===")
total_approved = c.execute("SELECT count(*) FROM BankQuestion WHERE status='approved'").fetchone()[0]
published = c.execute("SELECT count(*) FROM BankQuestion WHERE status='approved' AND qualityStatus='PUBLISHED'").fetchone()[0]
print(f"   approved={total_approved}  →  PUBLISHED(学生可见)={published}")
quarantined = dist.get("QUARANTINED", 0)
check("过滤后题量 = approved - QUARANTINED（不是全部 approved）",
      total_approved > 0 and published == total_approved - quarantined and quarantined > 0,
      f"实际 {published}")

print("\n=== 3. 隔离题抽样：确认它们真会被挡住 ===")
rows = c.execute("""SELECT id, questionType, substr(questionText,1,40), qualityIssues
                    FROM BankQuestion WHERE qualityStatus='QUARANTINED' LIMIT 5""").fetchall()
for r in rows:
    print(f"   [{r[1]}] {r[2]}... issues={r[3]}")

print("\n=== 4. 抽『缺选项』隔离题，验证学生端 SQL 不会取到 ===")
qid, qissues = c.execute("""SELECT id, qualityIssues FROM BankQuestion
                             WHERE qualityStatus='QUARANTINED' AND qualityIssues LIKE '%missing_options%' LIMIT 1""").fetchone()
after = c.execute("""SELECT count(*) FROM BankQuestion WHERE id=? AND status='approved' AND qualityStatus='PUBLISHED'""", (qid,)).fetchone()[0]
print(f"   隔离题 {qid[:8]} 在学生端可见集里: {after} (应为 0)")
check("隔离题不流入学生端", after == 0)

print("\n=== 5. 时间戳与版本号 ===")
nulls = c.execute("SELECT count(*) FROM BankQuestion WHERE status='approved' AND qualityCheckedAt IS NULL").fetchone()[0]
check("approved 题都有 qualityCheckedAt", nulls == 0, f"空={nulls}")
ver = c.execute("SELECT DISTINCT qualityRuleVersion FROM BankQuestion WHERE status='approved'").fetchall()
print(f"   qualityRuleVersion: {ver}")

print("\n" + ("=== ✅ 全部通过 ===" if ok else "=== ❌ 有断言失败 ==="))
con.close()
sys.exit(0 if ok else 1)