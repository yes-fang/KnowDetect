#!/usr/bin/env python3
"""
教辅文件名 → 题库「来源书名」提取器

目标：从 `黄冈360°定制密卷四年级上册语文部编版(2).pdf` 提取 `黄冈360°定制密卷`。
因为学科（语文/数学/英语/科学）与年级（四年级上）在题库里是独立标签，不需要重复写进书名。

规则（按顺序执行，只删不造）：
  1. 去扩展名、去首尾空白
  2. 去年份/学期前缀：20xx秋、2x秋、26秋、24秋 …
  3. 去年级：四年级上册 / 四年级上 / 四上 / 4年级上册 / 4上 / 四年级
  4. 去学科：语文 / 数学 / 英语 / 科学
  5. 去教材版本：人教 / 人教版 / 部编版 / 统编版 / PEP / 教科版 / 北师大 / 苏教 / 外研 …
  6. 去「答案/含答案/有答案/答案册/参考答案」及 _答案 后缀
  7. 去括号内容：（有答案）（A4版）（第22次修订）（关注公众号：…）
  8. 去尾部分册序号 (1)(2)、-副本、_夹册 等
  9. 收拢空白与多余分隔符；若整段被书名号包住则去书名号

用法：
  python3 source-name-extract.py <目录>            # 打印映射表
  python3 source-name-extract.py <目录> --dupes    # 只列重名冲突
"""
import glob
import os
import re
import sys
from collections import Counter

SUBJECTS = ["语文", "数学", "英语", "科学"]
EDITIONS = [
    "人教版", "部编版", "统编版", "教科版", "北师大版", "苏教版", "外研版", "冀教版", "青岛版",
    "人教", "部编", "统编", "教科", "北师大", "苏教", "外研", "冀教", "青岛", "PEP", "pep",
]
GRADE = [
    "四年级上册", "四年级上", "四年级", "4年级上册", "4年级上", "4年级", "四上", "4上",
]
NOISE = [
    "含答案", "有答案", "参考答案", "答案册", "答案", "_答案", "-副本", "_夹册", "夹册",
]
PATTERNS = [
    # 年份学期保留（用户要求），只把「26秋季」规范成「26秋」并在后面补一个空格
    (re.compile(r"(20\d{2}|(?<![0-9])\d{2})\s*([秋春夏冬])季?"), r"\1\2 "),
    (re.compile(r"新版"), ""),
    # 「4上」「4下」这类年级简写要整体删，否则会残留孤立数字
    (re.compile(r"[1-6]\s*[上下]"), " "),
    # 册别：上册/下册/上/下（只在"年级/学科"被删后残留的独立词）
    (re.compile(r"上[册下]?"), " "),
    (re.compile(r"下[册下]?"), " "),
    # 孤立的"版"（人教版被删后残留）
    (re.compile(r"\s版\s*"), " "),
    (re.compile(r"\s+"), " "),
]


def extract(filename: str) -> str:
    name = os.path.splitext(os.path.basename(filename))[0]
    name = name.strip()

    for pattern, repl in PATTERNS:
        name = pattern.sub(repl, name)
    name = re.sub(r"\s+", " ", name)

    for token in GRADE:
        name = name.replace(token, " ")
    for token in SUBJECTS:
        name = name.replace(token, " ")
    for token in EDITIONS:
        name = name.replace(token, " ")
    for token in NOISE:
        name = name.replace(token, " ")

    # 去括号内容（中英文括号都处理）
    name = re.sub(r"[（(][^（）()]*[)）]", " ", name)
    # 去末尾分册序号与多余后缀
    name = re.sub(r"[_\-\s]*\d{1,2}$", "", name)
    # 去书名号
    name = name.replace("《", "").replace("》", "")
    # 年份学期后面补空格（25秋53全优卷 → 25秋 53全优卷）
    name = re.sub(r"((?:20\d{2}|\d{2})[秋春夏冬])(?=[^\s])", r"\1 ", name)
    # 收拢空白与分隔符
    name = re.sub(r"[_\s]+", " ", name)
    name = re.sub(r"^[\s\-·、]+|[\s\-·、]+$", "", name)
    name = name.strip()
    return name or os.path.splitext(os.path.basename(filename))[0]


def main() -> None:
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    only_dupes = "--dupes" in sys.argv
    files = sorted(glob.glob(os.path.join(root, "**", "*.pdf"), recursive=True))
    if not files:
        print("没有找到 PDF")
        return

    rows = []
    for path in files:
        rel = os.path.relpath(path, root)
        subject_dir = rel.split(os.sep)[0]
        base = os.path.basename(path)
        source = extract(base)
        is_answer = bool(re.search(r"答案", base))
        rows.append((subject_dir, source, is_answer, base))

    if only_dupes:
        counts = Counter((r[0], r[1]) for r in rows if not r[2])
        for (subject, source), n in counts.most_common():
            if n > 1:
                print(f"{subject} | {source} | {n} 本")
        return

    print(f"共 {len(files)} 个 PDF（题目册 {sum(1 for r in rows if not r[2])} / 答案册 {sum(1 for r in rows if r[2])}）\n")
    current = None
    for subject, source, is_answer, base in rows:
        if subject != current:
            print(f"\n=== {subject} ===")
            current = subject
        flag = " [答案册]" if is_answer else ""
        print(f"  {source}{flag}")
        print(f"      ← {base}")
    print("\n\n=== 同名冲突（同科同书名多本）===")
    counts = Counter((r[0], r[1]) for r in rows if not r[2])
    for (subject, source), n in counts.most_common():
        if n > 1:
            print(f"  {subject} | {source} | {n} 本")


if __name__ == "__main__":
    main()
