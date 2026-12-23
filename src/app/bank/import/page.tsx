"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Pause, Play, RotateCcw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";

type Job = { id: string; totalPages: number; donePages: number; failedPages: number; status: string; fileName: string; fileType: string };
type PageRow = { pageIndex: number; status: string; itemsCount: number; error: string | null };

const SUBJECTS = [
    { key: "math", name: "数学" },
    { key: "chinese", name: "语文" },
    { key: "english", name: "英语" },
    { key: "science", name: "科学" },
];

const CONCURRENCY = 2;
const STORAGE_KEY = "bank-import-job";

function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

export default function BankImportPage() {
    const [subject, setSubject] = useState("math");
    const [job, setJob] = useState<Job | null>(null);
    const [pages, setPages] = useState<PageRow[]>([]);
    const [uploading, setUploading] = useState(false);
    const [running, setRunning] = useState(false);
    const [logs, setLogs] = useState<string[]>([]);
    const [pendingCount, setPendingCount] = useState(0);
    const [answerBusy, setAnswerBusy] = useState(false);
    const [answerLog, setAnswerLog] = useState<string[]>([]);
    const stopRef = useRef(false);
    /** 点了哪一页：右侧展开该页识别出的题目，解决「看不到导入了什么」 */
    const [activePage, setActivePage] = useState<number | null>(null);
    const [pageQuestions, setPageQuestions] = useState<{ id: string; questionText: string; answerText: string | null; analysis: string | null; sourceLabel: string | null }[]>([]);
    const [pageLoading, setPageLoading] = useState(false);

    const openPage = useCallback(async (jobId: string, pageIndex: number) => {
        setActivePage(pageIndex);
        setPageLoading(true);
        setPageQuestions([]);
        try {
            const data = await apiClient.get<{ items: { id: string; questionText: string; answerText: string | null; analysis: string | null; sourceLabel: string | null }[] }>(
                `/api/bank/review?jobId=${jobId}&pageIndex=${pageIndex}&take=40`,
            );
            setPageQuestions(data.items ?? []);
        } catch (error) {
            frontendLogger.warn("[BankImport]", "读取该页题目失败", { error });
        } finally {
            setPageLoading(false);
        }
    }, []);

    const refresh = useCallback(async (jobId: string) => {
        const data = await apiClient.get<{ job: Job; pages: PageRow[]; pending: number[] }>(
            `/api/bank/import-jobs/${jobId}`,
        );
        setJob(data.job);
        setPages(data.pages);
        setPendingCount(data.pending.length);
        return data;
    }, []);

    const totalQuestions = pages.reduce((sum, page) => sum + (page.itemsCount ?? 0), 0);
    const pendingTotal = pendingCount;

    useEffect(() => {
        const saved = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
        if (saved) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进页面恢复上次的导入任务
            refresh(saved).catch(() => window.localStorage.removeItem(STORAGE_KEY));
        }
    }, [refresh]);

    const upload = async (file: File | null) => {
        if (!file) return;
        setUploading(true);
        setLogs([]);
        try {
            const pdf = await fileToDataUrl(file);
            const created = await apiClient.post<{ id: string; totalPages: number; fileType: string }>(
                "/api/bank/import-jobs",
                { pdf, fileName: file.name, subjectKey: subject, gradeSemester: "四年级上册" },
            );
            window.localStorage.setItem(STORAGE_KEY, created.id);
            toast.success(`已拆页 ${created.totalPages} 页（${created.fileType === "text" ? "文字版" : "扫描版"}）`);
            await refresh(created.id);
        } catch (error) {
            frontendLogger.error("[BankImport]", "upload failed", { error });
            toast.error("PDF 处理失败，换一份试试");
        } finally {
            setUploading(false);
        }
    };

    const runPending = useCallback(async () => {
        if (!job || running) return;
        setRunning(true);
        stopRef.current = false;
        let cursor = 0;
        const queue = pages.filter((p) => p.status === "pending" || p.status === "failed").map((p) => p.pageIndex);
        setLogs((prev) => [...prev, `开始处理 ${queue.length} 页`]);

        const worker = async () => {
            while (!stopRef.current) {
                const index = queue[cursor];
                cursor += 1;
                if (index === undefined) return;
                try {
                    const result = await apiClient.post<{ created: number; skipped: number; pageIndex: number }>(
                        `/api/bank/import-jobs/${job.id}/pages/${index}`,
                        {},
                    );
                    setLogs((prev) => [...prev.slice(-30), `第 ${index + 1} 页：新增 ${result.created} 题${result.skipped ? `，重复 ${result.skipped}` : ""}`]);
                } catch (error) {
                    frontendLogger.error("[BankImport]", "page failed", { index, error });
                    setLogs((prev) => [...prev.slice(-30), `第 ${index + 1} 页：失败`]);
                }
                await refresh(job.id).catch(() => undefined);
            }
        };

        await Promise.all(Array.from({ length: CONCURRENCY }, worker));
        setRunning(false);
        await refresh(job.id).catch(() => undefined);
        toast.success("本轮处理结束");
    }, [job, pages, refresh, running]);

    const importAnswers = async (file: File | null) => {
        if (!file) return;
        setAnswerBusy(true);
        setAnswerLog([]);
        try {
            const pdf = await fileToDataUrl(file);
            let from = 0;
            let done = false;
            let totalMatched = 0;
            let totalAnswers = 0;
            const missed: string[] = [];
            while (!done) {
                const result = await apiClient.post<{
                    pages: number; answers: number; matched: number; unmatchedLabels: string[]; nextFrom: number; done: boolean;
                }>("/api/bank/answer-import", {
                    pdf,
                    subjectKey: subject,
                    gradeSemester: "四年级上册",
                    ...(job?.id ? { jobId: job.id } : {}),
                    from,
                });
                totalMatched += result.matched;
                totalAnswers += result.answers;
                missed.push(...result.unmatchedLabels);
                setAnswerLog((prev) => [...prev, `答案第 ${from + 1}–${result.nextFrom} 页：${result.answers} 个答案，匹配 ${result.matched} 题`]);
                from = result.nextFrom;
                done = result.done;
            }
            toast.success(`答案册解析完成：${totalAnswers} 个答案，回填 ${totalMatched} 题`);
            if (missed.length > 0) {
                setAnswerLog((prev) => [...prev, `没匹配上的题号（前几个）：${missed.slice(0, 10).join("、")}`]);
            }
            if (job?.id) await refresh(job.id).catch(() => undefined);
        } catch (error) {
            frontendLogger.error("[BankImport]", "answer import failed", { error });
            toast.error("答案册导入失败，检查 PDF 是否有文字层");
        } finally {
            setAnswerBusy(false);
        }
    };

    const approvedCount = pages.filter((p) => p.status === "done").length;

    return (
        <main className="mx-auto max-w-4xl space-y-6 p-6">
            <div>
                <h1 className="text-2xl font-semibold">批量导入题库（PDF）</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                    拖入教辅 PDF，按大题切成条目，AI 补答案/解析/知识点，全部进「待确认」，你过一遍再入库。
                </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-lg border p-4">
                <select
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    className="rounded-md border bg-background px-2 py-1.5 text-sm"
                >
                    {SUBJECTS.map((item) => (
                        <option key={item.key} value={item.key}>{item.name}</option>
                    ))}
                </select>
                <span className="text-sm text-muted-foreground">四年级上册</span>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    选择 PDF
                    <input
                        type="file"
                        accept="application/pdf"
                        className="sr-only"
                        onChange={(event) => upload(event.target.files?.[0] ?? null)}
                    />
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
                    {answerBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    导入答案册
                    <input
                        type="file"
                        accept="application/pdf"
                        className="sr-only"
                        onChange={(event) => importAnswers(event.target.files?.[0] ?? null)}
                    />
                </label>
                {job && (
                    <span className="text-sm">
                        完成 {job.donePages}/{job.totalPages} 页（成功页 {approvedCount}，失败 {job.failedPages}，待处理 {pendingCount}）
                    </span>
                )}
            </div>

            {job && (
                <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={runPending} disabled={running || pendingCount === 0}>
                            {running ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Play className="mr-1 h-4 w-4" />}
                            继续处理
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => { stopRef.current = true; }}>
                            <Pause className="mr-1 h-4 w-4" />
                            暂停
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => refresh(job.id)} disabled={running}>
                            <RotateCcw className="mr-1 h-4 w-4" />
                            刷新进度
                        </Button>
                        <Link href="/bank/review">
                            <Button size="sm" variant="secondary">去审核（待确认 {job.totalPages > 0 ? "" : ""}）</Button>
                        </Link>
                    </div>

                    <div className="h-2 w-full overflow-hidden rounded bg-muted">
                        <div
                            className="h-full bg-primary transition-all"
                            style={{ width: `${job.totalPages ? Math.round(((job.donePages + job.failedPages) / job.totalPages) * 100) : 0}%` }}
                        />
                    </div>

                    {/* 汇总：一眼看出「处理到哪、出了多少题」，而不是只有一堆页码 */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>已处理 <b className="text-foreground">{job.donePages}</b>/{job.totalPages} 页</span>
                        <span>失败 <b className={job.failedPages > 0 ? "text-red-600" : "text-foreground"}>{job.failedPages}</b> 页</span>
                        <span>已识别 <b className="text-foreground">{totalQuestions}</b> 题</span>
                        <span>待处理 <b className="text-foreground">{pendingTotal}</b> 页</span>
                        <span className="flex items-center gap-2">
                            <i className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500/40" />有题
                            <i className="inline-block h-2.5 w-2.5 rounded-sm bg-muted-foreground/30" />0 题
                            <i className="inline-block h-2.5 w-2.5 rounded-sm bg-red-500/40" />失败
                            <i className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-500/50" />处理中
                        </span>
                    </div>

                    <div className="flex flex-wrap gap-1">
                        {pages.map((page) => {
                            const selected = activePage === page.pageIndex;
                            return (
                                <button
                                    key={page.pageIndex}
                                    type="button"
                                    onClick={() => void openPage(job.id, page.pageIndex)}
                                    title={`第 ${page.pageIndex + 1} 页：${page.status}${page.itemsCount ? `，${page.itemsCount} 题` : "，0 题"}${page.error ? `，${page.error}` : ""}`}
                                    className={
                                        "relative flex h-8 w-11 items-center justify-center rounded border text-xs transition-colors " +
                                        (page.status === "done"
                                            ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25"
                                            : page.status === "failed"
                                                ? "border-red-500/30 bg-red-500/15 text-red-700 hover:bg-red-500/25"
                                                : page.status === "running"
                                                    ? "border-amber-500/40 bg-amber-500/20 text-amber-700"
                                                    : "border-border bg-muted text-muted-foreground hover:bg-muted/70") +
                                        (selected ? " ring-2 ring-primary ring-offset-1" : "")
                                    }
                                >
                                    {page.pageIndex + 1}
                                    {page.itemsCount > 0 && (
                                        <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1 text-[9px] font-semibold leading-3 text-primary-foreground">
                                            {page.itemsCount}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {job.donePages === 0 && job.failedPages === 0 && !running && (
                        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700">
                            还没有开始处理。点「继续处理」后，页码格子会实时变色，点任意页码可以看这一页识别出了哪些题。
                        </p>
                    )}

                    {activePage !== null && (
                        <div className="rounded-lg border border-border bg-card">
                            <div className="flex items-center justify-between border-b border-border px-3 py-2">
                                <span className="text-sm font-semibold">第 {activePage + 1} 页识别到的题目</span>
                                <span className="flex items-center gap-2">
                                    <span className="text-xs text-muted-foreground">{pageLoading ? "读取中…" : `${pageQuestions.length} 题`}</span>
                                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setActivePage(null)}>收起</Button>
                                </span>
                            </div>
                            {pageLoading ? (
                                <p className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                                    <Loader2 className="h-4 w-4 animate-spin" />读取这一页的题目…
                                </p>
                            ) : pageQuestions.length === 0 ? (
                                <p className="px-3 py-6 text-sm text-muted-foreground">
                                    这一页还没有抽到题（未处理，或抽题失败：{pages.find((row) => row.pageIndex === activePage)?.error ?? "无错误信息"}）。
                                </p>
                            ) : (
                                <ul className="divide-y divide-border">
                                    {pageQuestions.map((item, index) => (
                                        <li key={item.id} className="px-3 py-2.5">
                                            <div className="flex items-start gap-2">
                                                <span className="mt-0.5 text-xs font-semibold text-muted-foreground">{item.sourceLabel || `${index + 1}`}</span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="line-clamp-3 whitespace-pre-line break-words text-sm">{item.questionText}</p>
                                                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                                        <span className={item.answerText ? "" : "text-amber-600"}>
                                                            {item.answerText ? `答案：${item.answerText.slice(0, 40)}` : "答案：AI 未补到"}
                                                        </span>
                                                        {item.analysis ? <span>有解析</span> : <span className="text-amber-600">无解析</span>}
                                                    </div>
                                                </div>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}

                    {answerLog.length > 0 && (
                        <pre className="max-h-32 overflow-auto rounded bg-emerald-500/10 p-2 text-xs">{answerLog.join("\n")}</pre>
                    )}

                    {logs.length > 0 && (
                        <pre className="max-h-40 overflow-auto rounded bg-muted/50 p-2 text-xs">{logs.join("\n")}</pre>
                    )}
                </div>
            )}
        </main>
    );
}