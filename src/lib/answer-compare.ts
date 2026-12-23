/**
 * 答案等价比较（本地判定，模型不参与裁决）
 *
 * 目的：AI 只负责「解题」和「读作答」两件事，对错由确定性代码判，
 * 避免模型顺手抄学生答案。
 */

import { JUDGE_FALSE, JUDGE_TRUE, normalizeAnswerText, parseRemainder } from "@/lib/answer/equivalence";
import { compareAnswerParts, splitAnswerParts } from "@/lib/answer-parts";

export type AnswerVerdict = "correct" | "wrong" | "unknown";

export interface CompareResult {
    verdict: AnswerVerdict;
    confidence: number;
}

const CN_DIGITS: Record<string, string> = {
    ﻿零: "0",
    〇: "0",
    一: "1",
    二: "2",
    两: "2",
    三: "3",
    四: "4",
    五: "5",
    六: "6",
    七: "7",
    八: "8",
    九: "9",
};

/**
 * 全角转半角、去空白、统一标点。
 * 注意：这里必须保留小数点与 / 等符号（3.5 不能变成 35），所以只复用基础归一，
 * 不套用 normalizeAnswerValue（那个会把 \p{P}\p{S} 全删）。
 */
function normalize(raw: string): string {
    return normalizeAnswerText(raw)
        .replace(/（/g, "(")
        .replace(/）/g, ")")
        .replace(/[，、]/g, ",")
        .replace(/。/g, ".")
        .replace(/[。.;；]$/g, "");
}

/**
 * 严格等价：只削掉「写法差异」（括号、标点、空白、大小写、判断题写法、序号前缀），
 * 内容必须一字不差。用于「完全相同就是对的」这一档判定。
 *
 * 实测教训（2026-11-15）：学生写「(B)」、答案「B」，原来先命中「阅读类一律存疑」，
 * 结果明明一样也判存疑。等价判断必须排在题型规则之前。
 */
