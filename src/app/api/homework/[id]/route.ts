import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:homework:detail");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/homework/:id — 批次详情 + 逐题批改结果 */
export const GET = withUser(async (_req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const batch = await prisma.homeworkBatch.findUnique({ where: { id } });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");
        // 手机端原卷叠加需要「每页纸面框」把 regionJson（相对纸面千分比）换算成图片位置；
        // 整页图本身走 /api/homework/:id/pages/:index（浏览器缓存），不内联 2MB data URL。
        const { loadPageBoxes } = await import("@/lib/homework/page-boxes");
        const pageBoxes = await loadPageBoxes(id, batch.imagesJson || "[]");

        const items = await prisma.homeworkItem.findMany({
            where: { batchId: id },
            orderBy: { order: "asc" },
            select: {
                id: true,
                order: true,
                subjectKey: true,
                questionText: true,
                answerText: true,
                studentAnswer: true,
                analysis: true,
                verdict: true,
                confidence: true,
                confirmed: true,
                errorItemId: true,
                regionJson: true,
                answerMode: true,
                groupStem: true,
            },
        });

        return NextResponse.json({
            batch: {
                id: batch.id,
                pageBoxes,
                status: batch.status,
                subjectKey: batch.subjectKey,
                gradeSemester: batch.gradeSemester,
                imageCount: batch.imageCount,
                totalCount: batch.totalCount,
                correctCount: batch.correctCount,
                wrongCount: batch.wrongCount,
                // 存疑数只算「未入库」的：已确认入库的存疑题不该再显示为待确定
                pendingCount: items.filter((item) => item.verdict === "unknown" && !item.confirmed).length,
                createdAt: batch.createdAt,
            },
            items,
        });
    } catch (error) {
        logger.error({ error }, "Error loading homework batch");
        return internalError("Failed to load homework batch");
    }
});

/**
 * DELETE /api/homework/:id
 * 取消批订：删掉整个批次与逐题记录（已入库的错题不受影响）。
 */
export const DELETE = withUser(async (_req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const batch = await prisma.homeworkBatch.findUnique({ where: { id }, select: { id: true, userId: true } });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        await prisma.$transaction([
            prisma.homeworkItem.deleteMany({ where: { batchId: id } }),
            prisma.homeworkBatch.delete({ where: { id } }),
        ]);
        logger.info({ batchId: id }, "Homework batch deleted");
        return NextResponse.json({ deleted: true, batchId: id });
    } catch (error) {
        logger.error({ error }, "Error deleting homework batch");
        return internalError("Failed to delete homework batch");
    }
});
