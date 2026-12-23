import { describe, expect, it } from "vitest";
import { compareAnswers, sameAnswerStrict } from "@/lib/answer-compare";

/**
 * 真实回归样本（2026-11-15 用户截图）：
 * 阅读题里学生答案「(B)」、标准答案「B」，明明一样却显示存疑。
 * 根因：compareAnswers 里「阅读类一律交人工」排在「完全相同」之前。
 */

describe("sameAnswerStrict", () => {
    it("括号/标点/大小写/空白", () => {
        expect(sameAnswerStrict("B", "(B)")).toBe(true);
        expect(sameAnswerStrict("B.", "b")).toBe(true);
        expect(sameAnswerStrict("（Ｂ）", "B")).toBe(true);
        expect(sameAnswerStrict("指心里害怕、发抖。", "指心里害怕发抖")).toBe(true);
    });

    it("判断题：√ 与 对、× 与 F", () => {
        expect(sameAnswerStrict("对", "√")).toBe(true);
        expect(sameAnswerStrict("F", "×")).toBe(true);
    });

    it("内容不同就是不同", () => {
        expect(sameAnswerStrict("B", "C")).toBe(false);
        expect(sameAnswerStrict("32 张", "33 张")).toBe(false);
        expect(sameAnswerStrict("心理", "语言")).toBe(false);
    });
});

describe("compareAnswers — 阅读类题也要先看答案是否相同", () => {
    const reading = "联系上下文，说说“发颤”在文中的意思。“我爬得上去吗？”这一处是对“我”的____描写，写出了“我”____的心情。";

    it("学生 (B) / 答案 B，题干含阅读 → 判对（原来是存疑）", () => {
        expect(compareAnswers("B", "(B)", reading).verdict).toBe("correct");
    });

    it("学生 C / 答案 B：选择题客观不同 → 判错（这是对的，别放宽）", () => {
        expect(compareAnswers("B", "C", reading).verdict).toBe("wrong");
    });

    it("题干明确带「阅读」且答案不同 → 交人工，不判错", () => {
        const readingText = "阅读短文，回答问题。说说你对文中人物的理解。";
        expect(compareAnswers("他勇敢坚强。", "他很勇敢。", readingText).verdict).toBe("unknown");
    });

    it("非阅读题：答案不同照常判错", () => {
        expect(compareAnswers("B", "C", "选出不同类的一项").verdict).toBe("wrong");
    });

    it("长度较长的简答题，答案一致也判对（不因题型放宽）", () => {
        const answer = "指心里害怕、发抖。";
        expect(compareAnswers(answer, "指心里害怕发抖", reading).verdict).toBe("correct");
    });
});