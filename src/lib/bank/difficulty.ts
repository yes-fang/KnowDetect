/**
 * 组卷「按难度选题」的公共规则：难度档 ↔ 题库星级（BankQuestion.difficulty / ErrorItem.difficultyStars，1~5）。
 *
 * easy=2、medium=3、hard=4、harder=5，抽题容差 ±1。
 * 抽题永远不空手：目标档没有候选就按 同题型+难度档 → 难度档 → 同题型 → 任意 逐级降级。
 */
import type { DifficultyLevel } from "@/lib/ai/types";

export const DIFFICULTY_STARS: Record<string, number> = {
    easy: 2,
    medium: 3,
    hard: 4,
    harder: 5,
};

/** 原题难度为空时的缺省星级（medium） */
export const DEFAULT_DIFFICULTY_STARS = 3;
export const DIFFICULTY_TOLERANCE = 1;

export function difficultyToStars(difficulty: string | null | undefined): number | null {
    if (!difficulty) return null;
    return DIFFICULTY_STARS[difficulty] ?? null;
}

export function starsToDifficulty(stars: number | null | undefined): DifficultyLevel | null {
    if (typeof stars !== "number" || !Number.isFinite(stars)) return null;
    if (stars <= 2) return "easy";
    if (stars === 3) return "medium";
    if (stars === 4) return "hard";
    return "harder";
}

/** 难度档容差匹配：|difficulty − 目标星级| ≤ 1；星级为空不命中 */
export function isWithinDifficultyTolerance(
    stars: number | null | undefined,
    targetStars: number,
    tolerance: number = DIFFICULTY_TOLERANCE,
): boolean {
    if (typeof stars !== "number" || !Number.isFinite(stars)) return false;
    return Math.abs(stars - targetStars) <= tolerance;
}

/** 加练上限：星级不高于上限；星级为空不命中 */
export function isAtMostStars(stars: number | null | undefined, maxStars: number): boolean {
    if (typeof stars !== "number" || !Number.isFinite(stars)) return false;
    return stars <= maxStars;
}

export interface DifficultyCandidate {
    questionType: string | null;
    difficulty: number | null;
}

export interface DifficultyPreference {
    /** 目标星级（变式：±1 容差） */
    targetStars?: number | null;
    /** 上限星级（加练：不高于原题） */
    maxStars?: number | null;
    /** 优先同题型 */
    preferType?: string | null;
    tolerance?: number;
}

/**
 * 按难度偏好收窄候选集（输入非空时输出一定非空）：
 * 先套 maxStars 上限（有候选才保留），再按
 * 同题型+难度档 → 难度档 → 同题型 → 任意 取第一个非空档。
 */
export function applyDifficultyPreference<T extends DifficultyCandidate>(
    rows: T[],
    pref: DifficultyPreference = {},
): T[] {
    if (rows.length === 0) return [];
    const { targetStars = null, maxStars = null, preferType = null, tolerance = DIFFICULTY_TOLERANCE } = pref;
    let pool = rows;
    if (maxStars != null) {
        const capped = pool.filter((row) => isAtMostStars(row.difficulty, maxStars));
        if (capped.length > 0) pool = capped;
    }
    if (targetStars != null) {
        const inRange = (row: T) => isWithinDifficultyTolerance(row.difficulty, targetStars, tolerance);
        if (preferType) {
            const typedInRange = pool.filter((row) => row.questionType === preferType && inRange(row));
            if (typedInRange.length > 0) return typedInRange;
        }
        const inDifficultyRange = pool.filter(inRange);
        if (inDifficultyRange.length > 0) return inDifficultyRange;
    }
    if (preferType) {
        const typed = pool.filter((row) => row.questionType === preferType);
        if (typed.length > 0) return typed;
    }
    return pool;
}
