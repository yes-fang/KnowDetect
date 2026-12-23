"use client";

/**
 * 删除记录：错题被删时留下的审计线索。
 * 目的：以后「这题怎么不见了」能直接查，而不是靠猜。
 */

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { PageLoading } from "@/components/ui/page-loading";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { getApiErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";

interface DeletionRow {
    id: string;
    entityType: string;
    entityId: string;
    shortId: string | null;
    subjectKey: string | null;
    questionText: string | null;
    source: string;
    note: string | null;
    createdAt: string;
}

const SOURCE_LABEL: Record<string, string> = {
    "manual-single": "手动删除（单条）",
    "manual-batch": "手动删除（批量）",
    "manual-clear": "清空错题本",
    "verdict-correct": "分析表改判为对（自动移除）",
    script: "运维脚本",
};

export default function DeletionAuditPage() {
    const [loading, setLoading] = useState(true);
    const [total, setTotal] = useState(0);
    const [items, setItems] = useState<DeletionRow[]>([]);

    const load = useCallback(async (limit = 100) => {
        try {
            const data = await apiClient.get<{ total: number; items: DeletionRow[] }>(`/api/audit/deletions?limit=${limit}`);
            setTotal(data.total);
            setItems(data.items ?? []);
        } catch (error) {
            frontendLogger.error("[DeletionAudit]", "加载失败", { error });
            toast.error(`加载失败：${getApiErrorMessage(error)}`);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        // 进页面拉一次数据（与接口同步）
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 首次加载
        void load();
    }, [load]);

    if (loading) return <PageLoading />;

    return (
        <main className="mx-auto min-h-screen max-w-4xl space-y-4 px-4 py-6 md:px-8 md:py-8">
            <PageHeader
                title="删除记录"
                backHref="/notebooks"
                description={<span className="text-xs text-muted-foreground">共 {total} 条删除记录（最近 100 条）</span>}
                actions={<Button size="sm" variant="outline" onClick={() => void load(500)}>加载更多</Button>}
            />

            {items.length === 0 ? (
                <Card className="p-6 text-center text-sm text-muted-foreground">还没有删除记录</Card>
            ) : (
                <div className="space-y-2">
                    {items.map((row) => (
                        <Card key={row.id} className="space-y-1 p-3">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <Badge variant="outline" className="text-[11px]">{SOURCE_LABEL[row.source] ?? row.source}</Badge>
                                {row.shortId && <span className="font-mono text-[11px] text-muted-foreground">{row.shortId}</span>}
                                {row.subjectKey && <span className="text-muted-foreground">{row.subjectKey}</span>}
                                <span className="ml-auto text-muted-foreground">
                                    {new Date(row.createdAt).toLocaleString("zh-CN", { hour12: false })}
                                </span>
                            </div>
                            <div className="text-sm leading-relaxed">
                                {row.questionText || "（无题干记录）"}
                            </div>
                            {row.note && <div className="text-[11px] text-muted-foreground">{row.note}</div>}
                        </Card>
                    ))}
                </div>
            )}
        </main>
    );
}