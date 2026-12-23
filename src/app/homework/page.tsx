"use client";

/**
 * 批改作业：一进页主操作是「拍照批改」入口（可拍照/相册/文件/拖拽）→ 逐页批改 → 待确认清单 → 确认入错题库。
 * 历史批改记录放下面，默认显示最近 5 条，可展开查看全部。
 * 判对错只判最终结果；错题需人工确认后才入库。
 */

import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, ClipboardCheck, Loader2, Upload } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { usePageTitle } from "@/lib/page-title";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { HomeworkCameraCapture } from "@/components/homework/homework-camera-capture";

interface HomeworkBatch {
    id: string;
    status: string;
    subjectKey: string | null;
    imageCount: number;
    totalCount: number;
    correctCount: number;
    wrongCount: number;
    pendingCount: number;
    createdAt: string;
}

const STATUS_LABEL: Record<string, { text: string; variant: "secondary" | "outline" | "destructive" }> = {
    grading: { text: "批改中", variant: "secondary" },
    pending: { text: "待确认", variant: "destructive" },
    confirmed: { text: "已确认", variant: "secondary" },
};

const SUBJECT_LABEL: Record<string, string> = {
    math: "数学",
    chinese: "语文",
    english: "英语",
    science: "科学",
    mixed: "多科",
};

const MAX_EDGE = 1600;
/** 批改记录默认只显示最近几条，其余点「查看全部」展开 */
const RECENT_LIMIT = 5;

/** 压到长边 1600、JPEG 0.85，控制单页体积 */
async function fileToDataUrl(file: File): Promise<string> {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unsupported");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
}

