#!/usr/bin/env python3
"""修正 15 条错题的知识点标签（小学题被误标成初中有理数系列）。
只改 knowledgePoints，不动题干/答案。改后回读验证。
"""
import json
import sqlite3

DB = "/path/to/knowdetect-app/data/knowdetect.db"

FIXES = {
    "aPLXcv": ["积的变化规律"],
    "ymjFjA": ["积的变化规律"],
    "RkgQhM": ["简单乘法竖式", "笔算乘法（多位数乘两位数）"],
    "ngmW1X": ["亿以上数的认识与读写"],
    "atxJsm": ["亿以上数的认识与读写", "数的产生与十进制计数法"],
    "sejMv6": ["面积计算综合", "平面图形面积"],
    "EJee73": ["求近似数"],
    "9YFUDH": ["求近似数"],
    "AGqLXb": ["进位制问题"],
    "mkJnPu": ["用估算解决问题", "笔算乘法（多位数乘两位数）"],
    "1yde5g": ["亿以内数的大小比较与改写", "算式比较大小"],
    "jQB6zL": ["数列规律", "数表规律计算"],
    "sGRhxR": ["乘法模型：单价×数量=总价", "解决实际问题"],
    "8D3nMu": ["解决实际问题", "加法模型（总量=部分+部分）"],
    "FHURE4": ["加法模型（总量=部分+部分）", "统计与图表"],
}

c = sqlite3.connect(DB, timeout=30)
c.execute("PRAGMA busy_timeout=30000")

# 目标标签必须都在 KnowledgeTag 里，否则改了也匹配不上题库
all_names = {r[0] for r in c.execute("select name from KnowledgeTag where subject='math'")}
missing = {sid: [k for k in kps if k not in all_names] for sid, kps in FIXES.items()}
missing = {k: v for k, v in missing.items() if v}
if missing:
    print("!! 有标签不存在，终止：", missing)
    raise SystemExit(1)

before = {}
changed = 0
for sid, kps in FIXES.items():
    row = c.execute("select id, knowledgePoints from ErrorItem where shortId=?", (sid,)).fetchone()
    if not row:
        print(f"  [{sid}] 未找到，跳过")
        continue
    item_id, old = row
    before[sid] = old
    c.execute(
        "update ErrorItem set knowledgePoints=?, updatedAt=datetime('now') where id=?",
        (json.dumps(kps, ensure_ascii=False), item_id),
    )
    changed += 1
c.commit()

print(f"已更新 {changed} 条\n")
print("=== 回读验证 ===")
for sid, kps in FIXES.items():
    cur = c.execute("select knowledgePoints from ErrorItem where shortId=?", (sid,)).fetchone()
    ok = cur and json.loads(cur[0]) == kps
    print(f"  {sid}: {'✅' if ok else '❌'} {cur[0] if cur else 'N/A'}")
print("\n=== 仍含初中术语的错题 ===")
import re
JUNIOR = re.compile(r'有理数|无理数|科学记数法|正比例函数|多项式乘法|数轴|一元一次|二元一次')
left = 0
for r in c.execute("select shortId, knowledgePoints from ErrorItem where knowledgePoints is not null"):
    try:
        kps = json.loads(r[1] or "[]")
    except Exception:
        continue
    if any(JUNIOR.search(k) for k in kps):
        print(f"  {r[0]}: {kps}")
        left += 1
print(f"剩余 {left} 条")
print("\nquick_check:", c.execute("PRAGMA quick_check").fetchone()[0])
c.close()
