/**
 * 按「空」拆开比对答案 —— 语文填空/诗句这类一题多空的题目，
 * 整题判「错」信息量太低：家长想知道到底是哪几空写错了。
 *
 * 做法：把正确答案与学生作答都拆成若干「空」，按标签（孙悟空：xxx）或顺序对齐，
 * 逐空给出 match / mismatch / unknown。纯本地确定性规则，不调模型。
 *
 * 只用于「展示」，不改变整题 verdict：整题判定仍由 answer-compare.ts 决定。
 */

import { normalizeAnswerText } from "@/lib/answer/equivalence";

export type PartStatus = "match" | "mismatch" | "unknown";

export interface AnswerPart {
    /** 该空的学生作答原文（已 trim） */
    text: string;
    /** 标签，如「孙悟空」「(1)」「①」；没有则为 undefined */
    label?: string;
    /** 对齐到的正确答案（没有对上就没有） */
    expected?: string;
    status: PartStatus;
}

/** 全角转半角、去空白与常见标点，用于等价判断 */
function normalizeValue(raw: string): string {
    return normalizeAnswerText(raw)
        .replace(/[（]/g, "(")
        .replace(/[）]/g, ")")
        .replace(/[。．.，,、；;：:！!？?"'“”‘’《》<>]/g, "");
}

/** 序号前缀：①-⑳、(1)/（1）、1./1、 */
const INDEX_PREFIX = /^(?:[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]|[（(]\s*\d+\s*[）)]|\d+\s*[.、．)）])/;

/** 拆一段文本为一个或多个「空」：先按行，再按 ；、/ | 切，序号前缀单独提出来当标签 */
function splitSegments(raw: string): Array<{ label?: string; value: string }> {
    const out: Array<{ label?: string; value: string }> = [];
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        // 一行里可能有多个空：用分号/顿号/竖线/斜杠切（斜杠常见于「静夜思/李白」这种成对答案）
        // 斜杠也当一个空的分隔（mèn/bó/shà/bó），但不拆分数「1/2」「3/4」
        const chunks = trimmed.split(/[；;|｜]+|、|／|(?<!\d)\/(?!\d)/).map((chunk) => chunk.trim()).filter(Boolean);
        for (const chunk of chunks) {
            // 学生常接连写（默默）（干脆）（训练）（离开）——不拆就会把一整行当成 1 个空，
            // 8 空被配成 2 空 → 出现假「1 空不同」红圈（2026-12-17 实测「看拼音写词语」）。
            const parenGroups = chunk.match(/[（(][^（）()]{1,30}[）)]/g);
            if (
                parenGroups &&
                parenGroups.length >= 2 &&
                chunk.replace(/[（(][^（）()]{1,30}[）)]/g, "").trim() === ""
            ) {
                for (const group of parenGroups) {
                    const inner = group.slice(1, -1).trim();
                    if (inner) out.push({ value: inner });
                }
                continue;
            }
            // 「孙悟空：神通广大」→ label=孙悟空, value=神通广大
            const colon = chunk.match(/^([^：:]{1,10})[：:]\s*(.+)$/);
            if (colon) {
                out.push({ label: colon[1].trim(), value: colon[2].trim() });
                continue;
            }
            const prefix = chunk.match(INDEX_PREFIX);
            if (prefix) {
                const rest = chunk.slice(prefix[0].length).trim();
                out.push({ label: prefix[0].trim(), value: rest || chunk });
                continue;
            }
            out.push({ value: chunk });
        }
    }
    return out.filter((item) => item.value.length > 0);
}

/** 去掉括号里的说明：`D (Dad)` → `D`；`闷（mēn）唱` 这种括号里是答案本身，不能去（由调用场景区分） */
function stripParenNote(value: string): string {
    return value.replace(/[（(][^（）()]{0,30}[）)]/g, " ").replace(/\s+/g, " ").trim();
}

/** 两空是否等价：归一化后相等，或短的一方被长的一方包含（学生多写/少写修饰不算错） */
function valuesMatch(expected: string, actual: string): boolean {
    const a = normalizeValue(expected);
    const b = normalizeValue(actual);
    if (!a || !b) return false;
    if (a === b) return true;
    // 选项/称谓型答案：正确答案写成「1. D (Dad)」，学生只写「D」→ 去掉括号说明后应判对
    // （2026-12-22 实测：D/C/A/B 与「D (Dad)」被 4 空全标红，judgeAnswer 却判对，两处矛盾）
    const aStripped = normalizeValue(stripParenNote(expected));
    const bStripped = normalizeValue(stripParenNote(actual));
    if (aStripped && aStripped === bStripped) return true;
    const [shortValue, longValue] = a.length <= b.length ? [a, b] : [b, a];
    // 只允许「较短 ≥2 字且被包含」，避免单字误判
    return shortValue.length >= 2 && longValue.includes(shortValue);
}

/** 把一行答案按分隔符拆成若干空（不含换行处理） */
function splitLineValues(line: string): string[] {
    return line.split(/[；;|｜]+|、|／/).map((part) => part.trim()).filter(Boolean);
}

/** 标准答案末尾的「即应选：mēn、bó、shà、báo。」这类总结句，才是真正的答案序列；有就用它 */
function summaryAnswer(raw: string): string | null {
    const markers = ["即应选", "应选", "应读", "应填"];
    for (const marker of markers) {
        const index = raw.lastIndexOf(marker);
        if (index < 0) continue;
        const tail = raw.slice(index + marker.length).replace(/^[:：\s]+/, "").replace(/[。.]+$/, "").trim();
        if (tail && splitSegments(tail).length >= 2) return tail;
    }
    return null;
}

