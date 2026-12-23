"use client";

/**
 * 分析表：批改结果的「可编辑」视图，替代原来的订正单打印页。
 *
 * 自上而下三档：错 → 存疑 → 对（默认折叠）。
 * 存疑题可一键改判：点「判定为错」自动并入上面的错题区，点「判定为对」移到下面的对区。
 * 判定写回 HomeworkItem.verdict（复用 PATCH /api/homework/:id/items/:itemId）。
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Check, Loader2, Printer, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { PageLoading } from "@/components/ui/page-loading";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { getApiErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";
import { latexToPlain } from "@/lib/question/latex-to-text";

type Verdict = "correct" | "wrong" | "unknown";

interface AnalysisItem {
    id: string;
    order: number;
    questionText: string;
    answerText: string | null;
    studentAnswer: string | null;
    analysis: string | null;
    verdict: Verdict;
    confidence: number;
    confirmed: boolean;
    errorItemId: string | null;
    regionJson: string | null;
}

interface BatchSummary {
    id: string;
    status: string;
    totalCount: number;
    correctCount: number;
    wrongCount: number;
    pendingCount: number;
}

const SECTIONS: { key: Verdict; title: string; hint: string; tone: string }[] = [
    { key: "wrong", title: "错", hint: "确认做错的题，从这里入错题本", tone: "border-destructive/40 bg-destructive/5" },
    { key: "unknown", title: "存疑", hint: "AI 拿不准，你点一下「对 / 错」就把它们分流", tone: "border-amber-500/40 bg-amber-500/5" },
    { key: "correct", title: "对", hint: "已判对的题", tone: "border-emerald-500/40 bg-emerald-500/5" },
];

export default function HomeworkAnalysisPage() {
    const params = useParams<{ id: string }>();
    const id = params?.id;
    const [loading, setLoading] = useState(true);
    const [batch, setBatch] = useState<BatchSummary | null>(null);
    const [items, setItems] = useState<AnalysisItem[]>([]);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [showCorrect, setShowCorrect] = useState(false);

    const load = useCallback(async () => {
        if (!id) return;
        try {
            const data = await apiClient.get<{ batch: BatchSummary; items: AnalysisItem[] }>(`/api/homework/${id}`);
            setBatch(data.batch);
            setItems(data.items ?? []);
        } catch (error) {
            frontendLogger.error("[HomeworkAnalysis]", "加载失败", { error });
            toast.error(`加载失败：${getApiErrorMessage(error)}`);
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        // 进页面先拉一次数据：属于「与外部系统（接口）同步」，不是状态派生
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 首次加载
        void load();
    }, [load]);

    /** 改判：写库 + 本地即时挪位（不等刷新） */
    const setVerdict = async (item: AnalysisItem, verdict: Verdict) => {
        if (busyId) return;
        setBusyId(item.id);
        const previous = item.verdict;
        setItems((list) => list.map((row) => (row.id === item.id ? { ...row, verdict } : row)));
        setBatch((current) => {
            if (!current) return current;
            const next = { ...current };
            if (previous === "correct") next.correctCount -= 1;
            if (previous === "wrong") next.wrongCount -= 1;
            if (previous === "unknown") next.pendingCount -= 1;
            if (verdict === "correct") next.correctCount += 1;
            if (verdict === "wrong") next.wrongCount += 1;
            if (verdict === "unknown") next.pendingCount += 1;
            return next;
        });
        try {
            await apiClient.patch(`/api/homework/${id}/items/${item.id}`, { verdict });
        } catch (error) {
            frontendLogger.error("[HomeworkAnalysis]", "改判失败", { error });
            toast.error(`改判失败：${getApiErrorMessage(error)}`);
            // 回滚
            setItems((list) => list.map((row) => (row.id === item.id ? { ...row, verdict: previous } : row)));
            void load();
        } finally {
            setBusyId(null);
        }
    };

    const grouped = useMemo(() => {
        const bucket: Record<Verdict, AnalysisItem[]> = { wrong: [], unknown: [], correct: [] };
        for (const item of items) bucket[item.verdict]?.push(item);
        return bucket;
    }, [items]);

    if (loading) return <PageLoading />;

    return (
        <main className="mx-auto min-h-screen max-w-5xl space-y-4 px-4 py-6 md:px-8 md:py-8">
            <PageHeader
                title="分析表"
                backHref={`/homework/${id}`}
                description={
                    batch ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="whitespace-nowrap rounded-md border px-2 py-0.5">{batch.totalCount} 题</span>
                            <span className="whitespace-nowrap rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-destructive">
                                错 {batch.wrongCount}
                            </span>
                            <span className="whitespace-nowrap rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-700 dark:text-amber-400">
                                存疑 {batch.pendingCount}
                            </span>
                            <span className="whitespace-nowrap rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-400">
                                对 {batch.correctCount}
                            </span>
                        </div>
                    ) : undefined
                }
                actions={
                    <>
                        <Button size="sm" variant="outline" asChild>
                            <Link href={`/homework/${id}`}>
                                <ArrowLeft className="mr-1.5 h-4 w-4" />
                                回批改页
                            </Link>
                        </Button>
                        <Button size="sm" variant="ghost" asChild>
                            <Link href={`/homework/${id}/print`} target="_blank">
                                <Printer className="mr-1.5 h-4 w-4" />
                                打印订正单
                            </Link>
                        </Button>
                    </>
                }
            />

            {SECTIONS.map((section) => {
                if (section.key === "correct" && !showCorrect) {
                    return (
                        <Card key={section.key} className="flex items-center justify-between gap-2 border-emerald-500/40 bg-emerald-500/5 p-3">
                            <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                                对 {grouped.correct.length} 题（默认折叠）
                            </span>
                            <Button size="sm" variant="outline" onClick={() => setShowCorrect(true)}>
                                展开查看
                            </Button>
                        </Card>
                    );
                }
                if (section.key === "correct" && showCorrect) {
                    return (
                        <section key={section.key} className="space-y-2">
                            <div className="flex items-center justify-between">
                                <h2 className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                                    对 {grouped.correct.length} 题
                                </h2>
                                <Button size="sm" variant="ghost" onClick={() => setShowCorrect(false)}>收起</Button>
                            </div>
                            {grouped.correct.map((item) => (
                                <ItemCard key={item.id} item={item} busy={busyId === item.id} onVerdict={setVerdict} />
                            ))}
                        </section>
                    );
                }
                return (
                    <section key={section.key} className="space-y-2">
                        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 ${section.tone}`}>
                            <h2 className="text-sm font-semibold">
                                {section.title} {grouped[section.key].length} 题
                                <span className="ml-2 text-xs font-normal text-muted-foreground">{section.hint}</span>
                            </h2>
                        </div>
                        {grouped[section.key].length === 0 ? (
                            <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
                                这一档没有题目
                            </p>
                        ) : (
                            grouped[section.key].map((item) => (
                                <ItemCard key={item.id} item={item} busy={busyId === item.id} onVerdict={setVerdict} />
                            ))
                        )}
                    </section>
                );
            })}
        </main>
    );
}

function ItemCard({
    item,
    busy,
    onVerdict,
}: {
    item: AnalysisItem;
    busy: boolean;
    onVerdict: (item: AnalysisItem, verdict: Verdict) => void;
}) {
    const page = itemPageOf(item.regionJson);
    const tone =
        item.verdict === "wrong"
            ? "border-destructive/40"
            : item.verdict === "unknown"
                ? "border-amber-500/40"
                : "border-emerald-500/40";

    return (
        <Card className={`space-y-2 p-3 ${tone}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-start gap-2 text-sm leading-relaxed">
                    {page !== null && (
                        <span className="mt-0.5 shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                            第 {page + 1} 页
                        </span>
                    )}
                    {latexToPlain(item.questionText) || "（题干未识别）"}
                </div>
                {item.confirmed && item.errorItemId ? (
                    <Badge variant="outline" className="shrink-0 text-[11px]">已入错题本</Badge>
                ) : null}
            </div>

            <div className="grid gap-2 text-[13px] md:grid-cols-2">
                <div className="rounded-md border bg-muted/40 p-2">
                    <div className="mb-0.5 text-[11px] font-semibold text-muted-foreground">他的答案</div>
                    <div className="whitespace-pre-wrap break-words">{latexToPlain(item.studentAnswer) || "（未读到作答）"}</div>
                </div>
                <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-2">
                    <div className="mb-0.5 text-[11px] font-semibold text-emerald-700/80 dark:text-emerald-400/80">正确答案</div>
                    <div className="whitespace-pre-wrap break-words">{latexToPlain(item.answerText) || "（无答案）"}</div>
                </div>
            </div>

            {item.analysis?.startsWith("【识别不全】") && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                    {item.analysis.split("\n")[0]}
                </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
                <Button
                    size="sm"
                    variant={item.verdict === "correct" ? "default" : "outline"}
                    disabled={busy}
                    onClick={() => onVerdict(item, "correct")}
                >
                    {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />}
                    判定为对
                </Button>
                <Button
                    size="sm"
                    variant={item.verdict === "wrong" ? "destructive" : "outline"}
                    disabled={busy}
                    onClick={() => onVerdict(item, "wrong")}
                >
                    <X className="mr-1 h-3.5 w-3.5" />
                    判定为错
                </Button>
                {item.verdict !== "unknown" && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => onVerdict(item, "unknown")}>
                        改回存疑
                    </Button>
                )}
                <span className="ml-auto text-[11px] text-muted-foreground">置信 {item.confidence.toFixed(2)}</span>
            </div>
        </Card>
    );
}

/** 从 regionJson 里取页序号（0 基），取不到返回 null */
function itemPageOf(regionJson: string | null | undefined): number | null {
    if (!regionJson) return null;
    try {
        const page = JSON.parse(regionJson)?.page;
        return typeof page === "number" ? page : null;
    } catch {
        return null;
    }
}
