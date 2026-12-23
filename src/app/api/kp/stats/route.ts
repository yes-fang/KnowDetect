/**
 * 知识网统计 API
 * GET /api/kp/stats —— 知识点数量、先修关系、错题挂载与归因覆盖情况
 */

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withUser } from '@/lib/api-handler';
import { createLogger } from '@/lib/logger';

const logger = createLogger('api:kp:stats');

export const dynamic = 'force-dynamic';

function toNum(v: unknown): number {
    if (typeof v === 'bigint') return Number(v);
    if (typeof v === 'number') return v;
    return Number(v ?? 0);
}

export const GET = withUser(async () => {
    try {
        const [tags, edgesRows, linkRows, itemCount, attrRows, strongRows, subjectRows] = await Promise.all([
            prisma.knowledgeTag.count({ where: { code: { startsWith: 'KP-' } } }),
            prisma.$queryRaw<{ n: unknown }[]>`SELECT COUNT(*) AS n FROM KpPrereq`,
            prisma.$queryRaw<{ n: unknown }[]>`SELECT COUNT(DISTINCT B) AS n FROM _ErrorItemToKnowledgeTag`,
            prisma.errorItem.count(),
            prisma.$queryRaw<{ n: unknown }[]>`SELECT COUNT(*) AS n FROM ErrorAttribution a INNER JOIN ErrorItem e ON e.id = a.itemId WHERE (a.behavior IS NOT NULL AND trim(a.behavior) != '') OR (a.ecode IS NOT NULL AND trim(a.ecode) != '')`,
            prisma.$queryRaw<{ n: unknown }[]>`SELECT COUNT(*) AS n FROM ErrorAttribution a INNER JOIN ErrorItem e ON e.id = a.itemId WHERE a.confidence >= 0.6 AND (a.behavior IS NOT NULL AND trim(a.behavior) != '')`,
            prisma.$queryRaw<{ subject: string; nodes: unknown; items: unknown }[]>`
                SELECT t.subject AS subject,
                       COUNT(DISTINCT t.id) AS nodes,
                       COUNT(DISTINCT l.A) AS items
                FROM KnowledgeTag t
                LEFT JOIN _ErrorItemToKnowledgeTag l ON l.B = t.id
                WHERE t.code LIKE 'KP-%'
                GROUP BY t.subject
                ORDER BY t.subject`,
        ]);

        return NextResponse.json({
            tags,
            prereqEdges: toNum(edgesRows[0]?.n),
            tagsInUse: toNum(linkRows[0]?.n),
            errorItems: itemCount,
            attributed: toNum(attrRows[0]?.n),
            confident: toNum(strongRows[0]?.n),
            bySubject: subjectRows.map((row) => ({
                subject: row.subject,
                nodes: toNum(row.nodes),
                items: toNum(row.items),
            })),
        });
    } catch (error) {
        logger.error({ error }, 'Error fetching kp stats');
        return NextResponse.json({ error: 'Failed to fetch kp stats' }, { status: 500 });
    }
});