import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { HANDOUT_BLOCK_TYPES } from "@/lib/handouts/types";

/**
 * POST /api/handouts/import
 *
 * 导入 `.handout.json`（本应用的导出格式）。校验按导出结构的超集做，容忍旧版本缺字段。
 */
const importSchema = z.object({
    format: z.string().optional(),
    version: z.number().optional(),
    name: z.string().trim().min(1).max(100),
    subjectId: z.string().max(40).nullish(),
    gradeSemester: z.string().max(40).nullish(),
    sections: z.array(z.object({
        title: z.string().trim().max(100).default("新章节"),
        blocks: z.array(z.object({
            type: z.enum(HANDOUT_BLOCK_TYPES),
            content: z.string().max(4 * 1024 * 1024).default(""),
        })).max(200).default([]),
    })).max(60).default([]),
});

export const dynamic = "force-dynamic";

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return badRequest("HANDOUT_IMPORT_INVALID_JSON");
    }
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) return badRequest("HANDOUT_IMPORT_INVALID_SHAPE");
    const data = parsed.data;

    const created = await prisma.handout.create({
        data: {
            userId: user.id,
            name: data.name,
            subjectId: data.subjectId ?? null,
            gradeSemester: data.gradeSemester ?? null,
            sections: {
                create: (data.sections.length > 0 ? data.sections : [{ title: "第一讲", blocks: [] }]).map((section, sectionIndex) => ({
                    title: section.title || "新章节",
                    sortOrder: sectionIndex,
                    blocks: {
                        create: section.blocks.map((block, blockIndex) => ({
                            type: block.type,
                            content: block.content,
                            sortOrder: blockIndex,
                        })),
                    },
                })),
            },
        },
        select: { id: true },
    });
    return NextResponse.json({ id: created.id }, { status: 201 });
});