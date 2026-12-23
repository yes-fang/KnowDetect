/**
 * 已核对复习单的「规则层回放」金样本：54 道规则可判的题（来自 2026-12-22 家长逐题核对过的 10 页单）。
 * 目的：任何判分规则改动后，用本地 judgeAnswer 回放这 54 题，必须与当时结论一致——
 * 防止“修一个错、悄悄弄坏一片”（用户为每次回归都要重审一遍，不能再来）。
 */
import { describe, it, expect } from "vitest";
import golden from "../fixtures/review-sheet-golden.json";
import { judgeAnswer } from "@/lib/review/judge";
import { compareAnswerParts } from "@/lib/answer-parts";

describe("已核对复习单回放（54 题）", () => {
    it("每题规则层判定与核对结论一致", () => {
        const mismatched = golden.filter((item) => {
            const judged = judgeAnswer(item.answer, item.student, compareAnswerParts(item.answer, item.student));
            return judged.correct !== item.correct;
        });
        expect(mismatched.map((item) => `${(item.q || "").slice(0, 20)} | 学生:${item.student.slice(0, 12)} | 期望:${item.correct}`)).toEqual([]);
    });
});
