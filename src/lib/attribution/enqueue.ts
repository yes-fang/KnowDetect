import type { Prisma } from "@prisma/client";
import { createLogger } from "@/lib/logger";

const logger = createLogger("attribution:enqueue");

/**
 * 在错题写入/关键字段更新的同一事务内排入错因归因任务。
 *
 * 事件由 instrumentation 启动的 outbox consumer 异步消费；同一道题已有待处理事件时
 * 不重复排队，避免编辑保存多次触发重复 AI 调用。归因失败/无作答的行由 consumer 处理。
 */
export async function enqueueAttributionEvent(
    tx: Prisma.TransactionClient,
    errorItemId: string,
    userId: string,
): Promise<boolean> {
    try {
        const marker = `"errorItemId":"${errorItemId}"`;
        const existing = await tx.outboxEvent.findFirst({
            where: {
                eventType: "error_item.created",
                processedAt: null,
                payload: { contains: marker },
            },
            select: { id: true },
        });
        if (existing) return false;
        await tx.outboxEvent.create({
            data: {
                userId,
                eventType: "error_item.created",
                payload: JSON.stringify({ errorItemId, source: "question-save" }),
            },
        });
        return true;
    } catch (error) {
        // 归因是增强信息，排队的任何失败都不能阻断错题保存
        logger.warn({ error, errorItemId }, "Attribution enqueue failed, skip");
        return false;
    }
}
