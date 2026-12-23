import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, badRequest, internalError } from "@/lib/api-errors";
import { consumeAiQuota } from "@/lib/ai-quota";
import { createLogger } from "@/lib/logger";

const logger = createLogger('api:error-items:talk-through');

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/error-items/:id/talk-through
 * 把这道错题拆成「说条件 / 说知识 / 说思路 / 说解法 / 说拓展 / 说反思」六格，供前端打印成 A4 说题单。
 * 只读错题、不写库：生成结果不落库，每次调用重新生成（避免加表与迁移）。
 */
async function handlePost(
    _req: Request,
    { user, params }: RouteContext & AuthenticatedContext,
) {
    const { id } = await params;

    try {
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: {
                userId: true,
                shortId: true,
                questionText: true,
                answerText: true,
                wrongAnswerText: true,
                analysis: true,
                knowledgePoints: true,
                gradeSemester: true,
                subject: { select: { name: true } },
            },
        });
        if (!item || item.userId !== user.id) {
            return notFound("Item not found");
        }
        if (!item.questionText?.trim()) {
            return badRequest("NO_QUESTION_TEXT");
        }

        const limited = await consumeAiQuota(user, 'talkthrough');
        if (limited) {
            return limited;
        }

        const ai = await getAIService({ userId: user.id, kind: 'talkthrough' });
        if (!ai.generateTalkThrough) {
            return badRequest("AI_NOT_SUPPORTED");
        }

        const cells = await ai.generateTalkThrough({
            questionText: item.questionText,
            answerText: item.answerText,
            wrongAnswerText: item.wrongAnswerText,
            analysis: item.analysis,
            subject: item.subject?.name ?? null,
            gradeSemester: item.gradeSemester,
            knowledgePoints: item.knowledgePoints,
        });

        logger.info({ errorItemId: id, shortId: item.shortId, topic: cells.topic }, 'Talk-through generated');

        return NextResponse.json({
            shortId: item.shortId,
            questionText: item.questionText,
            wrongAnswerText: item.wrongAnswerText,
            subject: item.subject?.name ?? null,
            gradeSemester: item.gradeSemester,
            cells,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, 'Error generating talk-through sheet');
        if (message.startsWith('AI_TALK_THROUGH_PARSE_FAILED')) {
            return badRequest("TALK_THROUGH_PARSE_FAILED");
        }
        return internalError(message.startsWith('AI_') ? message.split(':')[0] : "Failed to generate talk-through sheet");
    }
}

/** 单次 AI 生成，模型慢时给足时间 */
export const maxDuration = 180;
export const dynamic = "force-dynamic";

export const POST = withUser(handlePost);
