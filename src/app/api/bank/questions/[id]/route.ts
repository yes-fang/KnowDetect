import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

/**
 * GET /api/bank/questions/:id — 题库单题详情
 *
 * 题库列表之前点不开，就是因为没有这个接口/页面。
 * 这里一并把来源书名（导入任务文件名）带出来，供列表与详情显示来源标签。
 */

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const question = await prisma.bankQuestion.findFirst({
        where: { id, userId: user.id },
        select: {
            id: true,
            subjectKey: true,
            gradeSemester: true,
            questionText: true,
            optionsJson: true,
            blanksJson: true,
            figuresJson: true,
            structureVer: true,
            answerText: true,
            analysis: true,
            questionType: true,
            difficulty: true,
            figureSvg: true,
            figureImageUrl: true,
            sourceImageUrl: true,
            sourceLabel: true,
            importJobId: true,
            pageIndex: true,
            status: true,
            answerSource: true,
            createdAt: true,
            updatedAt: true,
        },
    });
    if (!question) return notFound("BANK_QUESTION_NOT_FOUND");

    let sourceName: string | null = null;
    if (question.importJobId) {
        const job = await prisma.bankImportJob.findUnique({
            where: { id: question.importJobId },
            select: { fileName: true },
        });
        sourceName = job?.fileName ? job.fileName.replace(/\.pdf$/i, "") : null;
    }

    // 知识点标签
    const links = await prisma.bankTagLink.findMany({ where: { questionId: id }, select: { tagId: true } });
    const tagRows = links.length > 0
        ? await prisma.knowledgeTag.findMany({ where: { id: { in: links.map((link) => link.tagId) } }, select: { name: true } })
        : [];

    return NextResponse.json({
        ...question,
        // 原图 data URL 可能很大，列表不传；详情页按需
        sourceImageUrl: question.sourceImageUrl && question.sourceImageUrl.length < 700_000 ? question.sourceImageUrl : null,
        sourceName,
        tags: tagRows.map((tag) => tag.name),
    });
});

/**
 * DELETE /api/bank/questions/:id
 * 删除一道题（只删自己的）；标签关联一并清掉，避免留下孤儿数据。
 */
export const DELETE = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const question = await prisma.bankQuestion.findFirst({ where: { id, userId: user.id }, select: { id: true } });
    if (!question) return notFound("BANK_QUESTION_NOT_FOUND");

    await prisma.bankTagLink.deleteMany({ where: { questionId: id } });
    await prisma.bankQuestion.delete({ where: { id } });
    return NextResponse.json({ ok: true });
});
