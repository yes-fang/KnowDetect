"use client";

/**
 * 知识网视图组件：知识树 / 学情诊断 / 学习路径
 * 数据均来自 /api/kp/*（服务端按用户鉴权后读取该用户自己的错题）
 */

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ChevronRight, Network } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

export interface KpNode {
    id: string;
    name: string;
    subject: string;
    parentId: string | null;
    order: number;
    code: string | null;
    itemCount: number;
    rollup: number;
    rollupNodes: number;
    children: KpNode[];
}

export interface KpTreeResponse {
    count: number;
    roots: KpNode[];
}

export interface KpDetail {
    shortId: string;
    err: string;
    behavior: string;
    ev: string;
    conf: number;
    q: string;
}

export interface KpWeakItem {
    tagId: string;
    name: string;
    subject: string;
    code: string | null;
    items: number;
    confident: number;
    errorDist: Record<string, number>;
    topType: { code: string; name: string; count: number } | null;
    gaps: { tagId: string; name: string; items: number }[];
    suggestion: string;
    itemsDetail: KpDetail[];
}

export interface KpDiagnoseResponse {
    totalWeak: number;
    totalItems: number;
    items: KpWeakItem[];
}

export interface KpNextItem {
    tagId: string;
    name: string;
    subject: string;
    kind: "巩固" | "先补前置" | "推进";
    items: number;
    blockedBy: { tagId: string; name: string }[];
}

interface ViewProps {
    tree?: KpTreeResponse;
    diagnose?: KpDiagnoseResponse;
    next?: { items: KpNextItem[] };
    loading: boolean;
}

/** 知识树：按层级展开，带错题数汇总 */
export function KpTreeView({ tree, loading }: ViewProps) {
    if (loading) return <EmptyState icon={Network} title="加载中…" />;
    if (!tree || tree.roots.length === 0) return <EmptyState icon={Network} title="该学科还没有知识网节点" />;

    return (
        <div className="space-y-2">
            {tree.roots.map((node) => (
                <KpTreeNode key={node.id} node={node} depth={0} />
            ))}
        </div>
    );
}

function KpTreeNode({ node, depth }: { node: KpNode; depth: number }) {
    const [open, setOpen] = useState(depth < 2);
    const hasChildren = node.children.length > 0;
    const tone = node.rollup > 0 ? "destructive" : depth === 0 ? "secondary" : "outline";

    return (
        <div>
            <Card className="p-3">
                <button
                    type="button"
                    className="flex w-full items-center gap-2 text-left"
                    onClick={() => hasChildren && setOpen((value) => !value)}
                >
                    <ChevronRight
                        className={cn(
                            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                            open && "rotate-90",
                            !hasChildren && "opacity-0"
                        )}
                    />
                    <span className="text-sm font-medium">{node.name}</span>
                    {node.rollup > 0 ? (
                        <Badge variant={tone}>{node.rollup} 题</Badge>
                    ) : (
                        <Badge variant="outline">无错题</Badge>
                    )}
                    {node.rollupNodes > 1 && (
                        <span className="ml-auto text-xs text-muted-foreground">{node.rollupNodes} 节点</span>
                    )}
                </button>
            </Card>
            {hasChildren && open && (
                <div className="ml-3 mt-2 space-y-2 border-l border-dashed pl-3">
                    {node.children.map((child) => (
                        <KpTreeNode key={child.id} node={child} depth={depth + 1} />
                    ))}
                </div>
            )}
        </div>
    );
}

/** 学情诊断：薄弱知识点 + 错因分布 + 依据 */
export function KpDiagnoseView({ diagnose, loading }: ViewProps) {
    if (loading) return <EmptyState icon={Network} title="加载中…" />;
    if (!diagnose || diagnose.items.length === 0) return <EmptyState icon={Network} title="还没有挂到知识点的错题" />;

    return (
        <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
                薄弱知识点 {diagnose.totalWeak} 个，覆盖 {diagnose.totalItems} 道错题
            </p>
            {diagnose.items.map((item) => (
                <Card key={item.tagId} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{item.name}</span>
                        <Badge variant="destructive">{item.items} 题</Badge>
                        {item.topType && (
                            <Badge variant="secondary">
                                {item.topType.code} {item.topType.name} ×{item.topType.count}
                            </Badge>
                        )}
                        {item.confident > 0 && <Badge variant="outline">有依据 {item.confident}</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">{item.suggestion}</p>
                    {item.gaps.length > 0 && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                            前置未稳：{item.gaps.map((gap) => `${gap.name}（${gap.items} 题）`).join("、")}
                        </p>
                    )}
                    <div className="space-y-1">
                        {item.itemsDetail.map((detail) => (
                            <div key={detail.shortId} className="rounded-md bg-muted/50 p-2">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <Badge variant="outline">{detail.err || "未归因"}</Badge>
                                    <span>{detail.behavior}</span>
                                    <span className="text-muted-foreground">置信 {detail.conf}</span>
                                </div>
                                <p className="mt-1 truncate text-xs text-muted-foreground">{detail.q}</p>
                                {detail.ev && (
                                    <p className="mt-1 text-xs text-muted-foreground">依据：{detail.ev}</p>
                                )}
                            </div>
                        ))}
                    </div>
                </Card>
            ))}
        </div>
    );
}

/** 学习路径：先补前置 → 巩固 → 推进 */
export function KpNextView({ next, loading }: ViewProps) {
    if (loading) return <EmptyState icon={Network} title="加载中…" />;
    if (!next || next.items.length === 0) return <EmptyState icon={Network} title="暂无推荐" />;

    const tone: Record<KpNextItem["kind"], string> = {
        巩固: "destructive",
        先补前置: "secondary",
        推进: "outline",
    };

    return (
        <div className="space-y-2">
            {next.items.map((item, index) => (
                <Card key={item.tagId} className="flex items-center gap-3 p-3">
                    <span className="w-6 shrink-0 text-sm text-muted-foreground">{index + 1}</span>
                    <Badge variant={tone[item.kind] as never}>{item.kind}</Badge>
                    <span className="text-sm font-medium">{item.name}</span>
                    {item.items > 0 && (
                        <span className="ml-auto text-xs text-muted-foreground">{item.items} 题</span>
                    )}
                </Card>
            ))}
        </div>
    );
}