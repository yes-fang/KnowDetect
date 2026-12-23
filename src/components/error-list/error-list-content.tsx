"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { GitCompareArrows, Inbox, ListChecks, Printer, Search } from "lucide-react";
import { ErrorItemCard } from "@/components/error-list/error-item-card";
import { FilterMenu } from "@/components/error-list/filter-menu";
import { PaperLevelFilter } from "@/components/error-list/paper-level-filter";
import { QuestionTypeFilter } from "@/components/error-list/question-type-filter";
import { ErrorListSelectionBar } from "@/components/error-list-selection-bar";
import { KnowledgeFilter } from "@/components/knowledge-filter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants/pagination";
import { buildErrorListParams } from "@/lib/error-list/error-list-filters";
import { NO_QUESTION_TYPE } from "@/lib/question/question-type";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { locateByShortId } from "@/lib/short-id/short-id-client";
import { isShortId } from "@/lib/short-id/short-id-format";
import type { ErrorListFilters, PaperLevelFilter as PaperLevel, TimeFilter } from "@/lib/error-list/error-list-filters";
import type { MasteryStatus } from "@/lib/mastery-status";
import type { ErrorItemSummary, PaginatedResponse } from "@/types/api";

interface ErrorListContentProps {
    subjectId?: string;
    subjectName?: string;
    tagSet?: string;
    /** 首次进入时的初始筛选（由外层从 URL 解析后传入） */
    initialFilters?: import("@/lib/error-list/error-list-filters").ErrorListSearchParamsFilters;
}

type KnowledgeFilterChange = {
    gradeSemester?: string;
    chapter?: string;
    tag?: string | null;
};

type ScanDupPair = {
    aId: string;
    bId: string;
    aShort: string;
    bShort: string;
    aText: string;
    bText: string;
    subject: string | null;
    similarity: number;
};

