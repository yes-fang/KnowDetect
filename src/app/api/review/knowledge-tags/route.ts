import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

/** GET /api/review/knowledge-tags：带题库题的知识点标签（专项/期末选科用） */
export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        const rows = await prisma.$queryRaw<{ name: string; subject: string | null; cnt: bigint | number }[]>`
            SELECT kt.name as name, kt.subject as subject, COUNT(DISTINCT bl.questionId) as cnt
            FROM KnowledgeTag kt JOIN BankTagLink bl ON bl.tagId = kt.id
            GROUP BY kt.id HAVING cnt > 0
            ORDER BY kt.subject, kt.name
        `;
        const covered = await prisma.knowledgeCoverage.findMany({ where: { userId: user.id }, select: { knowledgeTagId: true } });
        const coveredIds = new Set(covered.map((c) => c.knowledgeTagId));
        const idRows = await prisma.knowledgeTag.findMany({ where: { name: { in: rows.map((r) => r.name) } }, select: { id: true, name: true } });
        const idByName = new Map(idRows.map((r) => [r.name, r.id]));
        return NextResponse.json({
            tags: rows.map((r) => ({
                name: r.name,
                subject: r.subject,
                bankCount: Number(r.cnt),
                covered: coveredIds.has(idByName.get(r.name) ?? ""),
            })),
        });
    } catch (error) {
        return internalError("TAGS_FAILED");
    }
});
