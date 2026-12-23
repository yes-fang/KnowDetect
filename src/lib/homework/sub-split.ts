/**
 * 合并小题强拆（多模型共识 2026-12-17）。
 *
 * 背景：提示词已要求「一个小题就是一条，禁止合并」，但模型在算盘图/连一连这类页面仍会把
 * (1)(2)(3) 合并成一条。这里做**确定性后处理**，只在证据齐全时拆，宁可不拆也不乱拆。
 *
 * 拆分必须同时满足：
 *   ① 题干里出现「行首」的小题标号（(1)（1）），且从 1 开始严格递增（1,2,3…，不跳号）
 *   ② 每个标号后面有 ≥4 字实质内容（排除选项里出现的「（1）」）
 *   ③ 标准答案按「换行/分号」拆出的条数与小题数一致（学生作答若存在也必须一致）
 *   ④ 至少 2 个小问
 * 拆出的每条：题目取该小题段落，大题前提（preamble）统一放进 groupStem，纵向区间按条数均分。
 * 任一条不满足 → 原样返回（调用方不感知）。
 */

import type { MarkdownSolution } from "@/lib/ai/homework-solve";

/** 行首小题标号：(1) / （1） / ( 1 ) */
const MARKER_AT_LINE_START = /(?:^|\n)[ \t　]*[（(][ \t]*(\d{1,2})[ \t]*[）)]/g;

/** 答案按「空数」拆：优先换行；换行条数对不上再试分号；行数多于小题数时多出的行并入第 1 条 */
function splitAnswerValues(raw: string | null | undefined, expected: number): string[] | null {
    const text = (raw ?? "").trim();
    if (!text) return null;
    const byLine = text.split(/\r?\n/).map((part) => part.trim()).filter(Boolean);
    if (byLine.length === expected) return byLine;
    const bySemi = text.split(/[\n；;]/).map((part) => part.trim()).filter(Boolean);
    if (bySemi.length === expected) return bySemi;
    // 小题本身有多个空（如算盘题的「写作/读作」各一行）→ 多出的行并入第一条
    if (byLine.length > expected && expected > 0) {
        const headCount = byLine.length - expected + 1;
        return [byLine.slice(0, headCount).join("；"), ...byLine.slice(headCount)];
    }
    return null;
}

interface Marker {
    /** 标号数字 */
    n: number;
    /** 标号起始下标（含行首空白） */
    start: number;
    /** 标号结束下标（右括号后） */
    end: number;
}

function collectMarkers(text: string): Marker[] {
    const markers: Marker[] = [];
    MARKER_AT_LINE_START.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = MARKER_AT_LINE_START.exec(text)) !== null) {
        const raw = match[0];
        const leading = raw.search(/[（(]/);
        const start = match.index + (leading >= 0 ? leading : 0);
        const end = match.index + raw.length;
        markers.push({ n: Number(match[1]), start, end });
    }
    return markers;
}

/** 尝试把一条合并的题拆成多条；不满足条件返回 null */
export function splitMergedSolution(solution: MarkdownSolution): MarkdownSolution[] | null {
    const question = solution.question ?? "";
    if (!question) return null;
    const markers = collectMarkers(question);
    if (markers.length < 2) return null;

    // ① 从 1 开始严格递增
    for (let i = 0; i < markers.length; i += 1) {
        if (markers[i].n !== i + 1) return null;
    }

    // ② 每个标号后要有实质内容，且相邻标号之间不能为空
    const segments: string[] = [];
    const preamble = question.slice(0, markers[0].start).trim();
    for (let i = 0; i < markers.length; i += 1) {
        const from = markers[i].start;
        const to = i + 1 < markers.length ? markers[i + 1].start : question.length;
        const body = question.slice(markers[i].end, to).trim();
        if (body.replace(/\s/g, "").length < 4) return null;
        segments.push(question.slice(from, to).trim());
    }

    // ③ 答案条数必须对得上
    const answers = splitAnswerValues(solution.answer, segments.length);
    if (!answers) return null;
    const studentRaw = (solution.studentAnswer ?? "").trim();
    const students: string[] = studentRaw ? (splitAnswerValues(solution.studentAnswer, segments.length) ?? []) : [];
    if (studentRaw && students.length !== segments.length) return null;

    // ④ 纵向区间均分（没有区间就留空，交给下游）
    const hasBand = typeof solution.top === "number" && typeof solution.bottom === "number" && solution.bottom > solution.top;
    const spanTop = solution.top ?? 0;
    const spanHeight = hasBand ? (solution.bottom! - solution.top!) / segments.length : 0;

    return segments.map((segment, index) => ({
        ...solution,
        no: solution.no ? `${solution.no}-${index + 1}` : `第${index + 1}小题`,
        groupStem: solution.groupStem || (preamble.length >= 4 ? preamble.slice(0, 200) : solution.groupStem),
        question: segment,
        answer: answers[index] ?? "",
        studentAnswer: students[index] ?? "",
        explanation: index === 0 ? solution.explanation : "",
        top: hasBand ? Math.round(spanTop + spanHeight * index) : solution.top,
        bottom: hasBand ? Math.round(spanTop + spanHeight * (index + 1)) : solution.bottom,
    }));
}

