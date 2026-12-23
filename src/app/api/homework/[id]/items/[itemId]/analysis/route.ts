import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notFound, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { getAIService } from "@/lib/ai";

/**
 * POST /api/homework/:id/items/:itemId/analysis
 *
 * 按需生成单题解析。批改主路径已经不产出解析（省时间、省 token），
 * 只有「判错 / 存疑」的题才需要在这里补一条；判对的题直接跳过，不浪费额度。
 */
const logger = createLogger("api:homework:item-analysis");
export const dynamic = "force-dynamic";
export const maxDuration = 180;

type RouteContext = { params: Promise<{ id: string; itemId: string }> };

export const POST = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    // force=true：忽略缓存、忽略「判对不生成」，用用户反馈重算一次
    const body = await req.json().catch(() => ({})) as { force?: boolean; hint?: string };
    const force = Boolean(body.force);
    const hint = (body.hint ?? "").trim().slice(0, 500);
    const { id, itemId } = await params;
    const batch = await prisma.homeworkBatch.findUnique({ where: { id }, select: { id: true, userId: true, gradeSemester: true } });
    if (!batch || batch.userId !== user.id) return notFound("Batch not found");

    const item = await prisma.homeworkItem.findUnique({
        where: { id: itemId },
        select: { id: true, batchId: true, verdict: true, questionText: true, answerText: true, studentAnswer: true, subjectKey: true, analysis: true },
    });
    if (!item || item.batchId !== id) return notFound("Item not found");

    // 判对的题默认不生成解析（省额度）；用 AI 助手明确要求重算时放行
    if (item.verdict === "correct" && !force) {
        return NextResponse.json({ skipped: true, reason: "ALREADY_CORRECT", analysis: null });
    }
    // 已有解析直接返回，避免重复烧额度；force 时跳过
    if (!force && item.analysis && item.analysis.trim().length > 0) {
        return NextResponse.json({ cached: true, analysis: item.analysis });
    }

    try {
        const ai = await getAIService({ userId: user.id, kind: "reanswer" });
        if (!ai.explainQuestion) return internalError("AI_PROVIDER_UNSUPPORTED");
        const analysis = await ai.explainQuestion({
            // 用户/家长的反馈作为补充说明喂给模型，避免它按同样的错思路再算一遍
            questionText: hint ? `【反馈】${hint}\n\n${item.questionText ?? ""}` : (item.questionText ?? ""),
            answerText: item.answerText ?? null,
            studentAnswer: item.studentAnswer ?? null,
            subject: item.subjectKey ?? null,
            gradeSemester: batch.gradeSemester ?? null,
        });
        if (!analysis) return internalError("AI_EMPTY_ANALYSIS");

        await prisma.homeworkItem.update({ where: { id: itemId }, data: { analysis } });
        logger.info({ batchId: id, itemId, chars: analysis.length }, "Homework item analysis generated");
        return NextResponse.json({ analysis });
    } catch (error) {
        logger.error({ error, batchId: id, itemId }, "Item analysis failed");
        return internalError("ANALYSIS_FAILED");
    }
});
