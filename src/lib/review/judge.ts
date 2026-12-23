/**
 * 复习单作答判定：先做"等价化"再比对，比不出来交给 AI 判句意，最后才请人工确认。
 *
 * 背景（用户实测两例）：
 *   1. 学生写 `468÷3=156 31×156=4836 答：…约4836千瓦时`，标准答案 `468÷3=156 156×31=4836 答：…4836千瓦时`
 *      —— 数值一致，只因多「约」、半角括号、乘数顺序不同就被判错。
 *   2. 标准答案 `(1) 闷(**mēn**)唱 … 即应选：mēn、bó、shà、báo。`，学生写 `mēn/bó/shà/báo`
 *      —— 内容完全一致，但因为答案超过 80 字被当成"解题过程"直接放弃比对。
 *
 * 策略（不再用"字数"决定能不能判）：
 *   1. 等价化：去 markdown/下划线标记、全半角、标点、空格、去掉「即应选：」这类总结尾巴，
 *      并按 (1)(2)(3) 或 / 拆成小问逐段比；
 *   2. 等价 → 判对；短答案字面不等 → 判错；
 *   3. 仍比不出来（阅读题、开放题）→ 标 needsSemantic，由调用方用 AI 判"句意是否相同"；
 *   4. AI 也没把握（unclear）→ 标 uncertain，交人工；家长 verdict 永远优先。
 */

import { compareSymbolAnswers, remainderEquivalent } from "@/lib/answer/equivalence";

export type Verdict = "correct" | "wrong" | null;

export interface JudgeResult {
    correct: boolean;
    uncertain: boolean;
    /** 判错/存疑时的依据，判对且无表述差异时为空串 */
    reason: string;
    /** 规则比不出来、需要调用方做一次句意比对（AI）才能定论 */
    needsSemantic?: boolean;
}

