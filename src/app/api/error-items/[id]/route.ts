import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { forbidden, notFound, badRequest, validationError, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { resolveOrCreateTags, inferTagScope } from "@/lib/tags/tag-resolver";
import { normalizeMistakeStatusForSave } from "@/lib/question/mistake-status";
import { getDefaultPaperLevelGroupId } from "@/lib/paper-level";
import { isValidFigureAlign, isValidFigureScale } from "@/lib/figure-scale";
import { updateErrorItemSchema } from "@/lib/schemas/error-items";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { enqueueAttributionEvent } from "@/lib/attribution/enqueue";
import { parseFiguresJson } from "@/lib/question/figures";

const logger = createLogger('api:error-items:id');

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const errorItem = await prisma.errorItem.findUnique({
            where: {
                id: id,
            },
            include: {
                subject: true,
                tags: true, // 包含标签关联
            },
        });

        if (!errorItem) {
            return notFound("Item not found");
        }

        // Ensure the user owns this item
        if (errorItem.userId !== user.id) {
            return forbidden("Not authorized to access this item");
        }

        /* 归因（12 类行为 + E 编号）：ErrorAttribution 表没有 Prisma model，用原生 SQL 取一条。
           列名是 itemId（历史表结构），不是 errorItemId —— 写错会让查询抛异常、被 catch 吞掉，
           页面上就永远看不到 E 编号分类（用户 2026-11-27 反馈「错因做错了、没有 12 类」的真因）。 */
        const attributionRows = await prisma.$queryRawUnsafe<
            { behavior: string | null; ecode: string | null; confidence: number | null; evidence: string | null }[]
        >(`SELECT behavior, ecode, confidence, evidence FROM "ErrorAttribution" WHERE "itemId" = ? LIMIT 1`, id)
            .catch((error: unknown) => {
                logger.warn({ error, id }, 'Load attribution failed');
                return [];
            });

        return NextResponse.json({ ...errorItem, attribution: attributionRows[0] ?? null });
    } catch (error) {
        logger.error({ error }, 'Error fetching item');
        return internalError("Failed to fetch error item");
    }
});

