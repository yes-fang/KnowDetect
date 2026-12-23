"use client";

/**
 * 复习单记录详情 —— 版式照搬「批改作业」详情页（2026-12-22 用户要求）：
 *   顶部：统计 + 判定快跳（全部 / 错 / 存疑 / 对，点一下跳到下一道这类题）
 *   左栏：页码 + 整页原图（适应 / 1:1）
 *   右栏：题号条（第N题，整块按判定填色，吸顶） + 题目详情卡
 *   详情卡顺序：题目 N/共 M → 判定 → 改判定 → 题干 → 他的答案 → 答案（正确答案）→ 错因归因 → 备注 → 上一题/下一题
 *
 * 与批改作业一致：题干用 MarkdownRenderer 排；题干不渲染配图/题图。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Loader2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { toast } from "@/lib/feedback";
import { ERROR_BEHAVIORS, ERROR_CODES } from "@/lib/question/error-cause";
import { compareAnswerParts, countMismatch, shouldShowParts } from "@/lib/answer-parts";
import { cn } from "@/lib/utils";

type Attribution = {
    behavior?: string | null;
    ecode?: string | null;
    evidence?: string;
    confidence?: number;
    source?: "ai" | "parent";
};

interface SheetQuestion {
    key?: string;
    pageIndex?: number;
    label: string;
    knowledgePoint: string;
    questionText: string;
    studentAnswer: string;
    answerText: string;
    correct: boolean;
    uncertain: boolean;
    reason?: string;
    verdict?: "correct" | "wrong" | null;
    note?: string;
    attribution?: Attribution;
}

interface SheetDetail {
    id: string;
    createdAt: string;
    status: string;
    pointsCount: number;
    totalCount: number;
    correctCount: number;
    missingCount: number;
    pageIndexes: number[];
    results: SheetQuestion[];
}

type LoadState = "loading" | "ready" | "missing";
type VerdictKey = "correct" | "wrong" | "unknown";
type JumpKey = "all" | VerdictKey;

const VERDICT_META: Record<VerdictKey, { label: string; className: string; fill: string; icon: typeof AlertTriangle }> = {
    correct: { label: "对", className: "text-emerald-600 dark:text-emerald-400", fill: "border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700", icon: AlertTriangle },
    wrong: { label: "错", className: "text-destructive", fill: "border-destructive bg-destructive text-white hover:bg-destructive/90", icon: AlertTriangle },
    unknown: { label: "存疑", className: "text-amber-600 dark:text-amber-400", fill: "border-amber-600 bg-amber-500 text-white hover:bg-amber-600", icon: AlertTriangle },
};

function keyOf(item: SheetQuestion, index: number): string {
    return item.key ?? `${item.pageIndex ?? 0}-${index}`;
}

/** 三态判定：未作答归到「存疑」（与批改作业一致：错 / 存疑 / 对） */
function verdictOf(item: SheetQuestion): VerdictKey {
    // 人工改判永远优先：未作答的题被家长点「判对」也要显示对（以前先判空 → 点了状态不变）
    if (item.verdict === "correct") return "correct";
    if (item.verdict === "wrong") return "wrong";
    if (!item.studentAnswer.trim()) return "unknown";
    if (item.correct) return "correct";
    if (item.uncertain) return "unknown";
    return "wrong";
}

