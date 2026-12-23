/**
 * 录入批次的「读模型」：数据库行 → 前端用的摘要/详情。
 *
 * 从 import-batches.ts 拆出（2026-11-17 结构整改）：这里只做纯映射，
 * 不查询、不写库、不发通知；原文件只保留流程编排。
 */

import "server-only";

import type { Prisma } from "@prisma/client";
import { describeQuestion } from "@/lib/background-tasks";
import { batchPhase } from "@/lib/import/import-batch-types";
import type {
    ImportBatchCounts, ImportBatchDetail, ImportBatchSource, ImportBatchSplitter, ImportBatchStatus, ImportBatchSummary,
} from "@/lib/import/import-batch-types";
import { summarySelect, toSummary } from "@/lib/import/import-tasks";
import { ACTIVE_IMPORT_TASK_STATUSES } from "@/lib/import/import-task-types";
import type { ImportTaskMode, ImportTaskSummary } from "@/lib/import/import-task-types";
import { batchDraftSchema, readyItems } from "@/lib/question-split/draft";
import type { BatchDraft } from "@/lib/question-split/draft";

/** 题目正在解析/入库的状态（用于批次进度计数，统一定义在 import-task-types） */
const ACTIVE_TASK_STATUSES = ACTIVE_IMPORT_TASK_STATUSES;

/**
 * 批次读取默认不含整页图片（可能有几 MB）：状态轮询、列表与草稿保存都不从数据库读出原图，
 * 只有预览页明确取图（?include=image）或后台分题时才读取
 */
export const batchSelect = {
    id: true, userId: true, clientRequestId: true, source: true, splitter: true, status: true, mode: true, language: true,
    subjectId: true, targetSubjectId: true, paperLevel: true, sourceText: true, imageInfo: true, draft: true, version: true,
    error: true, attempts: true, runnerId: true, heartbeatAt: true, readAt: true, startedAt: true, finishedAt: true,
    createdAt: true, updatedAt: true,
    tasks: { select: summarySelect },
} satisfies Prisma.ImportBatchSelect;
export type BatchWithTasks = Prisma.ImportBatchGetPayload<{ select: typeof batchSelect }> & { imageData?: string };

export function parseDraft(raw: string | null): BatchDraft | null {
    if (!raw) return null;
    try {
        const parsed = batchDraftSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

export function countTasks(tasks: ImportTaskSummary[]): ImportBatchCounts {
    return {
        total: tasks.length,
        active: tasks.filter((task) => ACTIVE_TASK_STATUSES.includes(task.status)).length,
        review: tasks.filter((task) => task.status === 'review').length,
        saved: tasks.filter((task) => task.status === 'saved').length,
        duplicate: tasks.filter((task) => task.status === 'saved' && task.duplicate).length,
        failed: tasks.filter((task) => task.status === 'failed').length,
    };
}

export function toBatchSummary(batch: BatchWithTasks): { summary: ImportBatchSummary; draft: BatchDraft | null; tasks: ImportTaskSummary[] } {
    const draft = parseDraft(batch.draft);
    const order = new Map((draft?.items ?? []).map((item, index) => [item.key, index]));
    const tasks = batch.tasks.map(toSummary)
        .sort((a, b) => (order.get(a.batchItemKey ?? '') ?? 999) - (order.get(b.batchItemKey ?? '') ?? 999));
    const counts = countTasks(tasks);
    const status = batch.status as ImportBatchStatus;
    const phase = batchPhase(status, counts);
    const first = draft?.items.find((item) => item.selected) ?? draft?.items[0];
    const summary: ImportBatchSummary = {
        id: batch.id,
        source: batch.source as ImportBatchSource,
        splitter: batch.splitter as ImportBatchSplitter,
        status,
        phase,
        mode: batch.mode as ImportTaskMode | null,
        itemCount: draft?.items.length ?? 0,
        selectedCount: draft ? readyItems(draft, batch.source as ImportBatchSource).length : 0,
        counts,
        excerpt: first ? describeQuestion({ questionText: first.text || first.material || '' }) || null : null,
        error: batch.error,
        // 用户正在等待的结果出来后显示未读：分题完成或失败、各题处理结束
        unread: batch.readAt === null && phase !== 'splitting' && phase !== 'processing',
        attempts: batch.attempts,
        createdAt: batch.createdAt.toISOString(),
        startedAt: batch.startedAt?.toISOString() ?? null,
    };
    return { summary, draft, tasks };
}

export function toDetail(batch: BatchWithTasks, options: { image?: boolean } = {}): ImportBatchDetail {
    const { summary, draft, tasks } = toBatchSummary(batch);
    return {
        ...summary,
        draft,
        tasks,
        version: batch.version,
        imageData: options.image ? batch.imageData || null : null,
        subjectId: batch.subjectId,
        targetSubjectId: batch.targetSubjectId,
        paperLevel: batch.paperLevel,
    };
}
