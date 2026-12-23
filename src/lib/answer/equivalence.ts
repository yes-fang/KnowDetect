/**
 * 答案等价判断的**唯一出口**（2026-11-16 收口）。
 *
 * 背景：判分的「答案归一化/等价」原来散在 5 套实现里，各写各的：
 *   - ai/homework-grading.ts（批改）：带余除法认「…」→ 7…2 判对
 *   - review/judge.ts（复习）：完全不认带余写法 → 7…2 判错
 *   - answer-match.ts / answer-compare.ts / answer-parts.ts：又各有归一化
 * 结果同一份作答，在「批改」和「复习」两条链路得出相反结论（用户实测）。
 *
 * 这里提供统一归一化与等价判断，各链路复用同一份规则，改一处全局生效。
 * 只做纯字符串处理，不依赖数据库/请求上下文。
 */

/** 判断题的各种写法统一成 t / f（导出供 answer-compare 等模块复用，避免常量各写一份） */
export const JUDGE_TRUE = /^(√|✓|✔|对|是|正确|t|true|y|yes)$/i;
export const JUDGE_FALSE = /^(×|✗|✘|错|否|错误|f|false|n|no)$/i;

/**
 * 基础归一：全角→半角、去空白、小写。
 *
 * 只做这三件事，**不动标点与运算符**——因为不同链路需要保留的东西不同：
 * 判分要保留小数点（3.5 不能变 35）、答案比对要保留比较符（< > =）、
 * 复习要保留 `/` 作为多空分隔符。各模块在这层之上再叠加自己的规则。
 */
export function normalizeAnswerText(raw: string | null | undefined): string {
    return (raw ?? "")
        .normalize("NFC")
        .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .replace(/\s+/gu, "")
        .toLowerCase();
}

/**
 * 答案归一化（判分/判重通用）：
 * 全角转半角 → 判断题写法统一 → 带余除法各写法统一 → 去题号 → 去标点空白 → 小写。
 *
 * 关键：带余除法的 `7余2` / `7…2` / `7...2` / `7 R2` 必须都归成 `7余2`。
 * 否则「7…2」会被当普通数字处理，与「7余2」永远判不相等。
 */
export function normalizeAnswerValue(raw: string | null | undefined): string {
    let text = (raw ?? "")
        .normalize("NFC")
        // 全角转半角
        .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .replace(/\u3000/g, " ")
        .trim();
    // 判断题写法归一（整串是判断词才算，必须在去标点之前）
    if (JUDGE_TRUE.test(text)) return "t";
    if (JUDGE_FALSE.test(text)) return "f";
    // 带余除法统一：7余2 / 7…2 / 7...2 / 7 R2 / 7r2 → 7余2。
    // 只替换「两个数字之间」的记号，避免把英文单词里的 r 误伤（如 red → 余ed）。
    // 必须排在「去题号」之前：否则 `7...2` 开头的「7.」会被当成题号删成「…2」。
    text = text.replace(/(?<=\d)\s*(?:…+|\.{2,}|余|[rR])\s*(?=\d)/g, "余");
    // 去掉开头的题号，如 "5." "3、" "(4)"。必须带括号或句点才算题号（32 张的 32 不是题号）。
    text = text
        .replace(/^\s*[\(（]\s*\d{1,2}\s*[\)）]\s*/, "")
        .replace(/^\s*\d{1,2}\s*[.、．]\s*/, "");
    // 去掉所有标点、符号、空白
    text = text.replace(/[\s\p{P}\p{S}]/gu, "");
    return text.toLowerCase();
}

/** 两个答案是否等价（严格归一化后相等） */
export function answersEquivalent(left: string | null | undefined, right: string | null | undefined): boolean {
    const a = normalizeAnswerValue(left);
    const b = normalizeAnswerValue(right);
    if (!a || !b) return false;
    return a === b;
}

/**
 * 解析带余除法答案：`7余2` / `7…2` / `7 R2` → [7, 2]。
 * 只有「整个答案就是一个带余除法」时才返回，避免把长解答里的片段误判。
 */
export function parseRemainder(raw: string | null | undefined): [number, number] | null {
    const text = normalizeAnswerValue(raw).replace(/[^0-9余]/g, "");
    const match = text.match(/^(\d+)余(\d+)$/);
    if (!match) return null;
    return [Number(match[1]), Number(match[2])];
}

/** 带余除法是否等价：商和余数都相同 */
export function remainderEquivalent(left: string | null | undefined, right: string | null | undefined): boolean {
    const a = parseRemainder(left);
    const b = parseRemainder(right);
    if (!a || !b) return false;
    return a[0] === b[0] && a[1] === b[1];
}

/* ------------------------------------------------------------------ *
 * 符号题（填 > < = 等）的等价判定（2026-11-17）
 *
 * 实测问题：学生 OCR 连写 `</=/>`，标准答案带序号 `(1)< (2)= (3)>`，
 * 内容完全一致却判错。原因是 normalizeAnswerValue 末尾会把 \p{S}（< > = + × ÷）
 * 全部删掉：学生 → 空串，标准 → "23"，永远不相等。
 *
 * 规则：仅当答案里出现比较符（< > = ≠ ≤ ≥）时才接管，其余答案（带余、选择题字母、
 * 纯数字）完全不碰，避免误伤。
 * ------------------------------------------------------------------ */

const COMPARISON_SYMBOL = /[<>=≠≤≥]/;

/**
 * 符号答案归一化：保留比较/运算符号，去掉序号、空白与其它标点。
 * 例：`(1)＜` → `<`；`18万◯180500` → `18万180500`（◯ 是符号，去掉）。
 */
