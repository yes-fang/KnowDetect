import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/bank/filter-options?subject=chinese
 * 选题弹窗左栏的筛选树：单元 → 知识点，以及考点（标签体系 v2 的 exam_point）。
 * 每个节点带「本学科题目数」，0 的节点前端置灰，避免点了没结果。
 */
export const GET = withUser(async (req, { user }) => {
    try {
        const url = new URL(req.url);
        const subject = (url.searchParams.get("subject") ?? "").trim();

        const questions = await prisma.bankQuestion.findMany({
            where: { userId: user.id, ...(subject ? { subjectKey: subject } : {}) },
            select: { id: true },
        });
        const questionIds = questions.map((row) => row.id);
        if (questionIds.length === 0) {
            return NextResponse.json({ units: [], examPoints: [], totalQuestions: 0 });
        }

        const tags = subject
            ? await prisma.knowledgeTag.findMany({
                  where: { subject, code: { startsWith: "KP-P-" } },
                  select: { id: true, code: true, name: true, parentId: true, order: true },
                  orderBy: [{ order: "asc" }, { code: "asc" }],
              })
            : [];

        const unitTags = tags.filter((tag) => tag.code && /-U\d+$/.test(tag.code));
        const kpTags = tags.filter((tag) => tag.code && /-U\d+-N\d+$/.test(tag.code));

        const [tagCounts, examPoints, taxonCounts] = await Promise.all([
            prisma.bankTagLink.groupBy({
                by: ["tagId"],
                where: { questionId: { in: questionIds } },
                _count: { tagId: true },
            }),
            // 标签体系 v2 的两张表不在 Prisma schema 里（历史迁移建的），走原生 SQL
            prisma.$queryRaw<{ id: string; code: string; name: string; sortOrder: number }[]>`
                SELECT v.id, v.code, v.name, v.sortOrder
                FROM TaxonomyValue v JOIN TaxonomyDimension d ON d.id = v.dimensionId
                WHERE d.key = 'exam_point' AND v.isActive = 1
                ${subject ? Prisma.sql`AND (v.subjectScope = ${subject} OR v.subjectScope = 'all')` : Prisma.empty}
                ORDER BY v.sortOrder, v.code`,
            prisma.$queryRaw<{ valueId: string; c: bigint }[]>`
                SELECT valueId, COUNT(*) AS c FROM QuestionTaxon
                WHERE ownerType = 'bank' AND ownerId IN (${Prisma.join(questionIds)})
                GROUP BY valueId`,
        ]);

        const countByTag = new Map(tagCounts.map((row) => [row.tagId, row._count.tagId]));
        const countByValue = new Map(taxonCounts.map((row) => [row.valueId, Number(row.c)]));

        const units = unitTags
            .map((unit) => {
                const kps = kpTags
                    .filter((tag) => tag.parentId === unit.id)
                    .map((tag) => ({ id: tag.id, name: tag.name, count: countByTag.get(tag.id) ?? 0 }))
                    .filter((tag) => tag.count > 0);
                const self = countByTag.get(unit.id) ?? 0;
                const sum = self + kps.reduce((acc, tag) => acc + tag.count, 0);
                return { code: unit.code as string, name: unit.name, count: sum, kps };
            })
            .filter((unit) => unit.count > 0);

        const examPointOptions = examPoints.map((point) => ({
            id: point.id,
            code: point.code,
            name: point.name,
            count: countByValue.get(point.id) ?? 0,
        }));

        return NextResponse.json({
            units,
            examPoints: examPointOptions,
            totalQuestions: questionIds.length,
        });
    } catch (error) {
        return internalError(String(error));
    }
});
