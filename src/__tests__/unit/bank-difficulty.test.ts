/**
 * 组卷「按难度选题」规则单测：
 * - 难度档 ↔ 星级映射（easy=2/medium=3/hard=4/harder=5，容差 ±1）
 * - 同题型+难度档 > 难度档 > 同题型 > 任意；无同档时降级不空手
 * - 加练上限：不高于原题 difficultyStars（空按 medium=3）
 * - pickSimilarBankQuestion 真实取题路径：档位优先 + 同学科兜底 + 曝光轮转保留
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    knowledgeTag: { findMany: vi.fn() },
    bankTagLink: { findMany: vi.fn() },
    bankQuestion: { findMany: vi.fn() },
    questionExposure: { findMany: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks }));
vi.mock("@/lib/bank/quality", () => ({ studentVisibleWhere: () => ({}) }));
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import {
    applyDifficultyPreference,
    difficultyToStars,
    isAtMostStars,
    isWithinDifficultyTolerance,
    starsToDifficulty,
    DEFAULT_DIFFICULTY_STARS,
} from "@/lib/bank/difficulty";
import { pickSimilarBankQuestion } from "@/lib/bank/similar";

function row(id: string, questionType: string | null, difficulty: number | null, questionText = `题库原题${id}`) {
    return {
        id,
        questionText,
        answerText: "答案",
        analysis: null,
        questionType,
        difficulty,
        groupStem: null,
        optionsJson: null,
        figuresJson: null,
        figureSvg: null,
        figureImageUrl: null,
    };
}

describe("难度档 ↔ 星级映射", () => {
    it("easy=2 / medium=3 / hard=4 / harder=5，未知与空返回 null", () => {
        expect(difficultyToStars("easy")).toBe(2);
        expect(difficultyToStars("medium")).toBe(3);
        expect(difficultyToStars("hard")).toBe(4);
        expect(difficultyToStars("harder")).toBe(5);
        expect(difficultyToStars("original")).toBeNull();
        expect(difficultyToStars(null)).toBeNull();
        expect(difficultyToStars(undefined)).toBeNull();
        expect(DEFAULT_DIFFICULTY_STARS).toBe(3);
    });

    it("星级反推难度档", () => {
        expect(starsToDifficulty(1)).toBe("easy");
        expect(starsToDifficulty(2)).toBe("easy");
        expect(starsToDifficulty(3)).toBe("medium");
        expect(starsToDifficulty(4)).toBe("hard");
        expect(starsToDifficulty(5)).toBe("harder");
        expect(starsToDifficulty(null)).toBeNull();
    });

    it("容差 ±1：|difficulty − 目标| ≤ 1，空星级不命中", () => {
        expect(isWithinDifficultyTolerance(2, 3)).toBe(true);
        expect(isWithinDifficultyTolerance(3, 3)).toBe(true);
        expect(isWithinDifficultyTolerance(4, 3)).toBe(true);
        expect(isWithinDifficultyTolerance(1, 3)).toBe(false);
        expect(isWithinDifficultyTolerance(5, 3)).toBe(false);
        expect(isWithinDifficultyTolerance(null, 3)).toBe(false);
        expect(isWithinDifficultyTolerance(3, 4)).toBe(true);
        expect(isWithinDifficultyTolerance(2, 4)).toBe(false);
        expect(isWithinDifficultyTolerance(2, 5)).toBe(false);
    });

    it("加练上限：不高于 maxStars 才命中，空星级不命中", () => {
        expect(isAtMostStars(2, 3)).toBe(true);
        expect(isAtMostStars(3, 3)).toBe(true);
        expect(isAtMostStars(4, 3)).toBe(false);
        expect(isAtMostStars(null, 3)).toBe(false);
    });
});

describe("applyDifficultyPreference 档位优先级与降级", () => {
    const candidates = [
        row("q1", "single_choice", 5),
        row("q2", "single_choice", 3),
        row("q3", "fill_blank", 3),
        row("q4", "single_choice", 1),
    ];

    it("第一档：同题型 + 难度档优先", () => {
        const picked = applyDifficultyPreference(candidates, { targetStars: 3, preferType: "single_choice" });
        expect(picked.map((r) => r.id)).toEqual(["q2"]);
    });

    it("第二档：同题型没有同档时，先取难度档（可跨题型）", () => {
        const rows = [row("a", "single_choice", 5), row("b", "fill_blank", 3)];
        const picked = applyDifficultyPreference(rows, { targetStars: 3, preferType: "single_choice" });
        expect(picked.map((r) => r.id)).toEqual(["b"]);
    });

    it("第三档：难度档全不匹配时，退回同题型（任意难度档）", () => {
        const rows = [row("a", "single_choice", 5), row("b", "fill_blank", 1)];
        const picked = applyDifficultyPreference(rows, { targetStars: 3, preferType: "single_choice" });
        expect(picked.map((r) => r.id)).toEqual(["a"]);
    });

    it("无同档时降级不空手：题型和难度都不匹配仍返回全部候选", () => {
        const rows = [row("a", "fill_blank", 5), row("b", "fill_blank", 1)];
        const picked = applyDifficultyPreference(rows, { targetStars: 3, preferType: "single_choice" });
        expect(picked.map((r) => r.id)).toEqual(["a", "b"]);
    });

    it("空星级不纳入难度档，整批为空时也不返回空数组", () => {
        const rows = [row("a", "single_choice", null), row("b", "fill_blank", null)];
        const picked = applyDifficultyPreference(rows, { targetStars: 3, preferType: "single_choice" });
        expect(picked.map((r) => r.id)).toEqual(["a"]);
    });

    it("没传难度档时保持旧的「优先同题型」行为", () => {
        const picked = applyDifficultyPreference(candidates, { preferType: "fill_blank" });
        expect(picked.map((r) => r.id)).toEqual(["q3"]);
    });

    it("加练上限：只保留不高于原题星级；另有同题型偏好时先套上限再同题型", () => {
        const rows = [
            row("hard", "single_choice", 5),
            row("same-type-easy", "single_choice", 2),
            row("other-type-easy", "fill_blank", 1),
        ];
        const picked = applyDifficultyPreference(rows, { maxStars: 3, preferType: "single_choice" });
        expect(picked.map((r) => r.id)).toEqual(["same-type-easy"]);
    });

    it("加练上限内没有任何题时降级到全量，不空手", () => {
        const rows = [row("a", "single_choice", 5), row("b", "single_choice", 4)];
        const picked = applyDifficultyPreference(rows, { maxStars: 2, preferType: "single_choice" });
        expect(picked.map((r) => r.id)).toEqual(["a", "b"]);
    });
});

describe("pickSimilarBankQuestion 按难度抽题", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.knowledgeTag.findMany.mockResolvedValue([{ id: "tag-1" }]);
        mocks.bankTagLink.findMany.mockResolvedValue([{ questionId: "q1" }, { questionId: "q2" }, { questionId: "q3" }, { questionId: "q4" }]);
        mocks.questionExposure.findMany.mockResolvedValue([]);
    });

    const source = { subjectName: "数学", knowledgePoints: ["分数"], questionText: "原题题干内容", gradeSemester: "四年级上册" };

    it("标签命中：同题型 + 难度档优先于其他档", async () => {
        mocks.bankQuestion.findMany.mockResolvedValue([
            row("q1", "single_choice", 5),
            row("q2", "single_choice", 3),
            row("q3", "fill_blank", 3),
            row("q4", "single_choice", 1),
        ]);
        const picked = await pickSimilarBankQuestion("user-1", source, { preferType: "single_choice", difficulty: "medium" });
        expect(picked?.bankQuestionId).toBe("q2");
    });

    it("同题型没有难度档命中时，先取难度档（可跨题型）", async () => {
        mocks.bankQuestion.findMany.mockResolvedValue([
            row("q1", "single_choice", 5),
            row("q2", "fill_blank", 4),
        ]);
        const picked = await pickSimilarBankQuestion("user-1", source, { preferType: "single_choice", difficulty: "medium" });
        expect(picked?.bankQuestionId).toBe("q2");
    });

    it("都无同档命中时降级到同题型，仍能取到题（不空手）", async () => {
        mocks.bankQuestion.findMany.mockResolvedValue([
            row("q1", "single_choice", 1),
            row("q2", "fill_blank", 1),
        ]);
        const picked = await pickSimilarBankQuestion("user-1", source, { preferType: "single_choice", difficulty: "hard" });
        expect(picked?.bankQuestionId).toBe("q1");
    });

    it("标签题全部不适配也不空手：逐级降级后仍返回候选", async () => {
        mocks.bankQuestion.findMany.mockResolvedValue([
            row("q1", "fill_blank", 5),
            row("q2", "fill_blank", 1),
        ]);
        const picked = await pickSimilarBankQuestion("user-1", source, { preferType: "single_choice", difficulty: "medium" });
        expect(["q1", "q2"]).toContain(picked?.bankQuestionId);
    });

    it("标签没命中时退到同学科池，并按难度档抽题", async () => {
        mocks.knowledgeTag.findMany.mockResolvedValue([]);
        mocks.bankQuestion.findMany.mockResolvedValue([
            row("s1", "fill_blank", 5),
            row("s2", "fill_blank", 3),
        ]);
        const picked = await pickSimilarBankQuestion("user-1", source, { difficulty: "medium" });
        expect(picked?.bankQuestionId).toBe("s2");
        // 第二次查询是同学科兜底（优先同年级）
        expect(mocks.bankQuestion.findMany.mock.calls[0][0].where).toMatchObject({ subjectKey: "math", gradeSemester: "四年级上册" });
    });

    it("保留曝光轮转：同档内优先出过次数最少的题", async () => {
        mocks.bankQuestion.findMany.mockResolvedValue([
            row("q1", "single_choice", 3),
            row("q2", "single_choice", 3),
        ]);
        mocks.questionExposure.findMany.mockResolvedValue([{ sourceId: "q1", seenAt: new Date(1000) }]);
        const picked = await pickSimilarBankQuestion("user-1", source, { preferType: "single_choice", difficulty: "medium" });
        expect(picked?.bankQuestionId).toBe("q2");
    });

    it("未传难度档时保持旧行为（同题型优先、无难度筛选）", async () => {
        mocks.bankQuestion.findMany.mockResolvedValue([
            row("q1", "fill_blank", 1),
            row("q2", "single_choice", 5),
        ]);
        const picked = await pickSimilarBankQuestion("user-1", source, { preferType: "single_choice" });
        expect(picked?.bankQuestionId).toBe("q2");
    });
});