export function normalizeSymbolValue(raw: string | null | undefined): string {
    let text = (raw ?? "")
        .normalize("NFC")
        .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .replace(/\u3000/g, " ")
        .trim();
    // 统一比较与运算符号
    text = text
        .replace(/[≦≤]/g, "<=")
        .replace(/[≧≥]/g, ">=")
        .replace(/≠/g, "!=")
        .replace(/[×✕✖]/g, "*")
        .replace(/[÷／]/g, "/");
    // 去掉段首序号：(1) （1） 1. 1、 ①
    text = text.replace(/^\s*(?:[\(（]\s*\d{1,2}\s*[\)）]|\d{1,2}\s*[.、．]|[①-⑳])\s*/, "");
    // 只保留 字母 / 数字 / 比较运算符号 / 小数点 / 百分号
    text = text.replace(/[^\p{L}\p{N}<>=!+\-*/.%]/gu, "");
    return text.toLowerCase();
}

/** 学生答案按 `/`、`、` 拆空（OCR 常把多个空连写成 `</=/>`） */
function splitStudentSymbols(raw: string): string[] {
    return (raw ?? "")
        .split(/[\/／、]/)
        .map(normalizeSymbolValue)
        .filter(Boolean);
}

/** 标准答案按 `(1)(2)` / `1.` / `①②` / 换行拆空 */
function splitCorrectSymbols(raw: string): string[] {
    const parts = (raw ?? "").split(/(?=\(\d+\)|（\d+）|(?<![\d.])\d+[.、]|[①-⑳])|\n/);
    const segments = parts.map(normalizeSymbolValue).filter(Boolean);
    return segments.length > 0 ? segments : [normalizeSymbolValue(raw)].filter(Boolean);
}

export interface SymbolCompareResult {
    /** true 判对；false 判错；null 表示「不是符号题，本规则不接管」 */
    ok: boolean | null;
    reason: string;
    /** 两边每个空是否都是纯比较符号（`<` `>` `=` `≤`…）。
     *  只有 pure 为 true 时才允许拿 false 直接判错，避免误伤 `3<4` 与 `4>3` 这类数学等价写法。 */
    pure: boolean;
}

const PURE_SYMBOL_SEGMENT = /^[<>=!]{1,2}$/;

/**
 * 符号题答案等价判定（含「自动补序号」：按空位顺序对齐，不要求学生也写序号）。
 *
 * - 学生 `</=/>` vs 标准 `(1)< (2)= (3)>` → true（逐空一致）
 * - 学生 `</=/<` → false（第 3 空不符）
 * - 学生 `</=` → false（少填一空）
 * - 学生 `7余2` vs `7…2` → null（不含比较符，不接管，交给带余规则）
 */
export function compareSymbolAnswers(
    student: string | null | undefined,
    correct: string | null | undefined,
): SymbolCompareResult {
    const studentRaw = normalizeSymbolValue(student);
    const correctRaw = normalizeSymbolValue(correct);
    if (!COMPARISON_SYMBOL.test(studentRaw) && !COMPARISON_SYMBOL.test(correctRaw)) {
        return { ok: null, reason: "不是符号题，本规则不接管", pure: false };
    }
    const s = splitStudentSymbols(student ?? "");
    const c = splitCorrectSymbols(correct ?? "");
    const pure = s.length > 0 && c.length > 0
        && s.every((segment) => PURE_SYMBOL_SEGMENT.test(segment))
        && c.every((segment) => PURE_SYMBOL_SEGMENT.test(segment));
    if (s.length === 0 || c.length === 0) return { ok: false, reason: "答案为空", pure };
    if (s.length === c.length && s.every((value, index) => value === c[index])) {
        return { ok: true, reason: s.length === 1 ? "整串一致" : `逐空一致（${s.length} 空）`, pure };
    }
    // 学生完全连写、没有分隔符：按字符位置对齐（仅当标准每空都是单个符号）
    if (s.length === 1 && c.length > 1 && c.every((segment) => segment.length === 1)) {
        const chars = Array.from(s[0]);
        if (chars.length === c.length) {
            if (chars.every((value, index) => value === c[index])) {
                return { ok: true, reason: `逐空一致（连写按位置对齐 ${c.length} 空）`, pure };
            }
            const diff = chars
                .map((value, index) => (value === c[index] ? null : `第${index + 1}空「${value}」≠「${c[index]}」`))
                .filter(Boolean);
            return { ok: false, reason: `连写对齐后不一致：${diff.join("；")}`, pure };
        }
        return { ok: false, reason: `符号个数不符：学生 ${chars.length} 个 / 标准 ${c.length} 空`, pure };
    }
    if (s.length < c.length) return { ok: false, reason: `少填：学生 ${s.length} 空 / 标准 ${c.length} 空`, pure };
    if (s.length > c.length) return { ok: false, reason: `多填：学生 ${s.length} 空 / 标准 ${c.length} 空`, pure };
    const diff = s
        .map((value, index) => (value === c[index] ? null : `第${index + 1}空「${value}」≠「${c[index]}」`))
        .filter(Boolean);
    return { ok: false, reason: diff.join("；"), pure };
}

/** 符号题是否等价（true/false；非符号题返回 false，调用方应先用 answersEquivalent 等规则） */
export function symbolAnswersEquivalent(
    student: string | null | undefined,
    correct: string | null | undefined,
): boolean {
    return compareSymbolAnswers(student, correct).ok === true;
}