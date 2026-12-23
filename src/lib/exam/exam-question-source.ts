/**
 * 试卷题目的「来源」判定。
 *
 * 背景：题库出卷是直接把 BankQuestion 快照进 ExamQuestion，
 * 按设计不写 errorItemId（见 lib/exam/exam-bank.ts）。
 * 早期卡片只看 errorItemId，导致题库题全被标成「原题已删除」（2026-11-17 用户报障）。
 *
 * 判定顺序：
 * 1. errorItemId 存在 → 错题来源，可跳错题详情
 * 2. bankQuestionId 存在 → 题库来源，可跳题库详情
 * 3. 两者都不存在 → 才真的是原题已删除
 */
export type ExamQuestionSourceKind = "error" | "bank" | "deleted";

export interface ExamQuestionSourceInput {
    errorItemId?: string | null;
    bankQuestionId?: string | null;
}

export function resolveExamQuestionSource(input: ExamQuestionSourceInput): ExamQuestionSourceKind {
    if (input.errorItemId) return "error";
    if (input.bankQuestionId) return "bank";
    return "deleted";
}

/**
 * 题库题在试卷里只存 id 尾号（8 位，见 exam-bank.ts），
 * 用尾号反查题库 id 时统一走这里，避免各处 slice 口径不一致。
 */
export const BANK_SHORT_ID_LENGTH = 8;

export function bankShortId(id: string): string {
    return id.slice(-BANK_SHORT_ID_LENGTH);
}

/**
 * 用尾号建「尾号 → 题库 id」索引。
 * 同一尾号理论上有极小概率碰撞，先到先得，且只在试卷展示/回溯时使用。
 */
export function buildBankTailIndex(ids: string[]): Map<string, string> {
    const index = new Map<string, string>();
    for (const id of ids) {
        const tail = bankShortId(id);
        if (!index.has(tail)) index.set(tail, id);
    }
    return index;
}