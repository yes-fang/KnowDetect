import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { getAIService } from "@/lib/ai";
import type { QuestionSnapshot } from "@/lib/handouts/types";
import { studentVisibleWhere } from "@/lib/bank/quality";

/**
 * POST /api/handouts/:id/generate
 *
 * 「生成一章」：按学科/年级从题库挑 N 道题组成新章节；
 * 可选让 AI 写 2–3 句导语（chatWithContext，失败就跳过，不阻断生成）。
 *
 * 只选已有题目、不凭空造题——题库空着时直接报错，避免生成空壳讲义。
 */
const logger = createLogger("api:handouts:generate");
export const dynamic = "force-dynamic";

const schema = z.object({
    sectionTitle: z.string().trim().max(100).optional(),
    subjectKey: z.string().max(20).optional(),
    gradeSemester: z.string().max(40).optional(),
    count: z.number().int().min(1).max(20).default(6),
    withIntro: z.boolean().default(true),
});

type RouteContext = { params: Promise<{ id: string }> };

export const POST = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const handout = await prisma.handout.findFirst({
        where: { id, userId: user.id },
        include: { sections: { select: { id: true, sortOrder: true }, orderBy: { sortOrder: "desc" }, take: 1 } },
    });
    if (!handout) return notFound("HANDOUT_NOT_FOUND");

    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return badRequest("HANDOUT_INVALID_INPUT");
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) return badRequest("HANDOUT_INVALID_INPUT");
    const options = parsed.data;

    const subjectKey = options.subjectKey || handout.subjectId || undefined;
    const gradeSemester = options.gradeSemester || handout.gradeSemester || undefined;

    const questions = await prisma.bankQuestion.findMany({
        where: {
            userId: user.id,
            ...(subjectKey ? { subjectKey } : {}),
            ...(gradeSemester ? { gradeSemester: { contains: gradeSemester } } : {}),
            status: "approved",
            ...studentVisibleWhere(),
        },
        orderBy: { createdAt: "desc" },
        take: options.count,
        select: { id: true, questionText: true, answerText: true, analysis: true, questionType: true },
    });
    if (questions.length === 0) {
        return badRequest("HANDOUT_GENERATE_NO_QUESTIONS");
    }

    // 可选导语：只有模型能写；失败只记日志，不影响章节生成
    let intro: string | null = null;
    if (options.withIntro) {
        try {
            // AiCallKind 是封闭联合，不能自造 "handout"；导语属"重写/讲解"类，用 reanswer 计额度
            const ai = await getAIService({ userId: user.id, kind: "reanswer" });
            if (ai.chatWithContext) {
                const summary = questions.map((question, index) => `${index + 1}. ${question.questionText.slice(0, 40)}`).join("\n");
                intro = await ai.chatWithContext(
                    "你是小学数学老师，为讲义写一段 2~3 句的章节导语：说明这一章练什么、需要注意什么。只输出导语正文，不要标题、不要 Markdown 语法。",
                    [{ role: "user", content: `章节名：${options.sectionTitle ?? "本节练习"}\n题目：\n${summary}` }],
                );
                intro = intro.trim().slice(0, 400) || null;
            }
        } catch (error) {
            logger.warn({ error, handoutId: id }, "Handout intro generation failed");
            intro = null;
        }
    }

    const nextOrder = (handout.sections[0]?.sortOrder ?? -1) + 1;
    const sectionTitle = options.sectionTitle?.trim() || `第${nextOrder + 1}讲`;

    const section = await prisma.handoutSection.create({
        data: {
            handoutId: id,
            title: sectionTitle,
            sortOrder: nextOrder,
            blocks: {
                create: [
                    ...(intro ? [{ type: "text", content: intro, sortOrder: 0 }] : []),
                    ...questions.map((question, index) => {
                        const snapshot: QuestionSnapshot = {
                            source: "bank",
                            id: question.id,
                            label: question.questionType,
                            stem: question.questionText,
                            answer: question.answerText,
                            analysis: question.analysis,
                        };
                        return {
                            type: "question",
                            content: JSON.stringify(snapshot),
                            sortOrder: (intro ? 1 : 0) + index,
                        };
                    }),
                ],
            },
        },
        select: { id: true, title: true },
    });

    await prisma.handout.update({ where: { id }, data: { updatedAt: new Date() } });
    logger.info({ handoutId: id, sectionId: section.id, questions: questions.length, intro: !!intro }, "Handout section generated");

    return NextResponse.json({
        sectionId: section.id,
        title: section.title,
        questionCount: questions.length,
        introGenerated: !!intro,
    }, { status: 201 });
});