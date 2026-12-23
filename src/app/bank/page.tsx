"use client";

/**
 * 题库列表：左侧分类（学科计数 + 待确认/导入入口）+ 右侧题目列表 + 分页。
 * 布局参照智能题库的「左分类 + 右列表」，不引入文件夹体系（我们按学科/年级/标签组织）。
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookMarked, BookOpen, ChevronLeft, ChevronRight, Loader2, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { apiClient } from "@/lib/api-client";
import { usePageTitle } from "@/lib/page-title";
import { cn } from "@/lib/utils";

const SUBJECTS = [
    { key: "", label: "全部题目" },
    { key: "math", label: "数学" },
    { key: "chinese", label: "语文" },
    { key: "english", label: "英语" },
    { key: "science", label: "科学" },
] as const;

const SUBJECT_LABEL: Record<string, string> = {
    math: "数学",
    chinese: "语文",
    english: "英语",
    science: "科学",
};

const PAGE_SIZE = 20;

interface BankQuestion {
    id: string;
    subjectKey: string | null;
    /** 来源书名（导入任务文件名去扩展名） */
    sourceName?: string | null;
    sourceLabel?: string | null;
    pageIndex?: number | null;
    gradeSemester: string | null;
    questionText: string;
    answerText: string | null;
    questionType: string | null;
    difficulty: number | null;
    createdAt: string;
}

/** 结构完整性标记：残题 / 合并过大 / 只有材料没小题（与组卷闸门同一口径） */
function qualityFlags(text: string): { label: string; tone: "warn" | "danger" }[] {
    const t = (text ?? "").trim();
    const out: { label: string; tone: "warn" | "danger" }[] = [];
    if (t.length < 25) out.push({ label: "残题", tone: "danger" });
    if (t.length > 600 && !/[（(]\s*1\s*[）)]|^\s*1\s*[.．、]/m.test(t)) out.push({ label: "合并过大", tone: "warn" });
    if (/阅读|选段/.test(t) && !/[（(]\s*1\s*[）)]|^\s*1\s*[.．、]/m.test(t)) out.push({ label: "缺小题", tone: "danger" });
    return out;
}

