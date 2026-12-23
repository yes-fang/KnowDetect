import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { snapshotAndLogErrorItems } from "@/lib/audit/deletion-log";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, notFound } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { settleBatchStatus } from "@/lib/homework/batch-status";

const logger = createLogger("api:homework:item-unconfirm");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; itemId: string }> };

/**
 * POST /api/homework/:id/items/:itemId/unconfirm
 * 「取消入库」：把批改时已入库的题退回来，恢复成待确认。
 *
 * 安全性：只有这道错题还没被练习/组卷引用时才真删；被引用过就只解除关联并保留错题，
 * 避免把孩子的练习记录连带删掉。
 */
export const POST = withUser(async (_req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id, itemId } = await params;

        const batch = await prisma.homeworkBatch.findUnique({ where: { id }, select: { id: true, userId: true } });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        const item = await prisma.homeworkItem.findUnique({
            where: { id: itemId },
            select: { id: true, batchId: true, confirmed: true, errorItemId: true },
        });
        if (!item || item.batchId !== id) return notFound("Item not found");
        if (!item.confirmed) {
            return NextResponse.json({ ok: true, kept: true, message: "这条本来就没入库" });
        }

        let kept = false;
        if (item.errorItemId) {
            const errorItem = await prisma.errorItem.findFirst({
                where: { id: item.errorItemId, userId: user.id },
                select: { id: true, _count: { select: { practiceRecords: true } } },
            });
            if (errorItem) {
                if (errorItem._count.practiceRecords > 0) {
                    // 有练习记录：不删错题，只解除批改记录的关联
                    kept = true;
                } else {
                    // 审计：取消确认会连带删掉错题，记一条便于回溯
                    await snapshotAndLogErrorItems(user.id, [errorItem.id], "manual-single", "批改页取消确认，连带删除错题");
                    await prisma.errorItem.delete({ where: { id: errorItem.id } }).catch(() => {
                        kept = true;
                    });
                }
            }
        }

        await prisma.homeworkItem.update({
            where: { id: itemId },
            data: { confirmed: false, errorItemId: null },
        });

        const [correct, wrong, unknown] = await Promise.all([
            prisma.homeworkItem.count({ where: { batchId: id, verdict: "correct" } }),
            prisma.homeworkItem.count({ where: { batchId: id, verdict: "wrong" } }),
            prisma.homeworkItem.count({ where: { batchId: id, verdict: "unknown", confirmed: false } }),
        ]);
        await prisma.homeworkBatch.update({
            where: { id },
            data: { correctCount: correct, wrongCount: wrong, pendingCount: unknown },
        });
        // 退回待确认 → 批次回到 pending（闭环状态跟着变）
        await settleBatchStatus(id);

        return NextResponse.json({ ok: true, kept, counts: { correct, wrong, unknown } });
    } catch (error) {
        logger.error({ error }, "Error unconfirming homework item");
        return internalError("Failed to unconfirm homework item");
    }
});
