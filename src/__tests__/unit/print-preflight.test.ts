import { describe, expect, it } from "vitest";
import { auditPrintQuestion, auditPrintQuestions, summarizeWarnings } from "@/lib/print/preflight";

/** 每个用例都来自真实打印事故：纸出来后才发现题做不了 */
describe("auditPrintQuestion", () => {
    it("正常题：有题干、无图、有答案 → 零告警", () => {
        expect(auditPrintQuestion({
            questionText: "小明有 3 个苹果，又买了 5 个，一共有多少个苹果？",
            figureCount: 0,
            questionType: "short_answer",
            answerText: "8 个",
        })).toEqual([]);
    });

    it("没题干也没图 → empty-stem（纸上只剩题号）", () => {
        const warnings = auditPrintQuestion({ questionText: "第 6 题", figureCount: 0, originalImageUrl: "" });
        expect(warnings.map((w) => w.code)).toContain("empty-stem");
    });

    it("有原图就不算空白题", () => {
        const warnings = auditPrintQuestion({ questionText: "", figureCount: 0, originalImageUrl: "data:image/jpeg;base64,x" });
        expect(warnings.map((w) => w.code)).not.toContain("empty-stem");
    });

    it("题干说「如图」但没有配图 → missing-figure", () => {
        const warnings = auditPrintQuestion({ questionText: "如图，求阴影部分的面积。已知正方形的边长是 6 厘米。", figureCount: 0 });
        expect(warnings.map((w) => w.code)).toContain("missing-figure");
    });

    it("题干说「如图」且有配图 → 不告警", () => {
        const warnings = auditPrintQuestion({ questionText: "如图，求阴影部分的面积。", figureCount: 1 });
        expect(warnings.map((w) => w.code)).not.toContain("missing-figure");
    });

    it("选择题选项只有 2 个 → incomplete-options", () => {
        const warnings = auditPrintQuestion({
            questionText: "下列各数中，只读一个零的是（ ）\nA. 30030303\nB. 30030330",
            questionType: "single_choice",
            optionCount: 2,
        });
        expect(warnings.map((w) => w.code)).toContain("incomplete-options");
    });

    it("选择题 4 个选项 → 不告警", () => {
        const warnings = auditPrintQuestion({ questionText: "选一个\nA. 1\nB. 2\nC. 3\nD. 4", questionType: "single_choice", optionCount: 4 });
        expect(warnings.map((w) => w.code)).not.toContain("incomplete-options");
    });

    it("公式 $ 不成对 → broken-math", () => {
        const warnings = auditPrintQuestion({ questionText: "计算 $298\\times32$ 与 $105 \\times 12 的结果相差多少" });
        expect(warnings.map((w) => w.code)).toContain("broken-math");
    });

    it("明确传了空答案 → no-answer", () => {
        const warnings = auditPrintQuestion({ questionText: "计算 12×3 等于多少，请写出过程。", answerText: "" });
        expect(warnings.map((w) => w.code)).toContain("no-answer");
    });

    it("不传答案字段就不判 no-answer", () => {
        const warnings = auditPrintQuestion({ questionText: "计算 12×3 等于多少，请写出过程。" });
        expect(warnings.map((w) => w.code)).not.toContain("no-answer");
    });
});

describe("auditPrintQuestions", () => {
    it("只返回有问题的条目，并保留原下标", () => {
        const entries = auditPrintQuestions([
            { questionText: "正常题目内容，长度足够十个字以上。", figureCount: 0, answerText: "1" },
            { questionText: "第 3 题", figureCount: 0, originalImageUrl: "" },
            { questionText: "如图，求面积。", figureCount: 0 },
        ]);
        expect(entries.map((e) => e.index)).toEqual([1, 2]);
    });

    it("摘要文案带条数", () => {
        const entries = auditPrintQuestions([{ questionText: "第 1 题", figureCount: 0 }]);
        expect(summarizeWarnings(entries)).toContain("1 道题");
    });

    it("没问题时摘要为空串", () => {
        expect(summarizeWarnings(auditPrintQuestions([{ questionText: "正常的题目内容足够长。", figureCount: 0 }]))).toBe("");
    });
});