#!/usr/bin/env python3
"""生成「方案 A 页面走查」单文件 HTML：把手工业已有截图按新流程顺序排好，标注现状 vs A 之后。"""
import base64, os, html, datetime

TUT = "/path/to/knowdetect-docs/使用教程-20261126"
FLOWA = "/tmp/flowA"
OUT = os.path.join(TUT, "方案A-页面走查.html")

def b64(p):
    with open(p, "rb") as f:
        return "data:image/png;base64," + base64.b64encode(f.read()).decode()

IMGS = {
    "crop_multi": os.path.join(TUT, "03-录入-拍照上传", "05-模式-手工框选-最可控.png"),
    "after_upload_single": os.path.join(TUT, "03-录入-拍照上传", "06-点-确认-之后-上传卡片-阶段耗时.png"),
    "tasks_list": os.path.join(FLOWA, "07-识别任务列表.png"),
    "batch_draft": os.path.join(FLOWA, "batch-1-c2db3366.png"),
}

CSS = """
:root{--fg:#1f2328;--mut:#5b6570;--bd:#d8dee4;--bg:#f6f8fa;--card:#fff;--red:#e11d48;--blue:#0b6bcb;--grn:#2f6f4f}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.7 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:1180px;margin:0 auto;padding:28px 20px 80px}
h1{font-size:25px;margin:0 0 6px}
h2{font-size:19px;margin:34px 0 10px;padding-bottom:6px;border-bottom:2px solid var(--bd)}
.sub{color:var(--mut);font-size:14px;margin:0 0 18px}
.pill{display:inline-block;background:#eef2f6;border:1px solid var(--bd);border-radius:999px;padding:2px 11px;font-size:12.5px;color:var(--mut);margin:0 6px 6px 0}
.card{background:#fff;border:1px solid var(--bd);border-radius:12px;padding:16px 18px;margin:14px 0}
.step{display:flex;align-items:center;gap:10px;font-size:17px;font-weight:700;margin:0 0 6px}
.num{flex:0 0 28px;height:28px;border-radius:50%;background:var(--blue);color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px}
.num.now{background:var(--mut)} .num.new{background:var(--red)}
img{width:100%;height:auto;border:1px solid var(--bd);border-radius:8px;display:block;margin:10px 0}
table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0 4px}
th,td{border:1px solid var(--bd);padding:8px 10px;text-align:left;vertical-align:top}
th{background:#f7fbff;font-size:13px;color:#41505e}
.ok{color:var(--grn);font-weight:700}.no{color:var(--red);font-weight:700}
.note{background:#fff8e6;border:1px solid #f2d58a;border-radius:10px;padding:12px 15px;font-size:14px;margin:14px 0}
.warn{background:#fdecec;border:1px solid #f3b6b6;border-radius:10px;padding:12px 15px;font-size:14px;margin:14px 0}
ul{margin:6px 0 6px 20px;padding:0} li{margin:3px 0}
"""

def img(key, cap):
    p = IMGS[key]
    return f'<img src="{b64(p)}" alt="{html.escape(cap)}"><p class="sub">{html.escape(cap)}</p>'