export function ErrorListContent({ subjectId, subjectName, tagSet = 'default', initialFilters }: ErrorListContentProps) {
    const { t } = useLanguage();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const [items, setItems] = useState<ErrorItemSummary[]>([]);
    const [loading, setLoading] = useState(true);
    // 输入态与提交态分离（2026-12-09 用户反馈：打字时列表一直跳动）。
    // searchInput = 输入框里正在打的字，只改本地，不触发任何请求；
    // search       = 已点「搜索」/回车提交的词，进入 filters → 才触发 fetchItems。
    const [searchInput, setSearchInput] = useState("");
    const [search, setSearch] = useState("");
    const [masteryFilter, setMasteryFilter] = useState<"all" | MasteryStatus>(initialFilters?.mastery ?? "all");
    const [timeFilter, setTimeFilter] = useState<TimeFilter>(initialFilters?.timeRange ?? "all");
    const [gradeFilter, setGradeFilter] = useState(initialFilters?.gradeSemester ?? "");
    const [chapterFilter, setChapterFilter] = useState(initialFilters?.chapter ?? "");
    const [paperLevelFilter, setPaperLevelFilter] = useState<PaperLevel>(initialFilters?.paperLevel ?? "all");
    const [questionTypesFilter, setQuestionTypesFilter] = useState<string[]>(initialFilters?.questionTypes ?? []);
    const [selectedTag, setSelectedTag] = useState<string | null>(initialFilters?.tag ?? null);
    // 2026-11-15 用户确认：错题已全部人工审核完毕，审核筛选与按钮整体下线（库里 reviewedAt 保留不动）
    // 分页状态
    const [page, setPage] = useState(initialFilters?.page ?? 1);
    const pageSize = DEFAULT_PAGE_SIZE;
    const [total, setTotal] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    // 多选模式状态
    const [isSelectMode, setIsSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [isDeleting, setIsDeleting] = useState(false);
    // 扫描重复对话框
    const [scanning, setScanning] = useState(false);
    const [scanResult, setScanResult] = useState<{ total: number; threshold: number; pairs: ScanDupPair[] } | null>(null);

    const filters: ErrorListFilters = useMemo(() => ({
        subjectId, search, mastery: masteryFilter, timeRange: timeFilter, tag: selectedTag,
        gradeSemester: gradeFilter, chapter: chapterFilter, paperLevel: paperLevelFilter,
        questionTypes: questionTypesFilter.map((value) => value === NO_QUESTION_TYPE ? "none" : value) as ErrorListFilters["questionTypes"],
        reviewed: null,
    }), [subjectId, search, masteryFilter, timeFilter, selectedTag, gradeFilter, chapterFilter, paperLevelFilter, questionTypesFilter]);

    // 把筛选写进 URL（不含搜索词）：浏览器后退、刷新、换设备都能回到同一个筛选
    useEffect(() => {
        // 注意：依赖里**不能有 search**。以前依赖整个 filters（含搜索词），
        // 结果每敲一个字就 router.replace 一次、整页重渲染，搜索框肉眼可见地抖。
        const params = buildErrorListParams({ ...filters, search: "" });
        params.delete("query");
        if (page > 1) params.set("page", String(page));
        const query = params.toString();
        const target = query ? `${pathname}?${query}` : pathname;
        if (target !== `${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`) {
            router.replace(target, { scroll: false });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 刻意不依赖 search：打字不该改 URL
    }, [subjectId, masteryFilter, timeFilter, selectedTag, gradeFilter, chapterFilter, paperLevelFilter, questionTypesFilter, page, pathname]);

    // 点「搜索」/回车：把输入提交成正式搜索词 → 触发一次 fetchItems
    const applySearch = useCallback(() => {
        setSearch(searchInput.trim());
        if (page !== 1) setPage(1);
    }, [searchInput, page]);

    const handleFilterChange = ({ gradeSemester, chapter, tag }: KnowledgeFilterChange) => {
        if (gradeSemester !== undefined) setGradeFilter(gradeSemester);
        if (chapter !== undefined) setChapterFilter(chapter);
        // KnowledgeFilter 清除标签时传入 { tag: undefined }，统一转成 null
        setSelectedTag(tag === undefined ? null : tag);

        // 清除年级时一并清除章节和标签，清除章节时只清章节
        if (!gradeSemester) {
            setGradeFilter("");
            setChapterFilter("");
            setSelectedTag(null);
        } else if (!chapter) {
            setChapterFilter("");
        }
        setPage(1); // 筛选变化时重置页码
    };

    // 多选模式相关函数
    const toggleSelectMode = () => {
        setIsSelectMode(!isSelectMode);
        setSelectedIds(new Set());
    };

    const toggleSelectItem = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const fetchItems = useCallback(async () => {
        setLoading(true);
        try {
            const params = buildErrorListParams(filters);
            params.append("page", page.toString());
            params.append("pageSize", pageSize.toString());
            const response = await apiClient.get<PaginatedResponse<ErrorItemSummary>>(`/api/error-items/list?${params.toString()}`);
            setItems(response.items);
            setTotal(response.total);
            setTotalPages(response.totalPages);
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Failed to fetch error items', { error });
        } finally {
            setLoading(false);
        }
    }, [filters, page, pageSize]);

    const handleBatchDelete = async () => {
        if (selectedIds.size === 0) return;

        const confirmMsg = (t.notebook?.confirmBatchDelete || "Delete {count} items?").replace("{count}", selectedIds.size.toString());
        if (!(await confirmDialog(confirmMsg, { destructive: true }))) return;

        setIsDeleting(true);
        try {
            await apiClient.post("/api/error-items/batch-delete", { ids: Array.from(selectedIds) });
            toast.success(t.notebook?.batchDeleteSuccess || "Deleted successfully");
            setIsSelectMode(false);
            setSelectedIds(new Set());
            fetchItems();
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Batch delete failed', { error });
            toast.error(t.common?.messages?.deleteFailed || "Delete failed");
        } finally {
            setIsDeleting(false);
        }
    };

    // 追踪筛选条件是否变化（用于判断是否需要重置页码）
    const prevFiltersRef = useRef(filters);
    useEffect(() => {
        const filtersChanged = prevFiltersRef.current !== filters;
        prevFiltersRef.current = filters;

        if (filtersChanged && page !== 1) {
            // 筛选条件变化且不在第一页，重置到第一页（会再次触发此 effect）
            setPage(1);
            return;
        }

        fetchItems();
    }, [page, filters, fetchItems]);

    // 扫描全库疑似重复
    const handleScanDuplicates = useCallback(async () => {
        setScanning(true);
        try {
            const res = await apiClient.get<{ total: number; threshold: number; pairs: ScanDupPair[] }>('/api/error-items/scan-duplicates');
            setScanResult({ total: res.total, threshold: res.threshold, pairs: res.pairs });
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Scan duplicates failed', { error });
            toast.error(t.common?.messages?.updateFailed || "扫描失败，请重试");
        } finally {
            setScanning(false);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 与 fetchItems 一致，排除稳定引用 apiClient/t/frontendLogger/toast
    }, []);

    // 把一条重复题合并进保留题
    const handleMergeDup = useCallback(async (pair: ScanDupPair, intoId: string, dupId: string) => {
        const ok = await confirmDialog(`「${dupId === pair.aId ? pair.aShort : pair.bShort}」将被合并进「${intoId === pair.aId ? pair.aShort : pair.bShort}」，转做错记录。确定？`);
        if (!ok) return;
        try {
            await apiClient.post('/api/error-items/' + encodeURIComponent(intoId) + '/merge', { intoId, dupId });
            toast.success("已合并");
            // 重新扫描并刷新列表
            const res = await apiClient.get<{ total: number; threshold: number; pairs: ScanDupPair[] }>('/api/error-items/scan-duplicates');
            setScanResult({ total: res.total, threshold: res.threshold, pairs: res.pairs });
            await fetchItems();
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Merge duplicate failed', { error });
            toast.error("合并失败");
        }
    }, [fetchItems]);

    return (
        <div className={`space-y-6 ${isSelectMode ? "pb-40 sm:pb-24" : ""}`}>
            <div className="flex flex-col gap-3 lg:flex-row">
                <div className="relative w-full lg:flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        placeholder={t.notebook.search}
                        title={t.shortId.searchHint}
                        className="h-10 rounded-xl bg-card pl-9"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        onKeyDown={async (e) => {
                            const value = searchInput.trim();
                            // 回车：先走短 ID 直达（输完 ID 直接进题）
                            if (e.key !== "Enter" || !isShortId(value)) return;
                            const id = await locateByShortId(value);
                            if (id) { router.push(`/error-items/${id}`); return; }
                            // 否则按正常搜索提交
                            applySearch();
                        }}
                    />
                </div>
                <Button variant="secondary" size="sm" className="h-10 shrink-0" onClick={applySearch}>
                    <Search className="mr-2 h-4 w-4" />
                    {t.notebook?.searchButton || "搜索"}
                </Button>
                <div className="flex flex-wrap gap-2">
                    <FilterMenu mastery={masteryFilter} timeRange={timeFilter} onMasteryChange={setMasteryFilter} onTimeRangeChange={setTimeFilter} />
                    <Button variant="outline" size="sm" className="h-10" onClick={() => router.push(`/print-preview?${buildErrorListParams(filters).toString()}`)}>
                        <Printer className="mr-2 h-4 w-4" />
                        {t.notebook?.exportPrint || "Export for Print"}
                    </Button>
                    <Button variant="outline" size="sm" className="h-10" onClick={handleScanDuplicates} disabled={scanning}>
                        <GitCompareArrows className="mr-2 h-4 w-4" />
                        {scanning ? (t.questionSimilarity?.scanning || "扫描中…") : (t.questionSimilarity?.scanDuplicates || "扫描重复")}
                    </Button>
                    {!isSelectMode && (
                        <Button variant="outline" size="sm" className="h-10" onClick={toggleSelectMode}>
                            <GitCompareArrows className="mr-2 h-4 w-4" />
                            {t.questionSimilarity.title}
                        </Button>
                    )}
                    <Button variant={isSelectMode ? "secondary" : "outline"} size="sm" className="h-10" onClick={toggleSelectMode}>
                        <ListChecks className="mr-2 h-4 w-4" />
                        {isSelectMode ? (t.notebook?.cancelSelect || "Cancel") : (t.notebook?.selectMode || "Select")}
                    </Button>
                </div>
            </div>

            {/* Advanced Filters Row */}
            <div className="flex flex-col sm:flex-row gap-4 items-stretch sm:items-center">
                <div className="w-full sm:w-auto">
                    <KnowledgeFilter gradeSemester={gradeFilter} tag={selectedTag} onFilterChange={handleFilterChange} subjectName={subjectName} tagSet={tagSet} />
                </div>
                <PaperLevelFilter value={paperLevelFilter} onChange={setPaperLevelFilter} />
            </div>

            <div className="space-y-2">
                <span className="text-sm text-muted-foreground">{t.questionType.label}</span>
                <QuestionTypeFilter value={questionTypesFilter} onChange={setQuestionTypesFilter} />
            </div>

            {selectedTag && (
                <div className="flex items-center gap-2 p-3 bg-muted rounded-lg">
                    <span className="text-sm text-muted-foreground">
                        {t.filter.filteringByTag || "Filtering by tag"}:
                    </span>
                    <Badge variant="secondary" className="cursor-pointer" onClick={() => setSelectedTag(null)}>
                        {selectedTag}
                        <span className="ml-1 text-xs">×</span>
                    </Badge>
                </div>
            )}

            {!loading && items.length === 0 && (
                <EmptyState icon={Inbox} title={t.notebook.emptyList} description={t.notebook.emptyListHint} />
            )}

            {loading && items.length === 0 && (
                <div className="grid gap-3 md:grid-cols-2">
                    {Array.from({ length: 6 }, (_, i) => (
                        <div key={i} className="h-44 animate-pulse rounded-2xl bg-muted" />
                    ))}
                </div>
            )}

            {/* 密度对齐智能题库：两列而不是三列，行内信息更可读；小圆角 + 细边框替代大卡片 */}
            <div className={`grid items-start gap-3 md:grid-cols-2 transition-opacity ${loading ? "opacity-60" : ""}`}>
                {items.map((item) => (
                    <ErrorItemCard
                        key={item.id}
                        item={item}
                        selectMode={isSelectMode}
                        selected={selectedIds.has(item.id)}
                        onToggleSelect={() => toggleSelectItem(item.id)}
                        selectedTag={selectedTag}
                        onTagClick={(tag) => setSelectedTag(selectedTag === tag ? null : tag)}
                    />
                ))}
            </div>

            <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} />

            {isSelectMode && (
                <ErrorListSelectionBar selectedIds={[...selectedIds]} deleting={isDeleting} onCancel={toggleSelectMode} onDelete={handleBatchDelete} />
            )}

            {/* 扫描重复结果弹窗 */}
            {scanResult && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setScanResult(null)}>
                    <div className="w-full max-w-2xl max-h-[80vh] overflow-auto rounded-2xl border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
                        <div className="mb-3 flex items-center justify-between">
                            <h3 className="text-lg font-semibold">
                                {scanResult.pairs.length === 0
                                    ? (t.questionSimilarity?.noDuplicates || "没有发现重复题 ✅")
                                    : `${t.questionSimilarity?.foundDuplicates || "发现疑似重复"}：${scanResult.pairs.length} 对（阈值 ${scanResult.threshold}%）`}
                            </h3>
                            <button className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={() => setScanResult(null)}>✕</button>
                        </div>
                        {scanResult.total > 0 && !scanResult.pairs.length && (
                            <p className="text-sm text-muted-foreground">{t.questionSimilarity?.scanResultHint || `已扫描 ${scanResult.total} 条，没有判定为重复的题目。`}</p>
                        )}
                        {scanResult.pairs.length > 0 && (
                            <ul className="space-y-3">
                                {scanResult.pairs.map((pair, idx) => (
                                    <li key={idx} className="rounded-xl border p-3">
                                        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                                            <span>
                                                <b className="text-foreground">{pair.aShort}</b> ↔ <b className="text-foreground">{pair.bShort}</b>
                                                {pair.subject ? ` ｜ ${pair.subject}` : ""}
                                            </span>
                                            <span className="font-medium text-destructive">{(pair.similarity * 100).toFixed(1)}%</span>
                                        </div>
                                        <p className="mb-1 line-clamp-1 text-sm">{pair.aText || "（无题干）"}</p>
                                        <p className="mb-2 line-clamp-1 text-sm text-muted-foreground">{pair.bText || "（无题干）"}</p>
                                        <button
                                            className="rounded-md bg-primary px-2 py-1 text-xs text-primary-foreground"
                                            onClick={() => handleMergeDup(pair, pair.aId, pair.bId)}
                                        >
                                            {t.questionSimilarity?.mergeIntoFirst || "保留 a 合并 b"}
                                        </button>
                                        <button
                                            className="ml-2 rounded-md bg-primary px-2 py-1 text-xs text-primary-foreground"
                                            onClick={() => handleMergeDup(pair, pair.bId, pair.aId)}
                                        >
                                            {t.questionSimilarity?.mergeIntoSecond || "保留 b 合并 a"}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <div className="mt-4 flex justify-end">
                            <Button size="sm" onClick={() => setScanResult(null)}>{t.common?.close || "关闭"}</Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
