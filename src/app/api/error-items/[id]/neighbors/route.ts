import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notFound, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/error-items/:id/neighbors
 * 同一错题本内按「新→旧」排序，返回这道题的前后邻居，用于详情页的「上一题 / 下一题」。
 */
const logger = createLogger("api:error-items:neighbors");
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: { id: true, userId: true, subjectId: true },
        });
        if (!item || item.userId !== user.id) return notFound("Item not found");

        const siblings = await prisma.errorItem.findMany({
            where: { userId: user.id, subjectId: item.subjectId },
            // 同批入库的题 createdAt 常相同，补 id 兜底，保证顺序稳定
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: { id: true },
        });

        const index = siblings.findIndex((row) => row.id === id);
        return NextResponse.json({
            index: index >= 0 ? index + 1 : 1,
            total: siblings.length,
            prevId: index > 0 ? siblings[index - 1].id : null,
            nextId: index >= 0 && index < siblings.length - 1 ? siblings[index + 1].id : null,
        });
    } catch (error) {
        logger.error({ error }, "读取相邻错题失败");
        return internalError("Failed to load neighbor items");
    }
});
