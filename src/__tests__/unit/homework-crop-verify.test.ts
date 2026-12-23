import { describe, expect, it, vi } from "vitest";
import {
    needsCropVerify,
    cropQuestionMatches,
    verifyItemsByCrop,
    type CropVerifyCandidate,
} from "@/lib/homework/crop-verify";

const item = (over: Partial<CropVerifyCandidate> = {}): CropVerifyCandidate => ({
    question: "右图中和∠1相等的角有（____）个。 A.1 B.2 C.3 D.4",
    groupStem: "二、选择题。",
    verdict: "wrong",
    correctAnswer: "B",
    studentAnswer: "C",
    answerMode: "ordered",
    top: 600,
    bottom: 700,
    ...over,
});

const sameAnswer = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

describe("needsCropVerify 触发条件", () => {
    it("判错 / 存疑 都要复核；判对且无图无应用题 不复核", () => {
        expect(needsCropVerify(item({ verdict: "wrong" }))).toBe(true);
        expect(needsCropVerify(item({ verdict: "unknown" }))).toBe(true);
        expect(needsCropVerify(item({ verdict: "correct", question: "72+49=____", groupStem: "" }))).toBe(false);
    });

    it("判对的带图题、应用题也要复核（不给「错判成对」留盲区）", () => {
        expect(needsCropVerify(item({ verdict: "correct" }))).toBe(true); // 题干含「右图」
        expect(
            needsCropVerify(item({ verdict: "correct", question: "花圃篱笆一共长多少米？", groupStem: "五、解决问题" })),
        ).toBe(true);
    });
});

describe("cropQuestionMatches 裁图题干一致性", () => {
    it("标点/空格差异仍算同一题", () => {
        expect(
            cropQuestionMatches("右图中和∠1相等的角有（____）个。A.1 B.2 C.3 D.4", "右图中和∠1相等的角有（ )个。 A.1 B.2 C.3 D.4"),
        ).toBe(true);
    });
    it("完全不同的题 → false（裁歪了不采信）", () => {
        expect(cropQuestionMatches("右图中和∠1相等的角有（____）个", "妈妈用100元买了3份套餐，共有几种买法")).toBe(false);
    });
    it("空题干 → false", () => {
        expect(cropQuestionMatches("", "abc")).toBe(false);
    });
});

describe("verifyItemsByCrop 裁图重解复核", () => {
    it("重解与首轮不一致且题干对得上 → 采信重解并重判", async () => {
        const items = [item({ verdict: "wrong", correctAnswer: "B", studentAnswer: "C" })];
        const events: string[] = [];
        const summary = await verifyItemsByCrop(items, {
            sameAnswer,
            resolve: async () => ({
                reSolved: { question: items[0].question, answer: "C", explanation: "因为对顶角/同位角/内错角" },
                verdict: "correct",
                confidence: 0.85,
            }),
            onEvent: (e) => events.push(e.action),
        });
        expect(summary.adopted).toBe(1);
        expect(items[0].correctAnswer).toBe("C");
        expect(items[0].verdict).toBe("correct");
        expect(items[0].analysis).toContain("【裁图复核】");
        expect(events).toEqual(["adopted"]);
    });

    it("两次答案一致 → 不动原结果", async () => {
        const items = [item({ verdict: "wrong", correctAnswer: "B" })];
        const summary = await verifyItemsByCrop(items, {
            sameAnswer,
            resolve: async () => ({ reSolved: { question: items[0].question, answer: "B" }, verdict: "wrong", confidence: 0.85 }),
        });
        expect(summary.agreed).toBe(1);
        expect(items[0].verdict).toBe("wrong");
        expect(items[0].analysis).toBeUndefined();
    });

    it("重解抄出来的题干对不上（裁歪）→ 不采信，原结果不动", async () => {
        const items = [item()];
        const summary = await verifyItemsByCrop(items, {
            sameAnswer,
            resolve: async () => ({ reSolved: { question: "另一道完全无关的题", answer: "A" }, verdict: "wrong", confidence: 0.85 }),
        });
        expect(summary.rejected).toBe(1);
        expect(items[0].correctAnswer).toBe("B");
        expect(items[0].verdict).toBe("wrong");
    });

    it("重解失败 → 保持原样、不判存疑", async () => {
        const items = [item()];
        const summary = await verifyItemsByCrop(items, { sameAnswer, resolve: async () => null });
        expect(summary.failed).toBe(1);
        expect(items[0].verdict).toBe("wrong");
    });

    it("没坐标的题不选；maxItems 限流", async () => {
        const items = [
            item({ top: null, bottom: null }),
            item({ question: "右图甲", verdict: "wrong" }),
            item({ question: "右图乙", verdict: "wrong" }),
        ];
        const resolve = vi.fn(async () => null);
        const summary = await verifyItemsByCrop(items, { sameAnswer, resolve, maxItems: 1 });
        expect(summary.selected).toBe(1);
        expect(resolve).toHaveBeenCalledTimes(1);
    });

    it("区间没锚定（bandAnchored=false）的题直接跳过，不裁不采信", async () => {
        const items = [item({ verdict: "wrong", bandAnchored: false })];
        const resolve = vi.fn(async () => null);
        const summary = await verifyItemsByCrop(items, { sameAnswer, resolve });
        expect(summary.selected).toBe(0);
        expect(resolve).not.toHaveBeenCalled();
    });

    it("首轮判「对」但重解不同 → 改判存疑，不直接采纳重解", async () => {
        const items = [item({ verdict: "correct", correctAnswer: "B", studentAnswer: "B", bandAnchored: true })];
        const summary = await verifyItemsByCrop(items, {
            sameAnswer,
            resolve: async () => ({ reSolved: { question: items[0].question, answer: "D" }, verdict: "wrong", confidence: 0.85 }),
        });
        expect(summary.rejected).toBe(1);
        expect(items[0].verdict).toBe("unknown");
        expect(items[0].correctAnswer).toBe("B");
        expect(items[0].analysis).toContain("首轮判对");
    });

    it("两遍重解不一致（conflict）→ 改存疑、不采信", async () => {
        const items = [item({ verdict: "wrong", correctAnswer: "B", studentAnswer: "C" })];
        const summary = await verifyItemsByCrop(items, {
            sameAnswer,
            resolve: async () => ({
                reSolved: { question: items[0].question, answer: "C" },
                verdict: "correct" as const,
                confidence: 0.3,
                conflict: true,
                conflictDetail: "「C」/「D」",
            }),
        });
        expect(summary.rejected).toBe(1);
        expect(items[0].verdict).toBe("unknown");
        expect(items[0].correctAnswer).toBe("B");
        expect(items[0].analysis).toContain("两次重解答案不一致");
    });

    it("判对的带图题也能排进复核队列（防漏判）", async () => {
        const items = [
            item({ verdict: "correct", question: "右图中和∠1相等的角有（____）个。 A.1 B.2 C.3 D.4", correctAnswer: "D", studentAnswer: "D" }),
        ];
        const resolve = vi.fn(async () => ({ reSolved: { question: items[0].question, answer: "D" }, verdict: "correct" as const, confidence: 0.85 }));
        const summary = await verifyItemsByCrop(items, { sameAnswer, resolve, maxItems: 18 });
        expect(summary.selected).toBe(1);
        expect(resolve).toHaveBeenCalledTimes(1);
    });
});
