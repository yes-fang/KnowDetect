#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
给「拆出但缺配图」的小问补上原记录的裁切框 / 内嵌图

规则：
  - 只处理 split_log 里的新题（不动原有题）
  - 只处理题干含 如图/下图/上图/图所示/右图/左图 且当前没有任何配图字段的
  - 从原记录复制 bboxJson / pageIndex / figureImageUrl / figuresJson
  - 记录到 figure_copy_log，可一键回滚（把这几个字段置回 NULL）

用法:
  python3 copy-figure-to-split.py --dry
  python3 copy-figure-to-split.py --apply
  python3 copy-figure-to-split.py --rollback
"""
import argparse, os, sqlite3, time

HERE = os.path.dirname(os.path.abspath(__file__))
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"
AUDIT_DB = os.path.join(HERE, "data", "bank-audit.db")
NEED = ("如图", "下图", "上图", "图所示", "右图", "左图")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--rollback", action="store_true")
    args = ap.parse_args()

    ac = sqlite3.connect(AUDIT_DB)
    ac.executescript("""
    CREATE TABLE IF NOT EXISTS figure_copy_log(
      id INTEGER PRIMARY KEY AUTOINCREMENT, new_id TEXT, origin_id TEXT,
      copied TEXT, created_at TEXT);
    """)
    ac.commit()

    c = sqlite3.connect(MAIN_DB, timeout=60)
    c.row_factory = sqlite3.Row
    c.execute("attach database '?' as a", (AUDIT_DB,)) if False else None
    c.execute(f"attach database '{AUDIT_DB}' as a")

    if args.rollback:
        ids = [r[0] for r in c.execute("select new_id from a.figure_copy_log")]
        for i in ids:
            c.execute('update "BankQuestion" set bboxJson=null, pageIndex=null, figureImageUrl=null, '
                      'figuresJson=null where id=?', (i,))
        c.commit()
        ac.execute("delete from figure_copy_log"); ac.commit()
        print(f"已回滚 {len(ids)} 条的配图字段")
        return

    rows = list(c.execute("""
      select b.id, b.questionText, b.bboxJson, b.pageIndex, b.figureImageUrl, b.figuresJson,
             o.id origin_id, o.bboxJson obbox, o.pageIndex opage, o.figureImageUrl oimg, o.figuresJson ofigs
      from "BankQuestion" b
      join a.split_log s on b.id = s.new_id
      join "BankQuestion" o on o.id = s.origin_id
      where (b.figureImageUrl is null or b.figureImageUrl='')
        and (b.bboxJson is null or b.bboxJson='')
        and (b.figuresJson is null or b.figuresJson='')
    """))
    targets = [r for r in rows if any(k in (r["questionText"] or "") for k in NEED)
               and (r["obbox"] or r["oimg"] or r["ofigs"])]
    print(f"需补图的小问 {len(rows) and len(targets)} 条（题干要图且当前无任何配图字段）")

    if args.dry:
        for r in targets[:5]:
            print("  -", r["id"][:10], (r["questionText"] or "")[:60].replace("\n", " "))
        return
    if not args.apply:
        print("未指定 --apply")
        return

    ts = time.strftime("%Y-%m-%dT%H:%M:%S")
    n = 0
    for r in targets:
        copied = []
        sets, vals = [], []
        if r["obbox"]:
            sets.append("bboxJson=?"); vals.append(r["obbox"]); copied.append("bbox")
        if r["opage"] is not None:
            sets.append("pageIndex=?"); vals.append(r["opage"]); copied.append("page")
        if r["oimg"]:
            sets.append("figureImageUrl=?"); vals.append(r["oimg"]); copied.append("img")
        if r["ofigs"]:
            sets.append("figuresJson=?"); vals.append(r["ofigs"]); copied.append("figs")
        if not sets:
            continue
        vals += [ts, r["id"]]
        c.execute(f'update "BankQuestion" set {", ".join(sets)}, updatedAt=? where id=?', vals)
        ac.execute("insert into figure_copy_log(new_id,origin_id,copied,created_at) values(?,?,?,?)",
                   (r["id"], r["origin_id"], ",".join(copied), ts))
        n += 1
    c.commit(); ac.commit()
    print(f"已补图 {n} 条")

    # 校验
    chk = c.execute("""select count(*) from "BankQuestion" b join a.figure_copy_log l on b.id=l.new_id
                       where b.bboxJson is null and b.figureImageUrl is null""").fetchone()[0]
    print("补完后仍无任何配图字段的:", chk)


if __name__ == "__main__":
    main()