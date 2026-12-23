import { NextResponse } from 'next/server';
import { z } from 'zod';
import { badRequest, internalError, notFound, validationError } from '@/lib/api-errors';
import { withUser } from '@/lib/api-handler';
import type { AuthenticatedContext } from '@/lib/api-handler';
import { createLogger } from '@/lib/logger';
import { DEFAULT_QUESTION_DUPLICATE_THRESHOLD, duplicateMatchScore } from '@/lib/question/question-identity';
import { runSerializedTransaction } from '@/lib/db-write-queue';
import { syncItemSchedule } from '@/lib/review/schedule-store';

const logger = createLogger('api:error-items:merge');
const schema = z.object({ intoId: z.string().min(1), dupId: z.string().min(1) }).refine((d) => d.intoId !== d.dupId, { message: '同一道题不能合并自身' });

/**
 * 把「重复题 dupId」合并进「保留题 intoId」。
 *
 * 2026-11-17 重构：
 * - 原来先单独 INSERT 一条 PracticeRecord、再开第二个事务删除，两步之间失败会留下
 *   「记录已挂到保留题、重复题还在」的半成品，重试还会再插一条；
 * - 原来用 $executeRawUnsafe 手写表名/列名（含隐式多对多表），绕过 Prisma 类型检查；
 * - 现在整段放进一个 runSerializedTransaction（SQLite 写队列 + 冲突重试），
 *   并把 dup 的知识标签接到保留题上、把 dup 的练习记录改指向保留题（不再级联丢失）。
 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = schema.safeParse(await req.json());
        if (!parsed.success) return validationError('Invalid merge request', parsed.error.issues);
        const { intoId, dupId } = parsed.data;
        const threshold = user.questionDuplicateThreshold ?? DEFAULT_QUESTION_DUPLICATE_THRESHOLD;

        const outcome = await runSerializedTransaction(async (tx) => {
            const into = await tx.errorItem.findUnique({
                where: { id: intoId, userId: user.id },
                select: { id: true, shortId: true, questionText: true, tags: { select: { id: true } } },
            });
            const dup = await tx.errorItem.findUnique({
                where: { id: dupId, userId: user.id },
                select: {
                    id: true,
                    shortId: true,
                    userId: true,
                    subjectId: true,
                    questionText: true,
                    answerText: true,
                    wrongAnswerText: true,
                    originalImageUrl: true,
                    createdAt: true,
                    tags: { select: { id: true } },
                },
            });
            if (!into || !dup) return { kind: 'notFound' as const };
            if (duplicateMatchScore(into.questionText ?? '', dup.questionText ?? '', threshold) === null) {
                return { kind: 'invalid' as const };
            }

            // 1) 留一条「这次重复做错」的溯源记录（保留 dup 的题干/答案/错图）
            await tx.practiceRecord.create({
                data: {
                    userId: dup.userId,
                    errorItemId: into.id,
                    subject: dup.subjectId,
                    result: 'wrong',
                    isCorrect: false,
                    source: 'duplicate_merge',
                    questionText: dup.questionText,
                    answerText: dup.answerText,
                    wrongAnswerText: dup.wrongAnswerText,
                    originalImageUrl: dup.originalImageUrl,
                    createdAt: dup.createdAt,
                },
            });

            // 2) dup 的练习历史改指向保留题（以前删除 dup 会级联删掉这些历史）
            await tx.practiceRecord.updateMany({
                where: { errorItemId: dup.id },
                data: { errorItemId: into.id },
            });

            // 3) dup 的知识标签并入保留题（以前是直接删掉关联）
            const intoTagIds = new Set(into.tags.map((tag) => tag.id));
            const addTags = dup.tags.filter((tag) => !intoTagIds.has(tag.id)).map((tag) => ({ id: tag.id }));
            if (addTags.length > 0) {
                await tx.errorItem.update({ where: { id: into.id }, data: { tags: { connect: addTags } } });
            }

            // 4) 作业条目改指向保留题，然后删除重复题（隐式多对多关联由 Prisma 清理）
            await tx.homeworkItem.updateMany({
                where: { errorItemId: dup.id },
                data: { errorItemId: into.id },
            });
            await tx.errorItem.delete({ where: { id: dup.id } });

            return { kind: 'ok' as const, intoShort: into.shortId, dupShort: dup.shortId, movedTags: addTags.length };
        });

        if (outcome.kind === 'notFound') return notFound('题目不存在');
        if (outcome.kind === 'invalid') return badRequest('两道题按当前判重并非重复，拒绝合并');

        // 合并会给保留题新增一条「又做错」记录，到期时间要跟着重算
        await syncItemSchedule(intoId);

        logger.info({ intoId, dupId, movedTags: outcome.movedTags }, 'merged duplicate into');
        return NextResponse.json({ ok: true, intoShort: outcome.intoShort, dupShort: outcome.dupShort });
    } catch (error) {
        logger.error({ error }, '合并重复错题失败');
        return internalError('Failed to merge');
    }
});
