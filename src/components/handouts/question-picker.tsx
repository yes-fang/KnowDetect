"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import type { QuestionSnapshot } from "@/lib/handouts/types";

/**
 * 选题器：从「题库」或「错题本」里挑一道题，插入讲义作为题卡块。
 * 插入时把题干/答案/解析存成快照，之后题库改动不影响已排好的讲义。
 *
 * 布局（2026-11-13 改版）：
 *   固定高度 h-[80vh]，左筛选树 + 右结果列表。
 *   左栏：单元 → 知识点、考点（带题目数，点一下就是筛选，不用打字）。
 *   右栏：题干搜索（防抖 300ms）+ 结果列表 + 加载更多。
 *   加载时保留旧列表，只在顶部显示细进度条 —— 避免整框上下跳。
 */

interface BankRow {
    id: string;
    questionText: string;
    answerText: string | null;
    questionType: string | null;
}

interface ErrorRow {
    id: string;
    shortId: string;
    questionText: string;
    answerText: string | null;
    analysis: string | null;
}

interface FilterUnit {
    code: string;
    name: string;
    count: number;
    kps: { id: string; name: string; count: number }[];
}

interface FilterExamPoint {
    id: string;
    code: string;
    name: string;
    count: number;
}

interface QuestionPickerProps {
    open: boolean;
    onClose: () => void;
    onPick: (snapshot: QuestionSnapshot) => void;
    /** 讲义绑定的科目（subjectKey，如 chinese）；有值时题库只列该科目 */
    defaultSubject?: string;
    /** 科目选项：用于顶部切换（默认给出四科） */
    subjectOptions?: { key: string; name: string }[];
}

const FALLBACK_SUBJECTS = [
    { key: "chinese", name: "语文" },
    { key: "math", name: "数学" },
    { key: "english", name: "英语" },
    { key: "science", name: "科学" },
];

const PAGE_SIZE = 20;

