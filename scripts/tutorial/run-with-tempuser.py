#!/usr/bin/env python3
"""通用：建临时镜像账号 → 跑指定 node 脚本 → finally 精确清理。

用法: NODE_SCRIPT=scripts/tutorial/xxx.mjs VERIFY_PW=<口令> python3 scripts/tutorial/run-with-tempuser.py
清理范围：临时 User 行 + 其 Subject / ErrorItem / ImportTask 行（访问页面会自动建空壳学科）。
源账号只读镜像，不动其任何数据。
"""
import os, subprocess, sys, sqlite3, time, uuid

DB = "/path/to/knowdetect-app/data/knowdetect.db"
W = "/path/to/knowdetect-src"
NODE = "node"
SRC_EMAIL = "admin@example.com"
TMP_EMAIL = "uicheck_tut@local.test"
HASH = "$2b$10$zzihZT.m5rvcSR.k/EnIcexcyyaGbObH.O2vsQJTm8If/k/xO1Hru"
NODE_SCRIPT = os.environ.get("NODE_SCRIPT")
if not NODE_SCRIPT:
    sys.exit("缺 NODE_SCRIPT")


def counts(c, uid):
    return {t: c.execute(f'select count(*) from "{t}" where userId = ?', (uid,)).fetchone()[0]
            for t in ("Subject", "ErrorItem", "ImportTask", "ImportBatch", "HomeworkBatch")}


c = sqlite3.connect(DB, timeout=60); c.row_factory = sqlite3.Row
src = c.execute("select * from User where email = ?", (SRC_EMAIL,)).fetchone()
if not src:
    sys.exit(f"源账号不存在: {SRC_EMAIL}")
c.execute("delete from User where email = ?", (TMP_EMAIL,))
uid = "uicht" + uuid.uuid4().hex[:18]
row = dict(src)
row.update({"id": uid, "email": TMP_EMAIL, "password": HASH, "name": "教程截图",
            "createdAt": time.strftime("%Y-%m-%d %H:%M:%S")})
c.execute('insert into "User" (%s) values (%s)' % (",".join(row), ",".join("?" * len(row))), list(row.values()))
c.commit(); c.close()
print(f"[临时账号] id={uid} email={TMP_EMAIL}")

env = dict(os.environ)
env.update({"EMAIL": TMP_EMAIL, "PW": env.get("VERIFY_PW", ""), "TUT_USER_ID": uid})
rc = 1
try:
    r = subprocess.run([NODE, os.path.join(W, NODE_SCRIPT)], cwd=W, env=env,
                       capture_output=True, text=True, timeout=int(os.environ.get("TIMEOUT", "600")))
    print(r.stdout[-12000:])
    if r.returncode != 0:
        print("STDERR:", r.stderr[-4000:], file=sys.stderr)
    rc = r.returncode
finally:
    c2 = sqlite3.connect(DB, timeout=60)
    before = counts(c2, uid)
    for t in ("ImportTask", "ImportBatch", "ErrorItem", "Subject", "HomeworkBatch"):
        c2.execute(f'delete from "{t}" where userId = ?', (uid,))
    c2.execute('delete from "User" where id = ?', (uid,))
    c2.commit()
    left = {"user": c2.execute('select count(*) from "User" where id = ?', (uid,)).fetchone()[0],
            **counts(c2, uid)}
    n_user = c2.execute('select count(*) from "User"').fetchone()[0]
    n_sub = c2.execute('select count(*) from "Subject"').fetchone()[0]
    print(f"[清理] 期间产生的数据={before} ｜ 清理后残留={left}")
    print(f"[清理] 全库 User={n_user} Subject={n_sub}")
    c2.close()
sys.exit(rc)
