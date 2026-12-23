"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Layers, Loader2, Minus, Plus, Save } from "lucide-react";
import { BatchDraftEditor } from "@/components/import-batch/batch-draft-editor";
import { BatchParsingDialog } from "@/components/import-batch/batch-parsing-dialog";
import { BatchPhasePanel } from "@/components/import-batch/batch-phase-panel";
import { BatchReviewEditor } from "@/components/import-batch/batch-review-editor";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PageLoading } from "@/components/ui/page-loading";
import { useLanguage } from "@/contexts/LanguageContext";
import { getAnalysisErrorMessage } from "@/lib/question/analysis-error";
import { loadImage, renderQuestionImage } from "@/lib/import/batch-crop";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { confirmAllImportBatch, conflictBatch, discardImportBatch, markImportBatchRead, retryImportBatch, startImportBatch } from "@/lib/import/import-batch-client";
import { MAX_START_IMAGES_LENGTH } from "@/lib/import/import-batch-types";
import type { BatchItemImage } from "@/lib/import/import-batch-client";
import { retryImportTask } from "@/lib/import/import-task-client";
import type { ImportTaskSummary } from "@/lib/import/import-task-types";
import { usePageTitle } from "@/lib/page-title";
import { fetchConfirmBeforeImport } from "@/lib/import/question-import";
import { boundingRegion, readyItems } from "@/lib/question-split/draft";
import type { BatchDraft } from "@/lib/question-split/draft";
import { useImportBatch } from "@/lib/hooks/use-import-batch";
import { usePageImage } from "@/lib/hooks/use-page-image";

/**
 * 多题批次页：分题中 → 预览与调整 → 开始后的统一进度。刷新、锁屏、换设备打开都从服务端取回同一批次；
 * 后台完成只更新本页内容，不会切走正在编辑的内容。
 */
