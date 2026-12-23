"use client";

/**
 * 知识网页面：每个学科一张知识网 + 右侧上下分栏（上：知识点 / 下：错题集合）
 * 另含学情诊断、下一步两个视图
 */

import { useEffect, useMemo, useState } from "react";
import { usePageTitle } from "@/lib/page-title";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Network, Stethoscope, Route, Loader2 } from "lucide-react";
import { KpGraph, type GraphEdge, type GraphNode } from "@/components/kp/kp-graph";
import {
    KpDiagnoseView,
    KpNextView,
    type KpDiagnoseResponse,
    type KpNextItem,
} from "@/components/kp/kp-views";
import { cn } from "@/lib/utils";

const SUBJECT_ORDER = ["math", "chinese", "english", "science"] as const;
const SUBJECT_LABEL: Record<string, string> = {
    math: "数学",
    chinese: "语文",
    english: "英语",
    science: "科学",
};

type TabKey = "graph" | "diag" | "next";

interface KpStats {
    tags: number;
    prereqEdges: number;
    tagsInUse: number;
    errorItems: number;
    attributed: number;
    confident: number;
    bySubject?: { subject: string; nodes: number; items: number }[];
}

interface GraphResponse {
    count: number;
    nodes: GraphNode[];
    edges: GraphEdge[];
}

interface KpItemRow {
    id: string;
    shortId: string;
    question: string;
    wrongAnswer: string;
    questionType: string;
    masteryLevel: number;
    createdAt: string;
    ecode: string;
    behavior: string;
    confidence: number | null;
}

interface KpItemsResponse {
    tagId: string;
    total: number;
    items: KpItemRow[];
}

