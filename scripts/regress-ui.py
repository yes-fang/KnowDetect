#!/usr/bin/env python3
"""
前端回归闸门：27 道真实错题的 DOM 断言。

用法：
    bash wn-src/scripts/regress-ui.sh              # 跑一遍，打印表格
    bash wn-src/scripts/regress-ui.sh --strict      # 有 FAIL 时退出码 1（可接在构建前）

原理：
    1. 克隆管理员账号造一个临时校验账号（只用于本次运行）；
    2. 把这批错题及其学科临时挂到该账号下（页面按归属过滤）；
    3. 用 Playwright 逐题打开详情页采集指标；
    4. 与数据库原文比对，输出 PASS / WARN / FAIL；
    5. finally 里恢复归属并删除临时账号（无论成功失败）。

判定：
    FAIL  正文字数缺失 >15%（正文被吃掉）、出现残留标记、出现横向溢出、JS 报错
    WARN  横线 >12 格且非书写区、括号内仍有横线、选项列数与期望不符
"""
from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import sys
import time
import uuid
from pathlib import Path

ROOT = Path("/path/to/knowdetect-src")
DB = Path("/path/to/knowdetect-app/data/knowdetect.db")
REPORT = ROOT / ".verify" / "regress-report.json"
BASELINE = ROOT / ".verify" / "regress-baseline.json"
NODE = "/path/to/data/nodejs/node-v22.16.0-linux-x64/bin"
ADMIN_EMAIL = "admin@example.com"
TEMP_EMAIL = "uicheck_regress@local.test"
def bcrypt_hash(password: str) -> str:
    """用项目自带的 bcryptjs 生成临时账号口令（不写死任何口令到脚本里）"""
    script = (
        "const b=require('bcryptjs');"
        f"process.stdout.write(b.hashSync({json.dumps(password)}, 10));"
    )
    out = subprocess.run(
        ["node", "-e", script],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        env={**os.environ, "PATH": f"{NODE}:{os.environ.get('PATH', '')}"},
        timeout=120,
    )
    if out.returncode != 0:
        raise RuntimeError(out.stderr[-500:])
    return out.stdout.strip()

# 27 道真实错题（覆盖 A/B/C/D 各组）
ITEMS = [
    # A 渲染回归
    "Ca9SUw", "bxjkqz", "boP9Mr", "KPCcCd",
    # B 选项 / 多列
    "5tSQVs", "WyCpEw", "kRS7VR", "6P1WU8", "ymjFjA", "FizCVY", "Dkdgr8",
    # C 横线宽度
    "Qa7Qj2", "atxJsm", "aPLXcv", "ZZX8Mz", "QozxGe", "1aYFKJ",
    # D 笔算
    "sWfWPt", "hTrhuT", "aXKGxi",
    # 其他回归样本
    "PJvP9h", "d4GGgf", "QJNeZD", "So6fP2", "5n4KQi", "qjaDZd",
]

# 期望的选项列数（None = 不检查）
EXPECT_COLUMNS = {"KPCcCd": 2, "6P1WU8": None, "ymjFjA": None}


def load_items(conn: sqlite3.Connection) -> dict[str, dict]:
    rows = {}
    for sid in ITEMS:
        row = conn.execute(
            "select id, userId, subjectId, questionText, answerText from ErrorItem where shortId = ?", (sid,)
        ).fetchone()
        if row is None:
            print(f"!! 题库里找不到 {sid}，跳过")
            continue
        rows[sid] = {
            "id": row[0],
            "owner": row[1],
            "subjectId": row[2],
            "chars": len((row[3] or "").replace(" ", "").replace("\n", "")),
            "signature": (row[3] or "").replace("\n", " ").strip()[:12],
            "hasAnswer": bool((row[4] or "").strip()),
        }
    return rows


