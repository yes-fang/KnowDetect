/**
 * 复习两轮闭环状态机 + 掌握度评分（2026-12-22）。
 *
 * 流程：原题 →（对）变式 1 题 →（对）延迟测 7 天后 1 题 → 掌握(90+)
 *                   →（错）同类型加练 2 题 → 对回原题 / 再错转前置知识(prereq)
 *
 * 评分：M = (0.5·A + 0.3·T + 0.2·P) × R
 *   A = 原题首答正确率（origCorrect / origAttempt）
 *   T = 变式题首答正确率（variantCorrect / variantAttempt）
 *   P = 独立度（当前没有“看提示”记录，固定 1.0）
 *   R = 0.9^(t/S)，t=距上次答对天数，S=稳定度 stabilityDays
 *   答对：S ← S·(1 + 0.3·(1−R))，答错：S ← 0.4·S（下限 1），S 上限 60 天
 * 等级：<60 红 / 60–79 黄（熟悉）/ ≥80 绿（熟练）/ ≥90 掌握
 */
export const MASTERY_THRESHOLDS = { familiar: 60, proficient: 80, mastered: 90 } as const;

export type RoundKind = "original" | "variant" | "delayed" | "drill" | "prereq";
export type ReviewStage = "variant" | "delayed" | "drill" | "original" | "prereq" | "mastered";

export interface MasteryTrack {
    origAttempt: number;
    origCorrect: number;
    variantAttempt: number;
    variantCorrect: number;
    stabilityDays: number;
    lastCorrectAt: Date | null;
    score: number | null;
    stage: string | null;
    stageDueAt: Date | null;
    level: string | null;
    mastered: boolean;
    lastReviewedAt: Date | null;
    consecutiveCorrect: number;
    attemptCount: number;
    correctCount: number;
    lastResult: string | null;
    nextDue: Date | null;
}

export interface MasteryPatch {
    origAttempt: number;
    origCorrect: number;
    variantAttempt: number;
    variantCorrect: number;
    stabilityDays: number;
    lastCorrectAt: Date | null;
    score: number;
    stage: ReviewStage;
    stageDueAt: Date;
    level: string;
    mastered: boolean;
    lastReviewedAt: Date;
    consecutiveCorrect: number;
    attemptCount: number;
    correctCount: number;
    lastResult: "correct" | "wrong";
    nextDue: Date;
}

const DAY = 86400000;

export function retention(track: Pick<MasteryTrack, "lastCorrectAt" | "stabilityDays">, now: Date): number {
    if (!track.lastCorrectAt) return 0.9;
    const days = Math.max(0, (now.getTime() - track.lastCorrectAt.getTime()) / DAY);
    return Math.pow(0.9, days / Math.max(1, track.stabilityDays));
}

export function computeMasteryScore(
    track: Pick<MasteryTrack, "origAttempt" | "origCorrect" | "variantAttempt" | "variantCorrect" | "lastCorrectAt" | "stabilityDays">,
    now: Date = new Date(),
): number {
    const a = track.origAttempt > 0 ? track.origCorrect / track.origAttempt : 0;
    const t = track.variantAttempt > 0 ? track.variantCorrect / track.variantAttempt : 0;
    const p = 1; // 独立度：当前无提示记录
    const r = retention(track, now);
    return Math.round((0.5 * a + 0.3 * t + 0.2 * p) * r * 100);
}

export function levelFromScore(score: number): "red" | "yellow" | "green" {
    if (score >= MASTERY_THRESHOLDS.proficient) return "green";
    if (score >= MASTERY_THRESHOLDS.familiar) return "yellow";
    return "red";
}

/** 根据当前记录与本轮结果算出下一个状态（纯函数，便于测试） */
export function nextMasteryState(track: MasteryTrack, kind: RoundKind, correct: boolean, now: Date = new Date()): MasteryPatch {
    const prev = { ...track };
    const rBefore = retention(prev, now);
    const origAttempt = prev.origAttempt + (kind === "original" ? 1 : 0);
    const origCorrect = prev.origCorrect + (kind === "original" && correct ? 1 : 0);
    const variantAttempt = prev.variantAttempt + (kind === "variant" || kind === "delayed" ? 1 : 0);
    const variantCorrect = prev.variantCorrect + ((kind === "variant" || kind === "delayed") && correct ? 1 : 0);

    let stabilityDays = Math.max(1, prev.stabilityDays);
    let lastCorrectAt = prev.lastCorrectAt;
    if (correct) {
        stabilityDays = Math.min(60, stabilityDays * (1 + 0.3 * (1 - rBefore)));
        lastCorrectAt = now;
    } else {
        stabilityDays = Math.max(1, stabilityDays * 0.4);
    }

    let stage: ReviewStage;
    let days = 1;
    if (kind === "original") {
        stage = correct ? "variant" : "drill";
        days = correct ? 1 : 0;
    } else if (kind === "variant") {
        if (correct) {
            stage = "delayed";
            days = 7;
        } else {
            stage = "drill";
            days = 0;
        }
    } else if (kind === "delayed") {
        stage = correct ? "mastered" : "drill";
        days = correct ? 30 : 0;
    } else if (kind === "drill") {
        // 加练对 → 回原题；加练仍错 → 转前置知识（prereq）
        stage = correct ? "original" : "prereq";
        days = 1;
    } else {
        // prereq：补前置知识，对 → 回原题
        stage = correct ? "original" : "prereq";
        days = 1;
    }
    const stageDueAt = new Date(now.getTime() + days * DAY);
    const score = computeMasteryScore(
        { origAttempt, origCorrect, variantAttempt, variantCorrect, lastCorrectAt, stabilityDays },
        now,
    );
    return {
        origAttempt,
        origCorrect,
        variantAttempt,
        variantCorrect,
        stabilityDays,
        lastCorrectAt,
        score,
        stage,
        stageDueAt,
        level: levelFromScore(score),
        mastered: score >= MASTERY_THRESHOLDS.mastered,
        lastReviewedAt: now,
        consecutiveCorrect: correct ? prev.consecutiveCorrect + 1 : 0,
        attemptCount: prev.attemptCount + 1,
        correctCount: prev.correctCount + (correct ? 1 : 0),
        lastResult: correct ? "correct" : "wrong",
        nextDue: stageDueAt,
    };
}

/** 空记录默认值 */
export function emptyTrack(): MasteryTrack {
    return {
        origAttempt: 0, origCorrect: 0, variantAttempt: 0, variantCorrect: 0,
        stabilityDays: 7, lastCorrectAt: null, score: null, stage: null, stageDueAt: null,
        level: null, mastered: false, lastReviewedAt: null, consecutiveCorrect: 0,
        attemptCount: 0, correctCount: 0, lastResult: null, nextDue: null,
    };
}
