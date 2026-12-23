#!/usr/bin/env python3
"""生成「方案A 验证报告」HTML：真实截图 + 实测数字。"""
import base64, os, html, datetime

V = "/tmp/verify-A"
OUT = "/path/to/knowdetect-docs/使用教程-20261126/方案A-验证报告.html"

def b64(p):
    with open(p, "rb") as f:
        return "data:image/png;base64," + base64.b64encode(f.read()).decode()

CSS = """
:root{--fg:#1f2328;--mut:#5b6570;--bd:#d8dee4;--bg:#f6f8fa;--red:#e11d48;--blue:#0b6bcb;--grn:#2f6f4f}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.7 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:1180px;margin:0 auto;padding:28px 20px 80px}
h1{font-size:25px;margin:0 0 6px} h2{font-size:19px;margin:32px 0 10px;padding-bottom:6px;border-bottom:2px solid var(--bd)}
.sub{color:var(--mut);font-size:14px;margin:0 0 16px}
.pill{display:inline-block;background:#eef2f6;border:1px solid var(--bd);border-radius:999px;padding:2px 11px;font-size:12.5px;color:var(--mut);margin:0 6px 6px 0}
.card{background:#fff;border:1px solid var(--bd);border-radius:12px;padding:16px 18px;margin:14px 0}
img{width:100%;height:auto;border:1px solid var(--bd);border-radius:8px;display:block;margin:10px 0}
table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0}
th,td{border:1px solid var(--bd);padding:8px 10px;text-align:left;vertical-align:top}
th{background:#f7fbff;font-size:13px}
.ok{color:var(--grn);font-weight:700}.no{color:var(--red);font-weight:700}
code{background:#f3f5f8;padding:1px 5px;border-radius:4px;font-size:13px}
.note{background:#fff8e6;border:1px solid #f2d58a;border-radius:10px;padding:12px 15px;margin:12px 0;font-size:14px}
.warn{background:#fdecec;border:1px solid #f3b6b6;border-radius:10px;padding:12px 15px;margin:12px 0;font-size:14px}
ul{margin:6px 0 6px 20px}
"""

def shot(name, cap):
    p = os.path.join(V, name)
    if not os.path.exists(p):
        return f'<div class="warn">缺图：{html.escape(name)}</div>'
    return f'<img src="{b64(p)}"><p class="sub">{html.escape(cap)}</p>'

