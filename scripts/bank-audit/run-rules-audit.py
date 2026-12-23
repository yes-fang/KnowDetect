#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
题库质量审计 · A 阶段：纯规则筛（0 token，只读主库 → 写独立 bank-audit.db）

用法:
  python3 run-rules-audit.py                # 全量跑，写新 audit_run
  python3 run-rules-audit.py --dry          # 只统计不写库
  python3 run-rules-audit.py --sample 20    # 只处理前 20 条（调试用）

设计口径（对齐 references/bank-question-audit.md）:
  - 配图有四条通路，判缺图必须走完：figureImageUrl / figuresJson / bboxJson+源页文件 / figureSvg
  - figureSvg 恒空是正常设计（扫描件走现场裁页、题庄件走 base64 内嵌）
  - 漏题硬证据在 BankImportPage.verifyJson.missing（本脚本把页级 missing 汇总成库级统计，不在题级重复）
  - 分题判定不能靠「行首 1. 2.」；英语大题（ ）1. A… 是正常单题
  - sum(ocrCount)-sum(extractedCount) 不能当漏题数，以 missing 列表为准
  - 审计结果独立存储，只标不删

输出 schema（audit_result 一行一题一规则）:
  audit_run(id, runner, note, started_at, finished_at)
  audit_result(id, run_id, question_id, source, rule, verdict, confidence, reason, flags_json)
  audit_summary(run_id, rule, verdict, count)   -- 每轮运行统计
"""
import argparse, json, os, re, sqlite3, sys, time, glob

MAIN_DB = os.environ.get(
    "KNOWDETECT_DB",
    "/path/to/knowdetect-app/data/knowdetect.db",
)
BANK_IMPORT_DIR = os.environ.get(
    "BANK_IMPORT_DIR",
    "/path/to/knowdetect-app/data/bank-import",
)
AUDIT_DIR = os.path.dirname(os.path.abspath(__file__))
AUDIT_DB = os.environ.get(
    "BANK_AUDIT_DB", os.path.join(AUDIT_DIR, "data", "bank-audit.db")
)

# ---------------------------------------------------------------- 常量
NEED_FIG_RE = re.compile(r"如图|下图|上图|图所示|右图|左图")
# 引用上文/上文内容 → 上下文断裂（收窄：排除「上述/前面/此题/上页」这类题内自引用词）
NEEDS_PREV_RE = re.compile(r"上表|上题|上一题|同上|见上|上页|上一页|原题干?|上一问|前文")
NEEDS_NEXT_RE = re.compile(r"下表|下题|下一页|翻到下|下页|下一问")
SPLIT_PATTERNS = [
    re.compile(r"^[（(]?\s*[（(]?\s*(?:____|＿{2,}|_{2,}|[（(]\s*[）)])?\s*[）)]?\s*(\d{1,2})\s*[.．、]"),
    re.compile(r"^\s{0,4}(\d{1,2})\s*[.．、]\s*\S"),          # 行首题号（通用，供 merged 判据用）
]
SECTION_LABEL_RE = re.compile(r"^[一二三四五六七八九十]+、|^[（(][一二三四五六七八九十]+[）)]")
REVIEW_CARD_SRC_RE = re.compile(r"易错|多音|形近|积累|背诵|总结|生字|词语表|日积月累|课内积累")
ANSWER_KEY_RE = re.compile(r"参考答案|本页为?答案|答案页|原题干?未显示|原题干?见试卷")
FRAGMENT_LABEL_RE = re.compile(r"^[（(]\s*\d{1,2}\s*[）)]$|^\[\d+\]$")   # 只认带括号的残片标签；纯数字 "10" 是正常题号标签，不是残片
SHORT_TITLE_LEN = 15

# 六维规则名（对齐 AI 阶段输出格式）
RULES = ["integrity", "split", "context", "figure", "usable", "disposition"]


# ---------------------------------------------------------------- 工具
def connect_main():
    c = sqlite3.connect(f"file:{MAIN_DB}?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    return c


def connect_audit():
    os.makedirs(os.path.dirname(AUDIT_DB), exist_ok=True)
    c = sqlite3.connect(AUDIT_DB)
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS audit_run(
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          runner TEXT NOT NULL,
          note TEXT,
          started_at TEXT,
          finished_at TEXT
        );
        CREATE TABLE IF NOT EXISTS audit_result(
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          run_id INTEGER NOT NULL,
          question_id TEXT NOT NULL,
          source TEXT NOT NULL,
          rule TEXT NOT NULL,
          verdict TEXT NOT NULL,      -- ok / suspect
          confidence TEXT,            -- high/mid/low
          reason TEXT,
          flags_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_result_run ON audit_result(run_id);
        CREATE INDEX IF NOT EXISTS idx_result_q ON audit_result(question_id);
        CREATE TABLE IF NOT EXISTS audit_summary(
          run_id INTEGER NOT NULL,
          rule TEXT NOT NULL,
          verdict TEXT NOT NULL,
          count INTEGER NOT NULL DEFAULT 0
        );
        """
    )
    c.commit()
    return c


