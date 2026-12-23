import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import type { QuestionSnapshot } from "@/lib/handouts/types";

/**
 * POST /api/handouts/from-errors
 *
 * 一键把错题做成复习讲义：按学科（可选）取最近 N 道错题，生成一章题卡。
 * 题卡存的是快照，之后错题被改解析也不影响这份讲义。
 */
const logger = createLogger("api:handouts:from-errors");
export const dynamic = "force-dynamic";

const schema = z.object({
    name: z.string().trim().max(100).optional(),
    subjectId: z.string().max(40).nullish(),
    limit: z.number().int().min(1).max(50).default(15),
});

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return badRequest("HANDOUT_INVALID_INPUT");
    }
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) return badRequest("HANDOUT_INVALID_INPUT");
    const { name, subjectId, limit } = parsed.data;

    const errors = await prisma.errorItem.findMany({
        where: { userId: user.id, ...(subjectId ? { subjectId } : {}) },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: { id: true, shortId: true, questionText: true, answerText: true, analysis: true, subjectId: true, gradeSemester: true },
    });
    if (errors.length === 0) return badRequest("HANDOUT_NO_ERRORS");

    // 章节名带数量，方便一眼看出这份讲义覆盖多少题
    const title = name?.trim() || `错题复习 ${new Date().toLocaleDateString()}`;
    const sectionTitle = `错题复习（${errors.length} 题）`;

    const handout = await prisma.handout.create({
        data: {
            userId: user.id,
            name: title,
            subjectId: subjectId ?? errors[0]?.subjectId ?? null,
            gradeSemester: errors[0]?.gradeSemester ?? null,
            sections: {
                create: [{
                    title: sectionTitle,
                    sortOrder: 0,
                    blocks: {
                        create: errors.map((item, index) => {
                            const snapshot: QuestionSnapshot = {
                                source: "error",
                                id: item.id,
                                label: item.shortId,
                                stem: item.questionText ?? "",
                                answer: item.answerText,
                                analysis: item.analysis,
                            };
                            return { type: "question", content: JSON.stringify(snapshot), sortOrder: index };
                        }),
                    },
                }],
            },
        },
        select: { id: true },
    });

    logger.info({ handoutId: handout.id, questions: errors.length, subjectId }, "Handout created from errors");
    return NextResponse.json({ id: handout.id, questionCount: errors.length }, { status: 201 });
});