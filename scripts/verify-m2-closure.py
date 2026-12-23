#!python3
# -*- coding: utf-8 -*-
"""M2 批改闭环验收断言（对应 M2批改闭环-交付标准-20261214.md 的 S1/S2/S3/S5）
用法: python verify-m2.py <db路径> <batchId> [--before]
--before: 记录调用前基线（写进同目录 .m2-baseline.json）
默认: 校验调用后的状态
"""
import sqlite3, sys, json, os
from datetime import datetime, timedelta, timezone

CST = timezone(timedelta(hours=8))
db = sys.argv[1]
batch_id = sys.argv[2]
before = "--before" in sys.argv

con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=60)
c = con.cursor()
ok = True

def check(name, cond, detail=""):
    global ok
    print(f"  {'✅' if cond else '❌'} {name} {detail}")
    if not cond: ok = False

if before:
    snap = {
        "errorItem": c.execute("SELECT count(*) FROM ErrorItem").fetchone()[0],
        "practiceRecord": c.execute("SELECT count(*) FROM PracticeRecord").fetchone()[0],
        "reviewSchedule": c.execute("SELECT count(*) FROM ReviewSchedule").fetchone()[0],
        "outboxEvent": c.execute("SELECT count(*) FROM OutboxEvent").fetchone()[0],
        "confirmedItems": c.execute(
            "SELECT count(*) FROM HomeworkItem WHERE batchId=? AND confirmed=1", (batch_id,)).fetchone()[0],
    }
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".m2-baseline.json")
    json.dump({"batchId": batch_id, **snap}, open(path, "w"))
    print("基线已记录:", json.dumps(snap, ensure_ascii=False))
    con.close()
    sys.exit(0)

base_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".m2-baseline.json")
base = json.load(open(base_path)) if os.path.exists(base_path) else None

print(f"=== M2 验收 batch={batch_id} ===")
print("基线:", base)

# 本批次新入库的错题
rows = c.execute("""
    SELECT hi.id, hi.confirmed, hi.errorItemId, ei.id
    FROM HomeworkItem hi LEFT JOIN ErrorItem ei ON ei.id = hi.errorItemId
    WHERE hi.batchId=? AND hi.confirmed=1 AND hi.verdict IN ('wrong','unknown')
""", (batch_id,)).fetchall()
print(f"\n批次已确认错题数: {len(rows)}")
check("有错题入库", len(rows) > 0, f"={len(rows)}")

# S1: 每条错题都有 1 条 PracticeRecord(source=homework, result=wrong)
print("\n=== S1 首次作答记录 ===")
missing_pr = []
dup_pr = []
for r in rows:
    eid = r[2]
    if not eid:
        missing_pr.append(r[0]); continue
    n = c.execute("""SELECT count(*) FROM PracticeRecord
                     WHERE errorItemId=? AND source='homework' AND result='wrong'""", (eid,)).fetchone()[0]
    if n == 0: missing_pr.append(eid)
    elif n > 1: dup_pr.append((eid, n))
check("每条新错题都有 homework/wrong 作答记录", len(missing_pr) == 0, f"缺 {len(missing_pr)} 条: {missing_pr[:5]}")
check("没有重复作答记录", len(dup_pr) == 0, f"重复 {len(dup_pr)}: {dup_pr[:3]}")

# S2: 复习排期存在，scheduledFor 约等于入库日+1天零点
print("\n=== S2 复习排期 ===")
missing_rs = []
for r in rows:
    eid = r[2]
    if not eid: continue
    rs = c.execute("SELECT scheduledFor FROM ReviewSchedule WHERE errorItemId=?", (eid,)).fetchone()
    if not rs:
        missing_rs.append(eid)
check("每条新错题都有复习排期", len(missing_rs) == 0, f"缺 {len(missing_rs)}: {missing_rs[:5]}")
if rows:
    eid = rows[0][2]
    if eid:
        rs = c.execute("SELECT scheduledFor FROM ReviewSchedule WHERE errorItemId=?", (eid,)).fetchone()
        if rs:
            sf = rs[0]
            # Prisma 毫秒整数或 ISO 字符串
            if isinstance(sf, (int, float)):
                dt = datetime.fromtimestamp(sf/1000, CST)
            else:
                dt = datetime.fromisoformat(str(sf).replace("Z","+00:00")).astimezone(CST)
            today0 = datetime.now(CST).replace(hour=0,minute=0,second=0,microsecond=0)
            expect = today0 + timedelta(days=1)
            diff = abs((dt - expect).total_seconds())
            check("排期 ≈ 明天零点", diff < 86400, f"实际 {dt.isoformat()} 期望≈{expect.isoformat()}")

# S3: 幂等 —— 与基线对比数量
print("\n=== S3 幂等（与基线比）===")
if base:
    now = {
        "errorItem": c.execute("SELECT count(*) FROM ErrorItem").fetchone()[0],
        "practiceRecord": c.execute("SELECT count(*) FROM PracticeRecord").fetchone()[0],
        "reviewSchedule": c.execute("SELECT count(*) FROM ReviewSchedule").fetchone()[0],
        "outboxEvent": c.execute("SELECT count(*) FROM OutboxEvent").fetchone()[0],
    }
    added_error = now["errorItem"] - base["errorItem"]
    added_pr = now["practiceRecord"] - base["practiceRecord"]
    print(f"  新增: ErrorItem +{added_error}, PracticeRecord +{added_pr}, ReviewSchedule +{now['reviewSchedule']-base['reviewSchedule']}, Outbox +{now['outboxEvent']-base['outboxEvent']}")
    check("新增 ErrorItem 数 == 新错题数", added_error == len(rows), f"{added_error} vs {len(rows)}")
    check("PracticeRecord 新增 == ErrorItem 新增（每错题恰1条）", added_pr == added_error, f"{added_pr} vs {added_error}")
    check("OutboxEvent 新增 == ErrorItem 新增（每错题1条桩）", now["outboxEvent"]-base["outboxEvent"] == added_error, f"{now['outboxEvent']-base['outboxEvent']} vs {added_error}")

# S5: outbox 事件
print("\n=== S5 Outbox 埋桩 ===")
n_outbox = c.execute("""SELECT count(*) FROM OutboxEvent WHERE eventType='error_item.created'
                        AND payload LIKE ?""", (f'%"{batch_id}"%',)).fetchone()[0]
check("outbox 有本批 error_item.created 事件", n_outbox > 0, f"={n_outbox}")

print("\n" + ("=== ✅ 全部通过 ===" if ok else "=== ❌ 有断言失败 ==="))
con.close()
sys.exit(0 if ok else 1)