export default function BankPage() {
    const [subject, setSubject] = useState("");
    const [keyword, setKeyword] = useState("");
    const [page, setPage] = useState(1);
    const [questions, setQuestions] = useState<BankQuestion[] | null>(null);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [counts, setCounts] = useState<Record<string, number>>({});
    const [allCount, setAllCount] = useState(0);

    usePageTitle("题库");

    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

    const loadCounts = useCallback(() => {
        apiClient.get<{ counts: Record<string, number>; total: number }>("/api/bank/questions?counts=1")
            .then((data) => { setCounts(data.counts ?? {}); setAllCount(data.total ?? 0); })
            .catch(() => { /* 计数失败不影响列表 */ });
    }, []);

    useEffect(() => { loadCounts(); }, [loadCounts]);

    useEffect(() => {
        let cancelled = false;
        // 不在 effect 里同步 setLoading（eslint react-hooks 规则）：loading 由触发加载的交互处置位
        const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
        if (subject) query.set("subject", subject);
        if (keyword.trim()) query.set("q", keyword.trim());
        apiClient.get<{ total: number; questions: BankQuestion[] }>(`/api/bank/questions?${query.toString()}`)
            .then((data) => {
                if (cancelled) return;
                setQuestions(data.questions ?? []);
                setTotal(data.total ?? 0);
            })
            .catch(() => {
                if (cancelled) return;
                setQuestions([]);
                setTotal(0);
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [subject, keyword, page]);

    const subjectCounts = useMemo(() => SUBJECTS.map((item) => ({
        ...item,
        count: item.key ? counts[item.key] ?? 0 : allCount,
    })), [counts, allCount]);

    return (
        <main className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
            <PageHeader
                title="题库"
                description="教辅与网络题目入库；举一反三优先取库内同知识点题目"
                actions={
                    <div className="flex gap-2">
                        <Button size="sm" variant="outline" asChild><Link href="/bank/import">批量导入 PDF</Link></Button>
                        <Button size="sm" variant="outline" asChild><Link href="/bank/review">待确认</Link></Button>
                        <Button size="sm" asChild>
                            <Link href="/bank/new"><Plus className="mr-1.5 h-4 w-4" />录入题库</Link>
                        </Button>
                    </div>
                }
            />

            <div className="grid gap-3.5 md:grid-cols-[188px_minmax(0,1fr)] md:items-start">
                <aside className="space-y-1 rounded-xl border p-2">
                    {subjectCounts.map((item) => (
                        <button
                            key={item.key || "all"}
                            type="button"
                            onClick={() => { setLoading(true); setSubject(item.key); setPage(1); }}
                            className={cn(
                                "flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors",
                                subject === item.key
                                    ? "bg-accent font-medium text-accent-foreground"
                                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                            )}
                        >
                            <span>{item.label}</span>
                            <span className="text-xs tabular-nums">{item.count}</span>
                        </button>
                    ))}
                    <div className="mt-2 border-t pt-2">
                        <Link href="/bank/review" className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                            <span>待确认题目</span>
                        </Link>
                        {/* 批量导入入口只在页头保留一处，避免同一功能出现两次 */}
                    </div>
                </aside>

                <section className="min-w-0 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <label className="relative flex items-center gap-1.5 rounded-md border px-2">
                            <Search className="h-3.5 w-3.5 text-muted-foreground" />
                            <input
                                className="h-8 w-40 bg-transparent text-xs outline-none sm:w-56"
                                placeholder="搜题干关键词"
                                value={keyword}
                                onChange={(event) => { setLoading(true); setKeyword(event.target.value); setPage(1); }}
                            />
                        </label>
                        <span className="text-xs text-muted-foreground">共 {total} 题 · 第 {page} / {totalPages} 页</span>
                        <div className="ml-auto flex items-center gap-1">
                            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => { setLoading(true); setPage((value) => Math.max(1, value - 1)); }}>
                                <ChevronLeft className="mr-1 h-4 w-4" />上一页
                            </Button>
                            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => { setLoading(true); setPage((value) => Math.min(totalPages, value + 1)); }}>
                                下一页<ChevronRight className="ml-1 h-4 w-4" />
                            </Button>
                        </div>
                    </div>

                    {loading && (
                        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />加载中…
                        </div>
                    )}

                    {!loading && questions && questions.length === 0 && (
                        <EmptyState
                            icon={BookMarked}
                            title={keyword ? "没有匹配的题目" : "题库还是空的"}
                            description={keyword ? "换个关键词，或清空搜索" : "点右上角「录入题库」，拍一张教辅/网络题目，AI 识别题干与答案后入库"}
                        />
                    )}

                    {!loading && questions && questions.length > 0 && (
                        // 行式列表（对齐智能题库的密度）：12px 主字 + 11px 次要信息 + 细分隔线
                        <div className="overflow-hidden rounded-md border">
                            {questions.map((question, index) => (
                                <Link
                                    key={question.id}
                                    href={`/bank/questions/${question.id}`}
                                    className={`block px-3 py-2.5 transition-colors hover:bg-[#f8fafc] dark:hover:bg-muted/40 ${index > 0 ? "border-t" : ""}`}
                                >
                                    <div className="flex items-start gap-2">
                                        <span className="mt-0.5 min-w-[2.2rem] text-[11px] tabular-nums text-muted-foreground">
                                            {question.subjectKey ? SUBJECT_LABEL[question.subjectKey] ?? question.subjectKey : "—"}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            {/* 题干里的 LaTeX（如读音题的 cases 块）必须走渲染，否则露源码 */}
                                            <div className="line-clamp-2 text-[13px] leading-[1.5]">
                                                <MarkdownRenderer content={question.questionText} />
                                            </div>
                                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
                                                {qualityFlags(question.questionText).map((flag) => (
                                                    <span
                                                        key={flag.label}
                                                        className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-medium ${flag.tone === "danger" ? "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300" : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"}`}
                                                    >
                                                        ⚠ {flag.label}
                                                    </span>
                                                ))}
                                                {(question.sourceName || question.sourceLabel) && (
                                                    <span className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 text-[10.5px]">
                                                        <BookOpen className="h-2.5 w-2.5" />
                                                        {question.sourceName ?? "手工录入"}
                                                        {question.pageIndex !== null && question.pageIndex !== undefined ? ` · 第 ${question.pageIndex + 1} 页` : ""}
                                                    </span>
                                                )}
                                                {question.questionType && <span>{question.questionType}</span>}
                                                {question.gradeSemester && <><span className="opacity-40">·</span><span>{question.gradeSemester}</span></>}
                                                {question.difficulty && <><span className="opacity-40">·</span><span>难度 {question.difficulty}</span></>}
                                                {question.answerText && (
                                                    <><span className="opacity-40">·</span>
                                                        <span className="line-clamp-1 min-w-0 opacity-80">答案：{question.answerText}</span></>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </main>
    );
}