export function QuestionPicker({ open, onClose, onPick, defaultSubject, subjectOptions }: QuestionPickerProps) {
    const [tab, setTab] = useState<"bank" | "error">("bank");
    const [keyword, setKeyword] = useState("");
    const [debounced, setDebounced] = useState("");
    const [subject, setSubject] = useState(defaultSubject ?? "");
    const [unitCode, setUnitCode] = useState<string | undefined>();
    const [kpTagId, setKpTagId] = useState<string | undefined>();
    const [examPointId, setExamPointId] = useState<string | undefined>();

    const [units, setUnits] = useState<FilterUnit[]>([]);
    const [examPoints, setExamPoints] = useState<FilterExamPoint[]>([]);
    const [expanded, setExpanded] = useState<string | undefined>();
    const [optionsLoading, setOptionsLoading] = useState(false);

    const [rows, setRows] = useState<BankRow[]>([]);
    const [errorRows, setErrorRows] = useState<ErrorRow[]>([]);
    const [loading, setLoading] = useState(false);
    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);

    const subjects = subjectOptions && subjectOptions.length > 0 ? subjectOptions : FALLBACK_SUBJECTS;
    const requestId = useRef(0);

    // 打开时同步讲义科目
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开弹窗时同步讲义科目
        if (open) setSubject(defaultSubject ?? "");
    }, [open, defaultSubject]);

    // 关键词防抖：避免每敲一个字就重新请求（原来弹窗跳动的根因之一）
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(keyword.trim()), 300);
        return () => clearTimeout(timer);
    }, [keyword]);

    // 筛选树：只在题库 tab 且打开时拉一次
    useEffect(() => {
        if (!open || tab !== "bank") return;
        let cancelled = false;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 筛选树加载态
        setOptionsLoading(true);
        fetch(`/api/bank/filter-options?subject=${encodeURIComponent(subject)}`)
            .then((response) => (response.ok ? response.json() : null))
            .then((data: unknown) => {
                if (cancelled || !data) return;
                const payload = data as { units?: FilterUnit[]; examPoints?: FilterExamPoint[] };
                setUnits(payload.units ?? []);
                setExamPoints(payload.examPoints ?? []);
            })
            .catch(() => { /* 筛选树加载失败时保持空树 */ })
            .finally(() => { if (!cancelled) setOptionsLoading(false); });
        return () => { cancelled = true; };
    }, [open, tab, subject]);

    // 结果列表：page=1 时替换，翻页时追加
    useEffect(() => {
        if (!open) return;
        const current = ++requestId.current;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 列表加载态（保留旧列表，只显示顶部进度条）
        setLoading(true);

        if (tab === "error") {
            fetch(`/api/error-items/search?q=${encodeURIComponent(debounced)}&limit=20`)
                .then((response) => (response.ok ? response.json() : null))
                .then((data: unknown) => {
                    if (current !== requestId.current || !data) return;
                    setErrorRows((data as { items: ErrorRow[] }).items ?? []);
                    setTotal(((data as { items?: ErrorRow[] }).items ?? []).length);
                })
                .catch(() => { /* 保持旧列表 */ })
                .finally(() => { if (current === requestId.current) setLoading(false); });
            return;
        }

        const query = new URLSearchParams({ q: debounced, pageSize: String(PAGE_SIZE), page: String(page) });
        if (subject) query.set("subject", subject);
        if (unitCode) query.set("unitCode", unitCode);
        if (kpTagId) query.set("tagId", kpTagId);
        if (examPointId) query.set("examPointId", examPointId);

        fetch(`/api/bank/questions?${query.toString()}`)
            .then((response) => (response.ok ? response.json() : null))
            .then((data: unknown) => {
                if (current !== requestId.current || !data) return;
                const payload = data as { questions?: BankRow[]; total?: number };
                const next = payload.questions ?? [];
                setRows((prev) => (page === 1 ? next : [...prev, ...next]));
                setTotal(payload.total ?? next.length);
            })
            .catch(() => { /* 保持旧列表，不清空 */ })
            .finally(() => { if (current === requestId.current) setLoading(false); });
    }, [open, tab, debounced, subject, unitCode, kpTagId, examPointId, page]);

    // 换筛选条件时回到第 1 页
    const resetPage = useCallback(() => setPage(1), []);

    if (!open) return null;

    const activeFilterLabel = examPointId
        ? examPoints.find((point) => point.id === examPointId)?.name
        : kpTagId
            ? units.flatMap((unit) => unit.kps).find((kp) => kp.id === kpTagId)?.name
            : unitCode
                ? units.find((unit) => unit.code === unitCode)?.name
                : null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal>
            {/* 固定高度：内容多少都不改变外框尺寸，避免输入时整框跳动 */}
            <div className="flex h-[80vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-background shadow-xl">
                <div className="flex items-center gap-2 border-b p-3">
                    <Button size="sm" variant={tab === "bank" ? "default" : "outline"} onClick={() => { setTab("bank"); resetPage(); }}>题库</Button>
                    <Button size="sm" variant={tab === "error" ? "default" : "outline"} onClick={() => { setTab("error"); resetPage(); }}>错题本</Button>
                    {tab === "bank" && (
                        <div className="ml-2 flex items-center gap-1 text-xs text-muted-foreground">
                            <span className="rounded bg-muted px-2 py-1">
                                科目：{subjects.find((item) => item.key === subject)?.name ?? "全部"}
                            </span>
                            <select
                                value={subject}
                                onChange={(event) => {
                                    setSubject(event.target.value);
                                    setUnitCode(undefined);
                                    setKpTagId(undefined);
                                    setExamPointId(undefined);
                                    setExpanded(undefined);
                                    resetPage();
                                }}
                                className="h-7 rounded border bg-background px-1 text-xs"
                                aria-label="切换科目"
                            >
                                <option value="">全部科目</option>
                                {subjects.map((item) => (
                                    <option key={item.key} value={item.key}>{item.name}</option>
                                ))}
                            </select>
                        </div>
                    )}
                    <div className="ml-auto flex items-center gap-2">
                        <div className="flex items-center gap-1 rounded-md border px-2">
                            <Search className="h-4 w-4 text-muted-foreground" />
                            <input
                                value={keyword}
                                onChange={(event) => { setKeyword(event.target.value); resetPage(); }}
                                placeholder="搜索题干（可选）"
                                className="h-8 w-56 bg-transparent text-sm outline-none"
                            />
                        </div>
                        <Button size="sm" variant="ghost" onClick={onClose}>关闭</Button>
                    </div>
                </div>

                {/* 顶部细进度条：加载时不再清空列表 */}
                <div className="h-0.5 w-full bg-transparent">
                    {loading && <div className="h-0.5 w-1/3 animate-pulse bg-primary" />}
                </div>

                <div className="flex min-h-0 flex-1">
                    {tab === "bank" && (
                        <aside className="hidden w-60 shrink-0 overflow-y-auto border-r p-2 md:block">
                            <p className="px-1 py-1 text-xs font-medium text-muted-foreground">
                                单元 / 知识点 {optionsLoading ? "…" : `(${units.length})`}
                            </p>
                            <button
                                type="button"
                                onClick={() => { setUnitCode(undefined); setKpTagId(undefined); setExamPointId(undefined); resetPage(); }}
                                className={`mb-1 w-full rounded px-2 py-1 text-left text-sm hover:bg-muted ${!unitCode && !kpTagId && !examPointId ? "bg-muted font-medium" : ""}`}
                            >
                                全部
                            </button>
                            {units.map((unit) => (
                                <div key={unit.code} className="mb-0.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setExamPointId(undefined);
                                            if (unitCode === unit.code && !kpTagId) {
                                                setUnitCode(undefined);
                                                setExpanded(undefined);
                                            } else {
                                                setUnitCode(unit.code);
                                                setKpTagId(undefined);
                                                setExpanded(unit.code);
                                            }
                                            resetPage();
                                        }}
                                        className={`flex w-full items-center gap-1 rounded px-2 py-1 text-left text-sm hover:bg-muted ${unitCode === unit.code ? "bg-muted font-medium" : ""}`}
                                    >
                                        {expanded === unit.code ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                                        <span className="flex-1 truncate">{unit.name}</span>
                                        <span className="text-xs text-muted-foreground">{unit.count}</span>
                                    </button>
                                    {expanded === unit.code && unit.kps.map((kp) => (
                                        <button
                                            key={kp.id}
                                            type="button"
                                            onClick={() => { setUnitCode(undefined); setKpTagId(kp.id); setExamPointId(undefined); resetPage(); }}
                                            className={`ml-5 flex w-[calc(100%-1.25rem)] items-center gap-1 rounded px-2 py-1 text-left text-xs hover:bg-muted ${kpTagId === kp.id ? "bg-muted font-medium" : ""}`}
                                        >
                                            <span className="flex-1 truncate">{kp.name}</span>
                                            <span className="text-muted-foreground">{kp.count}</span>
                                        </button>
                                    ))}
                                </div>
                            ))}

                            {examPoints.length > 0 && (
                                <>
                                    <p className="mt-3 px-1 py-1 text-xs font-medium text-muted-foreground">考点</p>
                                    {examPoints.map((point) => (
                                        <button
                                            key={point.id}
                                            type="button"
                                            onClick={() => {
                                                setExamPointId(point.id === examPointId ? undefined : point.id);
                                                setUnitCode(undefined);
                                                setKpTagId(undefined);
                                                resetPage();
                                            }}
                                            disabled={point.count === 0}
                                            className={`flex w-full items-center gap-1 rounded px-2 py-1 text-left text-xs hover:bg-muted disabled:opacity-40 ${examPointId === point.id ? "bg-muted font-medium" : ""}`}
                                        >
                                            <span className="flex-1 truncate">{point.name}</span>
                                            <span className="text-muted-foreground">{point.count}</span>
                                        </button>
                                    ))}
                                </>
                            )}
                        </aside>
                    )}

                    <div className="min-h-0 flex-1 overflow-y-auto p-3">
                        <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                            <span>{tab === "bank" ? `共 ${total} 题` : `共 ${errorRows.length} 题`}</span>
                            {activeFilterLabel && (
                                <span className="rounded bg-primary/10 px-2 py-0.5 text-primary">筛选：{activeFilterLabel}</span>
                            )}
                            {tab === "bank" && (
                                <button
                                    type="button"
                                    className="ml-auto underline"
                                    onClick={() => { setUnitCode(undefined); setKpTagId(undefined); setExamPointId(undefined); setKeyword(""); resetPage(); }}
                                >
                                    清除筛选
                                </button>
                            )}
                        </div>

                        {tab === "bank" && rows.length === 0 && !loading && (
                            <p className="py-10 text-center text-sm text-muted-foreground">没有符合条件的题目</p>
                        )}
                        {tab === "error" && errorRows.length === 0 && !loading && (
                            <p className="py-10 text-center text-sm text-muted-foreground">错题本里没有匹配的题目</p>
                        )}

                        {tab === "bank" && rows.map((row) => (
                            <button
                                key={row.id}
                                type="button"
                                onClick={() => onPick({ source: "bank", id: row.id, stem: row.questionText, answer: row.answerText, analysis: null, label: row.questionType })}
                                className="mb-2 block w-full rounded-lg border p-3 text-left text-sm hover:bg-muted/50"
                            >
                                <MarkdownRenderer content={row.questionText.slice(0, 240)} className="line-clamp-3" />
                            </button>
                        ))}

                        {tab === "error" && errorRows.map((row) => (
                            <button
                                key={row.id}
                                type="button"
                                onClick={() => onPick({ source: "error", id: row.id, stem: row.questionText, answer: row.answerText, analysis: row.analysis, label: row.shortId })}
                                className="mb-2 block w-full rounded-lg border p-3 text-left text-sm hover:bg-muted/50"
                            >
                                <MarkdownRenderer content={row.questionText.slice(0, 240)} className="line-clamp-3" />
                            </button>
                        ))}

                        {tab === "bank" && rows.length < total && (
                            <div className="py-3 text-center">
                                <Button size="sm" variant="outline" onClick={() => setPage((prev) => prev + 1)} disabled={loading}>
                                    {loading ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                                    加载更多（{rows.length}/{total}）
                                </Button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
