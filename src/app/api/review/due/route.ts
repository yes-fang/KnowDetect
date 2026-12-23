import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, badRequest } from "@/lib/api-errors";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/constants/pagination";
import { reviewDueQuerySchema } from "@/lib/schemas/practice";
import { createLogger } from "@/lib/logger";
import { getMasteryThreshold } from "@/lib/mastery";
import { masteryStatusOf } from "@/lib/mastery-status";
import { getDueSchedulePage, hasAnySchedule, reconcileUserSchedules } from "@/lib/review/schedule-store";

const logger = createLogger('api:review:due');

/**
 * 今日待复习：直接查 ReviewSchedule 排期表（按 scheduledFor 升序）。
 *
 * 2026-11-17 物化：原来把该用户全部错题 + 全部练习记录读进内存，在 JS 里算到期再分页，
 * 数据一多就慢且 pageSize 失效。现在到期时间由写入口/每日对账写进排期表，
 * 这里只做 SQL 过滤 + 分页；首次访问（表为空）时自动对账一次，避免历史数据看不到。
 */
async function handleGet(req: Request, { user }: AuthenticatedContext) {
    const { searchParams } = new URL(req.url);
    const parsedQuery = reviewDueQuerySchema.safeParse({
        subjectId: searchParams.get("subjectId") ?? undefined,
        page: searchParams.get("page") ?? undefined,
        pageSize: searchParams.get("pageSize") ?? undefined,
    });
    if (!parsedQuery.success) {
        return badRequest("Invalid query parameters");
    }
    const { subjectId } = parsedQuery.data;
    const page = Math.max(1, parsedQuery.data.page ?? 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(MIN_PAGE_SIZE, parsedQuery.data.pageSize ?? DEFAULT_PAGE_SIZE));

    try {
        const masteryThreshold = await getMasteryThreshold(user.id);

        // 首次访问（排期表为空）先对账一次，保证历史错题也能被排到
        if (!(await hasAnySchedule(user.id))) {
            const result = await reconcileUserSchedules(user.id);
            logger.info({ userId: user.id, ...result }, '复习排期首次对账完成');
        }

        const { rows, total } = await getDueSchedulePage({ userId: user.id, subjectId, page, pageSize });

        return NextResponse.json({
            items: rows.map(({ item, plan }) => {
                const { _count, ...rest } = item;
                return {
                    ...rest,
                    masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, masteryThreshold),
                    reviewStage: plan.stage,
                    nextReviewAt: plan.nextReviewAt,
                };
            }),
            total,
            page,
            pageSize,
            totalPages: Math.ceil(total / pageSize),
        });
    } catch (error) {
        logger.error({ error }, 'Failed to list due reviews');
        return internalError("Failed to list due reviews");
    }
}

export const GET = withUser(handleGet);