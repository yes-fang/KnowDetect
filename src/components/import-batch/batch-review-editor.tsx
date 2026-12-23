"use client";

/**
 * 解析完成后的校准页（图二）：3 段式，**没有整卷预览**。
 *
 *   左：题目 Tab（只列当前页的题）+ 当前题裁切图 + 题干文字预览（只读）
 *   中：属性行 + 题目内容 + 配图调整区 + 知识点
 *   右：参考答案 + 解析思路 + 错因
 *
 * 为什么不再跳 /import-tasks/<id>：以前每题一个链接，校对 N 题要离开本页 N 次，
 * 三段式在解析后就没了。现在整页校对，保存后自动跳下一道待校对。
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2, PencilLine, RotateCcw } from "lucide-react";
import { CorrectionEditor } from "@/components/correction-editor";
import { BatchQuestionPreview } from "@/components/import-batch/batch-question-preview";
import { ReviewFigure } from "@/components/import-batch/review-figure";
import { QuestionSaveError } from "@/components/question-save-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { getAnalysisErrorMessage } from "@/lib/question/analysis-error";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { confirmImportTask, fetchImportTask } from "@/lib/import/import-task-client";
import { stripFigureDescriptions } from "@/lib/question/question-identity";
import type { ImportBatchDetail } from "@/lib/import/import-batch-types";
import type { ImportTaskDetail, ImportTaskSummary } from "@/lib/import/import-task-types";
import type { ReviewedQuestion } from "@/lib/hooks/use-question-import";

interface BatchReviewEditorProps {
    batch: ImportBatchDetail;
    busy: boolean;
    selectedTaskId: string | null;
    onSelectTask: (task: ImportTaskSummary | null) => void;
    onRetryOne: (task: ImportTaskSummary) => void;
    /** 单题保存成功后：刷新批次（计数变化）并自动跳下一道待校对 */
    onSavedTask: (task: ImportTaskSummary) => void;
    /** 本批最后一道保存完：页面该离开校准页（回识别任务列表），不能停在空白页 */
    onFinished?: () => void;
    /** 保存/取消句柄（由页面标题栏的按钮调用） */
    actionsRef?: React.MutableRefObject<{ save: () => void; cancel: () => void } | null>;
    /** 句柄可用/失效通知页面标题栏（启用/禁用保存按钮） */
    onActionsReady?: (ready: boolean) => void;
    /** 保存中状态通知页面标题栏（按钮转圈） */
    onSavingChange?: (saving: boolean) => void;
}

function StatusLine({ task }: { task: ImportTaskSummary }) {
    const { t } = useLanguage();
    const labels = t.importBatch.itemStatus;
    if (task.status === "saved") {
        const text = !task.errorItemId ? labels.deleted : task.duplicate ? labels.duplicate : labels.saved;
        return <span className="flex items-center gap-1 text-xs text-green-700 dark:text-green-300"><CheckCircle2 className="h-3.5 w-3.5" />{text}</span>;
    }
    if (task.status === "failed") return <span className="flex items-center gap-1 text-xs text-destructive"><AlertCircle className="h-3.5 w-3.5" />{labels.failed}</span>;
    if (task.status === "review") return <span className="flex items-center gap-1 text-xs text-primary"><PencilLine className="h-3.5 w-3.5" />{labels.review}</span>;
    return <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />{labels[task.status]}</span>;
}

/** 从 figuresJson 推导配图位置：layout 优先；老数据把 align=left（居左）当位置用 */
function deriveFigureLayout(raw: string | null | undefined): "left" | "below" | "right" {
    try {
        const list = JSON.parse(raw || "[]") as Array<{ layout?: string; align?: string }>;
        const first = Array.isArray(list) ? list[0] : null;
        if (first?.layout === "left" || first?.layout === "right" || first?.layout === "below") return first.layout;
        if (first?.align === "left") return "left";
    } catch {
        /* 坏 JSON 当作没有位置设置 */
    }
    return "below";
}

