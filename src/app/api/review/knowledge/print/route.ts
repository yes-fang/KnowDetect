import { NextResponse } from "next/server";
import { cleanStemText, extractStemNumber } from "@/lib/question/stem-text";
import { sizeBlanksByAnswer } from "@/lib/question/answer-blanks";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getKnowledgeExamplesBatch, getKnowledgeOverview } from "@/lib/review/knowledge-points";
import type { KnowledgeExample } from "@/lib/review/knowledge-points";
import { resolveFigures } from "@/lib/question/figures";
import { prisma } from "@/lib/prisma";

/**
 * GET /api/review/knowledge/print?quota=5
 *
 * 纸质复习单的数据：今日推送的知识点 + 每个知识点 2 道典型错题（只给题干，不给答案）。
 * 答案不进打印接口，避免被渲染到孩子那份纸上。
 */
const logger = createLogger("api:review:knowledge:print");

export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const { searchParams } = new URL(req.url);
        const raw = Number(searchParams.get("quota") ?? "5");
        const quota = Number.isFinite(raw) ? Math.min(10, Math.max(1, Math.round(raw))) : 5;

        const scope = searchParams.get("scope");
        const sessionId = searchParams.get("session");

        // 2026-12-19 复习改版：按「生成的一场复习」打印（快照里的题目，按知识点分组）
        if (sessionId) {
            const session = await prisma.reviewSession.findFirst({
                where: { id: sessionId, userId: user.id },
                include: { items: { orderBy: { position: "asc" } } },
            });
            if (!session) {
                return NextResponse.json({ error: "SESSION_NOT_FOUND" }, { status: 404 });
            }
            const groups = new Map<string, { knowledgePoint: string; subjectKey: string | null; errorCount: number; questions: unknown[] }>();
            for (const it of session.items) {
                const snap = JSON.parse(it.snapshotJson) as {
                    questionText: string;
                    sizedQuestionText: string;
                    answerText: string;
                    questionType: string | null;
                    figures?: unknown[];
                    cardText?: string;
                };
                const group = groups.get(it.knowledgePoint) ?? {
                    knowledgePoint: it.knowledgePoint,
                    subjectKey: it.subjectKey,
                    errorCount: 0,
                    questions: [],
                };
                group.errorCount += 1;
                group.questions.push({
                    id: it.id,
                    shortId: null,
                    knowledgePoints: null,
                    questionText: snap.cardText
                        ? `${snap.cardText}\n${snap.questionText ?? ""}`.trim()
                        : snap.questionText,
                    sizedQuestionText: snap.cardText
                        ? `${snap.cardText}\n${snap.sizedQuestionText ?? ""}`.trim()
                        : snap.sizedQuestionText,
                    questionType: snap.questionType,
                    answerLength: (snap.answerText ?? "").trim().length,
                    answerSegmentLengths: (snap.answerText ?? "")
                        .split(/[\/／;；,，\n]+/)
                        .map((seg) => seg.trim())
                        .filter(Boolean)
                        .map((seg) => seg.length),
                    figure: (snap.figures ?? [])[0] ?? null,
                    figures: snap.figures ?? [],
                });
                groups.set(it.knowledgePoint, group);
            }
            const items = Array.from(groups.values());
            const totalQuestions = items.reduce((sum, item) => sum + item.questions.length, 0);
            return NextResponse.json({
                quota: 0,
                scope: "session",
                sessionId: session.id,
                stats: { total: totalQuestions, mastered: 0, pending: totalQuestions },
                items,
            });
        }

        const toPrintQuestion = (example: KnowledgeExample) => {
            // 配图只取「题目自带的图」：figuresJson（多图）→ figureSvg（重绘）/ figureImageUrl（裁切配图）。
            // 绝不能用 originalImageUrl —— 那是孩子做错的原题照片，含笔迹，不属于题目内容。
            const figures = resolveFigures({
                figuresJson: example.figuresJson,
                figureImageUrl: example.figureImageUrl,
                figureSvg: example.figureSvg,
                figureScale: example.figureScale ?? 100,
                figureAlign: example.figureAlign ?? "center",
            }).map((figureItem) => ({
                kind: figureItem.imageUrl ? ("image" as const) : ("svg" as const),
                value: figureItem.imageUrl ?? figureItem.svg ?? "",
                scale: figureItem.scale,
                align: figureItem.align,
                layout: figureItem.layout ?? "below",
            })).filter((figureItem) => figureItem.value);
            return {
                id: example.id,
                shortId: example.shortId,
                knowledgePoints: ((example as unknown as { knowledgePoints?: string | null }).knowledgePoints ?? null),
                questionText: example.questionText ?? "",
                // 横线宽度与错题详情页统一：服务端直接给「按答案定宽后的题干」
                sizedQuestionText: sizeBlanksByAnswer(
                    // 先剥「第15题」这类大题号：否则 cleanStemText 会把「第15题」误判成文章标题包成 [第15题](#center)
                    cleanStemText(
                        // 题库里有些题号带星号（`*4.`），extractStemNumber 不认，单独剥一次，避免打印时「1. *4. 题干」双题号
                        extractStemNumber(example.questionText ?? "").rest.replace(/^\s*[*＊]\s*\d{1,2}\s*[.．、]\s*/, ""),
                    ),
                    example.answerText ?? "",
                ).replace(/\[([^\]\n]+)\]\(#center\)/g, "$1"),
                questionType: example.questionType ?? null,
                answerLength: (example.answerText ?? "").trim().length,
                answerSegmentLengths: (example.answerText ?? "")
                    .split(/[\/／;；,，\n]+/)
                    .map((seg) => seg.trim())
                    .filter(Boolean)
                    .map((seg) => seg.length),
                figure: figures[0] ?? null,
                figures,
            };
        };

        if (scope === "all") {
            // 全部错题复习单（自检/周末测用）：不受每日配额限制，按知识点分组，每题一个条目。
            const rows = await prisma.knowledgeMastery.findMany({
                where: { userId: user.id },
                orderBy: [{ subjectKey: "asc" }, { errorCount: "desc" }],
            });
            const allPoints = rows.map((row) => row.knowledgePoint);
            const allExamples = await getKnowledgeExamplesBatch(user.id, allPoints, 50);
            const allItems = rows
                .map((row) => ({
                    knowledgePoint: row.knowledgePoint,
                    subjectKey: row.subjectKey,
                    errorCount: row.errorCount,
                    questions: (allExamples.get(row.knowledgePoint) ?? []).map((example) => toPrintQuestion(example)),
                }))
                .filter((item) => item.questions.length > 0);
            const totalQuestions = allItems.reduce((sum, item) => sum + item.questions.length, 0);
            return NextResponse.json({
                quota: 0,
                scope: "all",
                stats: { total: totalQuestions, mastered: 0, pending: totalQuestions },
                items: allItems,
            });
        }

        const overview = await getKnowledgeOverview(user.id, quota);
        const exampleMap = await getKnowledgeExamplesBatch(
            user.id,
            overview.today.map((row) => row.knowledgePoint),
            2,
        );
        const items = overview.today.map((row) => {
                const examples = exampleMap.get(row.knowledgePoint) ?? [];
                return {
                    knowledgePoint: row.knowledgePoint,
                    subjectKey: row.subjectKey,
                    errorCount: row.errorCount,
                    questions: examples.map((example) => {
                        // 配图只取「题目自带的图」：figuresJson（多图）→ figureSvg（重绘）/ figureImageUrl（裁切配图）。
                        // 绝不能用 originalImageUrl —— 那是孩子做错的原题照片，含笔迹，不属于题目内容。
                        const figures = resolveFigures({
                            figuresJson: example.figuresJson,
                            figureImageUrl: example.figureImageUrl,
                            figureSvg: example.figureSvg,
                            figureScale: example.figureScale ?? 100,
                            figureAlign: example.figureAlign ?? "center",
                        }).map((figureItem) => ({
                            kind: figureItem.imageUrl ? ("image" as const) : ("svg" as const),
                            value: figureItem.imageUrl ?? figureItem.svg ?? "",
                            scale: figureItem.scale,
                            align: figureItem.align,
                            layout: figureItem.layout ?? "below",
                        })).filter((figureItem) => figureItem.value);
                        return {
                            id: example.id,
                            shortId: example.shortId,
                            // 这道题挂的全部知识点（题目只归一个板块，其余在这里标注）
                            knowledgePoints: ((example as unknown as { knowledgePoints?: string | null }).knowledgePoints ?? null),
                            questionText: example.questionText ?? "",
                            // 横线宽度与错题详情页统一：服务端直接给「按答案定宽后的题干」，
                            // 复习单不再自己估算（2026-12-19 用户：qjaDZd/boP9Mr 横线太短、两页不一致）
                            sizedQuestionText: sizeBlanksByAnswer(
                                cleanStemText(
                                    extractStemNumber(example.questionText ?? "").rest.replace(/^\s*[*＊]\s*\d{1,2}\s*[.．、]\s*/, ""),
                                ),
                                example.answerText ?? "",
                            ).replace(/\[([^\]\n]+)\]\(#center\)/g, "$1"),
                            // 只给题型判断用的字段，答案本身不返回；
                            // 但填空横线要按答案长度给宽度，所以给一个长度值
                            questionType: example.questionType ?? null,
                            answerLength: (example.answerText ?? "").trim().length,
                            // 一道题多个空时，按答案里的分隔符拆开，让每个横线用自己的答案长度，
                            // 避免「最高位是 __ 位」这种短答案也被撑成大横线
                            answerSegmentLengths: (example.answerText ?? "")
                                .split(/[\/／;；,，\n]+/)
                                .map((seg) => seg.trim())
                                .filter(Boolean)
                                .map((seg) => seg.length),
                            figure: figures[0] ?? null,
                            figures,
                        };
                    }),
                };
        });

        return NextResponse.json({
            quota,
            stats: overview.stats,
            items: items.filter((item) => item.questions.length > 0),
        });
    } catch (error) {
        logger.error({ error }, "Failed to build review print data");
        return internalError("REVIEW_PRINT_FAILED");
    }
});