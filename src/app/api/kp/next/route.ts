/**
 * 学习路径 API
 * GET /api/kp/next?subject=math&limit=12
 *
 * 按「先补前置 → 巩固 → 推进」排序推荐下一步要学的知识点。
 */

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withUser } from '@/lib/api-handler';
import { createLogger } from '@/lib/logger';

const logger = createLogger('api:kp:next');

export const dynamic = 'force-dynamic';

export const GET = withUser(async (req) => {
    try {
        const url = new URL(req.url);
        const subject = url.searchParams.get('subject');
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 12), 1), 50);

        const [tags, counts, prereqs] = await Promise.all([
            prisma.knowledgeTag.findMany({
                where: {
                    code: { startsWith: 'KP-' },
                    ...(subject ? { subject } : {}),
                    NOT: { name: { startsWith: '[旧教材]' } },
                },
                select: { id: true, name: true, subject: true, order: true, parentId: true },
                orderBy: [{ subject: 'asc' }, { order: 'asc' }],
            }),
            prisma.$queryRaw<{ tagId: string; n: unknown }[]>`
                SELECT B AS tagId, COUNT(*) AS n FROM _ErrorItemToKnowledgeTag GROUP BY B`,
            prisma.$queryRaw<{ nodeTagId: string; prereqTagId: string }[]>`
                SELECT nodeTagId, prereqTagId FROM KpPrereq`,
        ]);

        const countMap = new Map<string, number>();
        for (const row of counts) countMap.set(row.tagId, Number(row.n));

        const idSet = new Set(tags.map((tag) => tag.id));
        const prereqByTag = new Map<string, string[]>();
        for (const row of prereqs) {
            if (!idSet.has(row.nodeTagId)) continue;
            if (!prereqByTag.has(row.nodeTagId)) prereqByTag.set(row.nodeTagId, []);
            prereqByTag.get(row.nodeTagId)!.push(row.prereqTagId);
        }

        const nameById = new Map<string, string>();
        for (const tag of tags) nameById.set(tag.id, tag.name);

        interface Rec {
            tagId: string;
            name: string;
            subject: string;
            kind: '巩固' | '先补前置' | '推进';
            items: number;
            blockedBy: { tagId: string; name: string }[];
            weight: number;
        }

        const recs: Rec[] = [];
        for (const tag of tags) {
            const items = countMap.get(tag.id) ?? 0;
            const blocked = (prereqByTag.get(tag.id) ?? []).filter((pre) => (countMap.get(pre) ?? 0) > 0);
            const isLeaf = tags.some((child) => child.parentId === tag.id);

            let kind: Rec['kind'];
            let weight: number;
            if (items > 0) {
                kind = '巩固';
                weight = -100 - items;
            } else if (blocked.length > 0) {
                kind = '先补前置';
                weight = 100 + blocked.length;
            } else if (!isLeaf) {
                // 单元级节点且无错题：不再往下推荐，等进入具体知识点
                continue;
            } else {
                kind = '推进';
                weight = 1000 + tag.order;
            }

            recs.push({
                tagId: tag.id,
                name: tag.name,
                subject: tag.subject,
                kind,
                items,
                blockedBy: blocked.map((pre) => ({ tagId: pre, name: nameById.get(pre) ?? '' })),
                weight,
            });
        }

        recs.sort((a, b) => a.weight - b.weight);
        const items = recs.slice(0, limit).map(({ weight, ...rest }) => {
            void weight;
            return rest;
        });

        return NextResponse.json({ items });
    } catch (error) {
        logger.error({ error }, 'Error building kp next steps');
        return NextResponse.json({ error: 'Failed to build next steps' }, { status: 500 });
    }
});