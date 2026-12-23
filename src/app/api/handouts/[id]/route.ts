import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { saveHandoutSchema } from "@/lib/handouts/types";
import type { HandoutDetailDto } from "@/lib/handouts/types";

/**
 * GET    /api/handouts/:id   讲义详情（章节 + 块，按 sortOrder）
 * PATCH  /api/handouts/:id   整体保存（章节与块全量替换，简单可靠；块数有限，不需要增量协议）
 * DELETE /api/handouts/:id   删除讲义（级联删章节与块）
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

async function findOwnHandout(userId: string, id: string) {
    return prisma.handout.findFirst({
        where: { id, userId },
        include: {
            sections: {
                orderBy: { sortOrder: "asc" },
                include: { blocks: { orderBy: { sortOrder: "asc" } } },
            },
        },
    });
}

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const handout = await findOwnHandout(user.id, id);
    if (!handout) return notFound("HANDOUT_NOT_FOUND");
    const detail: HandoutDetailDto = {
        id: handout.id,
        name: handout.name,
        subjectId: handout.subjectId,
        gradeSemester: handout.gradeSemester,
        coverJson: handout.coverJson,
        createdAt: handout.createdAt.toISOString(),
        updatedAt: handout.updatedAt.toISOString(),
        sections: handout.sections.map((section) => ({
            id: section.id,
            title: section.title,
            sortOrder: section.sortOrder,
            blocks: section.blocks.map((block) => ({
                id: block.id,
                type: block.type as HandoutDetailDto["sections"][number]["blocks"][number]["type"],
                content: block.content,
                sortOrder: block.sortOrder,
            })),
        })),
    };
    return NextResponse.json(detail);
});

export const PATCH = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const existing = await prisma.handout.findFirst({ where: { id, userId: user.id }, select: { id: true } });
    if (!existing) return notFound("HANDOUT_NOT_FOUND");

    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return badRequest("HANDOUT_INVALID_INPUT");
    }
    const parsed = saveHandoutSchema.safeParse(body);
    if (!parsed.success) return badRequest("HANDOUT_INVALID_INPUT");

    await prisma.$transaction(async (tx) => {
        await tx.handout.update({
            where: { id },
            data: {
                ...(parsed.data.name ? { name: parsed.data.name } : {}),
                subjectId: parsed.data.subjectId ?? null,
                gradeSemester: parsed.data.gradeSemester ?? null,
                coverJson: parsed.data.coverJson ?? null,
            },
        });
        if (parsed.data.sections) {
            // 全量替换：先删旧章节（块级联删除），再按顺序重建
            await tx.handoutSection.deleteMany({ where: { handoutId: id } });
            let sectionOrder = 0;
            for (const section of parsed.data.sections) {
                const created = await tx.handoutSection.create({
                    data: { handoutId: id, title: section.title || "新章节", sortOrder: sectionOrder++ },
                });
                let blockOrder = 0;
                for (const block of section.blocks) {
                    await tx.handoutBlock.create({
                        data: { sectionId: created.id, type: block.type, content: block.content, sortOrder: blockOrder++ },
                    });
                }
            }
        }
    });

    const handout = await findOwnHandout(user.id, id);
    return NextResponse.json({ ok: true, updatedAt: handout?.updatedAt.toISOString() ?? null });
});

export const DELETE = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const result = await prisma.handout.deleteMany({ where: { id, userId: user.id } });
    if (result.count === 0) return notFound("HANDOUT_NOT_FOUND");
    return NextResponse.json({ ok: true });
});