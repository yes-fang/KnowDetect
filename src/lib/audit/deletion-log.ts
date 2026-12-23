import "server-only";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";

const logger = createLogger("lib:audit:deletion");

export type DeletionSource =
    | "manual-single"    // 错题本单条删除
    | "manual-batch"     // 错题本批量删除
    | "manual-clear"     // 清空错题本
    | "verdict-correct"  // 分析表改判为「对」时自动移除
    | "script";          // 运维脚本（合并重复题等）

export interface DeletionEntry {
    userId: string;
    entityType: "errorItem" | "bankQuestion" | "homeworkItem";
    entityId: string;
    shortId?: string | null;
    subjectKey?: string | null;
    questionText?: string | null;
    source: DeletionSource;
    note?: string | null;
}

/** 题干截断，够认出是哪道题即可，避免审计表被长文本撑爆 */
function truncate(text: string | null | undefined): string | null {
    if (!text) return null;
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.length > 200 ? `${flat.slice(0, 200)}…` : flat;
}

/**
 * 写删除审计。**永不抛错**：审计失败不能影响删除本身。
 */
export async function logDeletions(entries: DeletionEntry[]): Promise<void> {
    if (entries.length === 0) return;
    try {
        await prisma.deletionLog.createMany({
            data: entries.map((entry) => ({
                userId: entry.userId,
                entityType: entry.entityType,
                entityId: entry.entityId,
                shortId: entry.shortId ?? null,
                subjectKey: entry.subjectKey ?? null,
                questionText: truncate(entry.questionText),
                source: entry.source,
                note: entry.note ?? null,
            })),
        });
    } catch (error) {
        logger.warn({ error, count: entries.length }, "bulk write deletion log failed, retrying one by one");
        for (const entry of entries) {
            try {
                await prisma.deletionLog.create({
                    data: {
                        userId: entry.userId,
                        entityType: entry.entityType,
                        entityId: entry.entityId,
                        shortId: entry.shortId ?? null,
                        subjectKey: entry.subjectKey ?? null,
                        questionText: truncate(entry.questionText),
                        source: entry.source,
                        note: entry.note ?? null,
                    },
                });
            } catch (inner) {
                logger.error({ inner, entry: { id: entry.entityId, source: entry.source } }, "write deletion log failed (ignored)");
            }
        }
    }
}


/** 按 id 先快照再删：直接把错题内容写进审计表 */
export async function snapshotAndLogErrorItems(
    userId: string,
    ids: string[],
    source: DeletionSource,
    note?: string,
): Promise<void> {
    if (ids.length === 0) return;
    try {
        const rows = await prisma.errorItem.findMany({
            where: { id: { in: ids }, userId },
            select: { id: true, shortId: true, questionText: true, subjectId: true },
        });
        // 学科名只是锦上添花：查不到也必须把题目本身写进审计，不能让整条记录丢掉
        let subjectNames = new Map<string, string>();
        try {
            const subjects = await prisma.subject.findMany({ where: { userId }, select: { id: true, name: true } });
            subjectNames = new Map(subjects.map((subject) => [subject.id, subject.name]));
        } catch (error) {
            logger.warn({ error }, "subject lookup for audit failed (ignored)");
        }
        if (rows.length === 0) {
            logger.warn({ userId, count: ids.length }, "audit snapshot found no rows");
        }
        await logDeletions(
            rows.map((row) => ({
                userId,
                entityType: "errorItem" as const,
                entityId: row.id,
                shortId: row.shortId,
                subjectKey: row.subjectId ? subjectNames.get(row.subjectId) ?? null : null,
                questionText: row.questionText,
                source,
                note: note ?? null,
            })),
        );
    } catch (error) {
        logger.warn({ error, count: ids.length }, "snapshot error items for audit failed (ignored)");
    }
}