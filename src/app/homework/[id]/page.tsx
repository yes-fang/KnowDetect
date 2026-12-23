"use client";

/**
 * 批改结果：布局对齐 skid-homework——
 * 左栏题目列表（md:col-span-1）+ 右栏详情（md:col-span-2）。
 * 右栏顺序：题目 N/共 M → 题干 → 答案块（他的/正确）→ 原图·纠错 → 上一题/下一题。
 */

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { usePageTitle } from "@/lib/page-title";
import { useHomeworkDetailActions } from "@/lib/hooks/use-homework-detail-actions";
import type { HomeworkBatchDetail, HomeworkItem, HomeworkVerdictFilter } from "@/lib/homework/types";
import { HomeworkDetailHeader } from "@/components/homework/homework-detail-header";
import { HomeworkVerdictFilterBar } from "@/components/homework/homework-verdict-filter";
import { HomeworkQuestionNav } from "@/components/homework/homework-question-nav";
import { HomeworkItemDetail } from "@/components/homework/homework-item-detail";
import { HomeworkPreviewModal } from "@/components/homework/homework-preview-modal";
import { HomeworkImportReviewModal } from "@/components/homework/homework-import-review-modal";
import { HomeworkRegradeDialog } from "@/components/homework/homework-regrade-dialog";
import { HomeworkPaperView } from "@/components/homework/homework-paper-view";

