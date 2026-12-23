"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Loader2, Printer, Check, X } from "lucide-react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";

interface SessionItem {
    id: string;
    position: number;
    kind: string;
    knowledgePoint: string;
    subjectKey: string | null;
    status: string;
    snapshot: { questionText: string; sizedQuestionText: string; answerText: string; cardText?: string };
}

interface SessionData {
    id: string;
    mode: string;
    status: string;
    itemCount: number;
    items: SessionItem[];
}

/** 本场复习：看题、打印、逐题记对错（记完回写掌握度） */
export default function ReviewSessionPage() {
    usePageTitle("本次复习");
    const params = useParams<{ id: string }>();
    const sessionId = params?.id ?? "";
    const [data, setData] = useState<SessionData | null>(null);
    const [loading, setLoading] = useState(true);
    const [marks, setMarks] = useState<Record<string, boolean>>({});
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            setData(await apiClient.get<SessionData>(`/api/review/sessions/${sessionId}`));
        } catch (err) {
            frontendLogger.error("[ReviewSession]", "加载失败", { error: err });
            toast.error("加载本次复习失败");
        } finally {
            setLoading(false);
        }
    }, [sessionId]);

    useEffect(() => {
        void load();
    }, [load]);

    const submit = async () => {
        const results = Object.entries(marks).map(([itemId, correct]) => ({ itemId, correct }));
        if (results.length === 0) {
            toast.error("还没有标记任何题");
            return;
        }
        setSaving(true);
        try {
            await apiClient.post(`/api/review/sessions/${sessionId}/grade`, { results });
            toast.success(`已记录 ${results.length} 题结果`);
            setMarks({});
            await load();
        } catch (err) {
            frontendLogger.error("[ReviewSession]", "保存结果失败", { error: err });
            toast.error("保存失败，请重试");
        } finally {
            setSaving(false);
        }
    };

    return (
        <main className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-6 md:px-8">
            <PageHeader
                title="本次复习"
                description={data ? `共 ${data.itemCount} 题 · 按知识点分组 · 做完在下面逐题标记对错` : "加载中…"}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/review/print?session=${sessionId}`} target="_blank">
                            <Button size="sm" variant="outline" className="h-9">
                                <Printer className="mr-1.5 h-4 w-4" />
                                打印本场
                            </Button>
                        </Link>
                        <Link href="/review">
                            <Button size="sm" variant="ghost" className="h-9">
                                返回复习
                            </Button>
                        </Link>
                    </div>
                }
            />

            {loading && (
                <div className="flex items-center gap-2 text-sm text-neutral-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> 加载中…
                </div>
            )}

            {!loading && data && (
                <>
                    {data.items.map((item) => {
                        const mark = marks[item.id];
                        const done = item.status !== "pending";
                        return (
                            <section key={item.id} className="rounded-lg border p-3">
                                <div className="mb-1 flex items-center justify-between text-xs text-neutral-500">
                                    <span>
                                        第 {item.position} 题 · {item.knowledgePoint}
                                        {item.kind === "card" ? " · 知识点卡" : ""}
                                    </span>
                                    <span>
                                        {done ? (item.status === "correct" ? "已记：对" : "已记：错") : mark === undefined ? "未标记" : mark ? "待保存：对" : "待保存：错"}
                                    </span>
                                </div>
                                {item.snapshot.cardText && (
                                    <div className="mb-2 rounded bg-amber-50 p-2 text-sm text-amber-900">{item.snapshot.cardText}</div>
                                )}
                                <MarkdownRenderer content={item.snapshot.sizedQuestionText || item.snapshot.questionText} />
                                <div className="mt-2 flex gap-2">
                                    <Button
                                        size="sm"
                                        variant={mark === true ? "default" : "outline"}
                                        onClick={() => setMarks((prev) => ({ ...prev, [item.id]: true }))}
                                    >
                                        <Check className="mr-1 h-4 w-4" /> 对
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant={mark === false ? "destructive" : "outline"}
                                        onClick={() => setMarks((prev) => ({ ...prev, [item.id]: false }))}
                                    >
                                        <X className="mr-1 h-4 w-4" /> 错
                                    </Button>
                                </div>
                            </section>
                        );
                    })}
                    <div className="sticky bottom-4 flex justify-end">
                        <Button onClick={() => void submit()} disabled={saving || Object.keys(marks).length === 0}>
                            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                            保存本场结果（{Object.keys(marks).length}）
                        </Button>
                    </div>
                </>
            )}
        </main>
    );
}