/** 答案里用 **xx** 标出的部分（如 (1) 闷(**mēn**)唱）就是答案本身 */
function boldAnswerTokens(raw: string): string[] {
    const matches = raw.match(/\*\*([^*\n]{1,20})\*\*/g) ?? [];
    return matches.map((token) => token.replace(/\*\*/g, "").trim()).filter(Boolean);
}

/**
 * 把学生作答拆成「空」，并与正确答案逐空对齐。
 *
 * 对齐优先级：① 标签相同（孙悟空 / (1) / ①）② 顺序位置。
 * 对不上的空给 unknown —— 宁可让家长自己看一眼，也不把正确的空标红。
 */
export function compareAnswerParts(
    correctRaw: string | null | undefined,
    studentRaw: string | null | undefined,
    options?: { answerMode?: string | null },
): AnswerPart[] {
    // 先看答案里有没有「总结句」（即应选：…）或 **加粗** 的答案词：
    // 题库的多音字/选择答案常写成「(1) 闷(**mēn**)唱 … 即应选：mēn、bó、shà、báo」，
    // 直接按行拆会把整句当 1 个空，逐空比对全错。这里换成真正的答案序列。
    if (correctRaw && options?.answerMode !== "unordered") {
        const summary = summaryAnswer(correctRaw);
        if (summary) {
            correctRaw = summary;
        } else {
            const bold = boldAnswerTokens(correctRaw);
            const studentCount = splitSegments(studentRaw ?? "").length;
            if (bold.length >= 2 && studentCount === bold.length) {
                correctRaw = bold.join("\n");
            }
        }
    }
    // ⓪ 逐行对齐：标准答案用「；」分空、学生作答用空格分空（2026-12-16 实测：答案 "0；7\n十万；10；10"，
    // 学生 "0 7\n十万 10 10"）。行数一致、每行按空白拆后的空数也与该行答案空数一致时，逐行按位置比对；
    // 否则走下面的分隔符拆法，避免把英文短语（"a red apple"）之类的多词单空误拆。
    if (options?.answerMode !== "unordered") {
        const correctLines = (correctRaw ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        const studentLines = (studentRaw ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (correctLines.length >= 2 && correctLines.length === studentLines.length) {
            const aligned: AnswerPart[] = [];
            let ok = true;
            for (let i = 0; i < correctLines.length; i += 1) {
                const cVals = splitLineValues(correctLines[i]);
                let sVals = splitLineValues(studentLines[i]);
                if (sVals.length === 1 && cVals.length > 1) {
                    const tokens = studentLines[i].split(/\s+/).filter(Boolean);
                    if (tokens.length === cVals.length) sVals = tokens;
                }
                if (sVals.length !== cVals.length) {
                    ok = false;
                    break;
                }
                sVals.forEach((value, j) => {
                    aligned.push({
                        text: value,
                        expected: cVals[j],
                        status: valuesMatch(cVals[j], value) ? "match" : "mismatch",
                    });
                });
            }
            if (ok && aligned.length > 0) return aligned;
        }
    }

    const student = splitSegments(studentRaw ?? "");
    if (student.length === 0) return [];
    const correct = splitSegments(correctRaw ?? "");
    if (correct.length === 0) {
        return student.map((item) => ({ text: item.value, label: item.label, status: "unknown" as const }));
    }

    // ⓪ 显式无序多空：不按位置，按值在未用的正确答案里一对一找（多重集）
    if (options?.answerMode === "unordered") {
        const usedUnordered = new Set<number>();
        return student.map((item) => {
            const hit = correct.findIndex((candidate, index) => !usedUnordered.has(index) && valuesMatch(candidate.value, item.value));
            if (hit < 0) {
                return { text: item.value, label: item.label, status: "mismatch" as const };
            }
            usedUnordered.add(hit);
            return {
                text: item.value,
                label: item.label,
                expected: correct[hit].value,
                status: "match" as const,
            };
        });
    }

    const usedCorrect = new Set<number>();
    const parts: AnswerPart[] = student.map((item) => ({ text: item.value, label: item.label, status: "unknown" as const }));

    // ① 标签对齐
    if (student.some((item) => item.label)) {
        student.forEach((item, index) => {
            if (!item.label) return;
            const hit = correct.findIndex((candidate, candidateIndex) => !usedCorrect.has(candidateIndex) && candidate.label === item.label);
            if (hit >= 0) {
                usedCorrect.add(hit);
                parts[index].expected = correct[hit].value;
                parts[index].status = valuesMatch(correct[hit].value, item.value) ? "match" : "mismatch";
            }
        });
    }

    // ② 剩余按顺序补齐
    let cursor = 0;
    parts.forEach((part, index) => {
        if (part.expected !== undefined) return;
        while (cursor < correct.length && usedCorrect.has(cursor)) cursor += 1;
        if (cursor >= correct.length) return;
        usedCorrect.add(cursor);
        part.expected = correct[cursor].value;
        part.status = valuesMatch(correct[cursor].value, student[index].value) ? "match" : "mismatch";
        cursor += 1;
    });

    return parts;
}

/** 有任意一空判为不同（用于在 UI 上提示「第几空写错」） */
export function countMismatch(parts: AnswerPart[]): number {
    return parts.filter((part) => part.status === "mismatch").length;
}

/** 是否值得分空展示：正确答案至少有 2 个空，或学生作答本身就分了多空 */
export function shouldShowParts(parts: AnswerPart[]): boolean {
    return parts.length >= 2;
}

/** 把一段答案文本拆成「空」的值列表（与逐空比对同一套拆法；判定层复用） */
export function splitAnswerParts(raw: string | null | undefined): string[] {
    return splitSegments(raw ?? "").map((item) => item.value);
}
