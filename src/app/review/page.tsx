"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, CheckCircle2, Loader2, Printer } from "lucide-react";
import { GradeResultCard } from "@/components/review/grade-result-card";
import { MasteredList } from "@/components/review/mastered-list";
import { ReviewItemCard } from "@/components/review/review-item-card";
import { ReviewStatsBar } from "@/components/review/review-stats-bar";
import { SheetHistory } from "@/components/review/sheet-history";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { useKnowledgeExplain } from "@/lib/hooks/use-knowledge-explain";
import { useReviewSheetUpload } from "@/lib/hooks/use-review-sheet-upload";
import { usePageTitle } from "@/lib/page-title";
import { readReviewQuota, writeReviewQuota } from "@/lib/review/quota";
import type { Overview, SheetSummary } from "@/lib/review/types";

/**
 * 复习：按「知识点」推送复习内容，不逐题刷题。
 * - 今日推送 N 个未掌握知识点（可调 3/5/8）
 * - 每个知识点：讲解（AI 生成并缓存）+ 典型错题只读回顾 + 自评「懂了 / 还没懂」
 * - 掌握判定：连续两次「懂了」，且此后该知识点没有新增错题
 *
 * 拆分：上传批改见 use-review-sheet-upload，讲解/自评见 use-knowledge-explain，
 * 列表与卡片见 components/review/*；本文件只做组合。
 */

// 配额档位与读写逻辑抽到 lib/review/quota.ts，打印页共用同一份（否则两边算出不同知识点集合）

