/**
 * 题库出卷默认分值（用户报障 2026-11-17：整卷显示「分值 未设」）
 */
import { describe, expect, it } from "vitest";
import {
    DEFAULT_SCORE_BY_TYPE,
    DEFAULT_SCORE_FALLBACK,
    defaultScoreForType,
    normalizeExamScore,
} from "@/lib/exam/exam-score";

describe("defaultScoreForType", () => {
    it("客观题 2 分、填空 3 分、解答 5 分、作文 10 分", () => {
        expect(defaultScoreForType("single_choice")).toBe(2);
        expect(defaultScoreForType("multiple_choice")).toBe(2);
        expect(defaultScoreForType("true_false")).toBe(2);
        expect(defaultScoreForType("fill_blank")).toBe(3);
        expect(defaultScoreForType("calculation")).toBe(5);
        expect(defaultScoreForType("solution")).toBe(5);
        expect(defaultScoreForType("writing")).toBe(10);
    });

    it("空题型/未知题型走兜底", () => {
        expect(defaultScoreForType(null)).toBe(DEFAULT_SCORE_FALLBACK);
        expect(defaultScoreForType(undefined)).toBe(DEFAULT_SCORE_FALLBACK);
        expect(defaultScoreForType("")).toBe(DEFAULT_SCORE_FALLBACK);
        expect(defaultScoreForType("no_such_type")).toBe(DEFAULT_SCORE_FALLBACK);
    });

    it("默认分值本身必须是合法分值（能被 normalizeExamScore 接受）", () => {
        for (const score of [...Object.values(DEFAULT_SCORE_BY_TYPE), DEFAULT_SCORE_FALLBACK]) {
            expect(normalizeExamScore(score)).toBe(score);
        }
    });
});