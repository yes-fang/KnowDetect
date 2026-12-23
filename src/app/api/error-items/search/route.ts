import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";

/**
 * GET /api/error-items/search?q=&limit=
 *
 * 讲义「插入题目」用的轻量检索：只回题干/答案/解析/题号，不带图片与标签，
 * 避免把整页数据拉进编辑器。空 q 时按最近录入返回。
 */
export const dynamic = "force-dynamic";

export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    const url = new URL(req.url);
    const keyword = (url.searchParams.get("q") ?? "").trim();
    const limit = Math.min(30, Math.max(1, Number(url.searchParams.get("limit") ?? 20)));

    const items = await prisma.errorItem.findMany({
        where: {
            userId: user.id,
            ...(keyword ? { questionText: { contains: keyword } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: {
            id: true,
            shortId: true,
            questionText: true,
            answerText: true,
            analysis: true,
        },
    });
    return NextResponse.json({ items });
});