/**
 * 口算/竖式「一整栏算式并成一条」的强拆（2026-12-18）。
 *
 * 模型在「直接写出得数」「列竖式计算」里会把整栏算式写成一条：题干是一串 `72÷6=____ 32×70=____ …`，
 * 答案是 `121；2240；…` 这样的顺序列表。合并状态下没法逐题判、逐题入库，这里按「算式个数 == 答案个数」
 * 一一对应拆开；任何一个对不上就原样返回（宁可不拆，也不乱配）。
 */
const ARITHMETIC = /(\d{1,7}(?:\.\d+)?)\s*([+\-×÷*/])\s*(\d{1,7}(?:\.\d+)?)\s*(=|≈)\s*(_{2,})?/g;

function splitValues(raw: string | null | undefined, expected: number): string[] | null {
    const text = (raw ?? "").trim();
    if (!text) return null;
    const numeric = (parts: string[]) =>
        parts.length === expected && parts.every((part) => /^-?\d+(?:\.\d+)?$/.test(part));
    const bySep = text.split(/[\n；;、]+/).map((part) => part.trim()).filter(Boolean);
    // 只接受纯数值答案（口算/竖式结果），避免把应用题里的算式列表误拆
    if (numeric(bySep)) return bySep;
    // 学生作答常用空格分空（`12 2240 40000 …`）
    const bySpace = text.split(/\s+/).map((part) => part.trim()).filter(Boolean);
    if (numeric(bySpace)) return bySpace;
    return null;
}

export function splitCalculationList(solution: MarkdownSolution): MarkdownSolution[] | null {
    const question = solution.question ?? "";
    if (!question || question.length > 800) return null;

    const found: { text: string; start: number; end: number }[] = [];
    ARITHMETIC.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ARITHMETIC.exec(question)) !== null) {
        const [whole, a, op, b, eq, blanks] = match;
        found.push({
            text: `${a}${op}${b}${eq}${blanks ?? "____"}`,
            start: match.index,
            end: match.index + whole.length,
        });
    }
    if (found.length < 2) return null;

    const answers = splitValues(solution.answer, found.length);
    if (!answers) return null;

    const students = (solution.studentAnswer ?? "").trim()
        ? splitValues(solution.studentAnswer, found.length)
        : [];
    // 学生作答存在但条数对不上 → 不拆（免得把答案配到别的题上）
    if ((solution.studentAnswer ?? "").trim() && !students) return null;

    const hasBand = solution.top !== null && solution.bottom !== null && solution.bottom! > solution.top!;
    const spanTop = solution.top ?? 0;
    const spanHeight = hasBand ? (solution.bottom! - solution.top!) / found.length : 0;

    return found.map((item, index) => ({
        ...solution,
        no: solution.no ? `${solution.no}-${index + 1}` : `第${index + 1}小题`,
        question: item.text,
        answer: answers[index],
        studentAnswer: students ? (students[index] ?? "") : "",
        explanation: index === 0 ? solution.explanation : "",
        type: solution.type ?? "objective",
        format: solution.format ?? "other",
        top: hasBand ? Math.round(spanTop + spanHeight * index) : solution.top,
        bottom: hasBand ? Math.round(spanTop + spanHeight * (index + 1)) : solution.bottom,
    }));
}

/** 批量：能拆的拆，不能拆的原样保留 */
export function splitMergedSolutions(solutions: MarkdownSolution[]): MarkdownSolution[] {
    const out: MarkdownSolution[] = [];
    for (const solution of solutions) {
        const split = splitMergedSolution(solution) ?? splitCalculationList(solution);
        if (split) out.push(...split);
        else out.push(solution);
    }
    return out;
}