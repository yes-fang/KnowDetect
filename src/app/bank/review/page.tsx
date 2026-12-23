"use client";

import { stripUnderlineMarkup } from "@/lib/question/underline-markup";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, ImageIcon, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";

type PendingItem = {
    id: string;
    questionText: string;
    answerText: string | null;
    analysis: string | null;
    difficulty: number | null;
    figureImageUrl: string | null;
    pageIndex: number | null;
    importJobId: string | null;
    subjectKey: string | null;
    gradeSemester: string | null;
    sourceLabel: string | null;
    answerSource: string | null;
};

export default function BankReviewPage() {
    const [items, setItems] = useState<PendingItem[]>([]);
    const [total, setTotal] = useState(0);
    /** 抽出的题数少于 OCR 题号数的页（可能漏题） */
    const [degraded, setDegraded] = useState<Array<{ jobId: string; pageIndex: number; ocrCount: number | null; extractedCount: number | null; missing?: string[] }>>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [preview, setPreview] = useState<{ jobId: string; pageIndex: number } | null>(null);

    const load = useCallback(async (skip = 0) => {
        setLoading(true);
        try {
            const data = await apiClient.get<{
                items: PendingItem[];
                total: number;
                degradedPages?: Array<{ jobId: string; pageIndex: number; ocrCount: number | null; extractedCount: number | null; missing?: string[] }>;
            }>(`/api/bank/review?skip=${skip}&take=50`);
            setItems(data.items);
            setTotal(data.total);
            setDegraded(data.degradedPages ?? []);
            setSelected(new Set());
        } catch (error) {
            frontendLogger.error("[BankReview]", "load failed", { error });
            toast.error("加载待确认题目失败");
        } finally {
            setLoading(false);
        }
    }, []);

    // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进页面加载一次待确认题目
    useEffect(() => { load(); }, [load]);

    const toggle = (id: string) => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    const run = async (action: "approve" | "delete") => {
        const ids = Array.from(selected);
        if (ids.length === 0) {
            toast.error("先勾选题目");
            return;
        }
        setBusy(true);
        try {
            await apiClient.post("/api/bank/review", { ids, action });
            toast.success(action === "approve" ? `已入库 ${ids.length} 题` : `已删除 ${ids.length} 题`);
            await load();
        } catch (error) {
            frontendLogger.error("[BankReview]", "action failed", { error });
            toast.error("操作失败，请重试");
        } finally {
            setBusy(false);
        }
    };

    return (
        <main className="mx-auto max-w-5xl space-y-5 p-6">
            {degraded.length > 0 && (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    <p className="font-medium">有 {degraded.length} 页可能漏题（模型抽出的题数少于页面 OCR 数出的题号）</p>
                    <p className="mt-1 text-xs">
                        {degraded.slice(0, 6).map((page) => {
                            const counts = `第${page.pageIndex + 1}页 ${page.extractedCount ?? 0}/${page.ocrCount ?? 0}`;
                            const missing = page.missing && page.missing.length > 0 ? `（缺第${page.missing.join("、")}题）` : "";
                            return counts + missing;
                        }).join(" · ")}
                        {degraded.length > 6 ? " …" : ""}
                        —— 这些页请对照原页核对，必要时重跑该页。
                    </p>
                </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-semibold">题库待确认</h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                        共 {total} 题待确认。勾选后点「入库」，或先看原页核对。
                    </p>
                </div>
                <div className="flex gap-2">
                    <Link href="/bank/import"><Button size="sm" variant="outline">批量导入</Button></Link>
                    <Button size="sm" variant="outline" onClick={() => setSelected(new Set(items.map((item) => item.id)))}>全选本页</Button>
                    <Button size="sm" onClick={() => run("approve")} disabled={busy}>
                        {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}
                        入库
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => run("delete")} disabled={busy}>
                        <Trash2 className="mr-1 h-4 w-4" />删除
                    </Button>
                </div>
            </div>

            {loading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> 加载中…
                </div>
            ) : items.length === 0 ? (
                <div className="rounded-lg border p-6 text-sm text-muted-foreground">
                    没有待确认的题目。先去<Link href="/bank/import" className="mx-1 underline">批量导入 PDF</Link>。
                </div>
            ) : (
                <div className="space-y-3">
                    {items.map((item) => (
                        <div key={item.id} className="rounded-lg border p-3">
                            <div className="flex items-start gap-3">
                                <input
                                    type="checkbox"
                                    checked={selected.has(item.id)}
                                    onChange={() => toggle(item.id)}
                                    className="mt-1 h-4 w-4"
                                />
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                        <span>{item.subjectKey ?? "?"} · {item.gradeSemester ?? "?"}</span>
                                        {item.sourceLabel && <span>题号 {item.sourceLabel}</span>}
                                        {item.pageIndex !== null && <span>第 {item.pageIndex + 1} 页</span>}
                                        {item.answerSource === "manual" && <span className="text-emerald-600">官方答案</span>}
                                        {item.difficulty && <span>难度 {item.difficulty}/5</span>}
                                        {item.importJobId && item.pageIndex !== null && (
                                            <button
                                                type="button"
                                                className="inline-flex items-center gap-1 underline"
                                                onClick={() => setPreview({ jobId: item.importJobId as string, pageIndex: item.pageIndex as number })}
                                            >
                                                <ImageIcon className="h-3 w-3" />看原页
                                            </button>
                                        )}
                                    </div>
                                    <p className="mt-1 whitespace-pre-wrap text-sm">{stripUnderlineMarkup(item.questionText).slice(0, 300)}</p>
                                    <div className="mt-2 grid gap-2 text-xs text-muted-foreground md:grid-cols-2">
                                        <div className="rounded bg-muted/40 p-2">
                                            <div className="font-medium text-foreground">答案</div>
                                            <div className="whitespace-pre-wrap">{(item.answerText ?? "（空）").slice(0, 200)}</div>
                                        </div>
                                        <div className="rounded bg-muted/40 p-2">
                                            <div className="font-medium text-foreground">解析</div>
                                            <div className="whitespace-pre-wrap">{(item.analysis ?? "（空）").slice(0, 260)}</div>
                                        </div>
                                    </div>
                                    {item.figureImageUrl && (
                                        <img src={item.figureImageUrl} alt="配图" className="mt-2 max-h-40 rounded border" />
                                    )}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {preview && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setPreview(null)} role="presentation">
                    <div onClick={(event) => event.stopPropagation()} role="presentation">
                        <img
                            src={`/api/bank/import-jobs/${preview.jobId}/pages/${preview.pageIndex}/image`}
                            alt="原页"
                            className="mx-auto max-h-[80vh] w-auto rounded"
                        />
                        <div className="mt-2 flex justify-end">
                            <Button size="sm" variant="outline" onClick={() => setPreview(null)}>关闭</Button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}