import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { snapshotAndLogErrorItems } from "@/lib/audit/deletion-log";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { settleBatchStatus } from "@/lib/homework/batch-status";
import { compareAnswers } from "@/lib/answer-compare";

const logger = createLogger("api:homework:item-update");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; itemId: string }> };

const BODY = z.object({
    verdict: z.enum(["correct", "wrong", "unknown"]).optional(),
    questionText: z.string().max(6000).optional(),
    studentAnswer: z.string().max(2000).optional(),
    answerText: z.string().max(2000).optional(),
});

/**
 * PATCH /api/homework/:id/items/:itemId
 * 「纠错」：人工修正 AI 的判定与识别文本（判断题看错、OCR 读错字）。
 * 修改后重新汇总批次的 对/错/存疑 计数。
 */
export const PATCH = withUser(async (req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id, itemId } = await params;
        const parsed = BODY.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return badRequest("INVALID_BODY");
        if (Object.keys(parsed.data).length === 0) return badRequest("EMPTY_BODY");

        const batch = await prisma.homeworkBatch.findUnique({
            where: { id },
            select: { id: true, userId: true },
        });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        const item = await prisma.homeworkItem.findUnique({
            where: { id: itemId },
            select: { id: true, batchId: true, confirmed: true },
        });
        if (!item || item.batchId !== id) return notFound("Item not found");
        // 已入库的题也允许改：家长经常在入库后才发现判错/识别错，
        // 这里同时把错题本那条记录一起更新，避免两处不一致。

        const full = await prisma.homeworkItem.findUnique({
            where: { id: itemId },
            select: {
                errorItemId: true,
                questionText: true,
                answerText: true,
                studentAnswer: true,
                answerMode: true,
            },
        });

        // 只改了「他的答案 / 正确答案」、没手动指定判定 → 按新内容自动重判（家长改错答案后不用再点判定）
        const textEdited = parsed.data.answerText !== undefined || parsed.data.studentAnswer !== undefined;
        const autoJudged =
            textEdited && !parsed.data.verdict
                ? compareAnswers(
                      parsed.data.answerText ?? full?.answerText ?? "",
                      parsed.data.studentAnswer ?? full?.studentAnswer ?? "",
                      parsed.data.questionText ?? full?.questionText ?? null,
                      full?.answerMode ?? null,
                  )
                : null;

        const updated = await prisma.homeworkItem.update({
            where: { id: itemId },
            data: {
                ...(parsed.data.verdict ? { verdict: parsed.data.verdict } : {}),
                ...(autoJudged ? { verdict: autoJudged.verdict, confidence: autoJudged.confidence } : {}),
                ...(parsed.data.questionText !== undefined ? { questionText: parsed.data.questionText } : {}),
                ...(parsed.data.studentAnswer !== undefined ? { studentAnswer: parsed.data.studentAnswer } : {}),
                ...(parsed.data.answerText !== undefined ? { answerText: parsed.data.answerText } : {}),
                // 人工改过判定，置信度记 1（人工优先）
                ...(parsed.data.verdict ? { confidence: 1, recognizeOk: parsed.data.verdict !== "unknown" } : {}),
            },
            select: {
                id: true,
                order: true,
                questionText: true,
                answerText: true,
                studentAnswer: true,
                verdict: true,
                confidence: true,
                confirmed: true,
            },
        });

        // 改判为「对」：这题不该再留在错题本里 → 删掉错题本记录并解除关联。
        // 用户明确要求「点对就往下挪变成对的」，留一条错题会让他下次对不上。
        let removedFromNotebook = false;
        const effectiveVerdict = parsed.data.verdict ?? autoJudged?.verdict ?? null;
        if (effectiveVerdict === "correct" && full?.errorItemId) {
            // 审计：改判为对会导致错题被移除，记一条便于回溯
            await snapshotAndLogErrorItems(user.id, [full.errorItemId], "verdict-correct", "分析表改判为对，自动移出错题本");
            await prisma.errorItem.deleteMany({
                where: { id: full.errorItemId, userId: user.id },
            }).catch(() => undefined);
            await prisma.homeworkItem.update({
                where: { id: itemId },
                data: { errorItemId: null, confirmed: false },
            });
            removedFromNotebook = true;
            logger.info({ itemId, errorItemId: full.errorItemId }, "Homework item re-judged correct: removed from error notebook");
        }

        // 已入库题：同步错题本快照（题干/答案/解析跟着改，避免家长看到两份不同的题）
        if (full?.errorItemId) {
            await prisma.errorItem.updateMany({
                where: { id: full.errorItemId, userId: user.id },
                data: {
                    ...(parsed.data.questionText !== undefined ? { questionText: parsed.data.questionText } : {}),
                    ...(parsed.data.answerText !== undefined ? { answerText: parsed.data.answerText } : {}),
                },
            }).catch(() => undefined);
        }

        const grouped = await prisma.homeworkItem.groupBy({
            by: ["verdict"],
            where: { batchId: id },
            _count: { _all: true },
        });
        const counts = { correct: 0, wrong: 0, unknown: 0 };
        for (const row of grouped) {
            if (row.verdict === "correct") counts.correct = row._count._all;
            else if (row.verdict === "wrong") counts.wrong = row._count._all;
            else counts.unknown = row._count._all;
        }
        // 存疑数只算「未入库」的：已确认入库的存疑题不该再计入待确定
        counts.unknown = await prisma.homeworkItem.count({
            where: { batchId: id, verdict: "unknown", confirmed: false },
        });
        await prisma.homeworkBatch.update({
            where: { id },
            data: { correctCount: counts.correct, wrongCount: counts.wrong, pendingCount: counts.unknown },
        });
        // 改判后可能已经没有待确认题（全对）→ 闭环；或改错后需要回到待确认
        await settleBatchStatus(id);

        return NextResponse.json({ item: updated, counts, removedFromNotebook });
    } catch (error) {
        logger.error({ error }, "Error updating homework item");
        return internalError("Failed to update homework item");
    }
});