body = f"""<h1>方案 A · 实测验证报告（8803 预览，线上未动）</h1>
<p class="sub">在<b>源码新构建 + 数据库副本</b>上跑的，端口 8803。线上 8801 仍是旧版、全程未停。</p>
<div class="pill">3 个框 → 1 个批次</div><div class="pill">3 条任务同一 batchId</div><div class="pill">识别任务里 1 张卡</div><div class="pill">一页核对 3 题</div>

<h2>一、实测结果</h2>
<div class="card">
<table>
<tr><th>检查项</th><th>结果</th><th>证据</th></tr>
<tr><td>框 3 个框后按钮</td><td class="ok">「已框选 3 题 / 导入 3 道题」</td><td>截图 ①</td></tr>
<tr><td>点导入后的落点</td><td class="ok">跳到 <code>/import-batches/e402cafb…</code></td><td>截图 ②</td></tr>
<tr><td>草稿里的题目数</td><td class="ok">3 条，regions 就是画的那 3 个框</td><td>DB：items=3，坐标为 0.07/0.03/0.86/0.31 等</td></tr>
<tr><td>是否调了 AI 找边界</td><td class="ok">没有（splitter=local）</td><td>DB：<code>splitter=local</code></td></tr>
<tr><td>点「解析 3 题」后产生的任务</td><td class="ok">3 条，<b>同一个 batchId</b></td><td>DB：3 行 ImportTask，batchId=e402cafb…</td></tr>
<tr><td>识别任务列表</td><td class="ok"><b>一张卡「一批 3 题 · 打开」</b></td><td>截图 ⑤</td></tr>
<tr><td>解析完后的一页核对</td><td class="ok">3 题全在一页，顶部「按识别结果导入其余 3 题」</td><td>截图 ⑥</td></tr>
<tr><td>单题裁剪是否被改坏</td><td class="ok">没变，仍走单条上传卡片</td><td>截图 ⑦</td></tr>
<tr><td>类型检查 / lint / 导入相关单测</td><td class="ok">tsc 0 错；eslint 0 警告；410 用例全过</td><td>终端输出</td></tr>
</table>
</div>

<h2>二、走一遍（截图）</h2>
<div class="card">
{shot("1-画好3个框.png", "① 手工框选：画 3 个框 → 「已框选 3 题」，右下按钮变「导入 3 道题」。")}
{shot("2-点导入3道题之后.png", "② 点「导入 3 道题」→ 直接跳到「多题录入」批次页（不再留在录入页）。")}
{shot("3-多题录入页.png", "③ 草稿页：3 题各带切图，顶部「解析 3 题，稍后逐题校对」，可 撤销 / 全不选 / 放弃这批。")}
{shot("4-已提交解析.png", "④ 点解析：一页显示 3 题进度（第1/2/3 题 解析中，已完成 0/3），可离开页面。")}
{shot("5-识别任务列表.png", "⑤ 识别任务里只有<b>一张卡</b>「一批 3 题 · 解析中 · 进行中 3 · 打开」。")}
{shot("9-三题全待校对.png", "⑥ 解析完：同一页 3 题全「待校对」，顶部按钮变「按识别结果导入其余 3 题」，每题可「校对」。")}
{shot("7-单题裁剪回归.png", "⑦ 回归：单题裁剪没被改坏，仍走单条上传卡片（不是批次）。")}
</div>

<h2>三、你可以自己试</h2>
<div class="card">
<p>局域网打开 <code>http://localhost:8803</code>（账号密码同线上）。走一遍「录入错题 → 拍照上传 → 手工框选 → 画 N 个框 → 导入 N 道题」。</p>
<div class="note">8803 用的是<b>数据库副本</b>：你在上面录的题、生成的批次都不进线上库，试完我直接删副本即可。线上 8801 还是旧版，行为不变。</div>
<p>停止预览：<code>bash scripts/tutorial/preview.sh stop</code></p>
</div>

<h2>四、仍未做 / 已知问题</h2>
<div class="card">
<ul>
<li><b>没有上线 8801</b>。你看过并说可以后，我再挑一次窗口跑 <code>build_deploy.sh</code>（4~5 分钟，站点短暂中断十几秒）。</li>
<li><b>AI 解析这条链路今天不稳定</b>：这次 3 题里 2 题 20 秒完成、1 题卡在 analyzing 很久（<code>workbuddy/deepseek-v4.1-flash</code> @localhost:3425）。这是网关问题，不是本次改动；但会影响"解析 N 题"的等待时间。</li>
<li><b>全量单测没跑完</b>（时间超了终端的 7 分钟上限，后台在跑）；已跑的是导入相关 410 个用例，全过。</li>
<li><b>多张照片排队</b>：现在每张照片各成一个批次，最后一张处理完才跳转（我按上次建议实现的）。如果你想要"3 张并成一批"，要再改一版。</li>
</ul>
</div>

<h2>五、改动与回滚</h2>
<div class="card">
<table>
<tr><th>文件</th><th>改了什么</th></tr>
<tr><td><code>src/lib/import/import-batches.ts</code></td><td>新增可选入参 <code>boxes</code>；给了 boxes 就按框建草稿、<code>splitter=local</code>、不调 AI 不计额度</td></tr>
<tr><td><code>src/lib/import/import-batch-client.ts</code></td><td>前端类型加 <code>boxes</code></td></tr>
<tr><td><code>src/lib/hooks/use-image-import-flow.ts</code></td><td>手工框选分支：改为建批次并跳转，不再逐条上传</td></tr>
</table>
<p>回滚：这 3 个文件的改动可以用 <code>git stash push -- src/lib/import/import-batches.ts src/lib/import/import-batch-client.ts src/lib/hooks/use-image-import-flow.ts</code> 收口，然后重新构建即回原样。</p>
</div>
"""

doc = f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>方案A 验证报告</title>
<style>{CSS}</style></head><body><div class="wrap">{body}
<p class="sub" style="text-align:center;margin-top:30px">生成于 {datetime.date.today().isoformat()} · 预览实例 8803 · 线上 8801 未改动</p>
</div></body></html>"""
open(OUT, "w", encoding="utf-8").write(doc)
print("写入", OUT, os.path.getsize(OUT) // 1024, "KB")