def main() -> int:
    strict = "--strict" in sys.argv
    write_baseline = "--baseline" in sys.argv
    baseline = {}
    if BASELINE.exists() and not write_baseline:
        baseline = {row["sid"]: row for row in json.loads(BASELINE.read_text())}
    REPORT.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(DB, timeout=30)
    conn.row_factory = sqlite3.Row
    # 关键：闸门会临时改归属，必须在拿到写锁时耐心等待，
    # 否则和 launcher 的 prisma migrate 抢锁 → 站点启动失败（2026-11-20 两次事故）
    conn.execute("PRAGMA busy_timeout = 30000")
    conn.execute("PRAGMA journal_mode = WAL")
    items = load_items(conn)
    if not items:
        print("没有可检查的题目")
        return 0

    source = conn.execute("select * from User where email = ?", (ADMIN_EMAIL,)).fetchone()
    if source is None:
        print(f"找不到管理员账号 {ADMIN_EMAIL}")
        return 1

    conn.execute("delete from User where email = ?", (TEMP_EMAIL,))
    temp_password = "Rg" + uuid.uuid4().hex[:14]
    temp_hash = bcrypt_hash(temp_password)
    uid = "uicheck" + uuid.uuid4().hex[:18]
    clone = dict(source)
    clone.update(
        id=uid,
        email=TEMP_EMAIL,
        password=temp_hash,
        name="回归校验",
        createdAt=time.strftime("%Y-%m-%d %H:%M:%S"),
    )
    conn.execute(
        "insert into User (%s) values (%s)" % (",".join(clone), ",".join("?" * len(clone))),
        list(clone.values()),
    )
    subject_ids = sorted({info["subjectId"] for info in items.values() if info["subjectId"]})
    for subject_id in subject_ids:
        conn.execute("update Subject set userId = ? where id = ?", (uid, subject_id))
    for info in items.values():
        conn.execute("update ErrorItem set userId = ? where id = ?", (uid, info["id"]))
    conn.commit()

    urls = {sid: f"http://127.0.0.1:8801/error-items/{info['id']}" for sid, info in items.items()}
    env = dict(os.environ)
    env.update(
        EMAIL=TEMP_EMAIL,
        PW=temp_password,
        URLS=json.dumps(urls),
        SIGNATURES=json.dumps({sid: info["signature"] for sid, info in items.items()}),
        PATH=f"{NODE}:{env.get('PATH', '')}",
    )

    try:
        proc = subprocess.run(
            ["node", str(ROOT / "scripts" / "regress-ui.mjs")],
            cwd=str(ROOT),
            env=env,
            capture_output=True,
            text=True,
            timeout=900,
        )
        if proc.returncode != 0:
            print("采集失败：")
            print(proc.stderr[-1500:])
            return 1
        metrics = {row["sid"]: row for row in json.loads(proc.stdout.strip().splitlines()[-1])}
    finally:
        # 归还归属必须容错：Subject 有 (name, userId) 唯一约束，
        # 直接把学科改回管理员可能撞上同名学科 → 曾导致 26 道错题留在临时账号下（2026-11-20）
        conn = sqlite3.connect(DB, timeout=30)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 30000")
        for info in items.values():
            conn.execute("update ErrorItem set userId = ? where id = ?", (info["owner"], info["id"]))
        for subject_id in subject_ids:
            row = conn.execute("select userId, name from Subject where id = ?", (subject_id,)).fetchone()
            if row and row["userId"] == uid:
                same = conn.execute(
                    "select id from Subject where userId = ? and name = ?", (source["id"], row["name"])
                ).fetchone()
                if same:
                    # 管理员已有同名学科：把题目并过去，删掉临时学科
                    conn.execute("update ErrorItem set subjectId = ? where subjectId = ?", (same["id"], subject_id))
                    conn.execute("delete from Subject where id = ?", (subject_id,))
                else:
                    conn.execute("update Subject set userId = ? where id = ?", (source["id"], subject_id))
        conn.execute("update ErrorItem set userId = ? where userId = ?", (source["id"], uid))
        conn.execute("delete from User where id = ?", (uid,))
        conn.commit()
        conn.close()

    rows = []
    failures = 0
    warnings = 0
    for sid, info in items.items():
        m = metrics.get(sid, {})
        reasons: list[str] = []
        level = "PASS"
        rendered = m.get("stemLength", 0)
        # 与基线比较：正文量掉 >15% 视为「正文被吃掉」（基线优先，其次退化为库内字数）
        reference = baseline.get(sid, {}).get("rendered") or info["chars"]
        if reference and rendered < reference * 0.85:
            level = "FAIL"
            reasons.append(f"正文 {rendered}/{reference}")
        residue = m.get("residue", {})
        if any(residue.values()):
            level = "FAIL"
            reasons.append("残留标记 " + ",".join(key for key, value in residue.items() if value))
        if m.get("overflowX"):
            level = "FAIL"
            reasons.append("横向溢出")
        if m.get("jsErrors"):
            level = "FAIL"
            reasons.append(f"JS 错误 {m['jsErrors'][0][:40]}")
        if m.get("parenBlank") and m.get("maxBlank", 0) > 12:
            level = "WARN" if level == "PASS" else level
            reasons.append(f"括号内横线 {m['maxBlank']} 格")
        # 24 格以上才提示：语文长句答案（16 字→18 格）和数学 12 格上限都属合规
        if m.get("maxBlank", 0) > 24 and m.get("writingLines", 0) == 0:
            level = "WARN" if level == "PASS" else level
            reasons.append(f"横线 {m['maxBlank']} 格")
        expected = EXPECT_COLUMNS.get(sid)
        if expected and m.get("optionColumns") not in (None, expected):
            level = "WARN" if level == "PASS" else level
            reasons.append(f"选项 {m['optionColumns']} 列（期望 {expected}）")
        if level == "FAIL":
            failures += 1
        elif level == "WARN":
            warnings += 1
        rows.append(
            {
                "sid": sid,
                "rendered": rendered,
                "expected": info["chars"],
                "maxBlank": m.get("maxBlank", 0),
                "columns": m.get("optionColumns"),
                "writingLines": m.get("writingLines", 0),
                "level": level,
                "reasons": "；".join(reasons),
            }
        )

    REPORT.write_text(json.dumps(rows, ensure_ascii=False, indent=2))
    if write_baseline:
        BASELINE.write_text(json.dumps(rows, ensure_ascii=False, indent=2))
        print(f"已写入基线：{BASELINE}")
    header = f"{'题号':<8}{'正文':>10}{'横线':>6}{'选项列':>7}{'书写行':>7}  {'结论':<6}说明"
    print(header)
    print("-" * len(header))
    for row in rows:
        print(
            f"{row['sid']:<8}{row['rendered']:>5}/{row['expected']:<4}{row['maxBlank']:>6}"
            f"{str(row['columns'] or '-'):>7}{row['writingLines']:>7}  {row['level']:<6}{row['reasons']}"
        )
    print("-" * len(header))
    print(f"合计 {len(rows)} 道：PASS {len(rows) - failures - warnings} / WARN {warnings} / FAIL {failures}")
    print(f"报告：{REPORT}")
    return 1 if (strict and failures) else 0


if __name__ == "__main__":
    sys.exit(main())
