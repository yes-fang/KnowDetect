#!/usr/bin/env python3
"""把 manifest.json + 截图 生成可双击打开的教程 HTML（每章一个自包含文件 + 目录页）。

用法: python3 scripts/tutorial/make-tutorial.py [OUT目录]
图片以 base64 内嵌，单个章节文件可直接发给别人 / 单独打开，不依赖相对路径。
"""
import base64, html, json, os, sys, datetime

OUT = sys.argv[1] if len(sys.argv) > 1 else "/path/to/knowdetect-docs/使用教程-20261126"
m = json.load(open(os.path.join(OUT, "manifest.json"), encoding="utf-8"))
chapters = m["chapters"]

CSS = """
:root{--fg:#1f2328;--mut:#5b6570;--bd:#d8dee4;--bg:#f6f8fa;--card:#fff;--accent:#e11d48;--blue:#0b6bcb}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.7 -apple-system,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif}
.wrap{max-width:1120px;margin:0 auto;padding:28px 20px 80px}
h1{font-size:26px;margin:0 0 6px}
h2{font-size:20px;margin:36px 0 10px;padding-bottom:6px;border-bottom:2px solid var(--bd)}
.sub{color:var(--mut);font-size:14px;margin:0 0 22px}
.meta{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0 26px}
.pill{background:#eef2f6;border:1px solid var(--bd);border-radius:999px;padding:3px 12px;font-size:13px;color:var(--mut)}
.card{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:18px 20px;margin:16px 0;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.step-h{display:flex;align-items:center;gap:10px;margin:0 0 4px;font-size:18px}
.num{flex:0 0 30px;height:30px;border-radius:50%;background:var(--accent);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:15px}
.url{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;color:var(--blue);background:#eef6ff;border:1px solid #cfe4fb;border-radius:6px;padding:2px 8px;display:inline-block;margin:6px 0 12px}
img{width:100%;height:auto;border:1px solid var(--bd);border-radius:8px;display:block;margin:10px 0 14px}
.row{display:grid;grid-template-columns:88px 1fr;gap:8px 12px;margin:8px 0;align-items:start}
.k{font-weight:700;font-size:13px;color:#fff;background:#2f6f4f;border-radius:6px;text-align:center;padding:2px 0}
.k.see{background:#0b6bcb}.k.risk{background:#b45309}
.v{font-size:14.5px}
.toc{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px;margin-top:18px}
.toc a{display:block;background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:14px 16px;text-decoration:none;color:var(--fg)}
.toc a:hover{border-color:var(--accent);box-shadow:0 2px 8px rgba(225,29,72,.12)}
.toc .t{font-weight:700;font-size:16px;margin-bottom:4px}
.toc .d{font-size:13px;color:var(--mut)}
.nav{display:flex;justify-content:space-between;gap:12px;margin:34px 0 0;font-size:14px}
.nav a{color:var(--blue);text-decoration:none}
.note{background:#fff8e6;border:1px solid #f2d58a;border-radius:10px;padding:12px 16px;font-size:14px;margin:16px 0}
.err{background:#fdecec;border:1px solid #f3b6b6;border-radius:8px;padding:10px 14px;font-size:13.5px}
.opts{margin:4px 0 16px;border:1px solid #cfe4fb;border-radius:10px;overflow:hidden}
.opts-h{background:#eef6ff;color:#0b4f8a;font-size:13px;font-weight:700;padding:8px 14px;border-bottom:1px solid #cfe4fb}
.opts table{width:100%;border-collapse:collapse;font-size:14px}
.opts th{text-align:left;background:#f7fbff;font-size:12.5px;color:#5b6570;font-weight:600;padding:7px 14px;border-bottom:1px solid #e3eef8}
.opts td{padding:8px 14px;border-bottom:1px solid #f0f5fa;vertical-align:top}
.opts tr:last-child td{border-bottom:0}
.opts td.opt{width:30%;font-weight:600;color:#0b4f8a}
footer{color:var(--mut);font-size:12.5px;text-align:center;margin-top:40px}
@media print{.toc,.nav{display:none}body{background:#fff}.card{break-inside:avoid}}
"""


def b64(p):
    with open(p, "rb") as f:
        return "data:image/png;base64," + base64.b64encode(f.read()).decode()


def esc(s):
    return html.escape(s or "")


def page(title, body, nav=""):
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{esc(title)}</title><style>{CSS}</style></head><body><div class="wrap">
{body}
{nav}
<footer>AI全科侦探 · 使用教程 · 生成于 {datetime.date.today().isoformat()} · 截图取自真实数据</footer>
</div></body></html>"""


# ---------- 目录页 ----------
cards = []
for ch in chapters:
    steps = len(ch["steps"])
    cards.append(f"""<a href="{esc(ch['id'])}.html">
