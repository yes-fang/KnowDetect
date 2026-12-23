#!/usr/bin/env bash
# M1+M2 上线步骤（用户验收后执行，按序跑）
# 用法: bash go-m2-live.sh
set -euo pipefail

SRC=/path/to/knowdetect-src
APP=/path/to/knowdetect-app
DATA=$APP/data
PY=python3
STAMP=$(date +%Y%m%d_%H%M%S)

echo "=== 1. 备份线上库（一致性快照）==="
$PY - "$DATA/knowdetect.db" "$DATA/.backup-m1m2-live-before-$STAMP.db" <<'PY'
import sqlite3, sys
src, dst = sys.argv[1], sys.argv[2]
s = sqlite3.connect(f"file:{src}?mode=ro", uri=True, timeout=120)
d = sqlite3.connect(dst)
s.backup(d); d.close(); s.close()
print("备份完成:", dst)
PY

echo "=== 2. M1：BankQuestion 加 quality 四列 + 索引（幂等）==="
$PY - "$DATA/knowdetect.db" <<'PY'
import sqlite3, sys
c = sqlite3.connect(sys.argv[1], timeout=120)
cols = [r[1] for r in c.execute('PRAGMA table_info("BankQuestion")').fetchall()]
adds = [
    ("qualityStatus", "TEXT NOT NULL DEFAULT 'PENDING_AUDIT'"),
    ("qualityIssues", "TEXT"),
    ("qualityCheckedAt", "DATETIME"),
    ("qualityRuleVersion", "INTEGER"),
]
for name, ddl in adds:
    if name not in cols:
        c.execute(f'ALTER TABLE "BankQuestion" ADD COLUMN "{name}" {ddl}')
        print("  加列", name)
c.execute('CREATE INDEX IF NOT EXISTS "BankQuestion_userId_subjectKey_qualityStatus_idx" ON "BankQuestion"("userId", "subjectKey", "qualityStatus")')
c.commit(); c.close()
print("quality 四列就绪")
PY

echo "=== 3. M1：存量质量打标（只在未打标时跑）==="
if $PY - "$DATA/knowdetect.db" <<'PY'
import sqlite3, sys
c = sqlite3.connect(sys.argv[1], timeout=120)
n = c.execute("SELECT count(*) FROM BankQuestion WHERE qualityCheckedAt IS NOT NULL").fetchone()[0]
c.close()
print("已打标题数:", n)
sys.exit(0 if n > 0 else 1)
PY
then
  echo "  已有打标，跳过（如需重打先确认）"
else
  $PY "$SRC/scripts/backfill-bank-quality.py" "$DATA/knowdetect.db" --apply
  $PY "$SRC/scripts/verify-bank-quality.py" "$DATA/knowdetect.db"
fi

echo "=== 4. M2：建 OutboxEvent 表（幂等）==="
$PY - "$DATA/knowdetect.db" <<'PY'
import sqlite3, sys
c = sqlite3.connect(sys.argv[1], timeout=120)
cols = [r[1] for r in c.execute('PRAGMA table_info(OutboxEvent)').fetchall()]
if cols:
    print("OutboxEvent 表已存在:", cols)
else:
    c.executescript('''
    CREATE TABLE "OutboxEvent" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "userId" TEXT,
      "eventType" TEXT NOT NULL,
      "payload" TEXT NOT NULL,
      "processedAt" DATETIME,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS "OutboxEvent_eventType_processedAt_idx" ON "OutboxEvent"("eventType", "processedAt");
    CREATE INDEX IF NOT EXISTS "OutboxEvent_userId_createdAt_idx" ON "OutboxEvent"("userId", "createdAt");
    ''')
    c.commit()
    print("OutboxEvent 表已创建")
c.close()
PY

echo "=== 5. 把新迁移标为已应用（线上已手工补齐，避免 golive 时 migrate deploy 撞重复列）==="
cd "$SRC"
DATABASE_URL="file:$DATA/knowdetect.db" node \
  node_modules/prisma/build/index.js migrate resolve --applied 20261214220000_schema_catch_up_2 || echo "  （可能已标记，忽略）"

echo "=== 6. 上线 ==="
bash "$SRC/golive.sh"

echo "=== 7. 上线后验证（人工确认 8801 正常后）==="
$PY "$SRC/scripts/verify-bank-quality.py" "$DATA/knowdetect.db" | tail -5
curl -s -o /dev/null -w "8801 /login -> %{http_code}\n" -m 8 http://127.0.0.1:8801/login