#!/usr/bin/env python3
"""错题科目一致性检测：题干特征 → 推断真实科目 → 与所在错题本比对。

判据用「强特征词」加权，不看单纯数字占比（语文阅读里也有数字）。
"""
import json
import re
import sqlite3

DB = "/path/to/knowdetect-app/data/knowdetect.db"

# 强特征词：出现即强指向该科（权重 3）
STRONG = {
    "数学": [
        "竖式", "笔算", "脱式", "递等式", "验算", "口算", "估算", "列式计算", "递等式计算",
        "因数", "倍数", "被除数", "余数", "商是", "小数", "分数", "百分数", "方程",
        "周长", "面积", "长方形", "正方形", "三角形", "平行四边形", "梯形", "半径", "直径",
        "角形", "度数", "锐角", "钝角", "直角", "平行", "垂直", "对称",
        "多少元", "多少米", "多少千克", "多少厘米", "多少分米", "多少千米", "多少吨",
        "一共多少", "平均每", "每箱", "每盒", "每本", "一共有多",
        # 几何/图形（2026-12-01 补：语文本里混入的两道数学题都属这类）
        "位置关系", "对折", "折痕", "平面内", "两条直线", "相交", "垂直", "平行",
        "对称", "旋转", "平移", "图示方式", "按图", "如下图", "统计图", "统计表",
        "数量如下表", "如下表所示",
    ],
    "语文": [
        "拼音", "汉字", "词语", "造句", "古诗", "诗句", "作者", "课文", "修辞",
        "近义词", "反义词", "病句", "标点", "段落", "阅读理解", "文言文", "成语",
        "读一读", "写一写", "组词", "多音字", "部首", "笔画", "偏旁",
        "描写了", "表达了", "中心思想", "主要内容", "概括", "赏析", "默写",
        "阅读短文", "根据课文", "文中", "这段话", "这句话",
    ],
    "英语": [
        "choose", "fill in", "read and", "answer the", "underline", "word bank",
        "listen and", "complete the", "match the", "circle the", "write the",
        "passage", "dialogue", "sentence", "grammar", "present", "past tense",
    ],
    "科学": [
        "实验", "观察", "探究", "呼吸", "空气", "植物", "动物", "电路", "磁铁",
        "声音", "光的", "溶解", "蒸发", "温度", "测量", "推测", "记录",
        "食物链", "生态系统", "太阳", "月球", "地球", "岩石", "土壤", "水的三态",
        "器官", "肺", "心脏", "骨骼", "肌肉", "风", "雨", "云",
    ],
}

# 弱特征（权重 1）
WEAK = {
    "数学": ["计算", "算式", "得数", "结果", "图形", "数字", "米", "厘米", "千克", "元", "角", "分"],
    "语文": ["的", "了", "是", "在", "我们", "下面", "句子", "意思", "理解"],
    "英语": ["the", "and", "is", "are", "what", "how", "who", "my", "your"],
    "科学": ["变化", "原因", "现象", "作用", "特点", "方法", "为什么"],
}

MATH_EXPR = re.compile(r"\d+\s*[+\-×÷*/=≈<>]\s*\d+")
LATEX = re.compile(r"\$[^$]*\\?(times|frac|approx|div|cdot)[^$]*\$")
ENGLISH_WORD = re.compile(r"[A-Za-z]{2,}")


def infer_subject(text: str) -> tuple[str | None, dict[str, int]]:
    low = text.lower()
    scores: dict[str, int] = {k: 0 for k in STRONG}
    for subj, words in STRONG.items():
        for w in words:
            if w.lower() in low:
                scores[subj] += 3
    for subj, words in WEAK.items():
        for w in words:
            if w.lower() in low:
                scores[subj] += 1

    # 结构特征
    math_hits = len(MATH_EXPR.findall(text))
    if math_hits >= 3:
        scores["数学"] += min(9, math_hits * 2)
    if LATEX.search(text):
        scores["数学"] += 4
    # 中文大数写法（「一千零二十六万二千零三十七」）是大数认识的典型考点
    if re.search(r"[一二三四五六七八九十百千万亿]{2,}万", text) or re.search(r"[零〇][一二三四五六七八九十]", text):
        scores["数学"] += 5

    # 英文单词占比（去掉中文后统计）
    stripped = re.sub(r"[\u4e00-\u9fa5]", "", text)
    words = ENGLISH_WORD.findall(stripped)
    latin_chars = sum(len(w) for w in words)
    if len(stripped.strip()) > 0 and latin_chars / max(1, len(stripped.strip())) > 0.5 and len(words) >= 5:
        scores["英语"] += 10

    best = max(scores, key=lambda k: scores[k])
    if scores[best] < 4:
        return None, scores
    # 次高分接近时不强判（避免语文阅读里的数学题误判）
    ordered = sorted(scores.values(), reverse=True)
    if len(ordered) > 1 and ordered[0] - ordered[1] < 3:
        return None, scores
    return best, scores


def main() -> None:
    conn = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        """
        select e.id, e.shortId, e.questionText, e.questionType, s.name as book
        from ErrorItem e left join Subject s on s.id = e.subjectId
        order by s.name, e.shortId
        """
    ).fetchall()
    conn.close()

    mismatches = []
    unknown = []
    for r in rows:
        text = (r["questionText"] or "").strip()
        if not text:
            continue
        inferred, scores = infer_subject(text)
        book = r["book"]
        if inferred is None:
            unknown.append({"shortId": r["shortId"], "book": book, "head": text[:70].replace("\n", "|"), "scores": scores})
        elif book and inferred != book:
            mismatches.append(
                {
                    "shortId": r["shortId"],
                    "id": r["id"],
                    "book": book,
                    "inferred": inferred,
                    "questionType": r["questionType"],
                    "scores": {k: v for k, v in scores.items() if v > 0},
                    "head": text[:120].replace("\n", " | "),
                }
            )

    out = {
        "total": len(rows),
        "mismatchCount": len(mismatches),
        "unknownCount": len(unknown),
        "mismatches": mismatches,
        "unknown": unknown[:20],
    }
    with open("/tmp/subject-audit.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)

    print(f"总错题 {len(rows)} | 科目不一致 {len(mismatches)} | 判不出 {len(unknown)}")
    for m in mismatches:
        print(f"  [{m['shortId']}] 在「{m['book']}」本，判为「{m['inferred']}」 {m['scores']} :: {m['head'][:80]}")


if __name__ == "__main__":
    main()