export default function HomeworkPage() {
    const router = useRouter();
    const inputRef = useRef<HTMLInputElement | null>(null);
    const [batches, setBatches] = useState<HomeworkBatch[] | null>(null);
    const [loading, setLoading] = useState(true);
    const [working, setWorking] = useState(false);
    const [cameraOpen, setCameraOpen] = useState(false);
    const [progress, setProgress] = useState("");
    const [elapsed, setElapsed] = useState(0);
    const [showAll, setShowAll] = useState(false);
    const [dragOver, setDragOver] = useState(false);

    usePageTitle("批改作业");

    const load = () => {
        fetch("/api/homework")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => setBatches(data?.batches ?? []))
            .catch(() => setBatches([]))
            .finally(() => setLoading(false));
    };

    useEffect(() => {
        load();
    }, []);

    // 批改期间每秒计时，让用户知道还在跑（AI 每页约 40s–2min）
    useEffect(() => {
        if (!working) return;
        const started = Date.now();
        const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
        return () => clearInterval(timer);
    }, [working]);

    const handleFiles = async (input: FileList | File[] | null) => {
        const files = input ? Array.from(input) : [];
        if (files.length === 0 || working) return;
        setWorking(true);
        try {
            setElapsed(0);
            setProgress("压缩图片…");
            const images: string[] = [];
            for (const file of files) images.push(await fileToDataUrl(file));

            setProgress("创建批改任务…");
            const batch = await apiClient.post<{
                id: string;
                imageCount: number;
                duplicates?: number;
                repeatedPages?: { index: number; batchId: string; createdAt: number }[];
            }>("/api/homework", { images });
            if (batch.duplicates && batch.duplicates > 0) {
                toast.warning(`有 ${batch.duplicates} 张重复照片已跳过`);
            }
            // 同一张照片以前传过：只提示，不挡（可能就是想重批这一页）
            if (batch.repeatedPages && batch.repeatedPages.length > 0) {
                const first = batch.repeatedPages[0];
                const when = new Date(first.createdAt).toLocaleDateString("zh-CN");
                toast.warning(
                    `第 ${batch.repeatedPages.map((p) => p.index + 1).join("、")} 张照片你在 ${when} 已经批过，重复批会产生重复错题`
                );
            }
            const pageCount = batch.imageCount;

            // 两页并发（实测 2 页 230s，串行 332s；19:21 那次事故的根因是 SQLite 写锁，
            // 已在 prisma 里开 WAL + busy_timeout 解决，不是并发本身）。
            // 单页失败重试一次，绝不因为一页中断整批。
            const failed: number[] = [];
            let cursor = 0;
            let doneCount = 0;
            const worker = async () => {
                while (cursor < pageCount) {
                    const index = cursor;
                    cursor += 1;
                    setProgress(`批改第 ${index + 1}/${pageCount} 页…（已完成 ${doneCount} 页）`);
                    let ok = false;
                    for (let attempt = 0; attempt < 2 && !ok; attempt += 1) {
                        try {
                            await apiClient.post(`/api/homework/${batch.id}/page`, { index }, { timeout: 600000, recoverable: true });
                            ok = true;
                        } catch (error) {
                            frontendLogger.error("[Homework]", "单页批改失败", { index, attempt, error });
                        }
                    }
                    if (!ok) failed.push(index + 1);
                    doneCount += 1;
                }
            };
            await Promise.all([worker(), worker()]);

            setProgress("收尾…");
            await apiClient.post(`/api/homework/${batch.id}/finish`, {}, { timeout: 120000, recoverable: true });
            if (failed.length > 0) {
                toast.error(`第 ${failed.join("、")} 页没批成功，结果页可点「继续批改未完成页」`);
            } else {
                toast.success("批改完成，请确认错题");
            }
            router.push(`/homework/${batch.id}`);
        } catch (error) {
            frontendLogger.error("[Homework]", "批改失败", { error });
            toast.error("批改失败，请重试");
        } finally {
            setWorking(false);
            setProgress("");
            if (inputRef.current) inputRef.current.value = "";
        }
    };

    const onDrop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setDragOver(false);
        if (working) return;
        const files = Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith("image/"));
        if (files.length === 0) return;
        void handleFiles(files);
    };

    const allBatches = batches ?? [];
    const recent = allBatches.slice(0, showAll ? allBatches.length : RECENT_LIMIT);
    const hiddenCount = allBatches.length - recent.length;

    return (
        <main className="mx-auto min-h-screen max-w-4xl space-y-8 px-4 py-6 md:px-8 md:py-8">
            <PageHeader title="批改作业" description="拍作业 → 自动判对错 → 只留错题 → 当场出订正单" />

            <label className="sr-only" htmlFor="homework-file-input">
                选择作业照片
            </label>
            <input
                id="homework-file-input"
                ref={inputRef}
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={(event) => void handleFiles(event.target.files)}
            />

            {/* 主入口：拍照批改（一进来就看到主操作） */}
            <Card className="p-4 md:p-6" data-testid="homework-entry">
                <div
                    onDragOver={(event) => {
                        event.preventDefault();
                        if (!working) setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={onDrop}
                    className={cn(
                        "rounded-xl border-2 border-dashed p-6 text-center transition-colors md:p-8",
                        dragOver ? "border-primary bg-primary/5" : "border-border",
                    )}
                >
                    <Camera className="mx-auto h-9 w-9 text-primary" aria-hidden />
                    <p className="mt-3 text-lg font-semibold">拍作业，自动批改</p>
                    <p className="mt-1 text-xs text-muted-foreground md:text-sm">
                        可一次拍多页（不同学科混拍也行）· 每页约 1~2 分钟 · 批改完先确认再入错题库
                    </p>

                    <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
                        <Button size="lg" disabled={working} onClick={() => setCameraOpen(true)}>
                            {working ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Camera className="mr-1.5 h-4 w-4" />}
                            拍照批改
                        </Button>
                        <Button size="lg" variant="outline" disabled={working} asChild>
                            <label htmlFor="homework-file-input" className="cursor-pointer">
                                <Upload className="mr-1.5 h-4 w-4" />
                                从相册 / 文件选择
                            </label>
                        </Button>
                    </div>
                    <p className="mt-3 text-[11px] text-muted-foreground">电脑上也可以把作业照片直接拖到这里</p>
                </div>

                {working && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        <span>{progress || "处理中…"}</span>
                        <span className="tabular-nums text-muted-foreground">已用 {elapsed}s</span>
                        <span className="text-xs text-muted-foreground">（每页 AI 约 40 秒–2 分钟，请不要关闭页面）</span>
                    </div>
                )}
            </Card>

            {/* 批改记录：放下面，默认最近 5 条 */}
            <section className="space-y-3" aria-label="批改记录">
                <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-muted-foreground">批改记录</h2>
                    {!loading && allBatches.length > 0 && (
                        <span className="text-xs text-muted-foreground">共 {allBatches.length} 份</span>
                    )}
                </div>

                {loading && (
                    <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        加载中…
                    </div>
                )}

                {!loading && allBatches.length === 0 && (
                    <EmptyState
                        icon={ClipboardCheck}
                        title="还没有批改记录"
                        description="上面拍一张作业照片，批完就会出现在这里"
                    />
                )}

                {!loading && recent.length > 0 && (
                    <div className="space-y-3">
                        {recent.map((batch) => {
                            const status = STATUS_LABEL[batch.status] ?? { text: batch.status, variant: "outline" as const };
                            return (
                                <Link key={batch.id} href={`/homework/${batch.id}`} className="block">
                                    <Card className="p-4 transition-colors hover:bg-accent/40">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-sm font-medium">
                                                {new Date(batch.createdAt).toLocaleString("zh-CN", {
                                                    month: "numeric",
                                                    day: "numeric",
                                                    hour: "2-digit",
                                                    minute: "2-digit",
                                                })}
                                            </span>
                                            <Badge variant={status.variant}>{status.text}</Badge>
                                            {batch.subjectKey && (
                                                <Badge variant="outline">
                                                    {SUBJECT_LABEL[batch.subjectKey] ?? batch.subjectKey}
                                                </Badge>
                                            )}
                                            <span className="ml-auto text-xs text-muted-foreground">
                                                {batch.imageCount} 页 · {batch.totalCount} 题 · 对 {batch.correctCount} · 错{" "}
                                                {batch.wrongCount}
                                                {batch.pendingCount > 0 && ` · 待确认 ${batch.pendingCount}`}
                                            </span>
                                        </div>
                                    </Card>
                                </Link>
                            );
                        })}
                        {hiddenCount > 0 && (
                            <div className="text-center">
                                <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
                                    查看全部 {allBatches.length} 份批改记录
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </section>

            <p className="text-xs text-muted-foreground">
                错题只有在你确认后才会写入错题库。录入错题仍在{" "}
                <Link href="/" className="underline">
                    录入错题
                </Link>{" "}
                页面。
            </p>

            <HomeworkCameraCapture
                open={cameraOpen}
                onClose={() => setCameraOpen(false)}
                onDone={(files) => void handleFiles(files)}
            />
        </main>
    );
}
