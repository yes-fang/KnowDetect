#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""抽样生成「原题 vs 拆出题」对照预览（HTML）"""
import html, os, random, sqlite3, time

HERE = os.path.dirname(os.path.abspath(__file__))
MAIN_DB = "/path/to/knowdetect-app/data/knowdetect.db"
TARGET_ITEMS = 50


def esc(s):
    return html.escape(s or "").replace("\n", "<br>")


def main():
    c = sqlite3.connect(f"file:{MAIN_DB}?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    c.execute("attach database 'data/bank-audit.db' as a")

    # 按原题分组
    groups = {}
    for r in c.execute("""select s.origin_id, s.idx, s.new_id from a.split_log s order by s.origin_id, s.idx"""):
        groups.setdefault(r["origin_id"], []).append(r["new_id"])

    origins = [oid for oid, kids in groups.items() if kids]
    random.seed(int(os.environ.get("SEED", "2026")))
    random.shuffle(origins)

    picked, total_items = [], 0
    for oid in origins:
        picked.append(oid)
        total_items += len(groups[oid])
        if total_items >= TARGET_ITEMS:
            break

    blocks, issues = [], []
    for oid in picked:
        o = c.execute('select * from "BankQuestion" where id=?', (oid,)).fetchone()
        if not o:
            continue
        kids = [c.execute('select * from "BankQuestion" where id=?', (k,)).fetchone()
                for k in groups[oid]]
        kids = [k for k in kids if k]

        # 逐题体检
        for i, k in enumerate(kids, 1):
            st = (k["questionText"] or "").strip()
            an = (k["answerText"] or "").strip()
            if len(st) < 12:
                issues.append((o["sourceLabel"], f"第{i}条题干过短({len(st)}字)", st[:60]))
            if not an:
                issues.append((o["sourceLabel"], f"第{i}条缺答案", st[:60]))
            if an and len(an) > max(40, len(st)):
                issues.append((o["sourceLabel"], f"第{i}条答案比题干还长", f"答案{len(an)}字/题干{len(st)}字"))
        stems = [(k["questionText"] or "").strip() for k in kids]
        if len(set(stems)) < len(stems):
            issues.append((o["sourceLabel"], "同组题干重复", ""))

        kid_html = []
        for i, k in enumerate(kids, 1):
            opts = ""
            if k["optionsJson"]:
                try:
                    import json
                    arr = json.loads(k["optionsJson"])
                    opts = "<div class='opts'>" + " ｜ ".join(
                        f"{x.get('label','')}. {esc(x.get('text',''))}" for x in arr) + "</div>"
                except Exception:
                    opts = ""
            kid_html.append(
                f"<div class='kid'><div class='kno'>拆出 {i}</div>"
                f"<div class='stem'>{esc(k['questionText'])}</div>{opts}"
                f"<div class='ans'><b>答案</b> {esc(k['answerText']) or '<i>（空）</i>'}</div></div>")

        blocks.append(f"""
<div class='card'>
  <div class='head'>
    <span class='tag'>{esc(o['sourceLabel'] or '无标签')}</span>
    <span class='meta'>{esc(o['questionType'] or '')} · 拆成 {len(kids)} 条</span>
  </div>
  <div class='col orig'>
      <div class='lbl'>原记录（已转待确认，未删除）</div>
      <div class='stem'>{esc(o['questionText'])}</div>
      <div class='ans'><b>答案</b> {esc(o['answerText']) or '<i>（空）</i>'}</div>
    </div>
  </div>
  <div class='col kids'>{''.join(kid_html)}</div>
</div>""")

    issue_html = "".join(
        f"<div class='issue'><b>{esc(a)}</b> — {esc(b)}<div class='mono'>{esc(d)}</div></div>"
        for a, b, d in issues) or "<div class='issue'>无异常</div>"

    page = f"""<!doctype html><html><head><meta charset="utf-8">
<style>
body{{font-family:inherit;color:var(--foreground);margin:0;padding:0;font-size:13px;max-width:100%;overflow-x:hidden}}
h2{{font-size:15px;margin:14px 0 8px}}
.hint{{color:var(--muted-foreground);margin-bottom:10px}}
.card{{border:1px solid var(--border);border-radius:8px;margin-bottom:12px;background:var(--card);overflow:hidden}}
.head{{display:flex;gap:8px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--border);background:var(--accent,transparent)}}
.tag{{font-weight:600}}
.meta{{color:var(--muted-foreground);font-size:12px}}
.col{{padding:8px 10px;min-width:0;overflow-wrap:anywhere;word-break:break-word}}
.orig{{border-bottom:1px solid var(--border);color:var(--muted-foreground);background:rgba(127,127,127,.06)}}
.lbl{{font-size:11px;text-transform:uppercase;letter-spacing:.04em;margin-bottom:4px;opacity:.8}}
.kid{{border-bottom:1px dashed var(--border);padding:6px 0}}
.kid:last-child{{border-bottom:0}}
.kno{{font-size:11px;color:var(--muted-foreground);margin-bottom:2px}}
.stem{{line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}}
.opts{{margin-top:3px;color:var(--muted-foreground)}}
.ans{{margin-top:3px;color:var(--accent,inherit)}}
.issues{{font-size:12px}}
.issue{{border-bottom:1px dashed var(--border);padding:5px 0}}
.issue b{{font-weight:600}}
th,td{{border:1px solid var(--border);padding:4px 6px;text-align:left;vertical-align:top}}
th{{background:var(--accent,transparent)}}
.mono{{font-family:ui-monospace,monospace;font-size:11px}}
</style></head><body>
<h2>抽样对照：{len(picked)} 条原题 → {sum(len(groups[o]) for o in picked)} 条新题</h2>
<div class="hint">左栏是拆分前的原记录（现已转「待确认」，未删除）；右栏是拆出来的独立题，可直接看题干/选项/答案是否对得上。</div>
{''.join(blocks)}
<h2>自动体检（{len(issues)} 处需留意）</h2>
<div class='issues'>{issue_html}</div>
<p class="hint">生成时间 {time.strftime('%Y-%m-%d %H:%M')} · 抽样种子 SEED={os.environ.get('SEED','2026')}</p>
</body></html>"""

    out = os.path.join(HERE, "reports", "拆分对照预览-50条.html")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, "w", encoding="utf-8").write(page)
    print(f"抽样原题 {len(picked)} 条，新题 {sum(len(groups[o]) for o in picked)} 条")
    print(f"自动体检异常 {len(issues)} 处")
    for a, b, d in issues[:10]:
        print("  -", a, "|", b, "|", d[:50])
    print("输出:", out)


if __name__ == "__main__":
    main()