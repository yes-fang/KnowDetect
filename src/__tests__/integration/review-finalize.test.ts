/**
 * 代码审查 F1 回归：完成核对必须「最后才置 reviewed」，中途失败不落终态；重复核对不重复累计。
 * 通过 mock 事务客户端验证调用顺序与失败行为（真实事务回滚由 runSerializedTransaction 保证）。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => {
    const tx = {
        reviewSheet: { findFirst: vi.fn(), update: vi.fn() },
        knowledgeMastery: { findUnique: vi.fn(), update: vi.fn() },
        practiceRecord: { count: vi.fn(), create: vi.fn(), findMany: vi.fn() },
        errorItem: { findMany: vi.fn(), update: vi.fn() },
        user: { findUnique: vi.fn() },
    };
    return { tx };
});

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/db-write-queue", () => ({
    // 让事务回调直接拿到 mock tx（回滚由真实实现负责，这里只验证路由内的写入顺序/幂等）
    runSerializedTransaction: async (op: (client: typeof mocks.tx) => Promise<unknown>) => op(mocks.tx),
}));
vi.mock("@/lib/api-handler", () => ({ withUser: (handler: unknown) => handler }));
vi.mock("@/lib/api-errors", () => ({
    notFound: (code: string) => new Response(JSON.stringify({ error: code }), { status: 404 }),
    internalError: (code?: string) => new Response(JSON.stringify({ error: code ?? "INTERNAL" }), { status: 500 }),
}));
vi.mock("@/lib/review/schedule-store", () => ({ syncItemSchedule: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { POST } from "@/app/api/review/sheets/[id]/finalize/route";

const track = {
    origAttempt: 0, origCorrect: 0, variantAttempt: 0, variantCorrect: 0,
    stabilityDays: 7, lastCorrectAt: null, score: null, stage: null, stageDueAt: null,
    level: null, mastered: false, lastReviewedAt: null, consecutiveCorrect: 0,
    attemptCount: 0, correctCount: 0, lastResult: null, nextDue: null,
};

const resultsJson = JSON.stringify([
    { key: "0-1", shortId: "ABC123", questionText: "1. 3+5=____", knowledgePoint: "加法", studentAnswer: "8", correct: true, uncertain: false },
    { key: "0-2", shortId: "DEF456", questionText: "2. 6+7=____", knowledgePoint: "加法", studentAnswer: "13", correct: true, uncertain: false },
]);

function callFinalize() {
    return POST(new Request("http://localhost/api/review/sheets/s1/finalize", { method: "POST" }), {
        user: { id: "u1" },
        params: Promise.resolve({ id: "s1" }),
    } as never);
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.tx.reviewSheet.findFirst.mockResolvedValue({ id: "s1", status: "graded", resultsJson });
    mocks.tx.reviewSheet.update.mockResolvedValue({});
    mocks.tx.knowledgeMastery.findUnique.mockResolvedValue({ id: "km1", selfOkStreak: 0, ...track });
    mocks.tx.knowledgeMastery.update.mockResolvedValue({});
    mocks.tx.practiceRecord.count.mockResolvedValue(0);
    mocks.tx.practiceRecord.create.mockResolvedValue({});
    mocks.tx.practiceRecord.findMany.mockResolvedValue([{ result: "correct", difficulty: "medium" }]);
    mocks.tx.errorItem.findMany.mockResolvedValue([
        { id: "e1", shortId: "ABC123", questionText: "1. 3+5=____", knowledgePoints: '["加法"]', subject: { name: "数学" } },
        { id: "e2", shortId: "DEF456", questionText: "2. 6+7=____", knowledgePoints: '["加法"]', subject: { name: "数学" } },
    ]);
    mocks.tx.errorItem.update.mockResolvedValue({});
    mocks.tx.user.findUnique.mockResolvedValue({ masteryThreshold: 50 });
});

describe("f01 finalize 事务顺序与幂等", () => {
    it("成功时先更新掌握度/练习记录，最后才把状态置 reviewed", async () => {
        const response = await callFinalize();
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body).toMatchObject({ ok: true, total: 2, correctCount: 2, practiceWritten: 2 });
        // 状态更新必须是最后一次 reviewSheet.update，且 data.status === reviewed
        const sheetUpdate = mocks.tx.reviewSheet.update.mock.calls.at(-1)?.[0];
        expect(sheetUpdate).toMatchObject({ where: { id: "s1" }, data: { status: "reviewed" } });
        expect(mocks.tx.practiceRecord.create).toHaveBeenCalledTimes(2);
        expect(mocks.tx.knowledgeMastery.update).toHaveBeenCalled();
    });

    it("练习记录写入失败时：返回 500，且绝不把状态置 reviewed（事务整体回滚）", async () => {
        mocks.tx.practiceRecord.create.mockRejectedValue(new Error("DB write failed"));
        const response = await callFinalize();
        expect(response.status).toBe(500);
        // 关键：失败路径不能先翻牌
        expect(mocks.tx.reviewSheet.update).not.toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ status: "reviewed" }) }),
        );
    });

    it("已核对过的单子重复点：只更新 lastReviewedAt，不重复写 PracticeRecord", async () => {
        mocks.tx.reviewSheet.findFirst.mockResolvedValue({ id: "s1", status: "reviewed", resultsJson });
        mocks.tx.practiceRecord.count.mockResolvedValue(2);
        const response = await callFinalize();
        expect(response.status).toBe(200);
        expect(mocks.tx.practiceRecord.create).not.toHaveBeenCalled();
        expect(mocks.tx.knowledgeMastery.update).toHaveBeenCalledWith(
            expect.objectContaining({ data: { lastReviewedAt: expect.any(Date) } }),
        );
    });
});
