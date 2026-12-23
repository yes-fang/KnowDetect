import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createHandoutSchema } from "@/lib/handouts/types";
import type { HandoutSummaryDto } from "@/lib/handouts/types";

/**
 * GET  /api/handouts  讲义列表（含章节数/块数）
 * POST /api/handouts  新建讲义（默认带一个空章节，省一次点击）
 */
export const dynamic = "force-dynamic";

export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    const handouts = await prisma.handout.findMany({
        where: { userId: user.id },
        orderBy: { updatedAt: "desc" },
        select: {
            id: true, name: true, subjectId: true, gradeSemester: true, updatedAt: true,
            sections: { select: { id: true, _count: { select: { blocks: true } } } },
        },
    });
    const items: HandoutSummaryDto[] = handouts.map((handout) => ({
        id: handout.id,
        name: handout.name,
        subjectId: handout.subjectId,
        gradeSemester: handout.gradeSemester,
        updatedAt: handout.updatedAt.toISOString(),
        sectionCount: handout.sections.length,
        blockCount: handout.sections.reduce((sum, section) => sum + section._count.blocks, 0),
    }));
    return NextResponse.json({ items });
});

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return badRequest("HANDOUT_INVALID_INPUT");
    }
    const parsed = createHandoutSchema.safeParse(body);
    if (!parsed.success) return badRequest("HANDOUT_INVALID_INPUT");

    const handout = await prisma.handout.create({
        data: {
            userId: user.id,
            name: parsed.data.name,
            subjectId: parsed.data.subjectId ?? null,
            gradeSemester: parsed.data.gradeSemester ?? null,
            sections: {
                create: [{ title: "第一讲", sortOrder: 0 }],
            },
        },
        select: { id: true },
    });
    return NextResponse.json({ id: handout.id }, { status: 201 });
});

/** 列表查询参数（保留给后续按学科过滤） */
export const listQuerySchema = z.object({ subjectId: z.string().optional() });