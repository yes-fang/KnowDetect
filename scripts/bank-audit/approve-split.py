#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把拆出的新题从 pending 转 approved（只处理 split_log 里的 new_id）

用法:
  python3 approve-split.py --dry
  python3 approve-split.py --apply
  python3 approve-split.py --rollback   # 改回 pending
"""
import argparse, os, shutil, sqlite3, time

HERE = os.path.dirname(os.path.abspath(__file__))
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"
AUDIT_DB = os.path.join(HERE, "data", "bank-audit.db")
LOG = os.path.join(HERE, "data", "approve_log.json")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--rollback", action="store_true")
    args = ap.parse_args()

    c = sqlite3.connect(MAIN_DB, timeout=60)
    c.execute(f"attach database '{AUDIT_DB}' as a")
    ids = [r[0] for r in c.execute("select new_id from a.split_log")]
    print(f"split_log 新题 {len(ids)} 条")
    cur = {r[0]: r[1] for r in c.execute(
        f'select id,status from "BankQuestion" where id in ({",".join("?"*len(ids))})', ids)}
    from collections import Counter
    print("当前状态:", dict(Counter(cur.values())))

    if args.rollback:
        ts = time.strftime("%Y-%m-%dT%H:%M:%S")
        c.executemany('update "BankQuestion" set status=?, updatedAt=? where id=?',
                      [("pending", ts, i) for i in ids])
        c.commit()
        print("已全部改回 pending")
        print("approved 现为:", c.execute("select count(*) from \"BankQuestion\" where status='approved'").fetchone()[0])
        return

    to_approve = [i for i in ids if cur.get(i) == "pending"]
    print(f"将转 approved: {len(to_approve)} 条")

    if args.dry:
        return
    if not args.apply:
        print("未指定 --apply")
        return

    bak = f"/path/to/knowdetect-app/data/.backup-approve-{time.strftime('%Y%m%d_%H%M%S')}.db"
    shutil.copy2(MAIN_DB, bak)
    print("已备份:", bak)

    ts = time.strftime("%Y-%m-%dT%H:%M:%S")
    c.executemany('update "BankQuestion" set status=?, updatedAt=? where id=?',
                  [("approved", ts, i) for i in to_approve])
    c.commit()

    print("\n=== 结果 ===")
    print("approved:", c.execute("select count(*) from \"BankQuestion\" where status='approved'").fetchone()[0])
    print("pending :", c.execute("select count(*) from \"BankQuestion\" where status='pending'").fetchone()[0])
    print("总数    :", c.execute('select count(*) from "BankQuestion"').fetchone()[0])
    print("quick_check:", c.execute("pragma quick_check").fetchone()[0])


if __name__ == "__main__":
    main()