export default function ReviewSheetDetailPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const sheetId = params?.id ?? "";
    const detailRef = useRef<HTMLElement | null>(null);
    /** 页面内题框缓存：OCR 一页要 7~9 秒，翻回已看过的页不再等 */
    const boxCacheRef = useRef<Map<number, Record<string, { x: number; y: number; w: number; h: number }>>>(new Map());
    const [boxesLoading, setBoxesLoading] = useState(false);

    const [detail, setDetail] = useState<SheetDetail | null>(null);
    const [state, setState] = useState<LoadState>("loading");
    const [activeKey, setActiveKey] = useState<string | null>(null);
    const [activePage, setActivePage] = useState(0);
    const [zoom, setZoom] = useState<"fit" | "actual">("fit");
    const [answerDraft, setAnswerDraft] = useState("");
    const [editingAnswer, setEditingAnswer] = useState(false);
    const [noteDraft, setNoteDraft] = useState("");
    const [behaviorDraft, setBehaviorDraft] = useState("");
    const [ecodeDraft, setEcodeDraft] = useState("");
    const [evidenceDraft, setEvidenceDraft] = useState("");
    const [saving, setSaving] = useState<"answer" | "note" | "verdict" | "attribution" | null>(null);
    const [regrading, setRegrading] = useState(false);
    const [reReading, setReReading] = useState(false);
    const [attributing, setAttributing] = useState(false);
    const [finalizing, setFinalizing] = useState(false);
    const [imageBroken, setImageBroken] = useState(false);
    /** 当前页每道题在原图上的归一化框（本地 OCR 锚点算出来，用于原图高亮当前题） */
    const [boxes, setBoxes] = useState<Record<string, { x: number; y: number; w: number; h: number }>>({});

    const load = useCallback(async () => {
        if (!sheetId) return;
        try {
            const response = await apiClient.get<SheetDetail>(`/api/review/sheets/${sheetId}`);
            setDetail(response);
            setActivePage(response.pageIndexes?.[0] ?? 0);
            setState("ready");
        } catch (error) {
            frontendLogger.error("[ReviewSheet]", "读取复习单记录失败", { error });
            setState("missing");
        }
    }, [sheetId]);

    useEffect(() => {
        void load();
    }, [load]);

    const items = useMemo(
        () => (detail?.results ?? []).map((item, index) => ({ item, key: keyOf(item, index), verdict: verdictOf(item) })),
        [detail],
    );
    const activeIndex = useMemo(
        () => Math.max(0, items.findIndex((entry) => entry.key === activeKey)),
        [items, activeKey],
    );
    const active = items[activeIndex];
    const activeItem = active?.item;
    /** 右栏题号条只显示「当前页」的题（用户 2026-12-22：左选第几页，右边就只显示该页题目） */
    const pageItems = useMemo(
        () =>
            items
                .map((entry, index) => ({ ...entry, number: index + 1 }))
                .filter((entry) => (entry.item.pageIndex ?? 0) === activePage),
        [items, activePage],
    );
    const pagePos = useMemo(
        () => pageItems.findIndex((entry) => entry.key === active?.key),
        [pageItems, active],
    );

    useEffect(() => {
        const item = items[activeIndex]?.item;
        if (!item) return;
        setAnswerDraft(item.studentAnswer ?? "");
        setEditingAnswer(false);
        setNoteDraft(item.note ?? "");
        setBehaviorDraft(item.attribution?.behavior ?? "");
        setEcodeDraft(item.attribution?.ecode ?? "");
        setEvidenceDraft(item.attribution?.evidence ?? "");
        if (typeof item.pageIndex === "number") {
            setActivePage(item.pageIndex);
            setImageBroken(false);
        }
        detailRef.current?.scrollTo({ top: 0 });
    }, [items, activeIndex]);

    // 当前页的题框：换页/换记录时按页拉一次（后端本地 OCR ~1 秒，前端缓存）
    useEffect(() => {
        if (!sheetId || state !== "ready") return;
        const cached = boxCacheRef.current.get(activePage);
        if (cached) {
            setBoxes(cached);
            setBoxesLoading(false);
            return;
        }
        let cancelled = false;
        setBoxes({});
        setBoxesLoading(true);
        apiClient
            .get<{ boxes: Record<string, { x: number; y: number; w: number; h: number }> }>(`/api/review/sheets/${sheetId}/boxes?page=${activePage}`)
            .then((response) => {
                if (cancelled) return;
                const next = response.boxes ?? {};
                boxCacheRef.current.set(activePage, next);
                setBoxes(next);
            })
            .catch(() => {
                if (!cancelled) setBoxes({});
            })
            .finally(() => {
                if (!cancelled) setBoxesLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [sheetId, activePage, state, detail]);

    const counts = useMemo(() => {
        const result: Record<JumpKey, number> = { all: items.length, correct: 0, wrong: 0, unknown: 0 };
        for (const entry of items) result[entry.verdict] += 1;
        return result;
    }, [items]);

    const patchItem = async (
        payload: { key: string; studentAnswer?: string; note?: string; verdict?: "correct" | "wrong" | null; attribution?: { behavior?: string | null; ecode?: string | null; evidence?: string } },
        kind: "answer" | "note" | "verdict" | "attribution",
    ) => {
        setSaving(kind);
        try {
            await apiClient.patch(`/api/review/sheets/${sheetId}`, payload);
            await load();
            if (kind === "answer") {
                setEditingAnswer(false);
                toast.success("已按新作答重新判分");
            } else if (kind === "note") toast.success("备注已保存");
            else if (kind === "attribution") toast.success("归因已保存");
            else toast.success("已更新判定");
        } catch (error) {
            frontendLogger.error("[ReviewSheet]", "保存失败", { error });
            toast.error("保存失败，稍后再试");
        } finally {
            setSaving(null);
        }
    };

    const jumpToVerdict = (value: JumpKey) => {
        if (items.length === 0) return;
        if (value === "all") {
            setActiveKey(items[0].key);
            return;
        }
        for (let step = 1; step <= items.length; step += 1) {
            const index = (activeIndex + step) % items.length;
            if (items[index].verdict === value) {
                setActiveKey(items[index].key);
                return;
            }
        }
    };

    const regrade = async () => {
        setRegrading(true);
        try {
            const response = await apiClient.post<{ correctCount: number; totalCount: number }>(`/api/review/sheets/${sheetId}/regrade`, {});
            await load();
            toast.success(`已重新判定：答对 ${response.correctCount}/${response.totalCount}`);
        } catch (error) {
            frontendLogger.error("[ReviewSheet]", "重新判定失败", { error });
            toast.error("重新判定失败，稍后再试");
        } finally {
            setRegrading(false);
        }
    };

    const reread = async () => {
        setReReading(true);
        try {
            await apiClient.post("/api/review/knowledge/grade-sheet", { regradeSheetId: sheetId }, { timeout: 300000, recoverable: true });
            await load();
            toast.success("已重新批改");
        } catch (error) {
            frontendLogger.error("[ReviewSheet]", "重新批改失败", { error });
            toast.error("重新批改失败，稍后再试");
        } finally {
            setReReading(false);
        }
    };

    const attributeWrong = async () => {
        setAttributing(true);
        try {
            const response = await apiClient.post<{ attributed: number; message?: string }>(`/api/review/sheets/${sheetId}/attribution`, {}, { timeout: 300000 });
            await load();
            toast.success(response.message ?? `已归因 ${response.attributed} 道判错题`);
        } catch (error) {
            frontendLogger.error("[ReviewSheet]", "归因失败", { error });
            toast.error("归因失败，稍后再试");
        } finally {
            setAttributing(false);
        }
    };

    /** 完成核对：把逐题改判固化为最终结果，并更新知识点掌握度 */
    const finalize = async () => {
        setFinalizing(true);
        try {
            const response = await apiClient.post<{ correctCount: number; total: number; updatedPoints: number }>(
                `/api/review/sheets/${sheetId}/finalize`,
                {},
            );
            await load();
            toast.success(`已保存核对结果：答对 ${response.correctCount}/${response.total}，更新 ${response.updatedPoints} 个知识点`);
        } catch (error) {
            frontendLogger.error("[ReviewSheet]", "完成核对失败", { error });
            toast.error("完成核对失败，稍后再试");
        } finally {
            setFinalizing(false);
        }
    };

    const removeSheet = async () => {
        try {
            await apiClient.delete(`/api/review/sheets/${sheetId}`);
            toast.success("已删除这条记录");
            router.push("/review");
        } catch (error) {
            frontendLogger.error("[ReviewSheet]", "删除记录失败", { error });
            toast.error("删除失败，稍后再试");
        }
    };

    if (state === "loading") {
        return (
            <main className="mx-auto max-w-6xl px-4 py-10 text-center text-sm text-muted-foreground">
                <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin" />
                加载中…
            </main>
        );
    }

    if (state === "missing" || !detail) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-16">
                <EmptyState
                    icon={AlertTriangle}
                    title="这条记录不存在或已删除"
                    description="上传记录保留在服务端，若已删除就看不到了。可以回到复习页重新上传。"
                    action={
                        <Button asChild variant="outline">
                            <Link href="/review">返回复习</Link>
                        </Button>
                    }
                />
            </main>
        );
    }

    const meta = activeItem ? VERDICT_META[verdictOf(activeItem)] : VERDICT_META.unknown;
    const activeVerdict = activeItem ? verdictOf(activeItem) : "unknown";
    const showAttribution = Boolean(activeItem && (activeVerdict === "wrong" || activeItem.attribution));
    // 逐空比对（与批改作业同一套）：多空的题只把写错的那一空打红圈，不再整串标红
    // 整题判定是「对」时不再画红圈：逐空比对只是辅助展示，不能和判定打架
    // （2026-12-22 实测：学生 D/C/A/B 与答案「D (Dad)…」判对，却被 4 空全标红）
    const rawParts = compareAnswerParts(activeItem?.answerText, activeItem?.studentAnswer);
    const answerParts = activeVerdict === "correct" ? rawParts.map((part) => (part.status === "mismatch" ? { ...part, status: "match" as const } : part)) : rawParts;
    const showParts = shouldShowParts(answerParts) && activeItem?.studentAnswer.trim() !== "";
    const mismatchCount = countMismatch(answerParts);

    return (
        <main className="mx-auto min-h-screen max-w-6xl space-y-4 px-4 py-6 pb-20 md:px-8 md:py-8 md:pb-8">
            <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="ghost" asChild>
                    <Link href="/review"><ArrowLeft className="mr-1 h-4 w-4" />返回</Link>
                </Button>
                <div className="min-w-0 flex-1">
                    <h1 className="text-lg font-semibold">
                        {new Date(detail.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 上传的复习单
                    </h1>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        共 {detail.totalCount} 题 · {detail.pageIndexes.length} 页 · {detail.pointsCount} 个知识点 · 答对 {detail.correctCount}/{detail.totalCount}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" className="h-8" disabled={reReading || regrading} onClick={() => void reread()}>
                        {reReading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}
                        {reReading ? "重新批改中…" : "重新批改"}
                    </Button>
                    <Button size="sm" variant="outline" className="h-8" disabled={regrading} onClick={() => void regrade()}>
                        {regrading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}重新判定
                    </Button>
                    <Button size="sm" variant="outline" className="h-8" disabled={attributing || counts.wrong === 0} onClick={() => void attributeWrong()}>
                        {attributing ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                        {attributing ? "归因中…" : "归因判错题"}
                    </Button>
                    <Button size="sm" className="h-8" disabled={finalizing} onClick={() => void finalize()}>
                        {finalizing ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1 h-3.5 w-3.5" />}
                        {finalizing ? "保存中…" : "完成核对"}
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 text-muted-foreground" onClick={() => void removeSheet()}>
                        <Trash2 className="mr-1 h-3.5 w-3.5" />删除
                    </Button>
                </div>
            </div>

            {detail.totalCount > 0 && detail.missingCount / detail.totalCount >= 0.5 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                    这张复习单有 {detail.missingCount}/{detail.totalCount} 题没认出作答，通常是拍得太远/太暗/字迹淡。可以逐题补填，也可以重拍一张更清晰的。
                </div>
            )}

            {/* 判定快跳：全部 / 错 / 存疑 / 对（与批改作业同一排样式，点一下跳到下一道这类题） */}
            <div className="flex flex-wrap items-center gap-1.5">
                {([
                    ["all", `全部 ${counts.all}`, "border-border"],
                    ["wrong", `错 ${counts.wrong}`, "border-destructive/40 text-destructive"],
                    ["unknown", `存疑 ${counts.unknown}`, "border-amber-500/40 text-amber-700 dark:text-amber-400"],
                    ["correct", `对 ${counts.correct}`, "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"],
                ] as [JumpKey, string, string][]).map(([value, label, cls]) => (
                    <Button
                        key={value}
                        size="sm"
                        variant="outline"
                        disabled={counts[value] === 0}
                        title={value === "all" ? "跳到第 1 题" : "跳到下一道这类题"}
                        className={cn("h-8 whitespace-nowrap text-xs", cls)}
                        onClick={() => jumpToVerdict(value)}
                    >
                        {label}
                    </Button>
                ))}
            </div>

            <div className="grid gap-3 md:grid-cols-[360px_minmax(0,1fr)] md:items-start xl:grid-cols-[400px_minmax(0,1fr)]">
                {/* 左栏：页码 + 原图 */}
                <div className="min-w-0 space-y-2 md:sticky md:top-20 md:max-h-[calc(100vh-7rem)] md:self-start">
                    {detail.pageIndexes.length > 1 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:thin]">
                            {detail.pageIndexes.map((pageIndex) => (
                                <Button
                                    key={pageIndex}
                                    size="sm"
                                    variant={pageIndex === activePage ? "default" : "outline"}
                                    className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs"
                                    onClick={() => {
                                        setActivePage(pageIndex);
                                        setImageBroken(false);
                                        const firstOnPage = items.find((entry) => (entry.item.pageIndex ?? 0) === pageIndex);
                                        if (firstOnPage) setActiveKey(firstOnPage.key);
                                    }}
                                >
                                    第 {pageIndex + 1} 页
                                </Button>
                            ))}
                        </div>
                    )}
                    <Card className="overflow-hidden p-0">
                        <div className="flex items-center justify-between border-b border-border px-2 py-1.5">
                            <span className="text-xs font-medium text-muted-foreground">
                                原卷{boxesLoading ? " · 正在定位题框…" : ""}
                            </span>
                            <div className="flex items-center gap-1">
                                <Button size="sm" variant={zoom === "fit" ? "secondary" : "ghost"} className="h-6 px-2 text-[11px]" onClick={() => setZoom("fit")}>适应</Button>
                                <Button size="sm" variant={zoom === "actual" ? "secondary" : "ghost"} className="h-6 px-2 text-[11px]" onClick={() => setZoom("actual")}>1:1</Button>
                            </div>
                        </div>
                        <div className="max-h-[68vh] overflow-auto bg-muted/30 p-2">
                            {imageBroken ? (
                                <p className="py-10 text-center text-xs text-muted-foreground">原图已过期清理（明细仍保留）</p>
                            ) : (
                                <div className={zoom === "fit" ? "relative mx-auto w-full" : "relative inline-block"}>
                                    <img
                                        key={activePage}
                                        src={`/api/review/sheets/${sheetId}/image?page=${activePage}`}
                                        alt="复习单原图"
                                        onError={() => setImageBroken(true)}
                                        className={zoom === "fit" ? "block h-auto w-full object-contain" : "block max-w-none"}
                                    />
                                    {active && boxes[active.key] ? (
                                        <div
                                            data-testid="active-question-box"
                                            className="pointer-events-none absolute rounded-sm border-2 border-blue-600 bg-blue-500/10"
                                            style={{
                                                left: `${boxes[active.key].x * 100}%`,
                                                top: `${boxes[active.key].y * 100}%`,
                                                width: `${boxes[active.key].w * 100}%`,
                                                height: `${boxes[active.key].h * 100}%`,
                                            }}
                                        >
                                            <span className="absolute -top-5 left-0 rounded bg-blue-600 px-1.5 text-[10px] font-medium leading-4 text-white">
                                                第{activeIndex + 1}题
                                            </span>
                                        </div>
                                    ) : null}
                                </div>
                            )}
                        </div>
                    </Card>
                </div>

                {/* 右栏：题号条吸顶 + 详情卡 */}
                <div className="flex min-w-0 flex-col gap-2 md:sticky md:top-20 md:max-h-[calc(100vh-7rem)] md:self-start">
                    <div className="hidden items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin] md:flex" role="tablist" aria-label="题号导航">
                        {pageItems.length === 0 && (
                            <span className="py-1.5 text-xs text-muted-foreground">这一页没有识别到题目</span>
                        )}
                        {pageItems.map(({ key, verdict, number }) => {
                            const isActive = active?.key === key;
                            const vmeta = VERDICT_META[verdict];
                            return (
                                <span key={key} className="flex shrink-0 items-center gap-1.5">
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={isActive}
                                        onClick={() => setActiveKey(key)}
                                        className={cn(
                                            "h-8 shrink-0 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition-all",
                                            vmeta.fill,
                                            isActive ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : "opacity-90 hover:opacity-100",
                                        )}
                                    >
                                        第{number}题
                                    </button>
                                </span>
                            );
                        })}
                    </div>

                    <section ref={detailRef} className="min-w-0 md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-1">
                        {activeItem ? (
                            <Card className="space-y-3 p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-xs text-muted-foreground">
                                        题目 {activeIndex + 1} / 共 {items.length} 题
                                        <span className="ml-2">{activeItem.knowledgePoint}</span>
                                    </div>
                                    <div className={cn("flex items-center gap-1.5 text-xs font-medium", meta.className)}>
                                        <span className={cn("inline-block h-2 w-2 rounded-full", activeVerdict === "correct" ? "bg-emerald-500" : activeVerdict === "wrong" ? "bg-destructive" : "bg-amber-500")} />
                                        判定：{meta.label}
                                    </div>
                                </div>

                                {/* 改判定：与批改作业同一排 */}
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="mr-0.5 text-xs text-muted-foreground">改判定</span>
                                    {([
                                        ["correct", "对"],
                                        ["wrong", "错"],
                                    ] as const).map(([value, label]) => {
                                        const isActive = activeItem.verdict === value;
                                        const tint = value === "correct"
                                            ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                            : "border-destructive/60 bg-destructive/10 text-destructive";
                                        return (
                                            <Button
                                                key={value}
                                                size="sm"
                                                variant="outline"
                                                disabled={saving === "verdict"}
                                                className={cn("h-9 whitespace-nowrap px-3 text-xs md:h-8 md:px-2.5 md:text-[13px]", isActive && tint)}
                                                onClick={() => void patchItem({ key: active.key, verdict: isActive ? null : value }, "verdict")}
                                            >
                                                {saving === "verdict" && isActive ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                                                {label}
                                                {isActive ? " ✓" : ""}
                                            </Button>
                                        );
                                    })}
                                    <span className="text-xs text-muted-foreground">{activeItem.verdict ? "已人工改判" : "当前为自动判定"}</span>
                                </div>

                                {/* 题干（纯文本/Markdown，不渲染配图） */}
                                {activeItem.questionText ? (
                                    <div className="[&_p]:my-0 [&_p]:mb-0.5">
                                        <MarkdownRenderer content={activeItem.questionText.replace(/\[([^\]\n]+)\]\(#center\)/g, "$1")} className="text-base leading-relaxed" />
                                    </div>
                                ) : (
                                    <p className="text-base leading-relaxed">（无题干）</p>
                                )}

                                {/* 他的答案：与批改作业同款答案条 */}
                                <div
                                    className={
                                        showParts
                                            ? "rounded-md border border-border bg-[#f8fafc] px-2.5 py-1.5 text-[13px] dark:bg-muted/40"
                                            : activeVerdict === "wrong"
                                                ? "rounded-md border border-destructive/50 bg-destructive/5 px-2.5 py-1.5 text-[13px] text-destructive"
                                                : activeVerdict === "correct"
                                                    ? "rounded-md border border-emerald-500/50 bg-emerald-500/5 px-2.5 py-1.5 text-[13px] text-emerald-700 dark:text-emerald-400"
                                                    : "rounded-md border border-border bg-[#f8fafc] px-2.5 py-1.5 text-[13px] text-muted-foreground dark:bg-muted/40"
                                    }
                                >
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="mr-1 whitespace-nowrap text-xs text-muted-foreground">他的答案</span>
                                        {!activeItem.studentAnswer.trim() && <span className="font-medium">（未作答/未识别）</span>}
                                        {activeItem.studentAnswer.trim() && !showParts && (
                                            <MarkdownRenderer content={activeItem.studentAnswer} className="font-medium" />
                                        )}
                                        {activeItem.studentAnswer.trim() && showParts && answerParts.map((part, partIndex) => (
                                            <span key={`${part.text}-${partIndex}`} className="inline-flex items-baseline gap-1">
                                                {part.label && <span className="text-xs text-muted-foreground">{part.label}：</span>}
                                                <span
                                                    className={
                                                        part.status === "mismatch"
                                                            ? "rounded-full px-1.5 font-semibold text-destructive ring-1 ring-destructive/70"
                                                            : part.status === "match"
                                                                ? "rounded-full px-1.5 font-medium text-emerald-700 dark:text-emerald-400"
                                                                : "rounded-full px-1.5 font-medium text-muted-foreground"
                                                    }
                                                    title={
                                                        part.status === "mismatch"
                                                            ? `正确答案：${part.expected ?? "（对不上）"}`
                                                            : part.status === "match"
                                                                ? "与答案一致"
                                                                : "无法自动对齐，请人工核对"
                                                    }
                                                >
                                                    {part.text}
                                                </span>
                                            </span>
                                        ))}
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="ml-auto h-6 shrink-0 px-2 text-[11px]"
                                            onClick={() => setEditingAnswer((v) => !v)}
                                        >
                                            <Pencil className="mr-1 h-3 w-3" />
                                            {editingAnswer ? "收起" : "改作答"}
                                        </Button>
                                    </div>
                                    {showParts && (
                                        <div className="mt-1 text-xs text-muted-foreground">
                                            共 {answerParts.length} 空
                                            {mismatchCount > 0 ? `，其中 ${mismatchCount} 空与答案不同（红圈）` : "，逐空都能对上"}
                                        </div>
                                    )}
                                    {editingAnswer && (
                                        <div className="mt-2 space-y-1.5">
                                            <Textarea
                                                value={answerDraft}
                                                onChange={(event) => setAnswerDraft(event.target.value)}
                                                autoFocus
                                                className="min-h-[64px] bg-background text-sm text-foreground"
                                                placeholder="系统识别错了就在这里改，按孩子实际写的填，保存后自动重判"
                                            />
                                            <Button
                                                size="sm"
                                                className="h-7"
                                                disabled={saving === "answer" || !answerDraft.trim() || answerDraft.trim() === activeItem.studentAnswer.trim()}
                                                onClick={() => void patchItem({ key: active.key, studentAnswer: answerDraft }, "answer")}
                                            >
                                                {saving === "answer" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}保存并重判
                                            </Button>
                                        </div>
                                    )}
                                </div>

                                {activeItem.reason && (
                                    <p className={cn("text-xs", meta.className)}>判定依据：{activeItem.reason}</p>
                                )}

                                {/* 答案：只留正确答案（与批改作业同款绿框） */}
                                <div>
                                    <div className="mb-1 text-[13px] font-medium">答案</div>
                                    <div className="rounded-md border border-border bg-[#f8fafc] p-2.5 dark:bg-muted/40">
                                        <div className="flex flex-wrap items-baseline gap-2 text-[13px] leading-[1.55]">
                                            <span className="text-[11px] font-semibold text-emerald-700/80 dark:text-emerald-400/80">正确答案</span>
                                            {activeItem.answerText ? (
                                                <MarkdownRenderer content={activeItem.answerText} className="font-medium" />
                                            ) : (
                                                <span className="font-medium">—</span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* 错因归因：判错题才有 */}
                                {showAttribution && (
                                    <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                                        <div className="mb-2 flex flex-wrap items-center gap-2">
                                            <span className="text-[13px] font-medium">错因归因</span>
                                            {activeItem.attribution?.source && (
                                                <Badge variant="outline" className="text-[10px]">
                                                    {activeItem.attribution.source === "parent" ? "家长确认" : "AI 建议"}
                                                    {typeof activeItem.attribution?.confidence === "number" && ` · ${Math.round(activeItem.attribution.confidence * 100)}%`}
                                                </Badge>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                            <label className="text-xs text-muted-foreground">
                                                行为错因（12 类）
                                                <select
                                                    className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground"
                                                    value={behaviorDraft}
                                                    onChange={(event) => setBehaviorDraft(event.target.value)}
                                                >
                                                    <option value="">（未归因）</option>
                                                    {ERROR_BEHAVIORS.map((behavior) => <option key={behavior} value={behavior}>{behavior}</option>)}
                                                </select>
                                            </label>
                                            <label className="text-xs text-muted-foreground">
                                                认知编号（E1–E9，可留空）
                                                <select
                                                    className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground"
                                                    value={ecodeDraft}
                                                    onChange={(event) => setEcodeDraft(event.target.value)}
                                                >
                                                    <option value="">（留空）</option>
                                                    {Object.entries(ERROR_CODES).map(([code, label]) => <option key={code} value={code}>{code} {label}</option>)}
                                                </select>
                                            </label>
                                        </div>
                                        <label className="mt-2 block text-xs text-muted-foreground">
                                            依据（一句话说清他做了什么）
                                            <Input value={evidenceDraft} onChange={(event) => setEvidenceDraft(event.target.value)} className="mt-1 h-8 text-sm" placeholder="例：把 12×82 算成 984，进位错" />
                                        </label>
                                        <Button
                                            size="sm"
                                            className="mt-2 h-7 px-2 text-xs"
                                            disabled={saving === "attribution"}
                                            onClick={() => void patchItem({ key: active.key, attribution: { behavior: behaviorDraft || null, ecode: ecodeDraft || null, evidence: evidenceDraft } }, "attribution")}
                                        >
                                            {saving === "attribution" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}保存归因
                                        </Button>
                                    </div>
                                )}

                                {/* 备注 */}
                                <div>
                                    <div className="mb-1 flex items-center justify-between">
                                        <span className="text-[13px] font-medium">备注</span>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 px-2 text-xs text-muted-foreground"
                                            disabled={saving === "note" || noteDraft === (activeItem.note ?? "")}
                                            onClick={() => void patchItem({ key: active.key, note: noteDraft }, "note")}
                                        >
                                            {saving === "note" ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}保存备注
                                        </Button>
                                    </div>
                                    <Textarea
                                        value={noteDraft}
                                        onChange={(event) => setNoteDraft(event.target.value)}
                                        className="min-h-[52px] text-sm"
                                        placeholder="卡壳点 / 当时怎么错的"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                    <Button variant="outline" size="sm" disabled={pagePos <= 0} onClick={() => setActiveKey(pageItems[pagePos - 1].key)}>
                                        <ChevronLeft className="mr-1 h-4 w-4" />上一题
                                    </Button>
                                    <Button variant="outline" size="sm" disabled={pagePos < 0 || pagePos >= pageItems.length - 1} onClick={() => setActiveKey(pageItems[pagePos + 1].key)}>
                                        下一题<ChevronRight className="ml-1 h-4 w-4" />
                                    </Button>
                                </div>
                            </Card>
                        ) : (
                            <Card className="space-y-2 p-8 text-center text-sm text-muted-foreground">
                                <p>没有可显示的题目</p>
                            </Card>
                        )}
                    </section>
                </div>
            </div>

            {/* 手机端：题号条吸底（与批改作业一致） */}
            <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-3 py-2 pb-safe backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden">
                <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:thin]" role="tablist" aria-label="题号导航">
                    {pageItems.map(({ key, verdict, number }) => {
                        const isActive = active?.key === key;
                        const vmeta = VERDICT_META[verdict];
                        return (
                            <button
                                key={key}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() => setActiveKey(key)}
                                className={cn(
                                    "h-8 shrink-0 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition-all",
                                    vmeta.fill,
                                    isActive ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : "opacity-90",
                                )}
                            >
                                第{number}题
                            </button>
                        );
                    })}
                </div>
            </div>
        </main>
    );
}
