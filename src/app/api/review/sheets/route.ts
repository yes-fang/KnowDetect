import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/review/sheets — 我上传过的复习单记录（不含原图，列表用）
 *
 * 为什么要有这个接口：上传结果以前只活在前端内存里，收起就没了、电脑端也看不到。
 * 现在每次上传落一条记录，这里按时间倒序列出，附带状态徽章需要的计数。
 * 顺带做 90 天保留：超期删原图（明细保留），避免图片无限增长。
 */
const logger = createLogger("api:review:sheets");

/** 原图保留天数（超期只删图，明细继续可看） */
export const IMAGE_RETENTION_DAYS = 90;

export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    const cutoff = new Date(Date.now() - IMAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    // 超期原图清空（幂等，列表请求时顺手做，不额外起任务）
    const pruned = await prisma.reviewSheet.updateMany({
        where: { userId: user.id, createdAt: { lt: cutoff }, imageData: { not: "" } },
        data: { imageData: "" },
    });
    if (pruned.count > 0) logger.info({ userId: user.id, pruned: pruned.count }, "复习单原图超期清理");

    const sheets = await prisma.reviewSheet.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
            id: true,
            pointsCount: true,
            totalCount: true,
            correctCount: true,
            missingCount: true,
            status: true,
            createdAt: true,
        },
    });

    return NextResponse.json({
        sheets: sheets.map((sheet) => ({ ...sheet, hasImage: true })),
        retentionDays: IMAGE_RETENTION_DAYS,
    });
});