export const PUT = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const parsed = updateErrorItemSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid request body", parsed.error.issues);
        }
        const { knowledgePoints, gradeSemester, paperLevel, questionText, answerText, analysis, subjectId,  wrongAnswerText, mistakeAnalysis, mistakeStatus, geogebraCommands, difficultyStars, questionType } = parsed.data;
        const { figureScale, figureAlign, reviewed, figuresJson, figureImageUrl, figureSvg } = parsed.data;
        if (figureScale !== undefined && !isValidFigureScale(figureScale)) {
            return badRequest("figureScale must be an integer from 10 to 200");
        }
        if (figureAlign !== undefined && !isValidFigureAlign(figureAlign)) {
            return badRequest("figureAlign must be left, center, or right");
        }
        // 难度星级：1~5 的整数，null 表示清除
        if (difficultyStars !== undefined && difficultyStars !== null
            && !(Number.isInteger(difficultyStars) && difficultyStars >= 1 && difficultyStars <= 5)) {
            return badRequest("difficultyStars must be an integer from 1 to 5");
        }
        // 题型：null 或空串表示清除，无法识别时返回 400
        let normalizedQuestionType: string | null | undefined;
        if (questionType !== undefined) {
            if (questionType === null || questionType.trim() === '') {
                normalizedQuestionType = null;
            } else {
                const normalized = normalizeQuestionType(questionType);
                if (!normalized) {
                    return badRequest("Invalid questionType");
                }
                normalizedQuestionType = normalized;
            }
        }

        const errorItem = await prisma.errorItem.findUnique({
            where: { id },
            include: { subject: true },
        });

        if (!errorItem) {
            return notFound("Item not found");
        }

        if (errorItem.userId !== user.id) {
            return forbidden("Not authorized to update this item");
        }

        // 构建更新数据
        const updateData: Prisma.ErrorItemUncheckedUpdateInput = {};
        if (figureScale !== undefined) updateData.figureScale = figureScale;
        if (figureAlign !== undefined) updateData.figureAlign = figureAlign;
        if (figuresJson !== undefined) updateData.figuresJson = figuresJson;
        if (figureImageUrl !== undefined) {
            updateData.figureImageUrl = figureImageUrl;
            // 手工上传/裁剪配图时把旧 AI SVG 清掉：避免「只读 figureSvg」的界面（批改预览、试卷等）
            // 继续显示 AI 生成的图，看起来像是用户的替换被回滚了
            if (figureSvg === undefined && figureImageUrl) updateData.figureSvg = null;
        }
        if (figureSvg !== undefined) updateData.figureSvg = figureSvg;
        // 「是否还有配图」按更新后的最终状态重算：删空 figuresJson + figureSvg + figureImageUrl 后
        // 必须落成 false，否则界面上仍会显示「含配图」/渲染回填（2026-11-16 用户报 RkgQhM）。
        if (figuresJson !== undefined || figureSvg !== undefined || figureImageUrl !== undefined) {
            const finalFiguresJson = figuresJson !== undefined ? figuresJson : errorItem.figuresJson;
            const finalFigureSvg = figureSvg !== undefined ? figureSvg : errorItem.figureSvg;
            const finalFigureImageUrl = figureImageUrl !== undefined ? figureImageUrl : errorItem.figureImageUrl;
            updateData.hasFigure = parseFiguresJson(finalFiguresJson).length > 0
                || Boolean(finalFigureSvg)
                || Boolean(finalFigureImageUrl);
        }
        if (gradeSemester !== undefined) updateData.gradeSemester = gradeSemester;
        if (paperLevel !== undefined) {
            if (paperLevel !== null) {
                const group = await prisma.paperGroup.findFirst({
                    where: { id: paperLevel, userId: user.id, isActive: true },
                    select: { id: true },
                });
                if (!group) {
                    return badRequest("Invalid paperLevel");
                }
            }
            updateData.paperLevel = paperLevel;
        } else if (!errorItem.paperLevel) {
            const defaultPaperLevel = await getDefaultPaperLevelGroupId(user.id, difficultyStars);
            if (defaultPaperLevel) updateData.paperLevel = defaultPaperLevel;
        }
        if (questionText !== undefined) updateData.questionText = questionText;
        if (answerText !== undefined) updateData.answerText = answerText;
        if (analysis !== undefined) updateData.analysis = analysis;
        if (wrongAnswerText !== undefined) updateData.wrongAnswerText = wrongAnswerText || null;
        if (mistakeAnalysis !== undefined) updateData.mistakeAnalysis = mistakeAnalysis || null;
        if (subjectId !== undefined) {
            // 验证目标错题本存在且属于该用户
            const targetSubject = await prisma.subject.findUnique({ where: { id: subjectId } });
            if (!targetSubject || targetSubject.userId !== user.id) {
                return forbidden("Not authorized to move to this notebook");
            }
            updateData.subjectId = subjectId === "" ? null : subjectId;
        }
        if (mistakeStatus !== undefined || wrongAnswerText !== undefined || mistakeAnalysis !== undefined) {
            const nextWrongAnswerText = wrongAnswerText !== undefined ? wrongAnswerText : errorItem.wrongAnswerText;
            // 只改错因分析或错误解答时沿用原作答状态
            updateData.mistakeStatus = normalizeMistakeStatusForSave(
                mistakeStatus !== undefined ? mistakeStatus : errorItem.mistakeStatus,
                nextWrongAnswerText
            );
        }
        if (geogebraCommands !== undefined) updateData.geogebraCommands = geogebraCommands || null;
        if (difficultyStars !== undefined) updateData.difficultyStars = difficultyStars;
        if (normalizedQuestionType !== undefined) updateData.questionType = normalizedQuestionType;
        // 人工审核：true 记录审核时间（已审核），false 清空（待审核）
        if (reviewed !== undefined) updateData.reviewedAt = reviewed ? new Date() : null;

        logger.info({ id }, 'Updating error item');

        // 将「解析标签 + 更新错题记录（含标签 set/connect）」放入同一事务，保证中途失败不会留下新建的孤立标签或半更新状态
        const updated = await prisma.$transaction(async (tx) => {
            // 处理 knowledgePoints (标签)
            if (knowledgePoints !== undefined) {
                const tagNames: string[] = Array.isArray(knowledgePoints)
                    ? knowledgePoints
                    : typeof knowledgePoints === 'string'
                        ? JSON.parse(knowledgePoints)
                        : [];

                // 推断学科和标签体系
                const { subjectKey, tagSet } = inferTagScope(errorItem.subject);

                // gradeSemester 上下文取法保持原逻辑：请求中提供的优先，否则用错题已有的
                const contextGrade = gradeSemester !== undefined ? gradeSemester : errorItem.gradeSemester;

                const tagConnections = await resolveOrCreateTags(tx, {
                    userId: user.id,
                    tagNames,
                    subjectKey,
                    tagSet,
                    gradeSemester: contextGrade,
                });

                // 更新标签关联: 先断开所有，再连接新的
                updateData.tags = {
                    set: [], // 先清空
                    connect: tagConnections,
                };

                // 保留旧字段兼容
                updateData.knowledgePoints = JSON.stringify(tagNames);
            }

            const updatedItem = await tx.errorItem.update({
                where: { id },
                data: updateData,
                include: { tags: true },
            });
            // 题干/作答/答案/解析变化会让旧归因失效（尤其原来「待补作答」的题补录错答后）：
            // 同事务排一次归因事件，由 outbox consumer 幂等覆盖 ErrorAttribution。
            const nextQuestionText = questionText !== undefined ? questionText : errorItem.questionText;
            const attributionAffected = questionText !== undefined
                || answerText !== undefined
                || analysis !== undefined
                || wrongAnswerText !== undefined;
            if (attributionAffected && nextQuestionText?.trim()) {
                await enqueueAttributionEvent(tx, id, user.id);
            }
            return updatedItem;
        });

        return NextResponse.json(updated);
    } catch (error) {
        logger.error({ error }, 'Error updating item');
        return internalError("Failed to update error item");
    }
});
