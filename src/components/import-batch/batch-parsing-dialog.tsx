"use client";

/**
 * 解析进度弹窗：点「解析」后跳到校准页时，页面还是空的（题目都在 AI 解析中），
 * 什么都不显示会让人以为没反应。这个弹窗给出：总进度、逐题状态、可先离开的说明。
 * 解析全部完成（active=0）后由父组件关闭；用户也可以点「后台继续」手动关掉。
 */
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2, PencilLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ImportBatchCounts, ImportBatchDetail } from "@/lib/import/import-batch-types";
import type { ImportTaskSummary } from "@/lib/import/import-task-types";
import { cn } from "@/lib/utils";

interface BatchParsingDialogProps {
    batch: ImportBatchDetail;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** 阶段估算：解析中按半程计入，保存按九成（不是模型真实进度，只是让进度条有前进感） */
const STAGE_WEIGHT: Record<ImportTaskSummary["status"], number> = { analyzing: 0.5, saving: 0.9, review: 1, saved: 1, failed: 1 };

function taskDot(status: ImportTaskSummary["status"]) {
    if (status === "review") return "bg-amber-500";
    if (status === "saved") return "bg-green-500";
    if (status === "failed") return "bg-red-500";
    return "bg-muted-foreground";
}

function statusIcon(status: ImportTaskSummary["status"]) {
    if (status === "review") return <PencilLine className="h-3.5 w-3.5 text-amber-600" />;
    if (status === "saved") return <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />;
    if (status === "failed") return <AlertCircle className="h-3.5 w-3.5 text-destructive" />;
    return <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />;
}

export function BatchParsingDialog({ batch, open, onOpenChange }: BatchParsingDialogProps) {
    const { t } = useLanguage();
    const counts: ImportBatchCounts = batch.counts;
    const labels = t.importBatch.itemStatus;
    const items = new Map((batch.draft?.items ?? []).map((item, index) => [item.key, index]));
    const weight = batch.tasks.reduce((sum, task) => sum + STAGE_WEIGHT[task.status], 0);
    const percent = counts.total ? Math.round((weight / counts.total) * 100) : 0;
    const finished = counts.saved + counts.duplicate + counts.review;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        {t.importBatch.parsingTitle.replace("{count}", String(counts.total))}
                    </DialogTitle>
                    <DialogDescription>{t.importBatch.parsingHint}</DialogDescription>
                </DialogHeader>

                <div className="space-y-3">
                    <Progress value={percent} className="h-2" aria-label={t.importTasks.stageEstimate} />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>{t.importBatch.progress.replace("{done}", String(finished)).replace("{total}", String(counts.total))}</span>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            {counts.active > 0 && <span>{t.importBatch.counts.active.replace("{count}", String(counts.active))}</span>}
                            {counts.review > 0 && <span className="text-primary">{t.importBatch.counts.review.replace("{count}", String(counts.review))}</span>}
                            {counts.failed > 0 && <span className="text-destructive">{t.importBatch.counts.failed.replace("{count}", String(counts.failed))}</span>}
                        </span>
                    </div>

                    <ul className="max-h-56 space-y-1 overflow-auto rounded-lg border bg-muted/20 p-2" data-testid="parsing-task-list">
                        {batch.tasks.map((task) => (
                            <li key={task.id} className="flex items-center justify-between gap-2 rounded px-1.5 py-1 text-xs">
                                <span className="flex min-w-0 items-center gap-1.5">
                                    <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", taskDot(task.status))} />
                                    <span className="truncate text-muted-foreground">
                                        第 {(items.get(task.batchItemKey ?? "") ?? 0) + 1} 题
                                    </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                                    {statusIcon(task.status)}
                                    {task.status === "saved" && !task.errorItemId ? labels.deleted : labels[task.status]}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>

                <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
                    <Button asChild variant="link" size="sm" className="px-0 text-xs text-muted-foreground">
                        <Link href="/import-tasks">{t.importBatch.backToTasks}</Link>
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                        {t.importBatch.parsingBackground}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}