function mergeFigureLayout(raw: string | null, layout: "left" | "below" | "right"): string | null {
    if (!raw) return null;
    try {
        const list = JSON.parse(raw) as Array<Record<string, unknown>>;
        if (!Array.isArray(list) || list.length === 0) return raw;
        return JSON.stringify(list.map((item, index) => (index === 0 ? { ...item, layout } : item)));
    } catch {
        return raw;
    }
}

export function BatchReviewEditor({
    batch, busy, selectedTaskId, onSelectTask, onRetryOne, onSavedTask, onFinished,
    actionsRef: externalActionsRef, onActionsReady, onSavingChange,
}: BatchReviewEditorProps) {
    const { t } = useLanguage();
    const entries = new Map((batch.draft?.items ?? []).map((item, index) => [item.key, { item, index }]));

    const selected = batch.tasks.find((task) => task.id === selectedTaskId) ?? null;
    /**
     * 完整结果按「题 id」缓存：切换题目不会残留上一题的编辑内容，
     * 也不用在 effect 里同步 setState（会触发 react-hooks/set-state-in-effect）。
     */
    const [fetched, setFetched] = useState<{ id: string; task: ImportTaskDetail | null; error: string | null } | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    /** 原图放大弹窗：左栏窄，手写小字看不清 */
    const [zoomOpen, setZoomOpen] = useState(false);
    /** 左栏宽度（可拖拽）——文字题干要够宽才读得舒服，图也别太挤 */
    const [leftWidth, setLeftWidth] = useState(520);
    /** 本页刚保存过的任务：本地快照的 status 还没刷新，查找「下一道待校对」时要排除，否则会跳回空白页 */
    const [justSaved, setJustSaved] = useState<string[]>([]);
    /** 编辑框里的实时内容（按 taskId）：左栏「题目预览」跟它走，改题干预览立刻变 */
    const [liveDrafts, setLiveDrafts] = useState<Record<string, ReviewedQuestion>>({});
    /** 配图位置：每道题单独记（按 taskId），初始值从 figuresJson 推导 */
    const [layoutByTask, setLayoutByTask] = useState<Record<string, "left" | "below" | "right">>({});
    const draggingRef = useRef(false);
    const gridRef = useRef<HTMLDivElement | null>(null);

    const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        draggingRef.current = true;
        const move = (e: PointerEvent) => {
            if (!draggingRef.current || !gridRef.current) return;
            const left = gridRef.current.getBoundingClientRect().left;
            const next = Math.min(760, Math.max(300, Math.round(e.clientX - left)));
            setLeftWidth(next);
        };
        const up = () => {
            draggingRef.current = false;
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    };
    // 保存中状态上报页面标题栏（按钮转圈/禁用）
    useEffect(() => { onSavingChange?.(saving); }, [saving, onSavingChange]);
    /* 保存/取消句柄交给页面标题栏（「多题录入」那一行）*/
    const detail = selected && fetched?.id === selected.id ? fetched.task : null;
    const loadingDetail = !!selected && selected.status === "review" && !detail && !(fetched?.id === selected.id && fetched.error);

    // 选中的题是「待校对」时才需要拉完整结果（Tab 上只有摘要）
    useEffect(() => {
        if (!selected || selected.status !== "review") return;
        const taskId = selected.id;
        let cancelled = false;
        fetchImportTask(taskId, { image: true })
            .then((task) => { if (!cancelled) setFetched({ id: taskId, task, error: null }); })
            .catch((error: unknown) => {
                frontendLogger.error("[BatchReview]", "Fetch task failed", { taskId, error });
                if (!cancelled) setFetched({ id: taskId, task: null, error: getAnalysisErrorMessage(error, t) });
            });
        return () => { cancelled = true; };
    }, [selected, t]);

    const save = async (data: ReviewedQuestion) => {
        if (!selected) return;
        const subjectId = selected.targetSubjectId ?? data.subjectId ?? null;
        setSaving(true);
        setSaveError(null);
        try {
            /* 配图由 CorrectionEditor 的 figureSlot 写入 data.figureImageUrl（ReviewedQuestion 类型没声明它），取出后归一 */
            const figureImage = (data as { figureImageUrl?: string | null }).figureImageUrl ?? figureUrl;
            await confirmImportTask(selected.id, {
                ...data,
                questionText: stripFigureDescriptions(data.questionText ?? ''),
                /* 没有配图时传 null 会撞 schema（null 不是可选字符串），统一转 undefined */
                figureImageUrl: figureImage || undefined,
                gradeSemester: data.gradeSemester || undefined,
                subjectId,
                ...(previewFiguresJson ? { figuresJson: previewFiguresJson } : {}),
            });
            toast.success(t.importBatch.itemStatus.saved);
            onSavedTask(selected);
            /* 保存后必须离开当前这道：还有待校对就跳下一道，没有了就交回页面（→ 识别任务列表）。
               以前只 refresh 不换选中，页面停在这道刚保存的题上，图片与结果已被服务端清空，看着就是空白。 */
            setJustSaved((prev) => [...prev, selected.id]);
            const nextPending = batch.tasks.find(
                (task) => task.status === "review" && task.id !== selected.id && !justSaved.includes(task.id),
            );
            if (nextPending) onSelectTask(nextPending);
            else onFinished?.();
        } catch (error) {
            setSaveError(getAnalysisErrorMessage(error, t));
            frontendLogger.error("[BatchReview]", "Save failed", { taskId: selected.id, error });
        } finally {
            setSaving(false);
        }
    };

    const figureLayout = (selected && layoutByTask[selected.id]) || deriveFigureLayout(detail?.figuresJson);
    const setFigureLayout = (next: "left" | "below" | "right") => {
        if (!selected) return;
        setLayoutByTask((prev) => ({ ...prev, [selected.id]: next }));
    };
    /** 当前位置写回 figuresJson（预览 + 保存共用） */
    const previewFiguresJson = mergeFigureLayout(detail?.figuresJson ?? null, figureLayout);

    const cropUrl = detail?.imageData ?? null;
    /* 配图 = 解析前页人工框选/调好的那张（ImportTask.figureImageData），不是整题切图；
       整题切图只是左栏「原图」。以前两者混用，校准页就显示成原题图了。 */
    const figureUrl = detail?.figureImageData ?? null;
    const result = detail?.result ?? null;
    const liveDraft = selected ? liveDrafts[selected.id] : undefined;
    /* 预览用实时编辑内容；还没有编辑动作时回落服务端识别结果 */
    const previewQuestionText = liveDraft?.questionText ?? result?.questionText ?? "";
    const previewFigureUrl = (liveDraft as { figureImageUrl?: string | null } | undefined)?.figureImageUrl ?? figureUrl;
    const excerpt = selected?.excerpt || (selected?.batchItemKey ? entries.get(selected.batchItemKey)?.item.text : "") || "";

    return (
        <div
            ref={gridRef}
            className="grid min-h-0 grid-cols-1 gap-3 xl:grid-cols-[var(--left-w)_10px_minmax(0,1fr)] xl:gap-0 xl:h-[calc(100vh-8.5rem)]"
            style={{ "--left-w": `${leftWidth}px` } as React.CSSProperties}
        >
                {/* 左栏：当前题切图 + 题目预览（打印效果）；Tab 已上移到顶部固定栏 */}
                <aside className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded-xl border bg-card p-3">
                    {/* 上：原图（完整、按栏宽；点击可放大） */}
                    <div className="rounded-lg border bg-muted/20 p-1.5">
                        <div className="mb-1 flex items-center justify-between px-0.5">
                            <p className="text-[11px] font-medium text-muted-foreground">原图 · 本题切图</p>
                            {cropUrl && <button type="button" onClick={() => setZoomOpen(true)} className="text-[10px] text-primary hover:underline">放大</button>}
                        </div>
                        {cropUrl ? (
                            <button type="button" onClick={() => setZoomOpen(true)} className="block w-full cursor-zoom-in" title="点击放大">
                                <img src={cropUrl} alt="题图" className="mx-auto w-full rounded object-contain" />
                            </button>
                        ) : (
                            <p className="py-6 text-center text-xs text-muted-foreground">这道题还没有裁切图</p>
                        )}
                    </div>

                    {/* 下：题目预览（文字版打印效果，不再放第二份原图） */}
                    <div className="min-h-0">
                        {result ? (
                            <BatchQuestionPreview
                                questionText={previewQuestionText}
                                figureImageUrl={previewFigureUrl}
                                figureSvg={result.figureSvg}
                                figuresJson={previewFiguresJson}
                                figureLayout={figureLayout}
                            />
                        ) : excerpt ? (
                            <div className="rounded-lg border bg-background p-2">
                                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{excerpt}</p>
                            </div>
                        ) : null}
                    </div>

                </aside>

                {/* 左右比例可拖拽：双击复位。文字题干要够宽才读得舒服 */}
                <div
                    role="separator"
                    aria-orientation="vertical"
                    title="拖动调整左右比例，双击复位（520px）"
                    onPointerDown={startDrag}
                    onDoubleClick={() => setLeftWidth(520)}
                    className="hidden xl:flex cursor-col-resize items-center justify-center rounded bg-border/50 transition-colors hover:bg-primary/40"
                >
                    <span className="h-10 w-[2px] rounded bg-muted-foreground/50" />
                </div>

                {/* 中栏 + 右栏：CorrectionEditor 的 batch 变体（题干/配图/知识点 | 答案/解析/错因） */}
                <section className="min-h-0 overflow-y-auto rounded-xl border bg-card px-4 py-4">
                    {!selected ? (
                        <p className="p-6 text-center text-sm text-muted-foreground">{t.importBatch.reviewHint}</p>
                    ) : selected.status === "review" ? (
                        loadingDetail || !detail ? (
                            <p className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.common.loading}</p>
                        ) : (
                            <div className="mx-auto w-full max-w-[900px] space-y-2">
                                <QuestionSaveError message={saveError} onDismiss={() => setSaveError(null)} />
                                <CorrectionEditor
                                    key={selected.id}
                                    variant="batch"
                                    hideHeader
                                    actionsRef={externalActionsRef}
                                    onActionsReady={onActionsReady}
                                    initialData={{ ...(detail.result ?? ({} as ReviewedQuestion)), figureImageUrl: figureUrl } as ReviewedQuestion}
                                    initialSubjectId={selected.targetSubjectId ?? selected.subjectId ?? undefined}
                                    onSave={save}
                                    onCancel={() => onSelectTask(null)}
                                    onDataChange={(draft) => {
                                        const next = draft as ReviewedQuestion;
                                        setLiveDrafts((prev) => (prev[selected.id] === next ? prev : { ...prev, [selected.id]: next }));
                                    }}
                                    figureSlot={(data, update) => (
                                        <ReviewFigure
                                            image={data.figureImageUrl ?? null}
                                            onChange={(next) => update({ figureImageUrl: next })}
                                            layout={figureLayout}
                                            onLayoutChange={setFigureLayout}
                                        />
                                    )}
                                />
                            </div>
                        )
                    ) : (
                        <div className="mx-auto w-full max-w-[900px] space-y-3 text-sm">
                            <StatusLine task={selected} />
                            <p className="text-muted-foreground">{excerpt}</p>
                            {selected.status === "saved" && selected.errorItemId && (
                                <Button asChild size="sm" variant="outline"><Link href={`/error-items/${selected.errorItemId}`}>{t.importBatch.viewItem}</Link></Button>
                            )}
                            {selected.status === "failed" && (
                                <Button type="button" size="sm" variant="outline" onClick={() => onRetryOne(selected)} disabled={busy}>
                                    <RotateCcw className="mr-1 h-3.5 w-3.5" />{t.importTasks.retry}
                                </Button>
                            )}
                            {selected.status === "analyzing" && <p className="text-muted-foreground">{t.importBatch.leaveHint}</p>}
                        </div>
                    )}
                </section>

                {/* 原图放大（左栏窄，手写小字看不清）；Radix 走 Portal，不占 grid 格子 */}
                <Dialog open={zoomOpen} onOpenChange={setZoomOpen}>
                    <DialogContent className="max-w-[min(94vw,1500px)] p-2">
                        <DialogTitle className="sr-only">原图放大</DialogTitle>
                        {cropUrl && <img src={cropUrl} alt="原图" className="mx-auto max-h-[85vh] w-auto rounded object-contain" />}
                    </DialogContent>
                </Dialog>
            </div>
    );
}