export default function HomeworkDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const [batch, setBatch] = useState<HomeworkBatchDetail | null>(null);
    const [items, setItems] = useState<HomeworkItem[]>([]);
    const [loading, setLoading] = useState(true);
    const detailRef = useRef<HTMLElement | null>(null);
    const [activeIndex, setActiveIndex] = useState(0);
    const [previewId, setPreviewId] = useState<string | null>(null);
    const [showFullPage, setShowFullPage] = useState(false);
    // 错题入库核对弹窗：点「确认并入库（N）」先开弹窗逐题核对，确认后才真正写库
    const [reviewOpen, setReviewOpen] = useState(false);
    // 重新批改弹窗：选「当前页」还是「全部页」
    const [regradeOpen, setRegradeOpen] = useState(false);
    // 手机端原卷视图当前看第几页（桌面端不用）
    const [paperPage, setPaperPage] = useState(0);

    usePageTitle("批改结果");

    const load = useCallback(() => {
        fetch(`/api/homework/${id}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                setBatch(data?.batch ?? null);
                setItems(data?.items ?? []);
            })
            .catch(() => {
                setBatch(null);
                setItems([]);
            })
            .finally(() => setLoading(false));
    }, [id]);

    useEffect(() => {
        load();
    }, [load]);

    // 切题时原卷跟着翻到该题所在页（手机上题号导航跨页时不会停在上一页）
    useEffect(() => {
        const region = items[activeIndex]?.regionJson;
        if (!region) return;
        try {
            const page = Number(JSON.parse(region)?.page ?? 0);
            if (Number.isFinite(page)) setPaperPage(page);
        } catch {
            // regionJson 坏了就保持当前页，不打断操作
        }
    }, [items, activeIndex]);

    // 右侧是独立滚动容器：切题后回到详情顶部，否则会停在上一题的滚动位置
    useEffect(() => {
        detailRef.current?.scrollTo({ top: 0 });
    }, [activeIndex]);

    // 哪些页还没批：按 regionJson.page 统计，和 imageCount 对比
    const processedPages = useMemo(
        () => new Set<number>(
            items.map((item) => {
                try {
                    return Number(JSON.parse(item.regionJson ?? "{}")?.page ?? 0);
                } catch {
                    return 0;
                }
            }),
        ),
        [items],
    );
    const missingPages = useMemo(
        () => Array.from({ length: batch?.imageCount ?? 0 }, (_, index) => index).filter(
            (index) => !processedPages.has(index),
        ),
        [batch, processedPages],
    );

    const pendingItems = items.filter((item) => !item.confirmed && item.verdict !== "correct");
    const active = items[activeIndex] ?? null;

    // 一键判定 / 单题解析 / 继续批改 / 入库 / 纠错 / 取消批订这些会写数据的动作
    const actions = useHomeworkDetailActions({ batchId: id, active, missingPages, reload: load });

    const selectFromPaper = (index: number) => {
        setActiveIndex(index);
        // 手机上点原卷框后，详情在下方，滚过去（延后一帧等 React 渲染完）
        requestAnimationFrame(() => {
            detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
    };

    // 判定快跳：从当前题往后找下一道该判定的题（循环）；不再过滤列表（题目列表已移除）
    const jumpToVerdict = (value: HomeworkVerdictFilter) => {
        if (items.length === 0) return;
        if (value === "all") {
            setActiveIndex(0);
            return;
        }
        for (let step = 1; step <= items.length; step += 1) {
            const index = (activeIndex + step) % items.length;
            if (items[index].verdict === value) {
                setActiveIndex(index);
                return;
            }
        }
    };

    if (loading) {
        return (
            <main className="mx-auto max-w-6xl px-4 py-10 text-center text-sm text-muted-foreground">
                <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin" />
                加载中…
            </main>
        );
    }

    return (
        <main className="mx-auto min-h-screen max-w-6xl space-y-4 px-4 py-6 pb-20 md:px-8 md:py-8 md:pb-8">
            <HomeworkDetailHeader
                batchId={id}
                batch={batch}
                missingPageCount={missingPages.length}
                continuing={actions.continuing}
                confirming={actions.confirming}
                pendingCount={pendingItems.length}
                regrading={actions.regrading}
                onOpenRegrade={() => setRegradeOpen(true)}
                onContinue={actions.continuePages}
                onCancelBatch={actions.cancelBatch}
                onConfirmAll={() => setReviewOpen(true)}
            />

            {/* 判定快跳：全部 / 错 / 存疑 / 对（点一下跳到下一道这类题） */}
            <HomeworkVerdictFilterBar items={items} onJump={jumpToVerdict} />

            {/* 手机端：作业帮式原卷视图（整页照片 + 题号框） */}
            <div className="md:hidden">
                <HomeworkPaperView
                    batchId={id}
                    items={items}
                    pageBoxes={batch?.pageBoxes}
                    activeIndex={activeIndex}
                    onSelect={selectFromPaper}
                    page={paperPage}
                    onPageChange={setPaperPage}
                />
            </div>

            {/* 手机端题号条：原卷下方吸底（整块按判定填色） */}
            <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 py-2 pb-safe backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden">
                <HomeworkQuestionNav items={items} activeIndex={activeIndex} onSelect={selectFromPaper} />
            </div>

            <div className="grid gap-3 md:grid-cols-[360px_minmax(0,1fr)] md:items-start xl:grid-cols-[400px_minmax(0,1fr)]">
                {/* 左栏：桌面端只留原卷预览（原图为底 + 题号框）；点框或右侧题号条切题 */}
                <div className="hidden md:block">
                    <HomeworkPaperView
                        batchId={id}
                        items={items}
                        pageBoxes={batch?.pageBoxes}
                        activeIndex={activeIndex}
                        onSelect={setActiveIndex}
                        page={paperPage}
                        onPageChange={setPaperPage}
                    />
                </div>

                {/* 右栏：题号条固定在详情上方（不随详情滚动），详情区自己滚动 */}
                <div className="flex min-w-0 flex-col gap-2 md:sticky md:top-20 md:max-h-[calc(100vh-7rem)] md:self-start">
                    <div className="hidden md:block">
                        <HomeworkQuestionNav items={items} activeIndex={activeIndex} onSelect={setActiveIndex} />
                    </div>
                    <HomeworkItemDetail
                        item={active}
                        index={activeIndex}
                        totalCount={items.length}
                        missingPageCount={missingPages.length}
                        sectionRef={detailRef}
                        actions={actions}
                        onPreview={setPreviewId}
                        onPrev={() => setActiveIndex((prev) => Math.max(0, prev - 1))}
                        onNext={() => setActiveIndex((prev) => Math.min(items.length - 1, prev + 1))}
                    />
                </div>
            </div>

            <p className="text-xs text-muted-foreground">
                只有「错」和「存疑」会在确认后写入错题库；「对」直接丢弃不占库。
            </p>

            <HomeworkPreviewModal
                batchId={id}
                previewId={previewId}
                showFullPage={showFullPage}
                onToggleFullPage={() => setShowFullPage((v) => !v)}
                onClose={() => setPreviewId(null)}
            />

            {/* 重新批改：当前页 / 全部页 */}
            <HomeworkRegradeDialog
                open={regradeOpen}
                currentPage={paperPage}
                pageCount={batch?.imageCount ?? 0}
                regrading={actions.regrading}
                onClose={() => setRegradeOpen(false)}
                onRegrade={(pages) => {
                    setRegradeOpen(false);
                    void actions.regradePages(pages);
                }}
            />

            {/* 错题入库核对：确认前逐题看原题图 + 配图；点「确认导入」才真正写库 */}
            <HomeworkImportReviewModal
                batchId={id}
                open={reviewOpen}
                confirming={actions.confirming}
                pageBoxes={batch?.pageBoxes}
                onClose={() => setReviewOpen(false)}
                onConfirm={async (overrides) => {
                    await actions.confirmAll(overrides);
                    setReviewOpen(false);
                }}
            />
        </main>
    );
}