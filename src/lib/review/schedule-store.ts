import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAppTimeZone } from "@/lib/config";
import { getReviewPlan } from "@/lib/review-schedule";
import { runSerializedTransaction } from "@/lib/db-write-queue";

/**
 * 复习排期的「物化」读写层（2026-11-17）。
 *
 * 背景：/api/review/due 原来把该用户全部错题 + 全部练习记录读进内存，
 * 在 JS 里算到期再分页；数据一多就变慢，pageSize 形同虚设。
 *
 * 现在把 getReviewPlan 算出的「下次到期」写进 ReviewSchedule 表：
 * - 写入口（入库、练习/复习结果）同步一行；
 * - 每日对账（cron）补漏、清孤儿；
 * - 读取直接按 scheduledFor 过滤 + SQL 分页。
 *
 * 规则的唯一来源仍是 lib/review-schedule.ts 的 getReviewPlan，这里只负责存取。
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** 按当前作答历史重算并写入某道错题的排期；已全部复习完（nextReviewAt=null）则删除排期行 */
export async function syncItemSchedule(itemId: string, client: Db = prisma): Promise<void> {
    const item = await client.errorItem.findUnique({
        where: { id: itemId },
        select: {
            id: true,
            createdAt: true,
            practiceRecords: { select: { result: true, createdAt: true } },
        },
    });
    if (!item) return;

    const plan = getReviewPlan(item.createdAt, item.practiceRecords, getAppTimeZone());
    if (!plan.nextReviewAt) {
        await client.reviewSchedule.deleteMany({ where: { errorItemId: item.id } });
        return;
    }

    const existing = await client.reviewSchedule.findUnique({
        where: { errorItemId: item.id },
        select: { id: true },
    });
    // errorItemId 上有唯一约束：并发调用也只会有—行
    if (existing) {
        await client.reviewSchedule.update({
            where: { errorItemId: item.id },
            data: { scheduledFor: plan.nextReviewAt },
        });
    } else {
        await client.reviewSchedule.create({
            data: { errorItemId: item.id, scheduledFor: plan.nextReviewAt },
        });
    }
}

export interface ReconcileResult {
    /** 补建的排期行 */
    created: number;
    /** 清理的孤儿排期（错题已不存在） */
    removed: number;
}

/**
 * 对账：把「有错题但没有排期行」的补上，把「排期指向的错题已删」的清掉。
 *
 * 2026-11-17 修：原来逐条查+逐条写（111 条约 40 秒），且并发请求会各跑一遍导致重复行。
 * 现在一次性读全量、内存算好、一个事务批量写；配合 errorItemId 唯一约束，重复调用安全。
 */
export async function reconcileUserSchedules(userId: string): Promise<ReconcileResult> {
    const [items, existing] = await Promise.all([
        prisma.errorItem.findMany({
            where: { userId },
            select: {
                id: true,
                createdAt: true,
                practiceRecords: { where: { result: { not: null } }, select: { result: true, createdAt: true } },
            },
        }),
        prisma.reviewSchedule.findMany({
            where: { errorItem: { userId } },
            select: { id: true, errorItemId: true, scheduledFor: true },
        }),
    ]);

    const timeZone = getAppTimeZone();
    const existingByItem = new Map(existing.map((row) => [row.errorItemId, row]));
    const creates: { errorItemId: string; scheduledFor: Date }[] = [];
    const updates: { id: string; scheduledFor: Date }[] = [];
    const deletes: string[] = [];

    for (const item of items) {
        const plan = getReviewPlan(item.createdAt, item.practiceRecords, timeZone);
        const current = existingByItem.get(item.id);
        existingByItem.delete(item.id);
        if (!plan.nextReviewAt) {
            if (current) deletes.push(current.id);
            continue;
        }
        if (!current) {
            creates.push({ errorItemId: item.id, scheduledFor: plan.nextReviewAt });
        } else if (current.scheduledFor.getTime() !== plan.nextReviewAt.getTime()) {
            updates.push({ id: current.id, scheduledFor: plan.nextReviewAt });
        }
    }
    // 剩下的是孤儿：排期指向的错题已被删除或不属于该用户
    for (const row of existingByItem.values()) deletes.push(row.id);

    if (creates.length > 0 || updates.length > 0 || deletes.length > 0) {
        await runSerializedTransaction(async (tx) => {
            if (creates.length > 0) {
                // SQLite 不支持 createMany skipDuplicates；upsert 依赖 errorItemId 唯一约束，幂等
                for (const create of creates) {
                    await tx.reviewSchedule.upsert({
                        where: { errorItemId: create.errorItemId },
                        update: { scheduledFor: create.scheduledFor },
                        create,
                    });
                }
            }
            for (const update of updates) {
                await tx.reviewSchedule.update({ where: { id: update.id }, data: { scheduledFor: update.scheduledFor } });
            }
            if (deletes.length > 0) {
                await tx.reviewSchedule.deleteMany({ where: { id: { in: deletes } } });
            }
        });
    }

    return { created: creates.length, removed: deletes.length };
}

export interface DueSchedulePageArgs {
    userId: string;
    subjectId?: string;
    page: number;
    pageSize: number;
}

/** 今日到期分页：直接查排期表，按到期时间升序 */
export async function getDueSchedulePage({ userId, subjectId, page, pageSize }: DueSchedulePageArgs) {
    const { getDayRange } = await import("@/lib/date-time");
    const timeZone = getAppTimeZone();
    const endOfToday = getDayRange(new Date(), timeZone).end;

    const where: Prisma.ReviewScheduleWhereInput = {
        scheduledFor: { lt: endOfToday },
        errorItem: { userId, ...(subjectId ? { subjectId } : {}) },
    };

    const [rows, total] = await Promise.all([
        prisma.reviewSchedule.findMany({
            where,
            orderBy: { scheduledFor: "asc" },
            skip: (page - 1) * pageSize,
            take: pageSize,
            include: {
                errorItem: {
                    include: {
                        subject: true,
                        tags: true,
                        _count: { select: { practiceRecords: { where: { result: { not: null } } } } },
                        practiceRecords: { where: { result: { not: null } }, select: { result: true, createdAt: true } },
                    },
                },
            },
        }),
        prisma.reviewSchedule.count({ where }),
    ]);

    return {
        rows: rows.map((row) => {
            const { practiceRecords, ...item } = row.errorItem;
            const plan = getReviewPlan(item.createdAt, practiceRecords, timeZone);
            return { item, plan, scheduledFor: row.scheduledFor };
        }),
        total,
    };
}

/** 是否有任何排期数据（用于首次访问时触发一次全量对账） */
export async function hasAnySchedule(userId: string): Promise<boolean> {
    const count = await prisma.reviewSchedule.count({ where: { errorItem: { userId } } });
    return count > 0;
}