import "server-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notFound, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { buildHandoutDocx } from "@/lib/handouts/to-docx";

/**
 * GET /api/handouts/:id/docx
 *
 * 导出 Word（.docx）：A4 排版、正文只出题干、答案收进文末「参考答案」。
 * 与打印页同一份内容口径，方便发给老师或打印店。
 */
const logger = createLogger("api:handouts:docx");
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const handout = await prisma.handout.findFirst({
        where: { id, userId: user.id },
        include: {
            sections: { orderBy: { sortOrder: "asc" }, include: { blocks: { orderBy: { sortOrder: "asc" } } } },
        },
    });
    if (!handout) return notFound("HANDOUT_NOT_FOUND");

    try {
        const buffer = await buildHandoutDocx({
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
                    type: block.type as "text" | "question" | "image" | "pagebreak",
                    content: block.content,
                    sortOrder: block.sortOrder,
                })),
            })),
        });
        const fileName = `${handout.name.replace(/[\\/:*?"<>|]/g, "_")}.docx`;
        return new NextResponse(new Uint8Array(buffer), {
            headers: {
                "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
            },
        });
    } catch (error) {
        logger.error({ error, handoutId: id }, "Handout docx export failed");
        return internalError("HANDOUT_DOCX_FAILED");
    }
});