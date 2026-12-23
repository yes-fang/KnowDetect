import { describe, expect, it } from "vitest";
import { decideRenderPlan } from "@/lib/question/render-plan";

/**
 * 规则表回归：顺序即优先级。
 * 背景：英语「（　）1. A. friend」曾被"内联选项"分支抢走，导致三个小题挤成一行。
 */
describe("decideRenderPlan", () => {
    it("英语「选出不同类的一项」→ english-category（选项同排一行）", () => {
        const text = "一 选出不同类的一项。\n（____）1.\nA. friend\nB. teacher\nC. farmer";
        expect(decideRenderPlan(text, "英语").kind).toBe("english-category");
    });

    it("题号在前、选项同行（5n4KQi 形态）也走 english-category", () => {
        const text = "一 选出不同类的一项。\n1. ( ) A. teacher B. doctor C. sweep\n2. ( ) A. clean B. worker C. make";
        expect(decideRenderPlan(text, "英语").kind).toBe("english-category");
    });

    it("英语「题号在前 + 同行多选项」但题干没写不同类 → 仍单行", () => {
        const text = "1. ( ) A. teacher B. doctor C. sweep\n2. ( ) A. clean B. worker C. make";
        expect(decideRenderPlan(text, "英语").kind).toBe("english-category");
    });

    it("同一文本但不是「不同类」题型 → 仍走 english-paren", () => {
        const text = "一 选出正确的答案。\n（____）1.\nA. friend\nB. teacher\nC. farmer";
        expect(decideRenderPlan(text, "英语").kind).toBe("english-paren");
    });

    it("英语括号题（非不同类）→ english-paren（每小问一行）", () => {
        const text = "一 选出正确的答案。\n\n（____）1.\nA. friend\nB. teacher\nC. farmer\n\n（____）2.\nA. kind\nB. funny\nC. hair";
        expect(decideRenderPlan(text, "英语").kind).toBe("english-paren");
    });

    it("同样文本、非英语学科 → 不走 english-paren", () => {
        const text = "（____）1.\nA. friend\nB. teacher\nC. farmer";
        expect(decideRenderPlan(text, "语文").kind).not.toBe("english-paren");
    });

    it("笔算题 → calc-sheet", () => {
        const text = "笔算下面各题(第4题要验算)\n(1)407 × 25 = ____\n(2)530 × 32 = ____\n(3)540 × 680 = ____";
        expect(decideRenderPlan(text, "数学").kind).toBe("calc-sheet");
    });

    it("连续词义行 → word-block", () => {
        const text = "远眺——（____）\n葱郁——（____）\n隐隐约约——（____）";
        expect(decideRenderPlan(text, "语文").kind).toBe("word-block");
    });

    it("非英语的同一行多个选项 → inline-options", () => {
        const text = "1. ( ) A. teacher B. doctor C. sweep";
        expect(decideRenderPlan(text, "语文").kind).toBe("inline-options");
    });

    it("普通题目 → markdown", () => {
        expect(decideRenderPlan("小明开始写作业时，时针指在5和6之间。", "数学").kind).toBe("markdown");
    });

    it("直接写出得数（8 个算式挤两行，全角空格分隔）→ mental-calc（QozxGe）", () => {
        const text = "1. 直接写出得数。（8分）\n\n$72\\times40=$ ____　$400\\times20=$ ____　$330\\times60=$ ____　$700\\times50=$ ____\n\n$203\\times62\\approx$ ____　$59\\times296\\approx$ ____　$902\\times28\\approx$ ____　$499\\times31\\approx$ ____";
        expect(decideRenderPlan(text, "数学").kind).toBe("mental-calc");
    });

    it("竖式计算 3 小题 → 仍是 calc-sheet（不是 mental-calc，要留书写区，gCdby8）", () => {
        const text = "竖式计算\n(1)49 × 37 = ________(2)205 × 58 = ________(3)930 × 20 = ________";
        expect(decideRenderPlan(text, "数学").kind).toBe("calc-sheet");
    });
});
