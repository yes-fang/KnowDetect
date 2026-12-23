import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notFound } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";

/**
 * GET /api/handouts/:id/export
 *
 * 导出讲义为 `.handout.json`（对标智能题库的 .qcards / .gddoc，简化为一份自包含 JSON）：
 * 题卡块里的题干/答案/解析是快照，换机器导入后不用再连题库。
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const handout = await prisma.handout.findFirst({
        where: { id, userId: user.id },
        include: {
            sections: {
                orderBy: { sortOrder: "asc" },
                include: { blocks: { orderBy: { sortOrder: "asc" } } },
            },
        },
    });
    if (!handout) return notFound("HANDOUT_NOT_FOUND");

    const payload = {
        format: "ai-quanke/handout",
        version: 1,
        exportedAt: new Date().toISOString(),
        name: handout.name,
        subjectId: handout.subjectId,
        gradeSemester: handout.gradeSemester,
        sections: handout.sections.map((section) => ({
            title: section.title,
            blocks: section.blocks.map((block) => ({ type: block.type, content: block.content })),
        })),
    };

    const fileName = `${handout.name.replace(/[\\/:*?"<>|]/g, "_")}.handout.json`;
    return new NextResponse(JSON.stringify(payload, null, 2), {
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        },
    });
});