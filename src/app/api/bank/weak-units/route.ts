import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { aggregateWeakUnits, type WeakTagInput } from "@/lib/bank/weak-units";

export const dynamic = "force-dynamic";

/**
 * GET /api/bank/weak-units?subject=math
 *
 * 「错题 → 考点 → 组卷」的固定入口数据源：
 * 把当前用户错题挂的知识点标签 + 掌握度表的错题数，归到教材单元，
 * 并统计每个单元在题库里「approved 且过组卷闸门」的可出卷题数。
 */
export const GET = withUser(async (req, { user }) => {
    try {
        const url = new URL(req.url);
        const subject = (url.searchParams.get("subject") ?? "").trim();

        const [errorItems, masteries, allTags] = await Promise.all([
            prisma.errorItem.findMany({
                where: {
                    userId: user.id,
                    ...(subject ? { subject: { subjectKey: subject } } : {}),
                },
                select: {
                    tags: { select: { id: true, name: true, subject: true, code: true, parentId: true } },
                },
            }),
            prisma.knowledgeMastery.findMany({
                where: {
                    userId: user.id,
                    ...(subject ? { subjectKey: subject } : {}),
                },
                select: { knowledgePoint: true, errorCount: true, mastered: true },
            }),
            prisma.knowledgeTag.findMany({
                where: { ...(subject ? { subject } : {}) },
                select: { id: true, name: true, code: true, parentId: true, subject: true },
            }),
        ]);

        const errorCountByTagId = new Map<string, number>();
        for (const item of errorItems) {
            for (const tag of item.tags) {
                errorCountByTagId.set(tag.id, (errorCountByTagId.get(tag.id) ?? 0) + 1);
            }
        }

        const weakTags: WeakTagInput[] = [];
        for (const tag of allTags) {
            const count = errorCountByTagId.get(tag.id);
            if (count) {
                weakTags.push({
                    id: tag.id,
                    name: tag.name,
                    subject: tag.subject,
                    code: tag.code,
                    parentId: tag.parentId,
                    errorCount: count,
                });
            }
        }

        // 掌握度表按知识点名补权重（错题标签可能没挂全）
        const tagByName = new Map<string, (typeof allTags)[number]>();
        for (const tag of allTags) {
            if (!tagByName.has(tag.name)) tagByName.set(tag.name, tag);
        }
        for (const row of masteries) {
            if (row.mastered || !row.knowledgePoint) continue;
            const tag = tagByName.get(row.knowledgePoint);
            if (!tag) continue;
            const weight = Math.max(1, row.errorCount ?? 0);
            const existing = weakTags.find((item) => item.id === tag.id);
            if (existing) {
                existing.errorCount += weight;
            } else {
                weakTags.push({
                    id: tag.id,
                    name: tag.name,
                    subject: tag.subject,
                    code: tag.code,
                    parentId: tag.parentId,
                    errorCount: weight,
                });
            }
        }

        const units = aggregateWeakUnits(weakTags, allTags).slice(0, 8);

        // 每个单元在题库里的可出卷数：单元自身 + 其下知识点节点的 approved 题（过闸门）
        const unitCodes = units.map((unit) => unit.code);
        let availableByCode = new Map<string, number>();
        if (unitCodes.length > 0) {
            const pairs = unitCodes.map((code) => Prisma.sql`(t.code = ${code} OR t.code LIKE ${code + "-N%"})`);
            const rows = await prisma.$queryRaw<{ unitCode: string; c: bigint }[]>`
                SELECT CASE
                    WHEN t.code LIKE '%-N%' THEN substr(t.code, 1, instr(t.code, '-N') - 1)
                    ELSE t.code
                END AS unitCode, COUNT(DISTINCT q.id) AS c
                FROM BankTagLink bl
                JOIN KnowledgeTag t ON t.id = bl.tagId
                JOIN BankQuestion q ON q.id = bl.questionId
                WHERE q.userId = ${user.id} AND q.status = 'approved' AND q.qualityStatus = 'PUBLISHED'
                  AND length(trim(q.questionText)) >= 25 AND length(trim(q.questionText)) <= 1200
                  AND (${Prisma.join(pairs, " OR ")})
                GROUP BY unitCode
            `;
            availableByCode = new Map(rows.map((row) => [row.unitCode, Number(row.c)]));
        }

        return NextResponse.json({
            units: units.map((unit) => ({
                ...unit,
                available: availableByCode.get(unit.code) ?? 0,
            })),
        });
    } catch (error) {
        return internalError("Failed to load weak units", { error, scope: "api:bank:weak-units" });
    }
});
