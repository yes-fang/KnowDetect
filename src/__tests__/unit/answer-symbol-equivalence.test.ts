import { describe, expect, it } from "vitest";
import {
    normalizeSymbolValue,
    compareSymbolAnswers,
    symbolAnswersEquivalent,
} from "@/lib/answer/equivalence";
import { parseHomeworkGrading } from "@/lib/ai/homework-grading";
import { judgeAnswer } from "@/lib/review/judge";

/**
 * 符号题答案等价（2026-11-17）。
 * 实测样例：学生 OCR 连写 `</=/>`，标准答案带序号 `(1)< (2)= (3)>`，内容一致却判错。
 */
describe("normalizeSymbolValue", () => {
    it("保留比较符号，去掉序号与空白", () => {
        expect(normalizeSymbolValue("(1) <")).toBe("<");
        expect(normalizeSymbolValue("（2）＝")).toBe("=");
        expect(normalizeSymbolValue("> ")).toBe(">");
    });

    it("比较符变体统一", () => {
        expect(normalizeSymbolValue("≤")).toBe("<=");
        expect(normalizeSymbolValue("≥")).toBe(">=");
        expect(normalizeSymbolValue("≠")).toBe("!=");
    });
});

describe("compareSymbolAnswers（空位对齐 + 自动补序号）", () => {
    it("截图实测：</=/> vs (1)< (2)= (3)> 判对", () => {
        const result = compareSymbolAnswers("</=/>", "(1)< (2)= (3)>");
        expect(result.ok).toBe(true);
        expect(result.reason).toContain("3 空");
    });

    it("全角标准答案 + 带空格学生答案也判对", () => {
        expect(symbolAnswersEquivalent("< / = / >", "(1)＜ (2)＝ (3)＞")).toBe(true);
    });

    it("标准答案换行分行也判对", () => {
        expect(symbolAnswersEquivalent("</=/>", "(1) <\n(2) =\n(3) >")).toBe(true);
    });

    it("第 3 空填错 → 判错并指出第几空", () => {
        const result = compareSymbolAnswers("</=/<", "(1)< (2)= (3)>");
        expect(result.ok).toBe(false);
        expect(result.pure).toBe(true);
        expect(result.reason).toContain("第3空");
    });

    it("少填一空 → 判错并说明空数", () => {
        const result = compareSymbolAnswers("</=", "(1)< (2)= (3)>");
        expect(result.ok).toBe(false);
        expect(result.reason).toContain("少填");
    });

    it("完全连写、无分隔符时按符号个数对齐", () => {
        expect(symbolAnswersEquivalent("<>=", "(1)< (2)= (3)>")).toBe(false);
        expect(compareSymbolAnswers("<>=", "(1)< (2)= (3)>").reason).toContain("第2空");
    });

    it("≤ ≥ 写法判对", () => {
        expect(symbolAnswersEquivalent("≤ / ≥", "(1)≤ (2)≥")).toBe(true);
    });

    it("非符号答案不接管（避免误伤带余/选择题/纯数字）", () => {
        expect(compareSymbolAnswers("7余2", "7…2").ok).toBeNull();
        expect(compareSymbolAnswers("B", "(B)").ok).toBeNull();
        expect(compareSymbolAnswers("156", "156").ok).toBeNull();
    });

    it("含数字的完整比较式不标 pure，避免 3<4 与 4>3 被直接判错", () => {
        const result = compareSymbolAnswers("3<4", "4>3");
        expect(result.ok).toBe(false);
        expect(result.pure).toBe(false);
    });
});

describe("批改链路（parseHomeworkGrading）确定性兜底", () => {
    const build = (student: string, correct: string, verdict: string) =>
        JSON.stringify({ items: [{ no: "5(1)", q: "填 > < =", student, correct, verdict }] });

    it("AI 判错但符号逐空一致 → 纠正为 correct", () => {
        const parsed = parseHomeworkGrading(build("</=/>", "(1)< (2)= (3)>", "wrong"));
        expect(parsed.items[0].verdict).toBe("correct");
        expect(parsed.items[0].confidence).toBeGreaterThanOrEqual(0.95);
    });

    it("空位确实填错 → 保留 wrong", () => {
        const parsed = parseHomeworkGrading(build("</=/<", "(1)< (2)= (3)>", "wrong"));
        expect(parsed.items[0].verdict).toBe("wrong");
    });
});

describe("复习链路（judgeAnswer）", () => {
    it("标准答案带 $…$ 与序号，学生连写 → 判对", () => {
        const result = judgeAnswer("(1) $<$\n(2) $=$\n(3) $>$", "</=/>");
        expect(result.correct).toBe(true);
        expect(result.uncertain).toBe(false);
    });

    it("空位填错 → 判错且不存疑", () => {
        const result = judgeAnswer("(1) $<$\n(2) $=$\n(3) $>$", "</=/<");
        expect(result.correct).toBe(false);
        expect(result.uncertain).toBe(false);
    });

    it("数学等价但写法相反的完整比较式不被符号规则直接判死", () => {
        const result = judgeAnswer("3<4", "4>3");
        expect(result.correct === false && result.uncertain === false).toBe(false);
    });
});