export default function ImportBatchPage() {
    const params = useParams();
    const router = useRouter();
    const id = params.id as string;
    const { t } = useLanguage();
    usePageTitle(t.importBatch.title);
    const batchState = useImportBatch(id, { onConflict: () => toast.info(t.importBatch.conflict) });
    const { batch, draft, notFound } = batchState;
    const image = usePageImage(batch?.source === "image" ? batch.imageData : null);
    const [confirmBeforeImport, setConfirmBeforeImport] = useState<boolean | null>(null);
    const [starting, setStarting] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [analysisMode, setAnalysisMode] = useState<"ai" | "tags" | "none">("ai");
    // P3：多题录入页左侧预览的当前页（必须放在所有提前 return 之前，否则违反 hooks 顺序导致白屏）
    const [reviewPage, setReviewPage] = useState(1);
    const [zoomPct, setZoomPct] = useState(100);   // 100 = 适应视口；>100 放大并可在画布内滚动
    // 预览定位框与右侧题目卡联动：点框 = 选中该题
    const [activeKey, setActiveKey] = useState<string | null>(null);
    // 解析后：当前选中的题（三段式右栏就地校对，不再跳 /import-tasks/<id>）
    const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
    // 校准页的「取消 / 保存到错题本」放在页面标题栏（多题录入那一行右侧），句柄由编辑器注册
    const reviewActions = useRef<{ save: () => void; cancel: () => void } | null>(null);
    const [reviewReady, setReviewReady] = useState(false);
    const [reviewSaving, setReviewSaving] = useState(false);
    // 解析进度弹窗：点「解析」后自动弹出，用户可「后台继续」关掉；解析完成自动隐藏
    const [parsingDismissed, setParsingDismissed] = useState(false);
    // 原始 PDF 的真实页数（翻页上限）；没有 PDF 时为 0，回退到草稿里的最大页码
    const [pdfPageCount, setPdfPageCount] = useState(0);
    const markedRead = useRef<string | null>(null);
    // 在渲染期间根据草稿调整默认解析方式（所有已选题都带答案时默认「按原样入库」）：
    // 用上一次渲染的 draft 引用与本次比较，仅在 draft 变化时同步，避免 effect 级联渲染
    const [prevDraftRef, setPrevDraftRef] = useState<BatchDraft | null>(null);
    if (draft !== prevDraftRef) {
        setPrevDraftRef(draft);
        if (draft && batch?.source === "text") {
            const ready = readyItems(draft, "text");
            setAnalysisMode(ready.length > 0 && ready.every((item) => item.answer?.trim()) ? "tags" : "ai");
        }
    }

    // 解析完成后自动选中第一道待校对；保存后「待校对集合」变化会重新触发，顺位跳下一题。
    // 用「上次处理过的签名」比较（与上面 draft 同步同一套写法），避免在 effect 里同步 setState。
    const [autoSelectedSig, setAutoSelectedSig] = useState<string | null>(null);
    if (batch && batch.status !== "draft") {
        const reviewIds = batch.tasks.filter((task) => task.status === "review").map((task) => task.id);
        const sig = reviewIds.join(",");
        if (autoSelectedSig !== sig) {
            setAutoSelectedSig(sig);
            const keepCurrent = !!selectedTaskId && reviewIds.includes(selectedTaskId);
            if (!keepCurrent) setSelectedTaskId(reviewIds[0] ?? null);
        }
    }

    useEffect(() => {
        fetchConfirmBeforeImport().then(setConfirmBeforeImport);
    }, []);

    // 原始 PDF 的真实页数：多题录入页翻页上限（没有 PDF 时保持 0）
    useEffect(() => {
        if (batch?.status !== "draft") return;
        let cancelled = false;
        fetch(`/api/import-batches/${id}/pages`)
            .then((response) => (response.ok ? response.json() as Promise<{ count: number }> : null))
            .then((data) => { if (!cancelled && data) setPdfPageCount(data.count || 0); })
            .catch(() => { if (!cancelled) setPdfPageCount(0); });
        return () => { cancelled = true; };
    }, [batch?.status, id]);

    // 打开即视为已查看
    useEffect(() => {
        if (!batch?.unread || markedRead.current === `${batch.id}:${batch.phase}:${batch.counts.active}`) return;
        markedRead.current = `${batch.id}:${batch.phase}:${batch.counts.active}`;
        markImportBatchRead(batch.id).catch((error: unknown) => frontendLogger.warn('[ImportBatch]', 'Mark read failed', { error }));
    }, [batch]);

    if (notFound) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-6 md:px-8 md:py-8">
                <EmptyState icon={Layers} title={t.importBatch.notFound} action={<Link href="/import-tasks"><Button>{t.importTasks.viewTasks}</Button></Link>} />
        </main>
        );
    }
    if (!batch || confirmBeforeImport === null || (batch.source === "image" && batch.status === "draft" && !image)) return <PageLoading />;

    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        try {
            await action();
        } catch (error) {
            const latest = conflictBatch(error);
            if (latest) {
                batchState.replace(latest);
                toast.info(t.importBatch.conflict);
            } else {
                toast.error(getAnalysisErrorMessage(error, t));
            }
        } finally {
            setBusy(false);
        }
    };

    const start = async () => {
        if (!draft) return;
        setStarting(t.importBatch.submitting);
        try {
            if (!await batchState.save()) return;
            // 诊断：本地草稿的选择/就绪条数与服务端版本一起记下来，出现“只解析了 1 条”时能对上
            frontendLogger.info('[ImportBatch]', 'Start clicked', {
                version: batchState.version(),
                items: draft.items.length,
                selected: draft.items.filter((item) => item.selected).length,
                ready: readyItems(draft, batch.source).length,
            });
            let images: BatchItemImage[] | undefined;
            if (batch.source === "image") {
                if (!batch.imageData) throw new Error("IMAGE_EMPTY");
                const page = await loadImage(batch.imageData);
                const ready = readyItems(draft, "image");
                images = [];
                let bytes = 0;
                for (const item of ready) {
                    setStarting(t.importBatch.cropping.replace("{done}", String(images.length + 1)).replace("{total}", String(ready.length)));
                    const rendered = await renderQuestionImage(page, item.regions);
                    bytes += rendered.bytes;
                    images.push({ key: item.key, imageBase64: rendered.dataUrl, imageInfo: { outputWidth: rendered.width, outputHeight: rendered.height, outputBytes: rendered.bytes, quality: rendered.quality } });
                }
                // 与服务端相同的总量上限：超出时不提交，批次保持待确认
                if (images.reduce((sum, image) => sum + image.imageBase64.length, 0) > MAX_START_IMAGES_LENGTH) {
                    toast.error(t.errors.IMPORT_BATCH_TOO_LARGE);
                    return;
                }
                setStarting(t.importBatch.uploadingImages.replace("{count}", String(images.length)).replace("{size}", `${(bytes / 1024 / 1024).toFixed(1)}MB`));
            }
            // 先落盘草稿：配图、选项裁图等编辑都在草稿里，服务端 startImportBatch 读的是库里的草稿。
            // 不 flush 就上传，刚在解析前页加好的配图会在解析后消失（校准页只剩整题切图）。
            // save() 返回 false 表示有冲突或保存失败：此时草稿与服务端不一致，先不开始解析
            if (!(await batchState.save())) {
                setStarting(null);
                toast.error(t.importBatch.conflict);
                return;
            }
            batchState.replace(await startImportBatch(batch.id, batchState.version(), images, analysisMode));
            setParsingDismissed(false);
            window.scrollTo({ top: 0 });
        } catch (error) {
            frontendLogger.error('[ImportBatch]', 'Start failed', { error });
            const latest = conflictBatch(error);
            if (latest) {
                batchState.replace(latest);
                toast.info(t.importBatch.conflict);
            } else {
                toast.error(getAnalysisErrorMessage(error, t));
            }
        } finally {
            setStarting(null);
        }
    };

    const discard = async () => {
        if (!await confirmDialog(t.importBatch.discardConfirm)) return;
        await run(async () => {
            await discardImportBatch(batch.id);
            toast.success(t.importBatch.discarded);
            router.push("/import-tasks");
        });
    };

    const retry = () => run(async () => {
        batchState.replace(await retryImportBatch(batch.id));
        toast.info(t.importTasks.retried);
    });

    const retryOne = (task: ImportTaskSummary) => run(async () => {
        await retryImportTask(task.id);
        toast.info(t.importTasks.retried);
        await batchState.refresh();
    });

    const confirmAll = () => run(async () => {
        const result = await confirmAllImportBatch(batch.id);
        batchState.replace(result.batch);
        toast.success(t.importBatch.confirmAllDone.replace("{count}", String(result.saved)));
    });

    const description = `${t.importBatch.source[batch.source]} · ${t.importBatch.phase[batch.phase]}`;

    /* 校准页：把 Tab / 进度 / 批量导入 / 取消 / 保存 全部塞进「多题录入」标题行右侧那块空白，
       不再单独占一条栏（用户指出那一大片空白浪费了）。 */
    const reviewTasks = batch.tasks ?? [];
    const itemIndexByKey = new Map((draft?.items ?? []).map((item, index) => [item.key, index]));
    const showReviewActions = batch.status !== "draft" && batch.status !== "splitting" && batch.status !== "failed" && reviewTasks.length > 0;
    const reviewFinished = batch.counts.saved + batch.counts.duplicate;
    const reviewHeaderActions = showReviewActions ? (
        <>
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t.importBatch.title}>
                {reviewTasks.map((task) => {
                    const index = itemIndexByKey.get(task.batchItemKey ?? "");
                    const active = task.id === selectedTaskId;
                    return (
                        <button
                            key={task.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setSelectedTaskId(task.id)}
                            data-testid="review-tab"
                            data-status={task.status}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:border-primary/50"}`}
                        >
                            第 {(index ?? 0) + 1} 题
                            <span className={`h-1.5 w-1.5 rounded-full ${task.status === "review" ? "bg-amber-500" : task.status === "saved" ? "bg-green-500" : task.status === "failed" ? "bg-red-500" : "bg-muted-foreground"}`} />
                        </button>
                    );
                })}
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">
                已完成 {reviewFinished}/{batch.counts.total}
                {batch.counts.review > 0 && <span className="ml-2 text-primary">待校对 {batch.counts.review}</span>}
                {batch.counts.failed > 0 && <span className="ml-2 text-destructive">失败 {batch.counts.failed}</span>}
            </span>
            {batch.counts.failed > 0 && (
                <Button type="button" size="sm" variant="outline" onClick={retry} disabled={busy}>
                    {t.importBatch.retryFailed.replace("{count}", String(batch.counts.failed))}
                </Button>
            )}
            {batch.counts.review > 0 && (
                <button
                    type="button"
                    onClick={confirmAll}
                    disabled={busy}
                    className="text-xs text-muted-foreground underline-offset-2 hover:text-primary hover:underline"
                >
                    {t.importBatch.confirmAll.replace("{count}", String(batch.counts.review))}
                </button>
            )}
            <Button type="button" size="sm" variant="outline" onClick={() => (reviewActions.current ? reviewActions.current.cancel() : setSelectedTaskId(null))}>
                {t.editor.cancel}
            </Button>
            <Button type="button" size="sm" onClick={() => reviewActions.current?.save()} disabled={!reviewReady || reviewSaving}>
                {reviewSaving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}
                {reviewSaving ? (t.common?.pleaseWait || "Please wait...") : t.editor.save}
            </Button>
        </>
    ) : undefined;

    // P3：多题录入页「左预览 + 右题目」。页码来自草稿条目的 page/pages（PDF 导入时写入）
    const pageNumbers = (draft?.items ?? []).flatMap((item) => item.pages?.length ? item.pages : (item.page ? [item.page] : []));
    const hasPageInfo = pageNumbers.length > 0;
    // 三段式（左预览/中列表/右详情）对图片批次同样生效：左栏用整卷图代替分页预览
    const showPreview = hasPageInfo || (batch.source === "image" && Boolean(image));
    const draftMaxPage = hasPageInfo ? Math.max(...pageNumbers) : 0;
    const totalPages = Math.max(pdfPageCount, draftMaxPage);

    return (
        <main className={hasPageInfo || batch.source === "image"
            ? "mx-auto max-w-[1700px] space-y-3 px-3 py-3 md:px-5 md:py-4"
            : "mx-auto max-w-4xl space-y-4 px-4 py-6 md:px-8 md:py-8"}>
            <div className="sticky top-0 z-30 -mx-3 mb-3 border-b bg-background/95 px-3 py-2 backdrop-blur md:-mx-5 md:px-5">
                <PageHeader backHref="/import-tasks" title={t.importBatch.title} description={description} actions={reviewHeaderActions} />
            </div>
            {batch.phase === "splitting" || batch.phase === "failed" ? (
                <BatchPhasePanel batch={batch} busy={busy} onRetry={retry} onDiscard={discard} />
            ) : batch.status === "draft" && draft ? (
                <div className={showPreview ? "xl:grid xl:h-[calc(100vh-8.5rem)] xl:grid-cols-[33%_minmax(0,1fr)] xl:items-stretch xl:gap-4" : ""}>
                {showPreview && (
                    // 预览占大头：左栏 ≥ 右栏宽度，图片按视口高度铺满，翻页与页码放工具条里
                    <div className="mb-3 xl:sticky xl:top-24 xl:mb-0">
                        {/* 规格对齐智能题库：工具条 36px、12px 字号、8px 圆角、预览区最高 60vh */}
                        <div className="relative overflow-hidden rounded-lg border bg-white">
                            <div className="flex h-9 items-center justify-between gap-2 border-b px-1">
                                <div className="flex items-center gap-0.5">
                                    <Button type="button" size="sm" variant="ghost" className="h-7 px-1.5 text-xs" disabled={reviewPage <= 1} onClick={() => setReviewPage((page) => Math.max(1, page - 1))}>
                                        <ChevronLeft className="h-3.5 w-3.5" />
                                    </Button>
                                    <span className="min-w-[64px] text-center text-xs tabular-nums text-muted-foreground">{reviewPage} / {totalPages}</span>
                                    <Button type="button" size="sm" variant="ghost" className="h-7 px-1.5 text-xs" disabled={reviewPage >= totalPages} onClick={() => setReviewPage((page) => Math.min(totalPages, page + 1))}>
                                        <ChevronRight className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                                <div className="flex items-center gap-0.5">
                                    <a
                                        className="px-1.5 text-xs text-muted-foreground underline-offset-2 hover:text-primary hover:underline"
                                        href={`/api/import-batches/${batch.id}/pages/${reviewPage}`}
                                        target="_blank"
                                        rel="noreferrer"
                                    >
                                        原图
                                    </a>
                                </div>
                            </div>
                            <div className="bg-[#f5f7fa] p-2">
                            {/* A4 比例（210:297）固定版心：纸张不会随图片宽高比变形，翻页时不跳 */}
                            <div className="relative mx-auto aspect-[210/297] h-[68vh] max-w-full overflow-auto rounded bg-white shadow-sm">
                                <img
                                    src={hasPageInfo ? `/api/import-batches/${batch.id}/pages/${reviewPage}` : image?.url}
                                    alt={hasPageInfo ? `第 ${reviewPage} 页` : "整卷原图"}
                                    className={zoomPct === 100
                                        ? "absolute inset-0 m-auto h-full w-full object-contain"
                                        : "block max-w-none"}
                                    style={zoomPct === 100 ? undefined : { width: `${zoomPct}%`, height: "auto" }}
                                    loading="lazy"
                                />
                                {/* 本题在该页的定位框：与右侧题卡一一对应，省得来回猜 */}
                                <div className="absolute inset-0">{/* 定位框按容器百分比叠加，可直接点选 */}
                                    {draft.items
                                        .filter((item) => (item.page ?? 1) === reviewPage)
                                        .map((item, index) => {
                                            const box = boundingRegion(item.regions ?? []);
                                            if (!box) return null;
                                            return (
                                                <div
                                                    key={item.key}
                                                    role="button"
                                                    tabIndex={0}
                                                    onClick={() => setActiveKey(item.key)}
                                                    onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") setActiveKey(item.key); }}
                                                    className={`absolute cursor-pointer rounded transition-all ${(activeKey ?? draft.items[0]?.key) === item.key
                                                        ? "z-10 border-2 border-primary bg-primary/15 shadow-[0_0_0_2px] shadow-primary/25"
                                                        : "border border-primary/45 bg-primary/[0.06] hover:bg-primary/15"}`}
                                                    style={{
                                                        left: `${box.x * 100}%`,
                                                        top: `${box.y * 100}%`,
                                                        width: `${box.width * 100}%`,
                                                        height: `${box.height * 100}%`,
                                                    }}
                                                >
                                                    <span className={`absolute -top-5 left-0 rounded px-1.5 text-[10px] font-medium leading-4 text-primary-foreground ${(activeKey ?? draft.items[0]?.key) === item.key ? "bg-primary" : "bg-primary/70"}`}>
                                                        {index + 1}{item.label ? ` · ${item.label}` : ""}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                </div>
                            </div>
                            </div>
                        </div>

                    </div>
                )}
                <BatchDraftEditor
                    threePane={showPreview}
                    activeKey={activeKey}
                    onActiveKeyChange={setActiveKey}
                    pageFilter={hasPageInfo ? reviewPage : undefined}
                    batch={batch}
                    draft={draft}
                    onEdit={batchState.edit}
                    onUndo={batchState.undo}
                    canUndo={batchState.canUndo}
                    saveState={batchState.saveState}
                    image={image}
                    confirmBeforeImport={confirmBeforeImport}
                    starting={starting}
                    onStart={start}
                    onDiscard={discard}
                    analysisMode={analysisMode}
                    onAnalysisModeChange={setAnalysisMode}
                    hasConflictCopy={!!batchState.conflictCopy}
                    onRestoreConflict={batchState.restoreConflictCopy}
                    onDismissConflict={batchState.dismissConflictCopy}
                />
                </div>
            ) : (
                // 解析后 = 校准页（图二）：3 段式但**不含整卷预览**
                //   左=题目 Tab + 当前题切图 + 题干预览 / 中=属性+题干+配图区+知识点 / 右=答案+解析
                // 解析前已把切图调准，此页只校准文字、答案与配图，不再对照整张图。
                <BatchReviewEditor
                    batch={batch}
                    busy={busy}
                    selectedTaskId={selectedTaskId}
                    onSelectTask={(task) => setSelectedTaskId(task?.id ?? null)}
                    onRetryOne={retryOne}
                    onSavedTask={() => { void batchState.refresh(); }}
                    /* 全部保存完就回识别任务列表：留在校准页只剩空白（图片与结果已入库清空） */
                    onFinished={() => router.push("/import-tasks")}
                    actionsRef={reviewActions}
                    onActionsReady={setReviewReady}
                    onSavingChange={setReviewSaving}
                />
            )}
                    <BatchParsingDialog
                        batch={batch}
                        open={!parsingDismissed && batch.counts.active > 0}
                        onOpenChange={(open) => setParsingDismissed(!open)}
                    />
                    {showPreview && draft && batch.status === "draft" ? (
                        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center xl:pl-[240px]">
                        <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border bg-background/95 px-1.5 py-1 shadow-[0_4px_16px_rgba(16,24,40,0.12)] backdrop-blur">
                        <Button type="button" size="sm" variant="ghost" className="h-6 w-6 rounded-full p-0" disabled={zoomPct <= 50} onClick={() => setZoomPct((v) => Math.max(50, v - 10))}>
                        <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <button type="button" className="min-w-[46px] rounded-full px-1 text-xs font-medium tabular-nums hover:text-primary" onClick={() => setZoomPct(100)} title="点击回到适应">
                        {zoomPct}%
                        </button>
                        <Button type="button" size="sm" variant="ghost" className="h-6 w-6 rounded-full p-0" disabled={zoomPct >= 300} onClick={() => setZoomPct((v) => Math.min(300, v + 10))}>
                        <Plus className="h-3.5 w-3.5" />
                        </Button>
                        </div>
                        </div>
                    ) : null}
        </main>
    );
}
