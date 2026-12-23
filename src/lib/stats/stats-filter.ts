import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

/** 重复导入产生的记录不计入练习统计 */
export const EXCLUDE_DUPLICATE_IMPORT = { source: { not: 'duplicate_import' } } satisfies Prisma.PracticeRecordWhereInput;

/**
 * 练习正确率统计专用：额外排除作业批改首次做错（source='homework'）。
 *
 * 为什么：homework 记录是「批改作业当场记下的首次做错」，它代表「作业做错了」，
 * 不是孩子主动做练习的成绩。若算进「练习正确率」，只批改作业不主动练习的孩子正确率会被拉成接近 0，误导家长。
 * 注意：热力图(activity)/薄弱知识点(weak-tags)/反复错题(repeated-mistakes) 仍包含 homework——
 * 批改作业本身是学习活动，作业错题也确实是薄弱点与反复错题来源。只有「练习成绩」这一口径排除。
 */
export const EXCLUDE_NON_PRACTICE_FOR_RATE = { source: { notIn: ['duplicate_import', 'homework'] } } satisfies Prisma.PracticeRecordWhereInput;

/**
 * 校验 subjectId 是否属于当前用户；不属于时返回 null（当作未筛选）。
 */
export async function resolveStatsSubjectId(
    userId: string,
    subjectIdParam: string | null,
): Promise<{ id: string; name: string } | null> {
    if (!subjectIdParam) return null;
    const subject = await prisma.subject.findFirst({
        where: { id: subjectIdParam, userId },
        select: { id: true, name: true },
    });
    return subject;
}

/**
 * 练习统计的学科筛选条件：
 * 关联错题属于该学科，或没有关联错题但学科快照等于该学科名称。
 */
export function practiceSubjectWhere(
    subjectId: string,
    subjectName: string,
): Prisma.PracticeRecordWhereInput {
    return {
        OR: [
            { errorItem: { subjectId } },
            { errorItem: null, subject: subjectName },
        ],
    };
}
