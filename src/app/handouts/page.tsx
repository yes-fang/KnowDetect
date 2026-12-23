"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BookOpenCheck, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import type { HandoutSummaryDto } from "@/lib/handouts/types";

/** 讲义列表：新建 / 打开 / 删除 */
export default function HandoutsPage() {
    const router = useRouter();
    const [items, setItems] = useState<HandoutSummaryDto[] | null>(null);
    const [name, setName] = useState("");
    const [creating, setCreating] = useState(false);

    const load = () => {
        apiClient.get<{ items: HandoutSummaryDto[] }>("/api/handouts")
            .then((data) => setItems(data.items))
            .catch(() => { setItems([]); toast.error("操作失败，请重试"); });
    };

    useEffect(load, []);

    const create = async () => {
        const trimmed = name.trim();
        if (!trimmed) return;
        setCreating(true);
        try {
            const created = await apiClient.post<{ id: string }>("/api/handouts", { name: trimmed });
            router.push(`/handouts/${created.id}`);
        } catch {
            toast.error("操作失败，请重试");
        } finally {
            setCreating(false);
        }
    };

    const fromErrors = async (limit: number) => {
        try {
            const created = await apiClient.post<{ id: string; questionCount: number }>("/api/handouts/from-errors", { limit });
            toast.success(`已生成复习讲义：${created.questionCount} 道错题`);
            router.push(`/handouts/${created.id}`);
        } catch {
            toast.error("生成失败：错题本里还没有题");
        }
    };

    const remove = async (id: string) => {
        try {
            await apiClient.delete(`/api/handouts/${id}`);
            setItems((current) => (current ?? []).filter((item) => item.id !== id));
            toast.success("已删除");
        } catch {
            toast.error("操作失败，请重试");
        }
    };

    return (
        <main className="mx-auto max-w-5xl space-y-4 px-4 py-6 md:px-8 md:py-8">
            <PageHeader title="讲义" description="把题库或错题本里的题按章节排成一份讲义，导出打印给孩子用。" />
            <Card className="rounded-2xl">
                <CardContent className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
                    <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        onKeyDown={(event) => { if (event.key === "Enter") void create(); }}
                        placeholder="新讲义名称，例如：四年级上册 三位数乘两位数"
                        className="h-10 flex-1 rounded-md border bg-background px-3 text-sm"
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-3 py-2 text-sm text-muted-foreground hover:bg-muted">
                        导入 JSON
                        <input
                            type="file"
                            accept=".json,application/json"
                            className="hidden"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = "";
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                    try {
                                        const payload = JSON.parse(String(reader.result)) as Record<string, unknown>;
                                        void apiClient.post<{ id: string }>("/api/handouts/import", payload)
                                            .then((created) => router.push(`/handouts/${created.id}`))
                                            .catch(() => toast.error("导入失败：文件格式不对"));
                                    } catch {
                                        toast.error("导入失败：不是合法的 JSON");
                                    }
                                };
                                reader.readAsText(file);
                            }}
                        />
                    </label>
                    <Button variant="outline" onClick={() => void fromErrors(15)}>从错题生成（最近 15 题）</Button>
                    <Button onClick={() => void create()} disabled={creating || !name.trim()}>
                        {creating ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />}
                        新建讲义
                    </Button>
                </CardContent>
            </Card>

            {items === null ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />加载中…</p>
            ) : items.length === 0 ? (
                <p className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                    还没有讲义，先在上方建一份。
                </p>
            ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                    {items.map((item) => (
                        <Card key={item.id} className="rounded-2xl">
                            <CardContent className="flex items-start gap-3 p-4">
                                <BookOpenCheck className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                                <div className="min-w-0 flex-1">
                                    <Link href={`/handouts/${item.id}`} className="block truncate font-medium hover:underline">
                                        {item.name}
                                    </Link>
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        {item.sectionCount} 章 · {item.blockCount} 块 · {new Date(item.updatedAt).toLocaleString()}
                                    </p>
                                </div>
                                <Button size="icon" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={() => void remove(item.id)} aria-label="删除讲义">
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </CardContent>
                        </Card>
                    ))}
                </div>
            )}
        </main>
    );
}