export default function KpPage() {
    const [tab, setTab] = useState<TabKey>("graph");
    const [subject, setSubject] = useState<string>("math");
    const [loading, setLoading] = useState(true);
    const [stats, setStats] = useState<KpStats | null>(null);
    const [graph, setGraph] = useState<GraphResponse | null>(null);
    const [diagnose, setDiagnose] = useState<KpDiagnoseResponse | null>(null);
    const [next, setNext] = useState<{ items: KpNextItem[] } | null>(null);

    const [selected, setSelected] = useState<GraphNode | null>(null);
    const [items, setItems] = useState<KpItemsResponse | null>(null);
    const [itemsLoading, setItemsLoading] = useState(false);

    usePageTitle("知识网");

    const subjectCounts = useMemo(() => {
        const map = new Map<string, number>();
        for (const row of stats?.bySubject ?? []) map.set(row.subject, row.nodes);
        return map;
    }, [stats]);

    const query = useMemo(() => `?subject=${encodeURIComponent(subject)}`, [subject]);

    const changeTab = (value: TabKey) => {
        setLoading(true);
        setTab(value);
    };
    const changeSubject = (value: string) => {
        setLoading(true);
        setSubject(value);
        setSelected(null);
        setItems(null);
        setItemsLoading(false);
    };

    useEffect(() => {
        let cancelled = false;
        const url =
            tab === "graph"
                ? `/api/kp/graph${query}`
                : tab === "diag"
                  ? `/api/kp/diagnose${query}&limit=15`
                  : `/api/kp/next${query}&limit=12`;

        fetch(url)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (cancelled) return;
                if (tab === "graph") setGraph(data);
                else if (tab === "diag") setDiagnose(data);
                else setNext(data);
            })
            .catch(() => {
                if (!cancelled) {
                    if (tab === "graph") setGraph(null);
                    else if (tab === "diag") setDiagnose(null);
                    else setNext(null);
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [tab, query]);

    useEffect(() => {
        fetch("/api/kp/stats")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => setStats(data))
            .catch(() => setStats(null));
    }, []);

    // 选中知识点后拉取它的错题集合
    useEffect(() => {
        if (!selected) return;
        let cancelled = false;
        fetch(`/api/kp/items?tagId=${encodeURIComponent(selected.id)}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (!cancelled) setItems(data);
            })
            .catch(() => {
                if (!cancelled) setItems(null);
            })
            .finally(() => {
                if (!cancelled) setItemsLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [selected]);

    return (
        <main className="mx-auto min-h-screen max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
            <PageHeader title="知识网" description="每个学科一张知识网：点知识点即可看它的详情与全部错题" />

            {stats && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <StatCard label="知识点" value={stats.tags} />
                    <StatCard label="先修关系" value={stats.prereqEdges} />
                    <StatCard label="已挂错题标签" value={stats.tagsInUse} />
                    <StatCard label="已归因错题" value={`${stats.attributed}/${stats.errorItems}`} />
                </div>
            )}

            <Tabs value={tab} onValueChange={(value) => changeTab(value as TabKey)} className="w-full">
                <TabsList className="mb-4 grid h-auto w-full grid-cols-3 gap-1 sm:inline-flex sm:h-10 sm:w-auto">
                    <TabsTrigger value="graph" className="flex items-center justify-center gap-1.5">
                        <Network className="h-4 w-4 shrink-0" />
                        知识网
                    </TabsTrigger>
                    <TabsTrigger value="diag" className="flex items-center justify-center gap-1.5">
                        <Stethoscope className="h-4 w-4 shrink-0" />
                        学情诊断
                    </TabsTrigger>
                    <TabsTrigger value="next" className="flex items-center justify-center gap-1.5">
                        <Route className="h-4 w-4 shrink-0" />
                        下一步
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="graph">
                    <div className="space-y-4">
                        {/* 学科 Tab：每个学科一张独立知识网 */}
                        <div className="flex flex-wrap gap-1.5">
                            {SUBJECT_ORDER.map((key) => {
                                const count = subjectCounts.get(key);
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => changeSubject(key)}
                                        className={cn(
                                            "flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition-colors",
                                            subject === key
                                                ? "border-primary bg-primary/10 font-medium text-primary"
                                                : "border-border text-muted-foreground hover:bg-accent"
                                        )}
                                    >
                                        {SUBJECT_LABEL[key] ?? key}
                                        {typeof count === "number" && <span className="text-xs opacity-70">{count}</span>}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                            <KpGraph
                                nodes={graph?.nodes ?? []}
                                edges={graph?.edges ?? []}
                                loading={loading && !graph}
                                selectedId={selected?.id ?? null}
                                onSelect={(node) => {
                                    setSelected(node);
                                    if (node) {
                                        setItemsLoading(true);
                                    } else {
                                        setItems(null);
                                        setItemsLoading(false);
                                    }
                                }}
                            />

                            {/* 右侧：上半部分知识点 / 下半部分错题集合 */}
                            <aside className="flex flex-col gap-3 lg:h-[calc(62vh+120px)] lg:min-h-[520px]">
                                <div className="shrink-0 rounded-xl border bg-card p-4">
                                    {selected ? (
                                        <div className="space-y-2">
                                            <div className="flex flex-wrap items-start gap-2">
                                                <h3 className="text-base font-semibold leading-snug">{selected.name}</h3>
                                                <Badge variant="outline">
                                                    {SUBJECT_LABEL[selected.subject] ?? selected.subject}
                                                </Badge>
                                            </div>
                                            {selected.pathNames.length > 0 && (
                                                <p className="text-xs text-muted-foreground">
                                                    {selected.pathNames.join(" / ")}
                                                </p>
                                            )}
                                            <div className="flex flex-wrap gap-1.5 text-xs">
                                                {selected.code && <Badge variant="secondary">{selected.code}</Badge>}
                                                <Badge variant="secondary">深度 {selected.depth}</Badge>
                                                <Badge variant={selected.itemCount > 0 ? "destructive" : "outline"}>
                                                    错题 {selected.itemCount} 条
                                                </Badge>
                                                {selected.rollupNodes > 1 && (
                                                    <Badge variant="outline">含子节点 {selected.rollup} 条</Badge>
                                                )}
                                            </div>
                                            {selected.topType && (
                                                <p className="text-xs">
                                                    主错因：
                                                    <span className="font-medium">
                                                        {selected.topType.code} {selected.topType.name}
                                                    </span>
                                                    <span className="text-muted-foreground"> ×{selected.topType.count}</span>
                                                </p>
                                            )}
                                            <p className="text-xs text-muted-foreground">
                                                {selected.prereqNames.length > 0
                                                    ? `前置依赖：${selected.prereqNames.slice(0, 4).join("、")}`
                                                    : "前置依赖：无（起点知识点）"}
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="space-y-1">
                                            <h3 className="text-sm font-medium">未选择知识点</h3>
                                            <p className="text-xs text-muted-foreground">
                                                点击左侧任一节点，这里显示它的编号、层级、错因与前置依赖；
                                                下方列出挂在该知识点下的全部错题。
                                            </p>
                                        </div>
                                    )}
                                </div>

                                <div className="flex min-h-0 flex-1 flex-col rounded-xl border bg-card">
                                    <div className="flex items-center justify-between border-b px-4 py-2.5">
                                        <span className="text-sm font-medium">错题集合</span>
                                        <span className="text-xs text-muted-foreground">
                                            {itemsLoading ? "加载中…" : `${items?.total ?? 0} 条`}
                                        </span>
                                    </div>
                                    <div className="min-h-0 flex-1 overflow-y-auto">
                                        {itemsLoading && (
                                            <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
                                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                正在读取错题…
                                            </div>
                                        )}
                                        {!itemsLoading && !selected && (
                                            <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                                                选择知识点后显示错题
                                            </p>
                                        )}
                                        {!itemsLoading && selected && items?.items.length === 0 && (
                                            <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                                                该知识点下还没有错题
                                            </p>
                                        )}
                                        {!itemsLoading &&
                                            items?.items.map((item) => (
                                                <div key={item.id} className="space-y-1 border-b px-4 py-3 last:border-b-0">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="font-mono text-[11px] text-muted-foreground">
                                                            {item.shortId}
                                                        </span>
                                                        {item.ecode && (
                                                            <Badge variant="outline" className="text-[11px]">
                                                                {item.ecode} {item.behavior}
                                                            </Badge>
                                                        )}
                                                        {item.confidence !== null && (
                                                            <span className="text-[11px] text-muted-foreground">
                                                                置信 {item.confidence}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="line-clamp-2 text-xs leading-relaxed">
                                                        {item.question || "（未识别到题干）"}
                                                    </p>
                                                    {item.wrongAnswer && (
                                                        <p className="line-clamp-1 text-[11px] text-destructive">
                                                            作答：{item.wrongAnswer}
                                                        </p>
                                                    )}
                                                </div>
                                            ))}
                                        {!itemsLoading && items && items.total > items.items.length && (
                                            <p className="px-4 py-2 text-center text-[11px] text-muted-foreground">
                                                还有 {items.total - items.items.length} 条…
                                            </p>
                                        )}
                                    </div>
                                </div>
                            </aside>
                        </div>
                    </div>
                </TabsContent>

                <TabsContent value="diag">
                    <KpDiagnoseView diagnose={diagnose ?? undefined} loading={loading && !diagnose} />
                </TabsContent>
                <TabsContent value="next">
                    <KpNextView next={next ?? undefined} loading={loading && !next} />
                </TabsContent>
            </Tabs>

            <p className="text-xs text-muted-foreground">
                错因归因使用 E1–E9 错因体系；置信度低于 0.6 表示缺少学生作答、仅依据题目与解析推测。
            </p>
        </main>
    );
}

function StatCard({ label, value }: { label: string; value: number | string }) {
    return (
        <div className="rounded-xl border bg-card p-3 text-center">
            <div className="text-lg font-semibold leading-tight">{value}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
        </div>
    );
}