body = f"""<h1>方案 A · 页面走查（每一步你会看到什么）</h1>
<p class="sub">目标：手工框选 N 个框 → <b>一张批次卡</b> → <b>一页核对全部</b>。下面按点击顺序排，截图都是真实页面（1600 宽桌面版）。</p>
<div class="pill">不改自动分题</div><div class="pill">不新增页面</div><div class="pill">只在副本 8802 上验证，线上 8801 未动</div>

<h2>先说结论：A 复用现成的「多题录入」页</h2>
<div class="card">
<p>「一页核对 N 题」这个页面<b>已经存在</b>（就是自动分题走到的「多题录入 · 照片 · 待确认分题」）。A 做的事只有一件：
<b>让手工框选的框直接变成这个页面的题目</b>，从而跳过「AI 找边界」那一步（不花 AI、也不会分错）。</p>
<table>
<tr><th>环节</th><th>现在（手工框选）</th><th>方案 A 之后</th></tr>
<tr><td>上传后落点</td><td class="no">录入页下方一块「批量导入」面板</td><td class="ok">跳到「多题录入」页（批次）</td></tr>
<tr><td>服务端产生</td><td class="no">N 条独立识别任务（无 batchId）</td><td class="ok">1 个批次 + N 条任务（同一 batchId）</td></tr>
<tr><td>识别任务列表</td><td class="no">N 张卡，各点「继续校对」</td><td class="ok">1 张卡「一批 N 题 · 打开」</td></tr>
<tr><td>核对</td><td class="no">开 N 次页面</td><td class="ok">1 页看全部，可「确认全部」</td></tr>
<tr><td>AI 用量</td><td>每题识别 1 次</td><td>不变（每题识别 1 次，省掉的是"找边界"那次）</td></tr>
</table>
</div>

<h2>第 1 步 · 手工框选（现有页面，不变）</h2>
<div class="card">
<div class="step"><span class="num now">1</span>在图上拖出 N 个框，点「导入 N 道题」</div>
{img("crop_multi", "现有「裁剪图片」对话框 → 手工框选：提示「在图片上拖动，为每道题画一个框；一个框对应一道题。已框选 0 题」，右下按钮变成「导入 0 道题」。")}
<p><b>这一步 A 完全不改。</b>框还是你自己画，位置由你定。</p>
</div>

<h2>第 2 步 · A 之后：点「导入 N 道题」→ 直接到这一页</h2>
<div class="card">
<div class="step"><span class="num new">2</span>「多题录入」页（这是 A 唯一改变的地方：从"面板"变成"跳转到这里"）</div>
{img("batch_draft", "真实批次截图（库内 11-21 的一批 5 题）：左侧 1–5 逐题缩略，右侧「第 1 题 · 整题切图 + 题干原文」，顶部「解析 5 题，稍后逐题校对」。手工框 5 个框就长这样，只是每题一张切图、题干等 AI 解析后填。")}
<p>这一页你现在能做的（都是现成功能）：</p>
<ul>
<li><b>原图</b>：对照整页原图看每个框对不对</li>
<li><b>撤销 / 全不选</b>：框错了或某题不要了，去掉再解析</li>
<li><b>逐题改题号 / 改文字</b>：框偏了可以在这里修</li>
<li><b>解析 N 题</b>：一次性把 N 题送去识别（还是每题一次 AI，只是变成一批）</li>
</ul>
<div class="note">如果你只想要 3 题，框 3 个框就是「解析 3 题」；多框了一个就「撤销」掉，不用重拍。</div>
</div>

<h2>第 3 步 · 解析后：识别任务里只有一张卡</h2>
<div class="card">
<div class="step"><span class="num new">3</span>「识别任务」列表：一张「一批 N 题」卡，点「打开」</div>
{img("tasks_list", "真实列表：一张「一批 5 题 · 照片 · 待确认分题 · 打开」卡（截图下半部分），对比上面几条「待校对 / 继续校对」是单题任务。")}
<p>这就是你要的效果：<b>一次上传只占一条卡</b>，点「打开」进的就是第 2 步那一页（已变成结果态）。</p>
</div>

<h2>第 4 步 · 打开后：同一页核对全部（结果态）</h2>
<div class="card">
<div class="step"><span class="num new">4</span>每题显示 切图 + 题干 + 答案/解析，勾选后「确认全部」</div>
<div class="warn"><b>这一张我暂时给不出真实截图。</b>现在这台机器的 AI 网关卡住了（日志里 <code>Question Split Request</code> 发出去 5 分钟没回，就是我刚才想现场跑一遍批次时挂住的）。<br>
所以"解析完成后的结果态"我没法当场拍。等网关恢复我补这张，或者等你点头我先做实现、在副本上跑通再拍给你。</div>
<p>已知它会出现的元素（来自同一页面在草稿态的结构 + 代码里的按钮）：</p>
<ul>
<li>每题的「整题切图 / 文字版」切换，题干、选项、答案、解析各一块</li>
<li>逐题勾选（不要的题取消勾选就不入库）</li>
<li>底部「解析 N 题」→ 解析完成后变为 <b>确认全部</b>；另有 <b>丢弃</b> 整批、<b>重试</b> 失败题</li>
<li>「已开启『导入前人工确认』：AI 解析完成后逐题校对再保存」——不会自动入库</li>
</ul>
</div>

<h2>对比一下现在的落点（第 3 步换成什么样）</h2>
<div class="card">
<div class="step"><span class="num now">现状</span>现在手工框选确认后，落在录入页这块「批量导入」面板</div>
{img("after_upload_single", "现状：单题裁剪/手工框选都会在录入页出现这种「识别中」卡片；手工框 N 个框 = N 张这样的卡片，各自「继续校对」。")}
<p class="no">→ N 题就得开 N 个页面核对，容易漏，这就是你说的问题。</p>
</div>

<h2>要动的代码与工作量</h2>
<div class="card">
<table>
<tr><th>位置</th><th>改动</th><th>量</th></tr>
<tr><td><code>src/lib/import/import-batches.ts</code></td><td>createImportBatch 增加可选入参「直接用这些框建草稿」：不调 AI、不计额度，draft.items 带 regions、text 留空（<code>isItemReady</code> 对图片批次只要求有框）</td><td>约 40 行</td></tr>
<tr><td><code>src/lib/hooks/use-image-import-flow.ts</code></td><td><code>cropRegions(multi=true)</code> 分支：改调上面的接口并 <code>router.push('/import-batches/&lt;id&gt;')</code>，不再走 BatchImportPanel</td><td>约 20 行</td></tr>
<tr><td>不动</td><td>自动分题链路、单题裁剪链路、识别任务页、批次核对页、AI 相关</td><td>—</td></tr>
</table>
<p>开发 1~1.5 小时 + 一次构建上线（4~5 分钟，站点会短暂中断十几秒）+ 副本上验证 20 分钟（框 3 题走全流程 → 截图给你验收）。</p>
<p>回滚：改动集中在 2 个文件，<code>git stash</code> 收口 + 重新构建即可回原样；上线前另存一份库快照。</p>
</div>

<h2>需要你拍板</h2>
<div class="card">
<ul>
<li><b>1</b>｜是否按 A 实施（只改上面两个文件，不新增页面、不新增入口）</li>
<li><b>2</b>｜多张照片排队时（一次选了 3 张各框几题）：<b>每张一个批次</b>（我的建议）还是把 3 张并成一批？</li>
<li><b>3</b>｜什么时候上线：你说"不要频繁上线"，我可以先在<b>源码树 + 8803 预览端口</b>跑通给你看，确认后再挑一次窗口上线 8801</li>
</ul>
</div>
"""

html_doc = f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>方案A · 页面走查</title>
<style>{CSS}</style></head><body><div class="wrap">
{body}
<p class="sub" style="text-align:center;margin-top:34px">生成于 {datetime.date.today().isoformat()} · 截图取自副本实例 8802 · 线上 8801 未改动</p>
</div></body></html>"""

open(OUT, "w", encoding="utf-8").write(html_doc)
print("写入", OUT, os.path.getsize(OUT) // 1024, "KB")