export default function ReviewPage() {
    usePageTitle("知识点复习");
    const [data, setData] = useState<Overview | null>(null);
    const [loading, setLoading] = useState(true);
    const [quota, setQuota] = useState<number>(readReviewQuota);
    const [generating, setGenerating] = useState(false);
    const [tags, setTags] = useState<{ name: string; subject: string | null; bankCount: number; covered: boolean }[]>([]);
    const [selectedKp, setSelectedKp] = useState("");
    const fileRef = useRef<HTMLInputElement>(null);
    /** 已拍/已选、还没提交批改的照片（手机拍一张就上传 → 先攒着，拍完再一次性批改） */
    const [pendingPhotos, setPendingPhotos] = useState<{ file: File; url: string }[]>([]);

    /** 2026-12-19 复习改版：手动点「生成复习题」→ 建一场 session → 打开本场页面 */
    const generateSession = async (mode: "mixed" | "final" | "drill" = "mixed", knowledgePoint?: string) => {
        setGenerating(true);
        try {
            const body: { mode: string; size: number; knowledgePoint?: string } = { mode, size: 10 };
            if (knowledgePoint) body.knowledgePoint = knowledgePoint;
            const res = await apiClient.post<{ sessionId: string }>("/api/review/sessions", body);
            window.open(`/review/session/${res.sessionId}`, "_blank");
        } catch (err) {
            frontendLogger.error("[Review]", "生成复习题失败", { error: err });
            toast.error("生成复习题失败，请稍后重试");
        } finally {
            setGenerating(false);
        }
    };

    useEffect(() => {
        void apiClient
            .get<{ tags: { name: string; subject: string | null; bankCount: number; covered: boolean }[] }>("/api/review/knowledge-tags")
            .then((res) => setTags(res.tags ?? []))
            .catch(() => setTags([]));
    }, []);
    /** 上传过的复习单记录（服务端持久化，收起/换设备都不丢） */
    const [sheets, setSheets] = useState<SheetSummary[]>([]);

    const loadSheets = useCallback(async () => {
        try {
            const response = await apiClient.get<{ sheets: SheetSummary[] }>("/api/review/sheets");
            setSheets(response.sheets ?? []);
        } catch (error) {
            frontendLogger.warn("[Review]", "读取复习单记录失败", { error });
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进页面拉一次上传记录
        void loadSheets();
    }, [loadSheets]);

    const load = useCallback(async (targetQuota: number) => {
        setLoading(true);
        try {
            setData(await apiClient.get<Overview>(`/api/review/knowledge?dailyQuota=${targetQuota}`));
        } catch (error) {
            frontendLogger.error("[Review]", "加载知识点复习失败", { error });
            toast.error("加载失败，请刷新重试");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入页面或切换每天推送数量时加载
        void load(quota);
    }, [load, quota]);

    const changeQuota = (next: number) => {
        setQuota(next);
        try {
            writeReviewQuota(next);
        } catch {
            // 存不了也不影响本次
        }
    };

    // 自评/批改后统一按当前配额重载列表
    const reload = () => load(quota);

    const { explain, explainLoading, openExamples, feedbackLoading, showExplain, sendFeedback, toggleExamples } =
        useKnowledgeExplain({ reload });
    const { grading, sheetProgress, sheetPhase, gradeResult, uploadSheet, uploadFiles, clearGradeResult } = useReviewSheetUpload({
        quota,
        reload,
        reloadSheets: loadSheets,
    });

    const masteredList = data?.all.filter((item) => item.mastered) ?? [];

    return (
        <main className="mx-auto max-w-5xl space-y-4 px-4 pb-24 pt-6 md:px-8 md:pb-8">
            <PageHeader
                title="知识点复习"
                description="按知识点推送，不用逐题刷。看讲解 + 回看典型错题即可，连续两次「懂了」且不再错就算掌握。"
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" className="h-9" onClick={() => void generateSession("mixed")} disabled={generating}>
                            {generating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Printer className="mr-1.5 h-4 w-4" />}
                            生成复习题（10 题）
                        </Button>
                        <Button size="sm" variant="secondary" className="h-9" onClick={() => void generateSession("final")} disabled={generating}>
                            期末扫全（10 题）
                        </Button>
                        <Link href="/review/plan">
                            <Button size="sm" variant="outline" className="h-9">
                                复习计划
                            </Button>
                        </Link>
                        <Link href="/review/print">
                            <Button size="sm" variant="outline" className="h-9">
                                <Printer className="mr-1.5 h-4 w-4" />
                                打印今天的复习单
                            </Button>
                        </Link>
                        {/* 全部错题复习单（自检/周末测）：不受每日配额，一次打出所有知识点下的错题 */}
                        <Link href="/review/print?scope=all" target="_blank">
                            <Button size="sm" variant="ghost" className="h-9">
                                <Printer className="mr-1.5 h-4 w-4" />
                                全部错题复习打印
                            </Button>
                        </Link>
                        <input
                            ref={fileRef}
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(event) => {
                                const files = Array.from(event.target.files ?? []);
                                event.target.value = "";
                                if (files.length === 0) return;
                                setPendingPhotos((prev) => [
                                    ...prev,
                                    ...files.map((file) => ({ file, url: URL.createObjectURL(file) })),
                                ]);
                            }}
                        />
                        <Button
                            size="sm"
                            className="h-9"
                            disabled={grading}
                            onClick={() => fileRef.current?.click()}
                        >
                            {grading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Camera className="mr-1.5 h-4 w-4" />}
                            {grading
                                ? sheetPhase === "grade"
                                    ? `正在批改 ${sheetProgress?.total ?? ""} 页…（页多时要等一会）`
                                    : sheetProgress && sheetProgress.total > 1
                                      ? `正在处理照片 ${Math.min(sheetProgress.done + 1, sheetProgress.total)}/${sheetProgress.total}`
                                      : "正在处理照片…"
                                : pendingPhotos.length > 0
                                  ? `继续添加照片（已 ${pendingPhotos.length} 张）`
                                  : "上传做完的复习单"}
                        </Button>
                    </div>
                }
            />

            {pendingPhotos.length > 0 && (
                <div className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center justify-between text-sm">
                        <span>已添加 {pendingPhotos.length} 张 · 可以继续拍照/选图，全部拍完再点「开始批改」</span>
                        <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs"
                            onClick={() => {
                                pendingPhotos.forEach((p) => URL.revokeObjectURL(p.url));
                                setPendingPhotos([]);
                            }}
                        >
                            清空
                        </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {pendingPhotos.map((photo, index) => (
                            <div key={photo.url} className="relative">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={photo.url} alt={`第${index + 1}张`} className="h-20 w-20 rounded border object-cover" />
                                <button
                                    type="button"
                                    aria-label="移除这张"
                                    className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full bg-black/70 text-xs leading-none text-white"
                                    onClick={() => {
                                        URL.revokeObjectURL(photo.url);
                                        setPendingPhotos((prev) => prev.filter((_, i) => i !== index));
                                    }}
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                    </div>
                    <Button
                        size="sm"
                        disabled={grading}
                        onClick={() => {
                            const files = pendingPhotos.map((photo) => photo.file);
                            pendingPhotos.forEach((photo) => URL.revokeObjectURL(photo.url));
                            setPendingPhotos([]);
                            void uploadFiles(files);
                        }}
                    >
                        {grading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Camera className="mr-1.5 h-4 w-4" />}
                        开始批改（{pendingPhotos.length} 张）
                    </Button>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
                <span className="text-neutral-500">专项训练：</span>
                <select
                    className="h-9 max-w-[280px] rounded border px-2"
                    value={selectedKp}
                    onChange={(event) => setSelectedKp(event.target.value)}
                >
                    <option value="">选一个知识点…</option>
                    {tags.map((tag) => (
                        <option key={tag.name} value={tag.name}>
                            {tag.name}（{tag.subject ?? ""} · {tag.bankCount} 题{tag.covered ? " · 已覆盖" : ""}）
                        </option>
                    ))}
                </select>
                <Button
                    size="sm"
                    variant="outline"
                    className="h-9"
                    disabled={!selectedKp || generating}
                    onClick={() => void generateSession("drill", selectedKp)}
                >
                    生成专项（10 题）
                </Button>
            </div>

            {(() => {
                const STAGE_LABEL: Record<string, string> = {
                    variant: "待变式（1 题）",
                    delayed: "待延迟测（7 天后）",
                    drill: "待加练（2 题）",
                    original: "回原题重做",
                    prereq: "补前置知识",
                    mastered: "已掌握",
                };
                const staged = (data?.all ?? [])
                    .filter((item) => item.stage && item.stage !== "mastered")
                    .sort((a, b) => (a.stageDueAt ?? "").localeCompare(b.stageDueAt ?? ""));
                if (staged.length === 0) return null;
                return (
                    <div className="rounded-lg border p-3">
                        <div className="mb-2 flex items-center justify-between">
                            <span className="text-sm font-medium">两轮复习队列（原题 → 变式 → 延迟测）</span>
                            <span className="text-xs text-neutral-500">点「生成复习题」时优先出这些</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {staged.slice(0, 12).map((item) => (
                                <span
                                    key={item.knowledgePoint}
                                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
                                    title={`下次到期：${item.stageDueAt ? new Date(item.stageDueAt).toLocaleDateString("zh-CN") : "—"} · 分数 ${item.score ?? "—"}`}
                                >
                                    {item.knowledgePoint}
                                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                                        {STAGE_LABEL[item.stage ?? ""] ?? item.stage}
                                    </span>
                                    {typeof item.score === "number" && (
                                        <span className="text-neutral-500">{item.score} 分</span>
                                    )}
                                </span>
                            ))}
                        </div>
                    </div>
                );
            })()}

            <SheetHistory sheets={sheets} />


            {gradeResult && <GradeResultCard result={gradeResult} onDismiss={clearGradeResult} />}

            {loading && (
                <div className="space-y-3">
                    {Array.from({ length: 3 }, (_, index) => (
                        <div key={index} className="h-28 animate-pulse rounded-lg bg-muted" />
                    ))}
                </div>
            )}

        </main>
    );
}
