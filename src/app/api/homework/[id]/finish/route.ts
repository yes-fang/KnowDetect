import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { settleBatchStatus } from "@/lib/homework/batch-status";

const logger = createLogger("api:homework:finish");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/** POST /api/homework/:id/finish — 所有页批改完，进入待确认状态 */
export const POST = withUser(async (_req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const batch = await prisma.homeworkBatch.findUnique({
            where: { id },
            select: { id: true, userId: true, totalCount: true, pendingCount: true, wrongCount: true },
        });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        const updated = await prisma.homeworkBatch.update({
            where: { id },
            data: { status: "pending" },
            select: { id: true, status: true, totalCount: true, correctCount: true, wrongCount: true, pendingCount: true },
        });
        // 全对批次没有任何待确认题 → 直接闭环（否则列表永远显示「待确认」，用户 2026-12-15 实测）
        const status = await settleBatchStatus(id);

        logger.info({ batchId: id, ...updated, status }, "Homework batch finished");
        return NextResponse.json({ ...updated, status });
    } catch (error) {
        logger.error({ error }, "Error finishing homework batch");
        return internalError("Failed to finish homework batch");
    }
});