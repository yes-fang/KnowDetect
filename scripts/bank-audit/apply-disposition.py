#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
按 C 阶段质检结果处置题库（非破坏性 + 可回滚）

动作：
  1) archive 201 条 → status 降为 pending（从「可组卷 approved 池」退出，不删数据）
  2) fix-figure 纠正：有图却判缺图的改回 keep；纯文字题误判缺图的改 review
  3) 生成回滚脚本快照（原 status 全量记下）

用法:
  python3 apply-disposition.py --dry     # 只看会改什么
  python3 apply-disposition.py --apply   # 真改（先自动备份+快照）
  python3 apply-disposition.py --rollback <snapshot.json>
"""
import argparse, json, os, shutil, sqlite3, time

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIT_DB = os.path.join(HERE, "data", "bank-audit.db")
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"
SNAP_DIR = os.path.join(HERE, "snapshots")

# 明显是纯文字题（□ 是填空框，不是图），不该判 fix-figure
TEXT_ONLY_HINTS = ("□", "（　　）", "( )", "（ ）")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--rollback")
    args = ap.parse_args()

    if args.rollback:
        snap = json.load(open(args.rollback, encoding="utf-8"))
        c = sqlite3.connect(MAIN_DB)
        n = 0
        for row in snap["rows"]:
            c.execute('update "BankQuestion" set status=? where id=?', (row["status"], row["id"]))
            n += 1
        c.commit()
        print(f"已回滚 {n} 条 status")
        return

    ac = sqlite3.connect(AUDIT_DB); ac.row_factory = sqlite3.Row
    mc = sqlite3.connect(MAIN_DB); mc.row_factory = sqlite3.Row

    rows = [dict(r) for r in ac.execute(
        "select question_id, coalesce(disposition_final,disposition) d, reason, "
        "figure, correction from ai_full_result")]

    archive_ids, to_review, restore_keep = [], [], []
    for r in rows:
        q = mc.execute('select id,status,questionText,figureImageUrl,bboxJson,pageIndex,figuresJson '
                       'from "BankQuestion" where id=?', (r["question_id"],)).fetchone()
        if not q:
            continue
        if r["d"] == "archive":
            archive_ids.append(q)
        elif r["d"] == "fix-figure":
            has_img = bool(q["figureImageUrl"]) or bool(
                q["figuresJson"] and q["figuresJson"] not in ("", "[]"))
            stem = q["questionText"] or ""
            # □ / 括号 是填空作答位，不是图
            if has_img or any(h in stem for h in TEXT_ONLY_HINTS):
                if has_img:
                    restore_keep.append((q["id"], "有内嵌图，改回可保留"))
                else:
                    to_review.append((q["id"], r["reason"] or ""))
            else:
                to_review.append((q["id"], "疑似真缺图，需人工确认"))

    print(f"将归档(status→pending): {len(archive_ids)} 条")
    print(f"  其中当前 approved（会退出组卷池）: {sum(1 for q in archive_ids if q['status']=='approved')}")
    print(f"fix-figure 纠正为 keep: {len(restore_keep)} 条")
    print(f"fix-figure 转人工复核: {len(to_review)} 条")

    if args.dry:
        for q in archive_ids[:5]:
            print("   归档样例:", q["id"][:10], q["status"], (q["questionText"] or "")[:50].replace("\n", " "))
        return

    if not args.apply:
        print("未指定 --apply，什么都没改")
        return

    # 备份
    os.makedirs(SNAP_DIR, exist_ok=True)
    ts = time.strftime("%Y%m%d_%H%M%S")
    bak = f"/path/to/knowdetect-app/data/.backup-disposition-{ts}.db"
    shutil.copy2(MAIN_DB, bak)
    print("已备份:", bak)

    # 快照原状态（可回滚）
    snap = {"created": ts, "backup": bak, "rows": []}
    for q in archive_ids:
        snap["rows"].append({"id": q["id"], "status": q["status"],
                             "stem": (q["questionText"] or "")[:100]})
    snap_path = os.path.join(SNAP_DIR, f"disposition-{ts}.json")
    json.dump(snap, open(snap_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("快照:", snap_path)

    # 1) 归档
    for q in archive_ids:
        mc.execute('update "BankQuestion" set status=?, updatedAt=? where id=?',
                   ("pending", time.strftime("%Y-%m-%dT%H:%M:%S"), q["id"]))
    mc.commit()

    # 2) fix-figure 纠正（写回审计库的最终处置）
    for qid, why in restore_keep:
        ac.execute("update ai_full_result set disposition_final='keep', correction=? where question_id=?",
                   (why, qid))
    for qid, why in to_review:
        ac.execute("update ai_full_result set disposition_final='review', correction=? where question_id=?",
                   (why, qid))
    ac.commit()

    print("\n=== 执行后校验 ===")
    print("approved:", mc.execute('select count(*) from "BankQuestion" where status="approved"').fetchone()[0])
    print("pending :", mc.execute('select count(*) from "BankQuestion" where status="pending"').fetchone()[0])
    print("总数    :", mc.execute('select count(*) from "BankQuestion"').fetchone()[0])
    print("\n回滚命令: python3 apply-disposition.py --rollback " + snap_path)


if __name__ == "__main__":
    main()