def q(c, sql, args=()):
    return c.execute(sql, args).fetchall()


def num_leading_question_numbers(text: str) -> list[int]:
    """数出题干里行首题号。排除英语「（ ）1. A.」作答位形态：行首是括号+题号+选项字母的算单题。"""
    nums = []
    for line in (text or "").splitlines():
        line = line.strip()
        m = SPLIT_PATTERNS[1].match(line)
        if not m:
            continue
        n = int(m.group(1))
        # 反例：`（ ）1. A.aunt （ ）2. B.uncle` 整行是英语大题；行内若还有第二个题号，整行不计数
        if re.search(r"[（(]\s*[）)]\s*\d{1,2}\s*[.．]", line):
            continue
        if re.search(r"[A-H]\s*[.．、)]", line):
            # 行内含选项字母 → 大概率是大题一行多空（英语），跳过该行计数
            continue
        nums.append(n)
    return nums


def page_files_ok(job_id: str, page_index) -> bool:
    """扫描导入的题：importJobId 目录存在 + pNNN.jpg 存在。"""
    if not job_id or page_index is None:
        return False
    d = os.path.join(BANK_IMPORT_DIR, job_id)
    if not os.path.isdir(d):
        return False
    fn = f"p{int(page_index) + 1:03d}.jpg"
    return os.path.exists(os.path.join(d, fn))


def figures_json_real(figures_json) -> bool:
    """figuresJson 非空 ≠ 有真图：见过 4 个相同 index:1、rect 铺满整页的误填。"""
    if not figures_json or figures_json in ("", "[]"):
        return False
    try:
        arr = json.loads(figures_json)
    except Exception:
        return False
    if not isinstance(arr, list) or not arr:
        return False
    rects = [tuple(sorted((f.get("rect") or {}).items())) for f in arr if isinstance(f, dict)]
    # 全相同 rect（如 x:0,y:0,width:1,height:0.1176 铺满整页）→ 假图
    if len(rects) >= 1 and all(r == rects[0] for r in rects):
        r0 = dict(arr[0].get("rect") or {})
        if r0.get("width") == 1 and r0.get("height", 0) > 0.05:
            return False
    return True


def has_figure(row) -> tuple[bool, str]:
    """四通路判据。返回 (有图, 通路说明)。"""
    ways = []
    if row["figureImageUrl"]:
        ways.append("figureImageUrl")
    if figures_json_real(row["figuresJson"]):
        ways.append("figuresJson")
    if page_files_ok(row["importJobId"], row["pageIndex"]) and row["bboxJson"]:
        ways.append("bboxJson+page")
    if row["figureSvg"]:
        ways.append("figureSvg")
    return bool(ways), ",".join(ways)


