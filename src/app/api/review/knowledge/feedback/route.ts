import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { computeMastered } from "@/lib/review/knowledge-points";

/**
 * POST /api/review/knowledge/feedback
 * body: { knowledgePoint: string, ok: boolean }
 *
 * 自评「懂了 / 还没懂」。掌握判定：连续两次「懂了」且此后无新增错题。
 */
const logger = createLogger("api:review:knowledge:feedback");

const bodySchema = z.object({
    knowledgePoint: z.string().min(1).max(200),
    ok: z.boolean(),
});

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let payload: unknown;
    try {
        payload = await req.json();
    } catch {
        return badRequest("INVALID_JSON");
    }
    const parsed = bodySchema.safeParse(payload);
    if (!parsed.success) return badRequest("INVALID_BODY");

    const { knowledgePoint, ok } = parsed.data;

    try {
        const row = await prisma.knowledgeMastery.findUnique({
            where: { userId_knowledgePoint: { userId: user.id, knowledgePoint } },
        });
        if (!row) return badRequest("KNOWLEDGE_POINT_NOT_FOUND");

        const now = new Date();
        const streak = ok ? row.selfOkStreak + 1 : 0;
        const lastSelfOkAt = ok ? now : row.lastSelfOkAt;
        const mastered = computeMastered(streak, lastSelfOkAt, row.lastNewErrorAt);

        const updated = await prisma.knowledgeMastery.update({
            where: { id: row.id },
            data: { selfOkStreak: streak, lastSelfOkAt, mastered, lastReviewedAt: now },
        });

        logger.info({ userId: user.id, knowledgePoint, ok, streak, mastered }, "Knowledge feedback");

        return NextResponse.json({
            knowledgePoint,
            selfOkStreak: updated.selfOkStreak,
            mastered: updated.mastered,
            /** 还需几次「懂了」才算掌握 */
            remaining: mastered ? 0 : Math.max(0, 2 - updated.selfOkStreak),
        });
    } catch (error) {
        logger.error({ error, knowledgePoint }, "Knowledge feedback failed");
        return internalError("FEEDBACK_FAILED");
    }
});
