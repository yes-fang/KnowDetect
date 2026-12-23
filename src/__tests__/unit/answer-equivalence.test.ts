import { describe, expect, it } from "vitest";
import { answersEquivalent, normalizeAnswerValue, parseRemainder, remainderEquivalent } from "@/lib/answer/equivalence";
import { answersEquivalent as gradingEquivalent } from "@/lib/ai/homework-grading";
import { judgeAnswer } from "@/lib/review/judge";
import { compareAnswers } from "@/lib/answer-compare";

/**
 * 用户实测 bug（2026-11-16）：同一份作答「7…2」，批改判对、复习判错。
 * 根因是 6 套答案等价实现各写各的：批改那套认「…」，复习那套完全不认。
 * 收口到 lib/answer/equivalence.ts 后，两条链路必须给出一致结论。
 */
const FORMS = ["7余2", "7…2", "7...2", "7 R2", "7r2"];

describe("带余除法统一归一化", () => {
    it("5 种写法归一化后完全一致", () => {
        const all = new Set(FORMS.map((f) => normalizeAnswerValue(f)));
        expect(all.size).toBe(1);
        expect([...all][0]).toBe("7余2");
    });

    it("parseRemainder 正确解析商和余数", () => {
        for (const f of FORMS) expect(parseRemainder(f)).toEqual([7, 2]);
        expect(parseRemainder("32 张")).toBeNull();
    });

    it("remainderEquivalent / answersEquivalent", () => {
        expect(remainderEquivalent("7…2", "7余2")).toBe(true);
        expect(remainderEquivalent("7…3", "7余2")).toBe(false);
        expect(answersEquivalent("7 R2", "7余2")).toBe(true);
    });
});

describe("批改链路（作业批改）判对", () => {
    it("answersEquivalent：7…2 与 7余2 等价", () => {
        expect(gradingEquivalent("7…2", "7余2")).toBe(true);
        expect(gradingEquivalent("7 R2", "7余2")).toBe(true);
    });

    it("compareAnswers：带余写法 7…2 对 7余2 判 correct", () => {
        expect(compareAnswers("7余2", "7…2").verdict).toBe("correct");
        expect(compareAnswers("7余2", "7 R2").verdict).toBe("correct");
    });
});

describe("复习链路（复习单判分）判对", () => {
    it("judgeAnswer：7…2 对 7余2 判对", () => {
        const judged = judgeAnswer("7余2", "7…2");
        expect(judged.correct).toBe(true);
        expect(judged.uncertain).toBe(false);
    });

    it("judgeAnswer：余数不同仍判错", () => {
        const judged = judgeAnswer("7余2", "7…3");
        expect(judged.correct).toBe(false);
    });
});

describe("两条链路结论一致（对拍）", () => {
    it("批改判对 ⇔ 复习判对", () => {
        for (const right of FORMS) {
            const graded = gradingEquivalent(right, "7余2");
            const reviewed = judgeAnswer("7余2", right).correct;
            expect(graded).toBe(true);
            expect(reviewed).toBe(true);
        }
    });
});