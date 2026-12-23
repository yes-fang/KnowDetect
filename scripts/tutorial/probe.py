#!/usr/bin/env python3
"""教程截图前置探针：临时镜像账号登录 → 打印关键页面结构 → finally 删除临时用户。

用法: VERIFY_PW=<口令> python3 scripts/tutorial/probe.py
只读页面，不写任何业务数据（仅插入/删除一条临时 User 行）。
"""
import os, subprocess, sys, sqlite3, time, uuid, json

DB = "/path/to/knowdetect-app/data/knowdetect.db"
W = "/path/to/knowdetect-src"
NODE = "node"
SRC_EMAIL = "admin@example.com"
TMP_EMAIL = "uicheck_tut@local.test"
HASH = "$2b$10$zzihZT.m5rvcSR.k/EnIcexcyyaGbObH.O2vsQJTm8If/k/xO1Hru"

c = sqlite3.connect(DB, timeout=60); c.row_factory = sqlite3.Row
src = c.execute("select * from User where email = ?", (SRC_EMAIL,)).fetchone()
if not src:
    sys.exit(f"源账号不存在: {SRC_EMAIL}")
c.execute("delete from User where email = ?", (TMP_EMAIL,))
uid = "uicht" + uuid.uuid4().hex[:18]
row = dict(src)
row.update({"id": uid, "email": TMP_EMAIL, "password": HASH, "name": "教程截图",
            "createdAt": time.strftime("%Y-%m-%d %H:%M:%S")})
c.execute('insert into "User" (%s) values (%s)' % (",".join(row), ",".join("?" * len(row))),
          list(row.values()))
c.commit()
print(f"临时账号已建: {TMP_EMAIL} id={uid}")
c.close()

env = dict(os.environ)
env.update({"EMAIL": TMP_EMAIL, "PW": env.get("VERIFY_PW", ""), "TUT_USER_ID": uid})
try:
    r = subprocess.run([NODE, f"{W}/scripts/tutorial/probe.mjs"], cwd=W, env=env,
                       capture_output=True, text=True, timeout=300)
    print(r.stdout[-6000:])
    if r.returncode != 0:
        print("STDERR:", r.stderr[-3000:], file=sys.stderr)
finally:
    c2 = sqlite3.connect(DB, timeout=60)
    n_item = c2.execute('select count(*) from "ErrorItem" where userId = ?', (uid,)).fetchone()[0]
    n_task = c2.execute('select count(*) from "ImportTask" where userId = ?', (uid,)).fetchone()[0]
    n_sub = c2.execute('select count(*) from "Subject" where userId = ?', (uid,)).fetchone()[0]
    c2.execute('delete from "User" where id = ?', (uid,))
    c2.commit()
    left = c2.execute('select count(*) from "User" where id = ?', (uid,)).fetchone()[0]
    print(f"清理: 临时账号残留={left} | 期间产生的 ErrorItem={n_item} ImportTask={n_task} Subject={n_sub}")
    c2.close()
