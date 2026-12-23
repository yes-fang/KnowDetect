/**
 * 学情诊断 API
 * GET /api/kp/diagnose?subject=math&limit=15
 *
 * 按知识点聚合错题，给出：错因分布（E1–E9）、主因、前置缺口、建议。
 * 错因来自 ErrorAttribution（AI 归因，含依据与置信度）。
 */

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withUser } from '@/lib/api-handler';
import { createLogger } from '@/lib/logger';

const logger = createLogger('api:kp:diagnose');

export const dynamic = 'force-dynamic';

const ECODE_NAME: Record<string, string> = {
    E1: '粗心失误',
    E2: '概念不清',
    E3: '方法不当',
    E4: '计算错误',
    E5: '审题失误',
    E6: '知识遗漏',
    E7: '时间不够',
    E8: '紧张失误',
    E9: '其他',
};

interface LinkRow {
    tagId: string;
    id: string;
    shortId: string | null;
    questionText: string | null;
}

interface AttrRow {
    itemId: string;
    ecode: string | null;
    behavior: string | null;
    evidence: string | null;
    confidence: unknown;
}

interface TagRow {
    id: string;
    name: string;
    subject: string;
    code: string | null;
}

export const GET = withUser(async (req) => {
    try {
        const url = new URL(req.url);
        const subject = url.searchParams.get('subject');
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 15), 1), 100);

        const [tags, links, attrs, prereqs] = await Promise.all([
            prisma.knowledgeTag.findMany({
                where: { code: { startsWith: 'KP-' }, ...(subject ? { subject } : {}) },
                select: { id: true, name: true, subject: true, code: true },
            }),
            prisma.$queryRaw<LinkRow[]>`
                SELECT m.B AS tagId, e.id AS id, e.shortId AS shortId, e.questionText AS questionText
                FROM _ErrorItemToKnowledgeTag m JOIN ErrorItem e ON e.id = m.A`,
            prisma.$queryRaw<AttrRow[]>`
                SELECT itemId, ecode, behavior, evidence, confidence FROM ErrorAttribution`,
            prisma.$queryRaw<{ nodeTagId: string; prereqTagId: string }[]>`
                SELECT nodeTagId, prereqTagId FROM KpPrereq`,
        ]);

        const tagById = new Map<string, TagRow>();
        for (const tag of tags) tagById.set(tag.id, tag);

        const attrById = new Map<string, AttrRow>();
        for (const attr of attrs) attrById.set(attr.itemId, attr);

        const byTag = new Map<string, Set<string>>();
        const itemInfo = new Map<string, LinkRow>();
        for (const link of links) {
            if (!tagById.has(link.tagId)) continue;
            if (!byTag.has(link.tagId)) byTag.set(link.tagId, new Set());
            byTag.get(link.tagId)!.add(link.id);
            itemInfo.set(link.id, link);
        }

        const prereqByTag = new Map<string, string[]>();
        for (const row of prereqs) {
            if (!prereqByTag.has(row.nodeTagId)) prereqByTag.set(row.nodeTagId, []);
            prereqByTag.get(row.nodeTagId)!.push(row.prereqTagId);
        }

        interface WeakItem {
            tagId: string;
            name: string;
            subject: string;
            code: string | null;
            items: number;
            confident: number;
            errorDist: Record<string, number>;
            topType: { code: string; name: string; count: number } | null;
            gaps: { tagId: string; name: string; items: number }[];
            suggestion: string;
            itemsDetail: {
                shortId: string;
                err: string;
                behavior: string;
                ev: string;
                conf: number;
                q: string;
            }[];
        }

        const allItems = new Set<string>();
        const weak: WeakItem[] = [];

        for (const [tagId, itemIds] of byTag) {
            const tag = tagById.get(tagId)!;
            const dist: Record<string, number> = {};
            let confident = 0;
            const details: WeakItem['itemsDetail'] = [];

            for (const itemId of itemIds) {
                allItems.add(itemId);
                const attr = attrById.get(itemId);
                const code = attr?.ecode ?? '未标';
                dist[code] = (dist[code] ?? 0) + 1;
                const conf = Number(attr?.confidence ?? 0);
                if (conf >= 0.6) confident += 1;
                if (details.length < 6) {
                    const info = itemInfo.get(itemId);
                    details.push({
                        shortId: info?.shortId ?? itemId.slice(0, 6),
                        err: attr?.ecode ?? '',
                        behavior: attr?.behavior ?? '',
                        ev: (attr?.evidence ?? '').slice(0, 80),
                        conf: Math.round(conf * 100) / 100,
                        q: (info?.questionText ?? '').slice(0, 50),
                    });
                }
            }

            const top = Object.entries(dist).sort((a, b) => b[1] - a[1])[0];
            const gaps = (prereqByTag.get(tagId) ?? [])
                .filter((pre) => byTag.has(pre) && tagById.has(pre))
                .map((pre) => ({
                    tagId: pre,
                    name: tagById.get(pre)!.name,
                    items: byTag.get(pre)!.size,
                }));

            let suggestion: string;
            if (gaps.length > 0) suggestion = `先补前置：${gaps[0].name}`;
            else if (!top || top[0] === '未标') suggestion = '这批错题还没做错因归因，先跑一次归因';
            else suggestion = `针对「${ECODE_NAME[top[0]] ?? top[0]}」再练 2–3 道同类题`;

            weak.push({
                tagId,
                name: tag.name,
                subject: tag.subject,
                code: tag.code,
                items: itemIds.size,
                confident,
                errorDist: dist,
                topType: top ? { code: top[0], name: ECODE_NAME[top[0]] ?? top[0], count: top[1] } : null,
                gaps,
                suggestion,
                itemsDetail: details,
            });
        }

        weak.sort((a, b) => b.items - a.items || b.gaps.length - a.gaps.length);

        return NextResponse.json({
            totalWeak: weak.length,
            totalItems: allItems.size,
            items: weak.slice(0, limit),
        });
    } catch (error) {
        logger.error({ error }, 'Error building kp diagnosis');
        return NextResponse.json({ error: 'Failed to build diagnosis' }, { status: 500 });
    }
});