import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getKnowledgeExamplesBatch, getKnowledgeOverview } from "@/lib/review/knowledge-points";

/**
 * GET /api/review/knowledge?dailyQuota=5
 *
 * 复习改为「按知识点反推送」：返回未掌握知识点清单 + 今日推送队列。
 * 不返回任何待做题，只返回知识点与覆盖的错题数量（题目详情走 examples 字段）。
 */
const logger = createLogger("api:review:knowledge");

export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const { searchParams } = new URL(req.url);
        const raw = Number(searchParams.get("dailyQuota") ?? "5");
        const dailyQuota = Number.isFinite(raw) ? Math.min(10, Math.max(1, Math.round(raw))) : 5;

        const overview = await getKnowledgeOverview(user.id, dailyQuota);

        // 今日推送的每个知识点附 2 道典型错题（只读回顾，不要求作答）
        // 一次查询按知识点分组，不再每个知识点各查一遍全表
        const exampleMap = await getKnowledgeExamplesBatch(
            user.id,
            overview.today.map((row) => row.knowledgePoint),
            2,
        );
        const today = overview.today.map((row) => ({
            ...row,
            examples: exampleMap.get(row.knowledgePoint) ?? [],
        }));

        return NextResponse.json({
            dailyQuota,
            stats: overview.stats,
            today,
            all: overview.items.map((row) => ({
                knowledgePoint: row.knowledgePoint,
                subjectKey: row.subjectKey,
                errorCount: row.errorCount,
                selfOkStreak: row.selfOkStreak,
                mastered: row.mastered,
                hasExplain: Boolean(row.explainText),
                stage: row.stage ?? null,
                stageDueAt: row.stageDueAt ?? null,
                score: row.score ?? null,
                level: row.level ?? null,
            })),
        });
    } catch (error) {
        logger.error({ error }, "Failed to load knowledge review");
        return internalError("KNOWLEDGE_REVIEW_FAILED");
    }
});
