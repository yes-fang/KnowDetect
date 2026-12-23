import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notFound, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { getAIService } from "@/lib/ai";
import { compareAnswers } from "@/lib/answer-compare";

/**
 * POST /api/homework/:id/items/:itemId/resolve
 *
 * 「AI 助手说答案错了」→ 让 AI 重新解这道题，拿回新的正确答案，
 * 并用它和学生的作答重新判定对错（写回 answerText / verdict / confidence / analysis）。
 * 解决：批改结果页的 AI 助手原来只能重算解析，改不了错误的标准答案。
 */
const logger = createLogger("api:homework:item-resolve");
export const dynamic = "force-dynamic";
export const maxDuration = 180;

type RouteContext = { params: Promise<{ id: string; itemId: string }> };

export const POST = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const body = (await req.json().catch(() => ({}))) as { hint?: string };
    const hint = (body.hint ?? "").trim().slice(0, 500);
    const { id, itemId } = await params;

    const batch = await prisma.homeworkBatch.findUnique({
        where: { id },
        select: { id: true, userId: true, gradeSemester: true },
    });
    if (!batch || batch.userId !== user.id) return notFound("Batch not found");

    const item = await prisma.homeworkItem.findUnique({
        where: { id: itemId },
        select: {
            id: true,
            batchId: true,
            questionText: true,
            answerText: true,
            studentAnswer: true,
            answerMode: true,
            subjectKey: true,
            errorItemId: true,
        },
    });
    if (!item || item.batchId !== id) return notFound("Item not found");

    try {
        const ai = await getAIService({ userId: user.id, kind: "reanswer" });
        const question = hint
            ? `${item.questionText ?? ""}\n\n【用户反馈，请据此重新解题】${hint}`
            : (item.questionText ?? "");
        const result = await ai.reanswerQuestion(
            question,
            "zh",
            item.subjectKey ?? null,
            undefined,
            batch.gradeSemester ?? null,
        );
        const answerText = (result.answerText ?? "").trim();
        if (!answerText) return internalError("AI_EMPTY_ANSWER");

        const judged = compareAnswers(
            answerText,
            item.studentAnswer ?? "",
            item.questionText ?? "",
            item.answerMode ?? null,
        );
        const analysis = (result.analysis ?? "").trim();

        await prisma.homeworkItem.update({
            where: { id: itemId },
            data: {
                answerText,
                verdict: judged.verdict,
                confidence: judged.confidence,
                ...(analysis ? { analysis } : {}),
            },
        });
        // 已入库的题：同步错题本里的正确答案/解析，避免两处不一致
        if (item.errorItemId) {
            await prisma.errorItem
                .updateMany({
                    where: { id: item.errorItemId, userId: user.id },
                    data: {
                        answerText,
                        ...(analysis ? { analysis } : {}),
                    },
                })
                .catch(() => undefined);
        }
        logger.info(
            { batchId: id, itemId, verdict: judged.verdict },
            "Homework item answer re-resolved and re-judged",
        );
        return NextResponse.json({
            answerText,
            verdict: judged.verdict,
            confidence: judged.confidence,
            analysis: analysis || null,
        });
    } catch (error) {
        logger.error({ error, batchId: id, itemId }, "Resolve answer failed");
        return internalError("RESOLVE_FAILED");
    }
});
