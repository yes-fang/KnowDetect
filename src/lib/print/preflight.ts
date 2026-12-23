/**
 * 打印前质检（纯函数，好测）。
 *
 * 背景（2026-11-16 用户反馈）：缺配图、题干空、选项不全，都要等纸打出来才发现，
 * 一次浪费 2–4 张纸 + 孩子白做。之前三处打印都是 `onClick={() => window.print()}`
 * 裸调，没有任何出门前检查。
 *
 * 这里只做判定，不负责 UI；调用方自己决定「黄条提示 / 禁打 / 仍要打印」。
 */

export type PrintWarningCode =
    /** 没有题干也没有任何图：打出来只有题号 */
    | "empty-stem"
    /** 题干提到图，但没有配图 */
    | "missing-figure"
    /** 选择题但选项不足 3 个 */
    | "incomplete-options"
    /** 公式 $ 不成对：多半被截断 */
    | "broken-math"
    /** 没有标准答案 */
    | "no-answer";

export interface PrintAuditInput {
    questionText?: string | null;
    /** 这道题实际会打印出来的配图数量（含 figuresJson 多图 / 单图） */
    figureCount?: number;
    /** 原题照片（有它至少不会是空白纸） */
    originalImageUrl?: string | null;
    /** 解析出的选项个数；null/undefined 表示没解析 */
    optionCount?: number | null;
    questionType?: string | null;
    answerText?: string | null;
}

export interface PrintWarning {
    code: PrintWarningCode;
    message: string;
}

/** 题干里出现这些词，通常意味着有图，缺图就没法做 */
const FIGURE_HINTS = /如图|下图|上图|图中|图示|阴影|统计图|条形图|折线图|线段图|数轴|方格|表格|观察图/;

const MESSAGES: Record<PrintWarningCode, string> = {
    "empty-stem": "没有题干也没有配图，打出来只有题号",
    "missing-figure": "题干提到图，但没找到配图",
    "incomplete-options": "选择题选项不足 3 个",
    "broken-math": "公式符号不成对，可能被截断",
    "no-answer": "没有标准答案",
};

/** 单题质检 */
export function auditPrintQuestion(input: PrintAuditInput): PrintWarning[] {
    const text = (input.questionText ?? "").trim();
    const figureCount = Math.max(0, input.figureCount ?? 0);
    const hasOriginalImage = Boolean(input.originalImageUrl && input.originalImageUrl.trim().length > 0);
    const codes: PrintWarningCode[] = [];

    // 1) 空白题：没字也没图（原图也算图，否则整题在纸上什么都不剩）
    if (text.length < 10 && figureCount === 0 && !hasOriginalImage) {
        codes.push("empty-stem");
    }

    // 2) 提到图却没图
    if (FIGURE_HINTS.test(text) && figureCount === 0) {
        codes.push("missing-figure");
    }

    // 3) 选择题选项不足
    const isChoice = (input.questionType ?? "").toLowerCase().includes("choice") || /[.．、]\s*A[.．、)]/.test(text);
    if (isChoice && typeof input.optionCount === "number" && input.optionCount > 0 && input.optionCount < 3) {
        codes.push("incomplete-options");
    }

    // 4) 公式不成对
    const dollarCount = (text.match(/\$/g) ?? []).length;
    if (dollarCount % 2 === 1) {
        codes.push("broken-math");
    }

    // 5) 无标准答案（只在明确传了该字段时判）
    if (input.answerText !== undefined && input.answerText !== null && input.answerText.trim().length === 0) {
        codes.push("no-answer");
    }

    return codes.map((code) => ({ code, message: MESSAGES[code] }));
}

export interface PrintAuditEntry {
    /** 在传入数组里的下标 */
    index: number;
    warnings: PrintWarning[];
}

/** 整批质检：只返回有问题的条目 */
export function auditPrintQuestions(list: PrintAuditInput[]): PrintAuditEntry[] {
    const result: PrintAuditEntry[] = [];
    list.forEach((item, index) => {
        const warnings = auditPrintQuestion(item);
        if (warnings.length > 0) result.push({ index, warnings });
    });
    return result;
}

/** 给 UI 用的一句话摘要 */
export function summarizeWarnings(entries: PrintAuditEntry[]): string {
    const count = entries.length;
    if (count === 0) return "";
    const codes = new Set(entries.flatMap((entry) => entry.warnings.map((warning) => warning.code)));
    const first = entries[0].warnings[0]?.message ?? "";
    return `有 ${count} 道题需要核对（${first}${codes.size > 1 ? "等" : ""}）`;
}