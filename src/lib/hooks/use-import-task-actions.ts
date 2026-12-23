"use client";

import { useRouter } from "next/navigation";
import { useLanguage } from "@/contexts/LanguageContext";
import { getAnalysisErrorMessage } from "@/lib/question/analysis-error";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { discardImportTask, markImportTaskRead, retryImportTask } from "@/lib/import/import-task-client";
import type { ImportTaskSummary } from "@/lib/import/import-task-types";

/** 任务卡片上的操作：继续校对、查看错题、重试、丢弃 */
export function useImportTaskActions(onChanged?: () => void) {
    const { t } = useLanguage();
    const router = useRouter();

    const markRead = (task: ImportTaskSummary) => {
        if (!task.unread) return;
        markImportTaskRead(task.id).catch((error: unknown) => frontendLogger.warn('[ImportTasks]', 'Mark read failed', { error }));
    };

    return {
        openReview: (task: ImportTaskSummary) => {
            markRead(task);
            router.push(`/import-tasks/${task.id}`);
        },
        viewItem: (task: ImportTaskSummary) => {
            if (!task.errorItemId) return;
            markRead(task);
            router.push(`/error-items/${task.errorItemId}`);
        },
        /** 已保存但没有关联错题：打开所在批次（批次页会把批次标记已读） */
        viewBatch: (task: ImportTaskSummary) => {
            markRead(task);
            if (task.batchId) router.push(`/import-batches/${task.batchId}`);
        },
        /** 已保存但没有关联错题：只标记已读，清掉导航红点 */
        acknowledge: async (task: ImportTaskSummary) => {
            if (task.unread) {
                try {
                    await markImportTaskRead(task.id);
                } catch (error) {
                    frontendLogger.warn('[ImportTasks]', 'Mark read failed', { error });
                }
            }
            onChanged?.();
        },
        markRead,
        retry: async (task: ImportTaskSummary) => {
            try {
                await retryImportTask(task.id);
                toast.info(t.importTasks.retried);
            } catch (error) {
                toast.error(getAnalysisErrorMessage(error, t));
            }
            onChanged?.();
        },
        /** 返回是否已丢弃 */
        discard: async (task: ImportTaskSummary): Promise<boolean> => {
            if (!await confirmDialog(t.importTasks.discardConfirm)) return false;
            let discarded = false;
            try {
                await discardImportTask(task.id);
                toast.success(t.importTasks.discarded);
                discarded = true;
            } catch (error) {
                toast.error(getAnalysisErrorMessage(error, t));
            }
            onChanged?.();
            return discarded;
        },
    };
}
