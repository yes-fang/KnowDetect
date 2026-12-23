/**
 * 题库撞库的纯匹配部分（无数据库依赖，便于单测）。
 * 批改时用 `duplicateMatchScore` 把题干与题库原题对齐；对齐就看题库标准答案。
 */

import { duplicateMatchScore } from "@/lib/question/question-identity";

export interface BankCandidate {
    id: string;
    questionText: string;
    groupStem?: string | null;
    answerText: string;
}

export interface BankAnswerHit {
    id: string;
    answer: string;
    score: number;
}


export function bigNumbers(text: string): string[] {
    return Array.from(new Set((text ?? "").match(/\d{2,}/g) ?? []));
}

/** 答案是否「干净可用」：单值 / 选项字母 / 多空分隔，且不太长（避免整段解析当答案） */
export function isCleanBankAnswer(answer: string | null | undefined): boolean {
    const text = (answer ?? "").trim();
    if (!text) return false;
    if (text.length > 80) return false;
    if (/[。！？!?]/.test(text) && text.length > 30) return false;
    return true;
}

/** 纯函数：在一批候选里找最像的一道题 */
export function pickBankAnswer(
    question: string,
    candidates: BankCandidate[],
    minScore = 90,
): BankAnswerHit | null {
    const target = (question ?? "").trim();
    if (!target) return null;
    const targetNums = bigNumbers(target);
    let best: { hit: BankAnswerHit } | null = null;

    for (const candidate of candidates) {
        if (!isCleanBankAnswer(candidate.answerText)) continue;
        const candidateText = `${candidate.groupStem ?? ""}\n${candidate.questionText}`;
        if (targetNums.length > 0) {
            const nums = bigNumbers(candidateText);
            if (nums.length > 0 && !targetNums.some((n) => nums.includes(n))) continue;
        }
        const score = duplicateMatchScore(target, candidateText, minScore);
        if (score === null) continue;
        if (!best || score > best.hit.score) {
            best = { hit: { id: candidate.id, answer: candidate.answerText.trim(), score } };
        }
    }
    return best ? best.hit : null;
}
