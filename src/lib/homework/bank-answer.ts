/**
 * 题库撞库（2026-12-19）：批改时先拿题干去 `BankQuestion` 里找原题，命中就用题库的标准答案。
 *
 * 动机：模型现算小学题会不稳，而题库里的题自带答案（answerText）。商业批改 App 的准确率
 * 主要来自「查得到」而不是「算得准」；我们先把这条链路做出来（窄领域、数据自有）。
 *
 * 纯匹配逻辑在 bank-answer-match.ts；这里只负责取候选（带 10 分钟内存缓存）。
 */

import { prisma } from "@/lib/prisma";
import { isCleanBankAnswer, pickBankAnswer } from "@/lib/homework/bank-answer-match";
import type { BankAnswerHit, BankCandidate } from "@/lib/homework/bank-answer-match";

export type { BankAnswerHit, BankCandidate } from "@/lib/homework/bank-answer-match";

interface CandidateCache {
    key: string;
    at: number;
    rows: BankCandidate[];
}

let cache: CandidateCache | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000;

export async function loadBankCandidates(subjectKey: string | null): Promise<BankCandidate[]> {
    const key = subjectKey ?? "*";
    if (cache && cache.key === key && Date.now() - cache.at < CACHE_TTL_MS) return cache.rows;
    const rows = await prisma.bankQuestion.findMany({
        where: {
            qualityStatus: "PUBLISHED",
            answerText: { not: null },
            ...(subjectKey ? { subjectKey } : {}),
        },
        select: { id: true, questionText: true, groupStem: true, answerText: true },
        take: 8000,
    });
    const candidates = rows
        .map((row) => ({
            id: row.id,
            questionText: row.questionText,
            groupStem: row.groupStem,
            answerText: row.answerText ?? "",
        }))
        .filter((row) => isCleanBankAnswer(row.answerText));
    cache = { key, at: Date.now(), rows: candidates };
    return candidates;
}

/** 批量撞库：返回与 questions 等长的命中数组（未命中为 null） */
export async function findBankAnswers(
    questions: string[],
    subjectKey: string | null,
    minScore = 90,
): Promise<(BankAnswerHit | null)[]> {
    if (questions.length === 0) return [];
    const candidates = await loadBankCandidates(subjectKey);
    return questions.map((question) => pickBankAnswer(question, candidates, minScore));
}
