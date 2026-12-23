#!/usr/bin/env python3
"""生成教辅入库队列：按页数从少到多排序，标注学科、类别、来源书名。

规则：
  - 跳过文件名含「答案」的册子（答案由 AI 自解）
  - 只把「试卷类」标成 paper（期末卷/单元卷/专项/密卷/全优卷/冲刺卷…）
  - 课时练习类（天天练/课课练/口算/默写/计算/预习/同步）标成 drill，默认不导
  - 来源书名按 source-name-extract.py 的规则提取（保留年份）

输出 TSV: 页数 学科 类别 来源书名 相对路径
"""
import glob
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib.machinery import SourceFileLoader

extract_mod = SourceFileLoader("sne", os.path.join(os.path.dirname(os.path.abspath(__file__)), "source-name-extract.py")).load_module()
extract = extract_mod.extract

ROOT = "/path/to/materials/教辅大合集"
SUBJECT_KEY = {"语文": "chinese", "数学": "math", "英语": "english", "科学": "science"}

# 试卷类：整卷/单元卷/专项卷，一页多题、题号成体系
PAPER_WORDS = (
    "试卷", "测试卷", "期末", "期中", "单元卷", "专项", "真题", "密卷", "全优卷", "冲刺",
    "模拟", "检测", "评估", "大考", "达标",
    "名卷", "AB卷", "活页卷", "单元测试", "冲A卷", "学业质量", "培优100分", "质量测评",
)
# 课时练习类：按课时铺题，重复度高，默认不导
DRILL_WORDS = (
    "天天练", "课课练", "口算", "默写", "计算", "预习", "同步", "课时", "作业本",
    "阅读训练", "字帖", "听写", "随堂",
    "课后小作业", "周末小作业", "预学单", "小复习", "提优训练", "提优小帮手", "寒假作业",
)
# 讲解/答案类：整本课文解析，含答案，不进题库
EXPLAIN_WORDS = ("详解", "全解", "课文详解", "教材解读", "教师用书")


def classify(name: str) -> str:
    if any(w in name for w in EXPLAIN_WORDS):
        return "explain"
    if any(w in name for w in PAPER_WORDS):
        return "paper"
    if any(w in name for w in DRILL_WORDS):
        return "drill"
    return "other"


def main() -> None:
    from pypdf import PdfReader

    rows = []
    for path in sorted(glob.glob(os.path.join(ROOT, "**", "*.pdf"), recursive=True)):
        base = os.path.basename(path)
        if "答案" in base:
            continue
        subject_dir = os.path.relpath(path, ROOT).split(os.sep)[0]
        subject = SUBJECT_KEY.get(subject_dir, "math")
        try:
            pages = len(PdfReader(path).pages)
        except Exception:
            pages = -1
        if pages <= 0:
            continue
        source = extract(base).replace(" 版", "").replace("版 ", "").strip()
        kind = classify(base)
        rows.append((pages, subject, kind, source, os.path.relpath(path, ROOT)))

    seen = {}
    deduped = []
    for row in rows:
        key = (row[1], row[3], row[0])
        if key in seen:
            seen[key].append(row[4])
            continue
        seen[key] = [row[4]]
        deduped.append(row)
    dup_count = sum(len(v) - 1 for v in seen.values())
    rows = deduped
    rows.sort(key=lambda r: (r[0], r[1]))
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "manifests", "bank-import-queue.tsv")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as f:
        f.write("pages\tsubject\tkind\tsource\tpath\n")
        for pages, subject, kind, source, rel in rows:
            f.write(f"{pages}\t{subject}\t{kind}\t{source}\t{rel}\n")

    paper = [r for r in rows if r[2] == "paper"]
    drill = [r for r in rows if r[2] == "drill"]
    other = [r for r in rows if r[2] == "other"]
    print(f"队列已生成: {os.path.abspath(out)}（合并重复副本 {dup_count} 个）")
    print(f"试卷类 {len(paper)} 本 / {sum(r[0] for r in paper)} 页")
    print(f"课时练习类 {len(drill)} 本 / {sum(r[0] for r in drill)} 页（默认不导）")
    print(f"未分类 {len(other)} 本 / {sum(r[0] for r in other)} 页")
    explain = [r for r in rows if r[2] == "explain"]
    print(f"讲解/答案类 {len(explain)} 本（不导）")
    print("\n试卷类前 12 本（页数从少到多）:")
    for pages, subject, _kind, source, rel in paper[:12]:
        print(f"  {pages:3d} 页  {subject:8s}  {source}")


if __name__ == "__main__":
    main()
