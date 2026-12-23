/**
 * 知识网（图谱）API
 * GET /api/kp/graph?subject=math
 * 返回 KP- 节点 + 两类边：parent（教材层级，实线）与 prereq（先修依赖，虚线）
 * 每个节点带错题数（自身 / 子树汇总）与最主要的错因
 */

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withUser } from '@/lib/api-handler';
import { createLogger } from '@/lib/logger';

const logger = createLogger('api:kp:graph');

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

export interface GraphNodePayload {
    id: string;
    name: string;
    subject: string;
    code: string | null;
    itemCount: number;
    rollup: number;
    rollupNodes: number;
    depth: number;
    pathNames: string[];
    prereqNames: string[];
    topType: { code: string; name: string; count: number } | null;
}

export const GET = withUser(async (req) => {
    try {
        const url = new URL(req.url);
        const subject = url.searchParams.get('subject');

        const tags = await prisma.knowledgeTag.findMany({
            where: {
                code: { startsWith: 'KP-' },
                ...(subject ? { subject } : {}),
                NOT: { name: { startsWith: '[旧教材]' } },
            },
            select: { id: true, name: true, subject: true, parentId: true, order: true, code: true },
        });

        const idSet = new Set(tags.map((tag) => tag.id));

        // 自身错题数
        const counts = await prisma.$queryRaw<{ tagId: string; n: unknown }[]>`
            SELECT B AS tagId, COUNT(*) AS n FROM _ErrorItemToKnowledgeTag GROUP BY B`;
        const countMap = new Map<string, number>();
        for (const row of counts) countMap.set(row.tagId, Number(row.n));

        // 每个节点最主要的错因
        const typeRows = await prisma.$queryRaw<{ tagId: string; ecode: string; n: unknown }[]>`
            SELECT l.B AS tagId, a.ecode AS ecode, COUNT(*) AS n
            FROM _ErrorItemToKnowledgeTag l
            JOIN ErrorAttribution a ON a.itemId = l.A
            GROUP BY l.B, a.ecode`;
        const topTypeMap = new Map<string, { code: string; name: string; count: number }>();
        for (const row of typeRows) {
            const n = Number(row.n);
            const prev = topTypeMap.get(row.tagId);
            if (!prev || n > prev.count) {
                topTypeMap.set(row.tagId, {
                    code: row.ecode,
                    name: ERROR_NAMES[row.ecode] ?? row.ecode,
                    count: n,
                });
            }
        }

        // 先修边
        const prereqs = await prisma.$queryRaw<{ nodeTagId: string; prereqTagId: string }[]>`
            SELECT nodeTagId, prereqTagId FROM KpPrereq`;

        // 子树汇总
        const childrenOf = new Map<string, string[]>();
        for (const tag of tags) {
            if (tag.parentId && idSet.has(tag.parentId)) {
                const list = childrenOf.get(tag.parentId) ?? [];
                list.push(tag.id);
                childrenOf.set(tag.parentId, list);
            }
        }
        const memo = new Map<string, { rollup: number; nodes: number }>();
        const roll = (id: string): { rollup: number; nodes: number } => {
            const hit = memo.get(id);
            if (hit) return hit;
            let rollup = countMap.get(id) ?? 0;
            let nodes = 1;
            for (const child of childrenOf.get(id) ?? []) {
                const sub = roll(child);
                rollup += sub.rollup;
                nodes += sub.nodes;
            }
            const value = { rollup, nodes };
            memo.set(id, value);
            return value;
        };

        const nameById = new Map(tags.map((tag) => [tag.id, tag.name]));
        const parentOf = new Map<string, string>();
        for (const tag of tags) {
            if (tag.parentId && idSet.has(tag.parentId)) parentOf.set(tag.id, tag.parentId);
        }
        const pathOf = (id: string) => {
            const names: string[] = [];
            let cursor = parentOf.get(id);
            let guard = 0;
            while (cursor && guard++ < 12) {
                const name = nameById.get(cursor);
                if (name) names.unshift(name);
                cursor = parentOf.get(cursor);
            }
            return names;
        };
        const prereqNamesOf = new Map<string, string[]>();
        for (const edge of prereqs) {
            const name = nameById.get(edge.prereqTagId);
            if (!name) continue;
            const list = prereqNamesOf.get(edge.nodeTagId) ?? [];
            list.push(name);
            prereqNamesOf.set(edge.nodeTagId, list);
        }

        const nodes: GraphNodePayload[] = tags.map((tag) => {
            const sub = roll(tag.id);
            const pathNames = pathOf(tag.id);
            return {
                id: tag.id,
                name: tag.name,
                subject: tag.subject,
                code: tag.code,
                itemCount: countMap.get(tag.id) ?? 0,
                rollup: sub.rollup,
                rollupNodes: sub.nodes,
                depth: pathNames.length,
                pathNames,
                prereqNames: prereqNamesOf.get(tag.id) ?? [],
                topType: countMap.get(tag.id) ? (topTypeMap.get(tag.id) ?? null) : null,
            };
        });

        const edges: { a: string; b: string; kind: 'parent' | 'prereq' }[] = [];
        for (const tag of tags) {
            if (tag.parentId && idSet.has(tag.parentId)) {
                edges.push({ a: tag.parentId, b: tag.id, kind: 'parent' });
            }
        }
        for (const edge of prereqs) {
            // prereqTagId 是前置，nodeTagId 依赖它
            if (idSet.has(edge.prereqTagId) && idSet.has(edge.nodeTagId)) {
                edges.push({ a: edge.prereqTagId, b: edge.nodeTagId, kind: 'prereq' });
            }
        }

        return NextResponse.json({
            count: nodes.length,
            nodes,
            edges,
            subjects: Array.from(new Set(tags.map((tag) => tag.subject))),
        });
    } catch (error) {
        logger.error({ error }, 'Error fetching kp graph');
        return NextResponse.json({ error: 'Failed to fetch kp graph' }, { status: 500 });
    }
});