<div class="t">{esc(ch['id'].split('-')[0])}. {esc(ch['title'])}</div>
<div class="d">{esc(ch['goal'])}<br><span class="pill">{steps} 步</span> <span class="pill">约 {max(3, steps * 2)} 分钟</span></div></a>""")

total_steps = sum(len(c["steps"]) for c in chapters)
index_body = f"""<h1>AI全科侦探 · 使用教程</h1>
<p class="sub">按功能流程拆成 {len(chapters)} 章、{total_steps} 步。每一步都有截图（红框＝要看/要点的位置），并写明「你要做什么 / 屏幕上应该看到什么 / 这一步容易错在哪」。</p>
<div class="meta"><span class="pill">共 {len(chapters)} 章</span><span class="pill">共 {total_steps} 步</span>
<span class="pill">截图取自真实数据（122 道错题 / 5614 道题库题）</span><span class="pill">生成于 {datetime.date.today().isoformat()}</span></div>
<div class="note"><b>怎么用：</b>按 1 → 11 的顺序走一遍；每章都能单独打开。走的时候对着屏幕核对「应该看到什么」，不一致就把该步的截图发我，我按步号定位。
<br><b>注意：</b>截图里出现的邮箱、题目、错题数都是你账号里的真实数据，只是拍在数据库副本上，线上库没动过。</div>
<h2>章节目录</h2>
<div class="toc">{''.join(cards)}</div>"""

open(os.path.join(OUT, "index.html"), "w", encoding="utf-8").write(page("AI全科侦探 · 使用教程目录", index_body))

# ---------- 章节页 ----------
for i, ch in enumerate(chapters):
    parts = [f'<h1>{esc(ch["title"])}</h1>',
             f'<p class="sub">{esc(ch["intro"])}</p>',
             f'<div class="meta"><span class="pill">本章目标：{esc(ch["goal"])}</span><span class="pill">{len(ch["steps"])} 步</span></div>']
    for st in ch["steps"]:
        block = [f'<div class="card"><div class="step-h"><span class="num">{st["n"]}</span><span>{esc(st["t"])}</span></div>']
        if st.get("url"):
            block.append(f'<div class="url">{esc(st["url"])}</div>')
        if st.get("error"):
            block.append(f'<div class="err">这一步截图失败：{esc(st["error"])}</div>')
        if st.get("shot"):
            p = os.path.join(OUT, st["shot"])
            if os.path.exists(p):
                block.append(f'<img src="{b64(p)}" alt="{esc(st["t"])}">')
        if st.get("options"):
            rows = "".join(
                f'<tr><td class="opt">{esc(o[0])}</td><td class="res">{esc(o[1])}</td></tr>'
                for o in st["options"] if len(o) >= 2)
            block.append(f'<div class="opts"><div class="opts-h">这个页面上的选项，逐个点下去会怎样</div>'
                         f'<table><thead><tr><th>按钮 / 选项</th><th>点下去的结果</th></tr></thead><tbody>{rows}</tbody></table></div>')
        block.append(f'<div class="row"><div class="k">你要做的</div><div class="v">{esc(st.get("do"))}</div></div>')
        block.append(f'<div class="row"><div class="k see">应看到</div><div class="v">{esc(st.get("expect"))}</div></div>')
        block.append(f'<div class="row"><div class="k risk">容易错</div><div class="v">{esc(st.get("pitfall"))}</div></div>')
        block.append("</div>")
        parts.append("".join(block))

    prev_l = f'<a href="{chapters[i-1]["id"]}.html">← {esc(chapters[i-1]["title"])}</a>' if i > 0 else '<a href="index.html">← 返回目录</a>'
    next_l = f'<a href="{chapters[i+1]["id"]}.html">{esc(chapters[i+1]["title"])} →</a>' if i < len(chapters) - 1 else '<a href="index.html">返回目录 →</a>'
    parts.append(f'<div class="nav">{prev_l}{next_l}</div>')
    open(os.path.join(OUT, f'{ch["id"]}.html'), "w", encoding="utf-8").write(
        page(ch["title"], "\n".join(parts)))

print(f"生成 {len(chapters)} 个章节页 + index.html")
for f in sorted(os.listdir(OUT)):
    if f.endswith(".html"):
        print(f"  {f}  {os.path.getsize(os.path.join(OUT, f)) / 1024:.0f} KB")
