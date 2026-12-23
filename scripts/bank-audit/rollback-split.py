#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
回滚题库拆分：删除 split_log 里生成的新题，并把原题状态恢复成备份里的原值

用法:
  python3 rollback-split.py --dry     # 只统计会删多少
  python3 rollback-split.py --apply   # 执行
依赖:
  备份库 knowdetect-app/data/.backup-split-<时间>.db（用于取回原状态）
"""
import argparse, glob, os, sqlite3, time

HERE = os.path.dirname(os.path.abspath(__file__))
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"
AUDIT_DB = os.path.join(HERE, "data", "bank-audit.db")
BACKUP_GLOB = "/path/to/knowdetect-app/data/.backup-split-*.db"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    backups = sorted(glob.glob(BACKUP_GLOB))
    if not backups:
        raise SystemExit("找不到 .backup-split-*.db 备份，无法精确恢复状态")
    bak = backups[-1]
    print("使用备份取回原状态:", bak)

    ac = sqlite3.connect(AUDIT_DB); ac.row_factory = sqlite3.Row
    pairs = [dict(r) for r in ac.execute("select origin_id,new_id from split_log")]
    origins = {p["origin_id"] for p in pairs}
    print(f"split_log: 原题 {len(origins)} 条，新题 {len(pairs)} 条")

    b = sqlite3.connect(f"file:{bak}?mode=ro", uri=True)
    orig_status = {}
    for oid in origins:
        row = b.execute('select status from "BankQuestion" where id=?', (oid,)).fetchone()
        orig_status[oid] = row[0] if row else "pending"
    b.close()

    from collections import Counter
    print("原状态分布:", dict(Counter(orig_status.values())))

    if args.dry:
        print("dry：将删除新题 %d 条，恢复 %d 条原题状态" % (len(pairs), len(origins)))
        return
    if not args.apply:
        print("未指定 --apply，什么都没改")
        return

    c = sqlite3.connect(MAIN_DB, timeout=60)
    ts = time.strftime("%Y-%m-%dT%H:%M:%S")
    n = 0
    for p in pairs:
        c.execute('delete from "BankQuestion" where id=?', (p["new_id"],))
        n += 1
    for oid, st in orig_status.items():
        c.execute('update "BankQuestion" set status=?, updatedAt=? where id=?', (st, ts, oid))
    c.commit()
    ac.execute("delete from split_log")
    ac.commit()
    print(f"已删除新题 {n} 条，恢复原题状态 {len(orig_status)} 条")
    print("剩余题库总数:", c.execute('select count(*) from "BankQuestion"').fetchone()[0])


if __name__ == "__main__":
    main()