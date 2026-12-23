#!/usr/bin/env python3
"""27 道题 DOM 快照：临时账号 + 复制错题本 → 跑 node 快照 → finally 还原。

用法：
    python3 scripts/dom-snapshot.py write      # 建/更新基线（确认排版对了之后才用）
    python3 scripts/dom-snapshot.py check      # 与基线比对，打印变化清单

题号清单存在 .snapshots/ids.txt（一行一个），首次缺省用内置的 27 道。
"""
import json
import os
import sqlite3
import subprocess
import sys
import time
import uuid

DB = "/path/to/knowdetect-app/data/knowdetect.db"
W = "/path/to/knowdetect-src"
DIR = f"{W}/.snapshots"
TMP_EMAIL = "uicheck_snap@local.test"
HASH = "$2b$10$zzihZT.m5rvcSR.k/EnIcexcyyaGbObH.O2vsQJTm8If/k/xO1Hru"

# 账本里出现过的全部题号（27 道题的集合，含已修好的，改坏了会立刻暴露）
DEFAULT_IDS = [
    "5n4KQi", "WyCpEw", "KPCcCd", "5tSQVs", "Ca9SUw", "bxjkqz", "boP9Mr",
    "6P1WU8", "FizCVY", "Dkdgr8", "ymjFjA", "kRS7VR",
    "Qa7Qj2", "atxJsm", "aPLXcv", "ZZX8Mz", "QozxGe", "1aYFKJ",
    "sWfWPt", "hTrhuT", "aXKGxi", "5LUoTJ", "p6ui2R", "9YFUDH",
]

mode = (sys.argv[1] if len(sys.argv) > 1 else "check").lower()
os.makedirs(DIR, exist_ok=True)
ids_file = f"{DIR}/ids.txt"
short_ids = open(ids_file).read().split() if os.path.exists(ids_file) else DEFAULT_IDS


def conn():
    c = sqlite3.connect(DB, timeout=60)
    c.row_factory = sqlite3.Row
    return c


c = conn()
rows = []
for sid in short_ids:
    r = c.execute('select id, userId, subjectId from "ErrorItem" where shortId = ?', (sid,)).fetchone()
    if r:
        rows.append({"shortId": sid, "id": r["id"], "owner": r["userId"], "subject": r["subjectId"]})
if not rows:
    sys.exit("没有可快照的题号")

owner_id = rows[0]["owner"]
src = c.execute('select * from "User" where id = ?', (owner_id,)).fetchone()
c.execute('delete from "User" where email = ?', (TMP_EMAIL,))
tmp_id = "uicheck" + uuid.uuid4().hex[:18]
u = dict(src)
u.update({"id": tmp_id, "email": TMP_EMAIL, "password": HASH, "name": "DOM 快照",
          "createdAt": time.strftime("%Y-%m-%d %H:%M:%S")})
c.execute('insert into "User" (%s) values (%s)' % (",".join(u), ",".join("?" * len(u))), list(u.values()))

subject_map = {}
for row in rows:
    orig = row["subject"]
    if orig not in subject_map:
        s = dict(c.execute('select * from "Subject" where id = ?', (orig,)).fetchone())
        s.update({"id": "uichksub" + uuid.uuid4().hex[:16], "userId": tmp_id})
        c.execute('insert into "Subject" (%s) values (%s)' % (",".join(s), ",".join("?" * len(s))), list(s.values()))
        subject_map[orig] = s["id"]
    c.execute('update "ErrorItem" set userId = ?, subjectId = ? where id = ?', (tmp_id, subject_map[orig], row["id"]))
c.commit()
c.close()

items = [{"shortId": r["shortId"], "url": f"http://127.0.0.1:8801/error-items/{r['id']}"} for r in rows]
try:
    env = dict(os.environ)
    env.update({
        "EMAIL": TMP_EMAIL,
        "PW": env.get("VERIFY_PW", ""),
        "ITEMS": json.dumps(items),
        "SNAPSHOT_MODE": mode,
        "SNAPSHOT_DIR": DIR,
        "PATH": "/path/to/data/nodejs/node-v22.16.0-linux-x64/bin:" + env.get("PATH", ""),
    })
    subprocess.run(["node", f"{W}/scripts/dom-snapshot.mjs"], env=env, timeout=900)
finally:
    c = conn()
    for row in rows:
        c.execute('update "ErrorItem" set userId = ?, subjectId = ? where id = ?', (row["owner"], row["subject"], row["id"]))
    for sub_id in subject_map.values():
        c.execute('delete from "Subject" where id = ?', (sub_id,))
    c.execute('delete from "User" where id = ?', (tmp_id,))
    c.commit()
    left = c.execute(
        'select count(*) from "ErrorItem" where shortId in (%s) and userId != ?' % ",".join("?" * len(short_ids)),
        [*short_ids, owner_id],
    ).fetchone()[0]
    c.close()
    print(json.dumps({"restored_ok": left == 0, "snapshotted": len(rows)}, ensure_ascii=False), flush=True)
