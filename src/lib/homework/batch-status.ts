import { prisma } from "@/lib/prisma";

/**
 * 批次闭环判定：没有「未确认的 错/存疑」题 → 已确认；否则待确认。
 *
 * 背景（用户 2026-12-15 实测 17:03 批次）：3 题全对 → pendingCount=0，详情页不显示「确认并入库」
 * 按钮（pendingItems 为空），confirm 接口又因 candidates 为空提前 return，于是 status 永远停在
 * pending → 列表一直显示「待确认」无法闭环。
 * 所有会改变「还有没有待确认题」的入口都要调它：finish / confirm / PATCH 改判 / unconfirm。
 */
export async function settleBatchStatus(batchId: string): Promise<"pending" | "confirmed"> {
    const remaining = await prisma.homeworkItem.count({
        where: { batchId, confirmed: false, verdict: { not: "correct" } },
    });
    const status: "pending" | "confirmed" = remaining === 0 ? "confirmed" : "pending";
    await prisma.homeworkBatch.update({ where: { id: batchId }, data: { status } });
    return status;
}
