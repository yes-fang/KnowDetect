/** 试卷题目分值的校验与计算 */

export const MIN_EXAM_SCORE = 0.001;
export const MAX_EXAM_SCORE = 1000;
/** 分值最多保留一位小数 */
export const EXAM_SCORE_DECIMALS = 1;

/**
 * 校验并规范化分值：必须是 0 < score ≤ 1000 的有限数值且最多一位小数
 * （如 2.5 合法，2.55 非法）；非法时返回 null。传入 null 表示清空分值。
 */
export function normalizeExamScore(score: unknown): number | null {
    if (score === null) return null;
    if (typeof score !== 'number' || !Number.isFinite(score)) return null;
    if (score < MIN_EXAM_SCORE || score > MAX_EXAM_SCORE) return null;
    // 最多一位小数；用微小容差规避 0.1*10 之类的浮点误差
    if (Math.abs(score * 10 - Math.round(score * 10)) > 1e-6) return null;
    return Math.round(score * 10) / 10;
}

export interface ExamScoreSummary {
    /** 已设分值的题目数量 */
    scored: number;
    /** 未设分值的题目数量 */
    unscored: number;
    /** 已设分值之和，无分值时返回 null */
    total: number | null;
}

/** 计算试卷总分：只累加已设分值的题目 */
export function summarizeExamScores(scores: (number | null | undefined)[]): ExamScoreSummary {
    let scored = 0;
    let total = 0;
    for (const score of scores) {
        if (typeof score === 'number' && Number.isFinite(score)) {
            scored += 1;
            total += score;
        }
    }
    return { scored, unscored: scores.length - scored, total: scored > 0 ? Math.round(total * 10) / 10 : null };
}

/** 打印用的分值文本：整数不带小数点，一位小数保留（如 2.5） */
export function formatExamScore(score: number): string {
    return Number.isInteger(score) ? String(score) : score.toFixed(EXAM_SCORE_DECIMALS);
}

/**
 * 题库出卷时的默认分值（按题型）。
 *
 * 题库题本身没有分值，建卷时若留空，页面会显示「未设」并让家长逐题填；
 * 小学卷的常见口径是：客观题 2 分、填空 3 分、解答 5 分。
 * 这里只给初值，家长仍可在卷内逐题改。
 */
export const DEFAULT_SCORE_BY_TYPE: Record<string, number> = {
    single_choice: 2,
    multiple_choice: 2,
    true_false: 2,
    fill_blank: 3,
    calculation: 5,
    solution: 5,
    reading: 5,
    cloze: 3,
    writing: 10,
    other: 3,
};

/** 未设题型时的兜底分值 */
export const DEFAULT_SCORE_FALLBACK = 3;

/** 按题型取默认分值；未知/空题型走兜底 */
export function defaultScoreForType(type: string | null | undefined): number {
    if (!type) return DEFAULT_SCORE_FALLBACK;
    return DEFAULT_SCORE_BY_TYPE[type] ?? DEFAULT_SCORE_FALLBACK;
}
