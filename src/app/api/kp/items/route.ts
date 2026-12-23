/**
 * 知识点下的错题集合 API
 * GET /api/kp/items?tagId=xxx&limit=50
 * 右侧面板下半部分用：标题、错因、置信度、作答原文
 */

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withUser } from '@/lib/api-handler';
import { createLogger } from '@/lib/logger';

const logger = createLogger('api:kp:items');

export const dynamic = 'force-dynamic';

const ERROR_NAMES: Record<string, string> = {
    E1: '知识缺漏',
    E2: '概念不清',
    E3: '方法不当',
    E4: '计算错误',
    E5: '审题失误',
    E6: '表达不规范',
    E7: '迁移失败',
    E8: '习惯问题',
    E9: '其他',
};

/** 把 AI 输出里的 LaTeX 转成可读纯文本（列表只做摘要，不需要排版公式） */
function plainText(input: string): string {
    return input
        .replace(/\$\$?/g, '')
        .replace(/\\times|\\cdot/g, '×')
        .replace(/\\div/g, '÷')
        .replace(/\\leq|\\le/g, '≤')
        .replace(/\\geq|\\ge/g, '≥')
        .replace(/\\neq|\\ne/g, '≠')
        .replace(/\\pm/g, '±')
        .replace(/\\circ/g, '°')
        .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
        .replace(/\\(?:text|mathrm|mathbf|overline|underline)\{([^{}]*)\}/g, '$1')
        .replace(/\\left|\\right|\\quad|\\qquad|\\[,;!]/g, '')
        .replace(/\\[()\[\]]/g, '')
        .replace(/[{}]/g, '')
        .replace(/\\[a-zA-Z]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

interface ItemRow {
    id: string;
    shortId: string | null;
    questionText: string | null;
    wrongAnswerText: string | null;
    questionType: string | null;
    masteryLevel: number | null;
    createdAt: unknown;
    ecode: string | null;
    behavior: string | null;
    confidence: unknown;
}

export const GET = withUser(async (req) => {
    try {
        const url = new URL(req.url);
        const tagId = url.searchParams.get('tagId');
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50), 1), 200);
        if (!tagId) {
            return NextResponse.json({ error: 'tagId is required' }, { status: 400 });
        }

        const rows = await prisma.$queryRaw<ItemRow[]>`
            SELECT e.id AS id,
                   e.shortId AS shortId,
                   e.questionText AS questionText,
                   e.wrongAnswerText AS wrongAnswerText,
                   e.questionType AS questionType,
                   e.masteryLevel AS masteryLevel,
                   e.createdAt AS createdAt,
                   a.ecode AS ecode,
                   a.behavior AS behavior,
                   a.confidence AS confidence
            FROM _ErrorItemToKnowledgeTag l
            JOIN ErrorItem e ON e.id = l.A
            LEFT JOIN ErrorAttribution a ON a.itemId = e.id
            WHERE l.B = ${tagId}
            ORDER BY e.createdAt DESC
            LIMIT ${limit}`;

        const totalRow = await prisma.$queryRaw<{ n: unknown }[]>`
            SELECT COUNT(*) AS n FROM _ErrorItemToKnowledgeTag WHERE B = ${tagId}`;

        return NextResponse.json({
            tagId,
            total: Number(totalRow[0]?.n ?? 0),
            items: rows.map((row) => ({
                id: row.id,
                shortId: row.shortId ?? row.id.slice(0, 6),
                question: plainText(row.questionText ?? ''),
                wrongAnswer: plainText(row.wrongAnswerText ?? ''),
                questionType: row.questionType ?? '',
                masteryLevel: row.masteryLevel ?? 0,
                createdAt: row.createdAt ? String(row.createdAt) : '',
                ecode: row.ecode ?? '',
                behavior: row.behavior ?? (row.ecode ? (ERROR_NAMES[row.ecode] ?? '') : ''),
                confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
            })),
        });
    } catch (error) {
        logger.error({ error }, 'Error fetching kp items');
        return NextResponse.json({ error: 'Failed to fetch kp items' }, { status: 500 });
    }
});