import { NextResponse } from 'next/server';
import { internalError } from '@/lib/api-errors';
import { withUser } from '@/lib/api-handler';
import type { AuthenticatedContext } from '@/lib/api-handler';
import { createLogger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { DEFAULT_QUESTION_DUPLICATE_THRESHOLD, duplicateMatchScore } from '@/lib/question/question-identity';

const logger = createLogger('api:error-items:scan-duplicates');

export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        const rows = await prisma.errorItem.findMany({
            where: { userId: user.id },
            select: { id: true, shortId: true, questionText: true, subject: { select: { name: true } } },
            orderBy: { createdAt: 'asc' },
        });
        const threshold = user.questionDuplicateThreshold ?? DEFAULT_QUESTION_DUPLICATE_THRESHOLD;
        const pairs = [];
        for (let i = 0; i < rows.length; i++) {
            const textA = rows[i].questionText?.trim() || '';
            if (!textA) continue;
            for (let j = i + 1; j < rows.length; j++) {
                const textB = rows[j].questionText?.trim() || '';
                if (!textB) continue;
                const score = duplicateMatchScore(textA, textB, threshold);
                if (score === null) continue;
                pairs.push({
                    aId: rows[i].id, bId: rows[j].id,
                    aShort: rows[i].shortId, bShort: rows[j].shortId,
                    aText: textA.slice(0, 120), bText: textB.slice(0, 120),
                    subject: rows[i].subject?.name ?? null,
                    similarity: Math.round(score * 100) / 100,
                });
            }
        }
        return NextResponse.json({ total: rows.length, threshold, pairs });
    } catch (error) {
        logger.error({ error }, '重复扫描失败');
        return internalError('Failed to scan duplicates');
    }
});
