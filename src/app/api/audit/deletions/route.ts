import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const logger = createLogger("api:audit:deletions");

/** GET /api/audit/deletions?limit=100 — 最近删除记录（只返回自己的） */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const url = new URL(req.url);
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 500);
        const rows = await prisma.deletionLog.findMany({
            where: { userId: user.id },
            orderBy: { createdAt: "desc" },
            take: limit,
        });
        const total = await prisma.deletionLog.count({ where: { userId: user.id } });
        return NextResponse.json({ total, items: rows });
    } catch (error) {
        logger.error({ error }, "list deletion logs failed");
        return internalError("读取删除记录失败");
    }
});