export function sameAnswerStrict(leftRaw: string, rightRaw: string): boolean {
    const clean = (raw: string): string => {
        let text = normalize(raw ?? "");
        // 判断题：√ / 对 / T 视为同一答案
        if (JUDGE_TRUE.test(text)) return "t";
        if (JUDGE_FALSE.test(text)) return "f";

        // 保护数值内部符号：数字间 . / - 与开头/减法负号。
        // 先换成不可见占位符，删完标点再还原——否则「3.5 vs 35」「1/2 vs 12」「-5 vs 5」会被误判等价（评审 Critical 3）
        const DOT = "\u0001";
        const SLASH = "\u0002";
        const DASH = "\u0003";
        text = text.replace(/(^|[^a-z])-(\d)/gi, (match, pre: string, digit: string) => `${pre}${DASH}${digit}`);
        text = text.replace(/(\d)\/(\d)/g, (match, a: string, b: string) => `${a}${SLASH}${b}`);
        text = text.replace(/(\d)\.(\d)/g, (match, a: string, b: string) => `${a}${DOT}${b}`);
        text = text.replace(/(\d)-(\d)/g, (match, a: string, b: string) => `${a}${DASH}${b}`);

        // 去掉所有括号与标点（含 . / - 的非数值出现，如选项字母后的题号点「B.」、句末句点；中文标点 normalize 已转半角）
        text = text.replace(/[()\[\]【】{}<>《》'"“”‘’]/g, "");
        text = text.replace(/[.,;:!?、，。；：！？…·\-—_/\\ ]/g, "");

        // 还原数值符号
        text = text.replace(new RegExp(DOT, "g"), ".").replace(new RegExp(SLASH, "g"), "/").replace(new RegExp(DASH, "g"), "-");

        // 去掉开头的题号，如 "5." "3、"（必须带标点，避免把「32 张」的 32 当题号）
        text = text.replace(/^\d{1,2}(?=[^\d])/, (match, offset: number, whole: string) =>
            /^\d{1,2}[.、,]/.test(whole) ? "" : match);
        return text.replace(/\s+/g, "");
    };
    const left = clean(leftRaw);
    const right = clean(rightRaw);
    if (!left || !right) return false;
    return left === right;
}

const UNIT_WORDS = [
    "平方米", "平方厘米", "平方分米", "平方千米", "立方米",
    "厘米", "分米", "毫米", "千米", "公里", "千克", "公斤",
    "米", "克", "吨", "升", "毫升", "度", "°", "元", "角", "分",
    "个", "人", "位", "名", "天", "周", "小时", "分钟", "秒", "岁",
    "本", "支", "枝", "根", "棵", "朵", "张", "页", "块", "箱", "袋",
    "瓶", "杯", "件", "套", "台", "辆", "艘", "头", "只", "条", "片",
    "道", "次", "层", "楼", "组", "排", "行", "粒", "颗",
    "cm2", "m2", "dm2", "mm2", "km2", "cm", "dm", "km", "mm", "m", "kg", "g", "t", "ml", "l",
].sort((a, b) => b.length - a.length);

/** 去掉单位与平方符号，便于跨写法比较（560m² = 560平方米 = 560m2） */
function stripUnits(value: string): string {
    let out = value.replace(/²/g, "2").replace(/\^2/g, "2").replace(/\s+/g, "");
    for (const unit of UNIT_WORDS) {
        if (out.endsWith(unit) && out.length > unit.length) {
            out = out.slice(0, out.length - unit.length);
            break;
        }
    }
    return out;
}

/** 中文数字 → 阿拉伯数字（支持到“几千几百几十几”） */
function cnToNumber(text: string): string {
    if (!/[零〇一二两三四五六七八九十百千万]/.test(text)) return text;
    const digits = text.replace(/[零〇一二两三四五六七八九]/g, (char) => CN_DIGITS[char] ?? char);
    // 只处理简单形式：一百二十 → 120
    const match = digits.match(/^(\d*)十?(\d*)$/);
    if (!match) return digits;
    return digits.replace(/十/g, "");
}

/** 从学生作答里取「他最终写下的结果」：
 *  ① 「答案」后面的数字  ② 最后一个等号后的数字  ③ 第一句里最后一个数字
 */
function extractStudentValue(raw: string): string | null {
    const text = (raw || "").replace(/```[a-zA-Z]*/g, " ").replace(/```/g, " ").replace(/[\r\n]+/g, " ");
    const numRe = /-?\d+(?:\.\d+)?/;

    // ① 答案：1248 / 横式答案写1661
    const afterAnswer = text.match(/(?:答案|结果)\s*[:：是为写]?\s*(-?\d+(?:\.\d+)?)/);
    if (afterAnswer) return afterAnswer[1];

    // ② 等号后面
    const parts = text.split(/[=\uFF1D]/);
    if (parts.length > 1) {
        for (let i = parts.length - 1; i >= 1; i -= 1) {
            const m = parts[i].match(numRe);
            if (m) return m[0];
        }
    }

    // ③ 第一句里最后一个数字（竖式最后一行的结果）
    const firstSentence = text.split(/[。.!！]/)[0];
    const all = firstSentence.match(/-?\d+(?:\.\d+)?/g);
    if (all && all.length) return all[all.length - 1];
    return null;
}

/** 竖式/算式作答 */

/** 拆成多个「空」的值：60°；150° / 150,150 / 3 5 8 */
function splitValues(raw: string): string[] {
    return (raw || "")
        .replace(/\$/g, " ")
        .split(/[；;、,，/]|\s+/)
        .map((token) => token.trim())
        .filter(Boolean);
}

/**
 * 无序多空专用拆分：分数「1/2」保持一体（splitValues 会把 / 当分隔符拆散，评审 Important 6）。
 * 分隔符只认中文顿号/分号/逗号/空白；「数字/数字」连写视为一个 token。
 */
function splitValuesForUnordered(raw: string): string[] {
    return (raw || "")
        .replace(/\$/g, " ")
        .split(/[；;、,，]|\s+/)
        .map((token) => token.trim())
        .filter(Boolean);
}

/** 取单个 token 的数值（容忍括号、单位、中文数字；「（150）°」→ 150） */
function valueNumber(token: string): number | null {
    const cleaned = (token || "").replace(/[（(）)\s]/g, "");
    return toNumber(cleaned) ?? toNumber(stripUnits(normalize(cleaned)));
}

/** 解析成数值：整数 / 小数 / 分数 / 百分数 / 带余除法 */
function toNumber(value: string): number | null {
    const text = normalize(value).replace(/[%％]$/g, "");
    const percent = /%/.test(value);
    const fraction = text.match(/^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
    if (fraction) {
        const result = Number(fraction[1]) / Number(fraction[2]);
        return Number.isFinite(result) ? result : null;
    }
    if (/^-?\d+(?:\.\d+)?$/.test(text)) {
        const num = Number(text);
        return percent ? num / 100 : num;
    }
    return null;
}

/**
 * 带余除法：7余2 / 7…2 / 7...2 / 7 R2 / 7r2 → [7, 2]。
 *
 * 2026-11-16 修：旧实现只认 `余`/`r`，且会先被 normalize 把「…」当标点删掉，
 * 于是「7…2」变成 72、和「7余2」永远不相等 → 复习判错。收口到 equivalence.parseRemainder。
 */
function toRemainder(value: string): [number, number] | null {
    return parseRemainder(value);
}

function sameNumber(a: number, b: number): boolean {
    return Math.abs(a - b) < 1e-6;
}

/** 多答案集合比较（顺序无关）；无分隔符的纯字母串按单字符拆开（如 ACGHJ） */
function splitAnswers(value: string): string[] {
    const text = normalize(value);
    const parts = text.split(/[,;]/).map((part) => part.trim()).filter(Boolean);
    if (parts.length === 1 && /^[a-z]{2,10}$/.test(parts[0])) {
        return Array.from(new Set(parts[0].split(""))).sort();
    }
    return Array.from(new Set(parts)).sort();
}

/** 多单词答案（英语单词归类题）：按词集合比较，忽略顺序与大小写 */
function wordSet(value: string): string[] | null {
    const words = value
        .toLowerCase()
        .split(/[\s,;、，]+/)
        .map((word) => word.replace(/[^a-z]/g, ""))
        .filter(Boolean);
    const unique = Array.from(new Set(words));
    return unique.length >= 2 ? unique.sort() : null;
}

/**
 * 无序多空：按「多重集」一对一匹配（按计数、不去重、不看位置）。
 * 例：正确 {8030754,8037054,8037504,8370504}、学生 {8370754,8037504,8037054,8030754}
 *     → 3 个匹配、8370754 未匹配 → wrong（不是 4 空全错）。
 * 返回 null 表示不适用（不足 2 个值 / 一个都没匹配上），交回原逻辑。
 */
function compareUnordered(correctRaw: string, studentRaw: string): CompareResult | null {
    const stripIndex = (token: string) => token.replace(/^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]|^[（(]\s*\d{1,2}\s*[）)]/, "").trim();
    // Important 6: 用分数不拆散的分词（1/2、3/4 保持一体）
    const correct = splitValuesForUnordered(correctRaw).map(stripIndex).filter(Boolean);
    const student = splitValuesForUnordered(studentRaw).map(stripIndex).filter(Boolean);
    if (correct.length < 2 || student.length < 2) return null;

    const equal = (a: string, b: string): boolean => {
        if (sameAnswerStrict(a, b)) return true;
        const na = valueNumber(a);
        const nb = valueNumber(b);
        if (na !== null && nb !== null) return sameNumber(na, nb);
        return normalize(a) === normalize(b);
    };

    const used = new Array(correct.length).fill(false);
    let matched = 0;
    for (const value of student) {
        const hit = correct.findIndex((candidate, index) => !used[index] && equal(candidate, value));
        if (hit >= 0) {
            used[hit] = true;
            matched += 1;
        }
    }
    // 0 匹配 ≠「不适用」：双方都拆成了空，但一个都没对上 → 交人工，绝不回退到有序逻辑
    // （有序逻辑的 splitValues 会把「1/2」拆成 1、2，导致「1/2、3/4 vs 1、2、3、4」被误判对，评审 Important 6）
    if (matched === 0) return { verdict: "unknown", confidence: 0.4 };
    if (matched === correct.length && student.length === correct.length) {
        return { verdict: "correct", confidence: 0.9 };
    }
    return { verdict: "wrong", confidence: 0.85 };
}

/**
 * 比较标准答案与学生作答。
 * 判不准的（长文本、开放作答）一律 unknown，交给人工确认。
 */
export function compareAnswers(
    correctRaw: string,
    studentRaw: string,
    questionText?: string | null,
    answerMode?: string | null,
): CompareResult {
    const correct = normalize(correctRaw ?? "");
    const student = normalize(studentRaw ?? "");

    if (!student || !correct) return { verdict: "unknown", confidence: 0 };

    // ① 先判「完全相同」：写法差异（括号/标点/大小写/√对）削掉后一字不差 → 一定是对的。
    //    这一步必须排在题型规则之前，否则「(B) vs B」会先被下面的阅读类规则吞成存疑。
    if (sameAnswerStrict(correctRaw, studentRaw)) return { verdict: "correct", confidence: 0.95 };

    if (correct === student) return { verdict: "correct", confidence: 0.95 };

    // ①b 显式无序多空：只有 answerMode === "unordered" 才走多重集匹配（缺省/unknown 绝不退化）
    if (answerMode === "unordered") {
        const unordered = compareUnordered(correctRaw, studentRaw);
        if (unordered) return unordered;
    }

    // ② 看图 / 阅读 / 材料类：两边可能犯同一个错（模型把学生写的字母当成自己解出的答案），
    //    内容又不相同 → 交人工，不自动判错。
    if (questionText && /阅读|材料|短文|任务|文章|图片|选图|看图/.test(questionText)) {
        return { verdict: "unknown", confidence: 0.4 };
    }

    // 数值等价：3/4 = 0.75 = 75%
    const correctNum = toNumber(correctRaw);
    const studentNum = toNumber(studentRaw);
    if (correctNum !== null && studentNum !== null) {
        // 数值题可复算，是唯一允许自动判「错」的分支
        return sameNumber(correctNum, studentNum)
            ? { verdict: "correct", confidence: 0.92 }
            : { verdict: "wrong", confidence: 0.85 };
    }

    // 带余除法等价
    const correctRem = toRemainder(correctRaw);
    const studentRem = toRemainder(studentRaw);
    if (correctRem && studentRem && correctRem[0] === studentRem[0] && correctRem[1] === studentRem[1]) {
        return { verdict: "correct", confidence: 0.9 };
    }

    // 单位写法差异：560m² / 560平方米 / 560m2
    const correctStripped = cnToNumber(stripUnits(correct));
    const studentStripped = cnToNumber(stripUnits(student));
    if (correctStripped && studentStripped && correctStripped === studentStripped) {
        return { verdict: "correct", confidence: 0.88 };
    }

    // 多答案集合等价（选择题多选、排序题）
    const correctSet = splitAnswers(correctRaw);
    const studentSet = splitAnswers(studentRaw);
    if (correctSet.length > 1 && correctSet.join(",") === studentSet.join(",")) {
        return { verdict: "correct", confidence: 0.85 };
    }

    // 纯字母选项（选择题）：字母不同→判错（答案本身相同的情况已在上面 correct===student 返回）
    if (/^[a-z]{1,3}$/.test(correct) && /^[a-z]{1,3}$/.test(student)) {
        return { verdict: "wrong", confidence: 0.7 };
    }

    // 多单词答案：顺序无关的集合比较（单词归类题常见）
    const correctWords = wordSet(correctRaw);
    const studentWords = wordSet(studentRaw);
    if (correctWords && studentWords && correctWords.join(" ") === studentWords.join(" ")) {
        return { verdict: "correct", confidence: 0.85 };
    }

    // 竖式/算式作答（「307×23=1661」+ 竖式过程）：取等号后的结果再比
    if (student.length > 20) {
        const tail = extractStudentValue(studentRaw);
        if (tail) {
            const tailNum = toNumber(tail);
            const answerNum = toNumber(correctRaw) ?? toNumber(stripUnits(normalize(correctRaw)));
            if (tailNum !== null && answerNum !== null) {
                return sameNumber(answerNum, tailNum)
                    ? { verdict: "correct", confidence: 0.8 }
                    : { verdict: "wrong", confidence: 0.75 };
            }
        }
    }

    // 短答案出现在学生作答里（如「第二季度」出现在「答：第二季度最高」）：只判对
    if (correct.length <= 12 && correct.length >= 2 && student.includes(correct)) {
        return { verdict: "correct", confidence: 0.82 };
    }

    // 多空数值题逐空比对（150°；150° vs 60°；150° → 第一空错）
    const correctValues = splitValues(correctRaw);
    const studentValues = splitValues(studentRaw);
    if (correctValues.length > 1 && correctValues.length === studentValues.length) {
        let allSame = true;
        let numericHits = 0;
        for (let i = 0; i < correctValues.length; i += 1) {
            const a = valueNumber(correctValues[i]);
            const b = valueNumber(studentValues[i]);
            if (a !== null && b !== null) {
                numericHits += 1;
                if (!sameNumber(a, b)) allSame = false;
            } else if (normalize(correctValues[i]) !== normalize(studentValues[i])) {
                allSame = false;
            }
        }
        if (numericHits >= 2) {
            return allSame
                ? { verdict: "correct", confidence: 0.9 }
                : { verdict: "wrong", confidence: 0.85 };
        }
    }

    // 有序多空（看拼音写词语、词语填空等）：按「空」逐空对齐，两边空数一致时一空不同即判错。
    // 2026-12-17 实测：「看拼音写词语」8 空，学生把「严肃」写成「严诉」，
    // 原来会掉进下面的长文本分支判 unknown；家长期望直接判错（并由逐空比对圈出那一空）。
    if (answerMode !== "unordered") {
        const correctBlanks = splitAnswerParts(correctRaw ?? "");
        const parts = compareAnswerParts(correctRaw, studentRaw, { answerMode: answerMode ?? null });
        if (
            parts.length >= 2 &&
            correctBlanks.length === parts.length &&
            parts.every((part) => part.status === "match" || part.status === "mismatch")
        ) {
            const mismatches = parts.filter((part) => part.status === "mismatch").length;
            return mismatches === 0
                ? { verdict: "correct", confidence: 0.9 }
                : { verdict: "wrong", confidence: 0.85 };
        }
    }

    // 长文本（阅读理解、作文、开放题）：文本比对不可靠，交人工
    if (student.length > 30 || correct.length > 30) {
        return { verdict: "unknown", confidence: 0.3 };
    }

    // 其余一律待确认：宁可让你点一下，也不误判污染错题库
    return { verdict: "unknown", confidence: 0.35 };
}