/** 去掉排版标记：加粗、下划线、行内代码、HTML 下划线标签 */
function stripMarkup(text: string): string {
    return (text ?? "")
        .replace(/\*\*/g, "")
        .replace(/__/g, "")
        .replace(/`/g, "")
        .replace(/<\/?u>/gi, "");
}

/** 归一化：只用于"是不是同一个答案"的判断，不改变原始作答 */
export function normalizeAnswerForCompare(text: string): string {
    return stripMarkup(text)
        .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
        .replace(/[×✕✖xX]/g, "*")
        .replace(/[÷／、]/g, "/")
        .replace(/[（]/g, "(")
        .replace(/[）]/g, ")")
        .replace(/[＝]/g, "=")
        .replace(/(大约|约)/g, "")
        .replace(/[，,。;；:：]/g, "")
        .replace(/\s+/g, "")
        .replace(/^(答)/, "")
        .trim();
}

/** 标准答案里"总结句"的标记：`即应选：…`、`故答案为…`、`答案：…` */
const SUMMARY_MARKERS = ["即应选", "应选", "故答案为", "故答案", "答案为", "答案", "即"];

/** 取总结句（有则用于和学生只写结论的答案比对） */
function summaryOf(text: string): string | null {
    for (const marker of SUMMARY_MARKERS) {
        const index = text.lastIndexOf(marker);
        if (index < 0) continue;
        const tail = text.slice(index + marker.length).replace(/^[:：\s]+/, "");
        if (tail.trim()) return tail;
    }
    return null;
}

/** 按 (1)(2) / 1. / ① 切小问；切不出来返回空数组 */
function splitItems(text: string): string[] {
    const parts = text
        .split(/(?=\(\d+\)|（\d+）|(?<![\d.])\d+[.、]|[①②③④⑤⑥⑦⑧⑨⑩])/)
        .map((part) => part.trim())
        .filter(Boolean);
    return parts.length > 1 ? parts : [];
}

/** 去掉每段开头的编号 */
function stripItemIndex(part: string): string {
    return part.replace(/^(\(\d+\)|（\d+）|\d+[.、]|[①②③④⑤⑥⑦⑧⑨⑩])/, "").trim();
}

/**
 * 判定一题（规则层）。
 * @param answerText 标准答案（可能是完整解答）
 * @param studentAnswer AI 读到的学生作答原文
 * @param partsResult 已由 compareAnswerParts 算好的片段比对结果（可选，省一次计算）
 */
export function judgeAnswer(
    answerText: string,
    studentAnswer: string,
    partsResult?: { status: string }[],
): JudgeResult {
    const student = (studentAnswer ?? "").trim();
    if (!student) {
        return { correct: false, uncertain: true, reason: "没读到作答：可能空白、字迹太淡或漏拍" };
    }
    const parts = partsResult ?? [];
    const allUnknown = parts.length === 0 || parts.every((part) => part.status === "unknown");
    const mismatchCount = parts.filter((part) => part.status !== "match").length;
    const rawEqual = answerText.trim() === student;
    const normStudent = normalizeAnswerForCompare(student);

    if (rawEqual) {
        return { correct: true, uncertain: false, reason: "" };
    }

    // 带余除法写法差异：7…2 / 7...2 / 7 R2 与 7余2 必须判对。
    // 2026-11-16 收口：旧实现完全不认带余写法，同一份作答「批改判对、复习判错」。
    if (remainderEquivalent(answerText, student)) {
        return { correct: true, uncertain: false, reason: "带余除法写法不同，结果一致（已自动忽略）" };
    }

    // 符号题（填 > < = 等）：学生常连写成 `</=/>`，标准答案带序号 `(1)< (2)= (3)>`。
    // 2026-11-17 收口：批改链路已会判对，复习链路原先不认，导致同一份作答两边结论相反。
    const symbolVerdict = compareSymbolAnswers(student, answerText);
    if (symbolVerdict.ok === true) {
        return { correct: true, uncertain: false, reason: `空位答案一致（${symbolVerdict.reason}）` };
    }
    // 只有两边都是「纯比较符号」时才直接判错（如 3 个空填 </=/<）。
    // 否则像 `3<4` 与 `4>3` 这种数学等价写法会被误判，交给后面的等价化/AI 句意比对。
    if (symbolVerdict.ok === false && symbolVerdict.pure) {
        return { correct: false, uncertain: false, reason: symbolVerdict.reason };
    }

    // 等价化候选：整段 / 总结句 / 每一行 / 各小问拼起来
    const base = stripMarkup(answerText);
    const candidates = new Set<string>();
    const addCandidate = (value: string | null) => {
        if (!value) return;
        const normalized = normalizeAnswerForCompare(value);
        if (normalized) candidates.add(normalized);
    };
    addCandidate(base);
    addCandidate(summaryOf(base));
    // 逐行候选只对「短的多行答案」生效：
    // 竖式计算题的答案常把竖式每个数字抄成一行（…4\n9\n×\n3\n7…），
    // 若把每一行都当候选，学生只写一个「3」就能撞上某一行被判对（2026-12-22 实测）。
    const baseLines = base.split("\n").map((line) => line.trim()).filter(Boolean);
    if (baseLines.length <= 6) {
        for (const line of baseLines) {
            if (normalizeAnswerForCompare(line).length >= 2) addCandidate(line);
        }
    }
    const items = splitItems(base);
    const itemBodies = items.map(stripItemIndex);
    if (itemBodies.length > 0) addCandidate(itemBodies.join("/"));

    if (normStudent && candidates.has(normStudent)) {
        return {
            correct: true,
            uncertain: false,
            reason: "答案一致（仅表述/排版差异，已自动忽略）",
        };
    }

    // 小问逐段比对：学生按 / 分，标准答案按 (1)(2) 分
    const studentSegments = normStudent.split("/").map((seg) => seg.trim()).filter(Boolean);
    const answerSegments = itemBodies.map(normalizeAnswerForCompare).filter(Boolean);
    if (studentSegments.length > 1 && studentSegments.length === answerSegments.length
        && studentSegments.every((seg, index) => seg === answerSegments[index])) {
        return { correct: true, uncertain: false, reason: "各小问答案逐项一致（已自动忽略排版差异）" };
    }

    if (mismatchCount === 0 && !allUnknown) {
        return { correct: true, uncertain: false, reason: "分项比对一致" };
    }

    // 结论数值比对：解答题学生常把过程写全，字面永远不相等，但「答：…X」里的数一致就是对的
    const answerNums = new Set(numbersOf(finalAnswerSegment(answerText)));
    const studentNums = numbersOf(finalAnswerSegment(student));
    if (studentNums.length > 0 && answerNums.size > 0 && studentNums.every((n) => answerNums.has(n))) {
        return {
            correct: true,
            uncertain: false,
            reason: "结论数值与标准答案一致（解题过程写法不同，已自动忽略）",
        };
    }
    if (studentNums.length > 0 && answerNums.size > 0 && studentNums.every((n) => !answerNums.has(n))) {
        return {
            correct: false,
            uncertain: false,
            reason: `结论数值不一致：读到「${studentNums.slice(0, 3).join("、")}」，标准「${[...answerNums].slice(0, 3).join("、")}」`,
        };
    }

    // ⓪ 填空里每空选字母：答案写作「呼吸为消化提供（A. 氧气），消化为呼吸器官提供（C. 营养）。」
    //   学生写 A/C → 抽出括号里的选项字母序列逐项比。
    {
        const parenLetters = Array.from(base.matchAll(/[（(]\s*([A-F])\s*[.、．]/g)).map((m) => m[1].toUpperCase());
        if (parenLetters.length >= 2) {
            const studentLetters = (student.toUpperCase().match(/[A-F]/g) ?? []);
            const studentPureLetters = student.replace(/[A-Fa-f\s/,，、;；()（）]/g, "") === "";
            if (studentPureLetters && studentLetters.length === parenLetters.length) {
                if (studentLetters.every((value, index) => value === parenLetters[index])) {
                    return { correct: true, uncertain: false, reason: "各空选项字母与标准答案一致（已自动忽略选项原文）" };
                }
                return { correct: false, uncertain: false, reason: `各空选项不一致：读到「${studentLetters.join("/")}」，标准「${parenLetters.join("/")}」` };
            }
        }
    }

    // ① 学生只写选项字母（C），标准答案带选项原文（C. Let's read together）→ 判对。
    //    实测 2026-12-21：这类格式差被判成「与标准答案不一致」。
    if (/^[A-Da-d]$/.test(student)) {
        // 答案写成「B。烟向蜡烛方向飘动。」「B. xxx」「（B）」「B、」「A（…）」「c」都算选了 B/C
        const optionPattern = new RegExp(`^[\\s（(【\\[]*${student}(?:[.、．。，,：:（()）】\\]]|\\s|$)`, "i");
        // 答案里写成「（A）」「选A」「答案：A」也算选中 A（选择题只比选项字母，不比对后面的解析/算式）
        const embedded = new RegExp(`(?:[（(【\\[]\\s*${student}\\s*[）)】\\]]|(?:选|答案|故选|应选)\\s*[：:]?\\s*${student}(?![A-Za-z]))`, "i");
        if (optionPattern.test(base) || embedded.test(base)) {
            return { correct: true, uncertain: false, reason: "选项字母与标准答案选项一致（已自动忽略选项原文）" };
        }
    }

    // ② 判断题多空：学生写 `T/F/T/F/F`，标准答案 `1. T 2. T 3. T 4. F 5. F`（或 √/×）。
    //    两边都只含判断符号时，按顺序比序列，不再因为编号格式判错。
    const boolToken = (ch: string): "T" | "F" | null => {
        if (/[Tt]/.test(ch) || ch === "√" || ch === "✓" || ch === "对") return "T";
        if (/[Ff]/.test(ch) || ch === "×" || ch === "✗" || ch === "错") return "F";
        return null;
    };
    const studentBoolRaw = student.match(/[TtFf√✓×✗对错]/g) ?? [];
    const studentBoolPure = student.replace(/[TtFf√✓×✗对错]/g, "").replace(/[\s/,，、;；\d()（）.。:：第题小]+/g, "") === "";
    if (studentBoolRaw.length >= 2 && studentBoolPure) {
        const studentSeq = studentBoolRaw.map(boolToken);
        const answerBoolRaw = base.match(/(?:^|[\s\d.、)）(（:：])([TtFf])(?=[\s.、)）(（]|$)|[√✓×✗]/g) ?? [];
        const answerSeq = answerBoolRaw
            .map((token) => token.replace(/[\s\d.、)）(（:：]/g, ""))
            .map(boolToken);
        if (answerSeq.length > 0 && answerSeq.length !== studentSeq.length) {
            return {
                correct: false,
                uncertain: false,
                reason: `判断符号数量不一致：读到 ${studentSeq.length} 个，标准答案 ${answerSeq.length} 个`,
            };
        }
        if (answerSeq.length === studentSeq.length && answerSeq.every((value) => value !== null)) {
            const same = answerSeq.every((value, index) => value === studentSeq[index]);
            if (same) {
                return { correct: true, uncertain: false, reason: "判断符号序列与标准答案一致（已自动忽略编号格式）" };
            }
            return {
                correct: false,
                uncertain: false,
                reason: `判断符号序列不一致：读到「${studentSeq.join("/")}」，标准「${answerSeq.join("/")}」`,
            };
        }
    }

    // ③ 选择题多空：学生写 `C/A/B/D`，标准答案 `1. C 2. D 3. B 4. A`。
    //    两边都是纯选项字母序列时按顺序比对。
    if (/^[A-Da-d](\s*[/,，、]\s*[A-Da-d])+$/.test(student)) {
        const studentSeq = student.toUpperCase().match(/[A-D]/g) ?? [];
        const answerSeq = base.match(/[A-D](?=[\s.、)）]|$)/g) ?? [];
        if (answerSeq.length === studentSeq.length) {
            const same = answerSeq.every((value, index) => value === studentSeq[index]);
            if (same) {
                return { correct: true, uncertain: false, reason: "选项序列与标准答案一致（已自动忽略编号格式）" };
            }
            return {
                correct: false,
                uncertain: false,
                reason: `选项序列不一致：读到「${studentSeq.join("/")}」，标准「${answerSeq.join("/")}」`,
            };
        }
    }

    // 短答案/非文字答案（选择、单词、T/F、数字、拼音）字面不等就是错，不必再问 AI。
    // 含中文的短句不在此列——那可能只是换个说法，交给 AI 判句意更稳。
    const looksNonVerbal = (value: string) => !/[\u4e00-\u9fa5]/.test(value);
    const candidatesShort = [...candidates].every((value) => value.length <= 30);
    if (normStudent.length <= 30 && candidatesShort
        && (looksNonVerbal(normStudent) || [...candidates].every(looksNonVerbal))) {
        return {
            correct: false,
            uncertain: false,
            reason: `与标准答案不一致：读到「${student.slice(0, 40)}」，标准答案「${base.trim().slice(0, 40)}」`,
        };
    }

    // 长答案、阅读/开放题：规则比不出句意，交给调用方做一次 AI 句意比对
    return {
        correct: false,
        uncertain: true,
        needsSemantic: true,
        reason: "自动比对未能确认，需要句意比对",
    };
}

/** 取「答：…」之后的内容；没有答语就取最后一行（解答题结论通常在末尾） */
function finalAnswerSegment(text: string): string {
    const raw = (text ?? "").replace(/\r\n?/g, "\n");
    const idx = Math.max(raw.lastIndexOf("答："), raw.lastIndexOf("答:"));
    if (idx >= 0) return raw.slice(idx);
    const lines = raw.split("\n").filter((line) => line.trim().length > 0);
    return lines.length > 0 ? lines[lines.length - 1] : raw;
}

/** 抽出数字（保留小数），用于「结论数值是否一致」的比较 */
function numbersOf(text: string): string[] {
    return (text.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
}

/** 人工改判后的最终对错：verdict 优先 */
export function effectiveCorrect(item: { correct: boolean; verdict?: Verdict }): boolean {
    if (item.verdict === "correct") return true;
    if (item.verdict === "wrong") return false;
    return item.correct;
}

/** 重新统计（人工改判也要反映到答对数里） */
export function recountItems(items: Array<{ correct: boolean; verdict?: Verdict; studentAnswer: string }>): {
    correctCount: number;
    missingCount: number;
} {
    return {
        correctCount: items.filter((item) => effectiveCorrect(item)).length,
        missingCount: items.filter((item) => !item.studentAnswer.trim()).length,
    };
}