# ---------------------------------------------------------------- 规则
def run_rules(row) -> list[dict]:
    """对一行 BankQuestion 产出六维规则判定。每个 dict: rule/verdict/confidence/reason/flags."""
    out = []
    qt = (row["questionText"] or "").strip()
    at = (row["answerText"] or "").strip()
    an = (row["analysis"] or "").strip()
    src_label = (row["sourceLabel"] or "").strip()
    need_fig = bool(NEED_FIG_RE.search(qt))
    source = "tizhuang" if (row["importJobId"] or "").startswith("tz-") else "scan"

    # ---- integrity ----
    if not qt:
        out.append(dict(rule="integrity", verdict="suspect", confidence="high",
                        reason="题干为空/纯空白", flags={}))
    elif len(qt) < SHORT_TITLE_LEN:
        out.append(dict(rule="integrity", verdict="suspect", confidence="mid",
                        reason=f"题干过短(<{SHORT_TITLE_LEN}字)，疑似残片/标题", flags={"len": len(qt)}))
    elif ANSWER_KEY_RE.search(qt) or ANSWER_KEY_RE.search(src_label):
        out.append(dict(rule="integrity", verdict="suspect", confidence="high",
                        reason="疑似答案页/占位内容", flags={"label": src_label}))
    elif FRAGMENT_LABEL_RE.match(src_label):
        out.append(dict(rule="integrity", verdict="suspect", confidence="mid",
                        reason="sourceLabel 形如残片标签(如 (4) / [2])，疑似脱离上下文",
                        flags={"label": src_label}))
    else:
        out.append(dict(rule="integrity", verdict="ok", confidence="high", reason="", flags={}))

    # ---- split（分题）----
    src_nums = num_leading_question_numbers(qt)
    is_section_label = bool(SECTION_LABEL_RE.match(src_label))
    # 多题合并的必要条件：答案也按题号分段（各小题有独立答案）；「猜一猜」3 个线索共用一个答案不算
    ans_nums = len(re.findall(r"(?m)^\s*\d{1,2}\s*[.．、]", at or ""))
    looks_merged = is_section_label and len(src_nums) >= 3 and ans_nums >= 2 and row["questionType"] not in ("reading", "cloze", "writing")
    if looks_merged:
        out.append(dict(rule="split", verdict="suspect", confidence="mid",
                        reason=f"小节标题({src_label[:30]}) + {len(src_nums)} 个题号 + 答案分 {ans_nums} 段，疑似多条题合并",
                        flags={"nums": src_nums, "len": len(qt), "ans_nums": ans_nums}))
    else:
        out.append(dict(rule="split", verdict="ok", confidence="high", reason="", flags={}))

    # ---- context ----
    if NEEDS_PREV_RE.search(qt):
        out.append(dict(rule="context", verdict="suspect", confidence="mid",
                        reason="题干引用上文/上表/前题，拆开后可能上下文断裂", flags={}))
    elif NEEDS_NEXT_RE.search(qt):
        out.append(dict(rule="context", verdict="suspect", confidence="low",
                        reason="题干引用下表/下题，可能依赖后续内容", flags={}))
    else:
        out.append(dict(rule="context", verdict="ok", confidence="high", reason="", flags={}))

    # ---- figure ----
    has_f, way = has_figure(row)
    if need_fig and not has_f:
        out.append(dict(rule="figure", verdict="suspect", confidence="high",
                        reason="题干要求看图，但四条配图通路全空", flags={"ways": way}))
    elif need_fig and has_f:
        # 小图（<1KB 或宽高 <50）可能是公式/符号碎片，也可能是真配图 → 低置信待核
        small = False
        if row["figureImageUrl"] and row["figureImageUrl"].startswith("data:image"):
            raw_len = len(row["figureImageUrl"].split(",", 1)[1]) * 0.75
            if raw_len < 1024:
                small = True
        out.append(dict(rule="figure", verdict="ok" if not small else "suspect",
                        confidence="high" if not small else "low",
                        reason="" if not small else "有图但为极小图(<1KB)，可能是公式/符号碎片，需人工/视觉确认",
                        flags={"ways": way}))
    elif not need_fig and has_f:
        out.append(dict(rule="figure", verdict="ok", confidence="high",
                        reason="不要求看图但有图", flags={"ways": way}))
    else:
        out.append(dict(rule="figure", verdict="ok", confidence="high", reason="无图需求", flags={}))

    # ---- usable（只作信息提示：实测缺解析/缺答案 90% 仍可正常做题）----
    problems = []
    if not at:
        problems.append("缺答案")
    if not an:
        problems.append("缺解析")
    if problems:
        out.append(dict(rule="usable", verdict="info", confidence="high",
                        reason=";".join(problems) + "（信息提示，不代表不可用）", flags={}))
    else:
        out.append(dict(rule="usable", verdict="ok", confidence="high", reason="", flags={}))

    # ---- disposition（处置建议，只标不删）----
    if not qt or ANSWER_KEY_RE.search(qt) or ANSWER_KEY_RE.search(src_label):
        out.append(dict(rule="disposition", verdict="archive", confidence="high",
                        reason="空题/答案页占位，建议归档", flags={}))
    elif REVIEW_CARD_SRC_RE.search(src_label) and len(src_nums) == 0 and (at == "" or "无具体提问" in at):
        out.append(dict(rule="disposition", verdict="archive", confidence="mid",
                        reason="复习资料卡(易错/多音/形近/积累等)非独立题目，建议归档",
                        flags={"label": src_label}))
    elif looks_merged:
        out.append(dict(rule="disposition", verdict="split", confidence="mid",
                        reason="多条题合并为一条，建议拆分(需人工)", flags={}))
    elif need_fig and not has_f:
        out.append(dict(rule="disposition", verdict="fix-figure", confidence="high",
                        reason="缺配图，建议补图或归档", flags={}))
    else:
        out.append(dict(rule="disposition", verdict="keep", confidence="high", reason="", flags={}))

    for r in out:
        r["source"] = source
    return out


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true", help="只统计不写审计库")
    ap.add_argument("--sample", type=int, default=0, help="只处理前 N 条（调试）")
    args = ap.parse_args()

    mc = connect_main()
    rows = [dict(r) for r in mc.execute(
        'select id, importJobId, pageIndex, questionText, answerText, analysis, sourceLabel, '
        'questionType, fingerprint, figureSvg, figureImageUrl, figuresJson, bboxJson '
        'from "BankQuestion"')]
    if args.sample:
        rows = rows[: args.sample]
    mc.close()

    audit = connect_audit() if not args.dry else None
    run_id = None
    if audit:
        cur = audit.execute(
            "insert into audit_run(runner, note, started_at) values(?,?,?)",
            ("rules", f"纯规则筛 A 阶段 over {len(rows)} 题", time.strftime("%Y-%m-%dT%H:%M:%S")),
        )
        run_id = cur.lastrowid
        audit.commit()

    counts = {}          # (rule, verdict) -> count
    examples = {}        # (rule, verdict) -> 首个 reason
    for r in rows:
        for res in run_rules(r):
            k = (res["rule"], res["verdict"])
            counts[k] = counts.get(k, 0) + 1
            if k not in examples:
                examples[k] = res["reason"]
            if audit:
                audit.execute(
                    "insert into audit_result(run_id, question_id, source, rule, verdict, confidence, reason, flags_json) "
                    "values(?,?,?,?,?,?,?,?)",
                    (run_id, r["id"], res["source"], res["rule"], res["verdict"],
                     res["confidence"], res["reason"], json.dumps(res["flags"], ensure_ascii=False)),
                )
    if audit:
        for (rule, verdict), n in sorted(counts.items()):
            audit.execute("insert into audit_summary(run_id, rule, verdict, count) values(?,?,?,?)",
                          (run_id, rule, verdict, n))
        audit.execute("update audit_run set finished_at=? where id=?", (time.strftime("%Y-%m-%dT%H:%M:%S"), run_id))
        audit.commit()
        print(f"已写入审计库 {AUDIT_DB}  run_id={run_id}")

    print(f"共 {len(rows)} 题")
    print(f"{'规则':<12}{'判定':<16}{'数量':>6}   首个原因")
    print("-" * 100)
    suspect_total = 0
    for (rule, verdict), n in sorted(counts.items()):
        flag = "  <<" if verdict != "ok" and verdict != "keep" else ""
        print(f"{rule:<12}{verdict:<16}{n:>6}   {examples.get((rule,verdict),'')[:70]}{flag}")
        if verdict not in ("ok", "keep", "info"):
            suspect_total += n
    print("-" * 100)
    print(f"可疑判定总数(去重前): {suspect_total}")


if __name__ == "__main__":
    main()