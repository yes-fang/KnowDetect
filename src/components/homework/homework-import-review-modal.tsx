"use client";

/**
 * 【错题入库核对】弹窗（布局版）
 *
 * 批改结果页点「确认并入库（N）」→ 打开本弹窗 → 逐题核对「入库后的原题图」和「配图」→
 * 点「确认导入」才真正走 confirm 写入错题库。
 *
 * 布局（多模型讨论收敛：GPT助手 + Gemini专家）：
 * - 手机 <md：全屏浮层；顶部固定（标题/计数）；「原题图｜配图」焦点切换条一次一张大图，
 *   异常状态直接显示在切换条上（不用切过去就知道「AI 未检出配图」）；底部固定上一题/下一题 + 确认导入。
 * - 桌面 ≥md：左栏题目清单（240px）+ 右侧纵向双图流（原题图一行、配图一行，各占完整宽度）。
 *
 * 数据来自 GET /api/homework/:id/import-preview（只读，不写库）。
 * 本轮先做「布局 + 预览」：重框 / 整页直入 / 确认无图 先占位提示，下一步接 RegionEditorDialog + overrides。
 */
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RegionEditorDialog } from "@/components/import-batch/region-editor-dialog";
import { cn } from "@/lib/utils";
import { draftRegionToRegionJson, regionJsonToDraftRegions, type ImportOverrideInput } from "@/lib/homework/import-overrides";
import type { PageBoxRatio } from "@/lib/homework/types";

interface ImportPreviewItem {
    itemId: string;
    order: number;
    questionText: string | null;
    /** 大题前提：同组小题共享的题干要求 */
    groupStem?: string | null;
    verdict: string;
    subjectKey: string | null;
    cropStatus: string | null;
    originalImageUrl: string;
    figureStatus: string | null;
    figureImageUrl: string | null;
    pageIndex?: number;
    regionJson?: string | null;
}

export interface HomeworkImportReviewModalProps {
    batchId: string;
    open: boolean;
    confirming?: boolean;
    pageBoxes?: PageBoxRatio[] | null;
    onClose: () => void;
    onConfirm: (overrides?: ImportOverrideInput[]) => void | Promise<void>;
}

function statusPillCrop(cropStatus: string | null): { label: string; tone: "warn" | "ok" } {
    if (cropStatus === "FALLBACK") return { label: "整页回退", tone: "warn" };
    return { label: "按题裁切", tone: "ok" };
}

function statusPillFigure(figureStatus: string | null): { label: string; tone: "ok" | "warn" | "err" } {
    switch (figureStatus) {
        case "ready":
            return { label: "AI 已检出配图", tone: "ok" };
        case "drawing_area":
            return { label: "画图作答区（非配图）", tone: "ok" };
        case "none":
            return { label: "AI 未检出，请确认", tone: "err" };
        case "failed":
            return { label: "配图检测失败", tone: "err" };
        default:
            return { label: "待检测", tone: "warn" };
    }
}

const PILL_TONE: Record<string, string> = {
    ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    warn: "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400",
    err: "border-destructive/50 bg-destructive/10 text-destructive",
};

export function HomeworkImportReviewModal({ batchId, open, confirming, pageBoxes, onClose, onConfirm }: HomeworkImportReviewModalProps) {
    const [items, setItems] = useState<ImportPreviewItem[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    const [activeIndex, setActiveIndex] = useState(0);
    const [tab, setTab] = useState<"crop" | "figure">("crop");
    const [zoom, setZoom] = useState<string | null>(null);
    const [overrides, setOverrides] = useState<Record<string, ImportOverrideInput>>({});
    const [editor, setEditor] = useState<{ itemId: string; mode: "region" | "figure" } | null>(null);

    const load = useCallback(() => {
        setLoading(true);
        setFailed(false);
        fetch(`/api/homework/${batchId}/import-preview`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                const list = (data?.items ?? []) as ImportPreviewItem[];
                setItems(list);
                setActiveIndex(0);
                setTab("crop");
                setFailed(!data);
            })
            .catch(() => {
                setItems([]);
                setFailed(true);
            })
            .finally(() => setLoading(false));
    }, [batchId]);

    useEffect(() => {
        if (!open) return;
        setItems(null);
        setOverrides({});
        setEditor(null);
        load();
    }, [open, load]);

    if (!open) return null;

    const item = items?.[activeIndex] ?? null;
    const total = items?.length ?? 0;

    const prev = () => setActiveIndex((index) => Math.max(0, index - 1));
    const next = () => setActiveIndex((index) => Math.min(total - 1, index + 1));

    const boxOf = (pageIndex: number) => (pageBoxes ?? []).find((box) => box.index === pageIndex);
    const updateOverride = (itemId: string, patch: Partial<ImportOverrideInput>) => {
        setOverrides((state) => ({ ...state, [itemId]: { ...(state[itemId] ?? { itemId }), ...patch, itemId } }));
    };

    const currentOverride = item ? overrides[item.itemId] : undefined;
    const overrideLabel = !currentOverride
        ? null
        : currentOverride.forceFallback
            ? "已设：整页直入"
            : currentOverride.overrideRegionJson
                ? "已重框原题图"
                : currentOverride.hasFigure === false
                    ? "已确认无图"
                    : currentOverride.figureBoxes?.length
                        ? "已手工框选配图"
                        : null;
    const manualFigure = item && overrides[item.itemId]?.figureBoxes?.length ? overrides[item.itemId]!.figureBoxes! : null;
    // 重框原题图（还没有提交 confirm）→ 立刻按新框裁出来预览，不能继续显示服务端的旧 originalImageUrl
    const overrideRegionBox = (() => {
        if (!item) return null;
        const overrideJson = overrides[item.itemId]?.overrideRegionJson;
        if (!overrideJson) return null;
        const regs = regionJsonToDraftRegions(overrideJson, boxOf(item.pageIndex ?? 0));
        const region = regs[0];
        return region ? { x: region.x, y: region.y, w: region.width, h: region.height } : null;
    })();
    const editorItem = editor ? items?.find((it) => it.itemId === editor.itemId) ?? null : null;
    const editorBox = editorItem ? boxOf(editorItem.pageIndex ?? 0) : undefined;
    const editorRegions =
        editor && editorItem
            ? editor.mode === "region"
                ? regionJsonToDraftRegions(overrides[editorItem.itemId]?.overrideRegionJson ?? editorItem.regionJson, editorBox)
                : (overrides[editorItem.itemId]?.figureBoxes ?? []).map((b) => ({ x: b.x, y: b.y, width: b.w, height: b.h }))
            : [];

    return (
        <div
            className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 md:items-center md:p-4"
            onClick={(event) => {
                // 只点遮罩空白处才关；内部点击（含嵌套 Portal 冒泡上来的）不关
                if (event.target === event.currentTarget) onClose();
            }}
            role="presentation"
        >
            <div
                className="flex h-full w-full flex-col overflow-hidden bg-background md:h-auto md:max-h-[88vh] md:max-w-5xl md:rounded-xl md:border md:border-border md:shadow-xl"
                onClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-label="错题入库核对"
            >
                {/* 头部 */}
                <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
                    <div>
                        <div className="text-[15px] font-semibold">错题入库核对</div>
                        <div className="text-xs text-muted-foreground">
                            {loading ? "正在准备预览…" : `共 ${total} 题待核对`}
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭"
                        className="rounded-md border border-border p-1.5 text-muted-foreground"
                        onClick={onClose}
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* 主体 */}
                {loading ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-10 text-center text-sm text-muted-foreground">
                        <Loader2 className="h-5 w-5 animate-spin" />
                        <p>正在裁原题图 + 检测配图…</p>
                        <p className="text-xs">首次大约 10~40 秒，完成后会显示每题的图</p>
                    </div>
                ) : failed ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center text-sm">
                        <p className="text-destructive">预览加载失败</p>
                        <Button size="sm" variant="outline" onClick={load}>重试</Button>
                    </div>
                ) : total === 0 ? (
                    <div className="flex flex-1 items-center justify-center p-10 text-sm text-muted-foreground">
                        没有待入库的题目
                    </div>
                ) : (
                    <div className="flex min-h-0 flex-1">
                        {/* 桌面左栏：题目清单 */}
                        <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-border p-2 md:block">
                            {items!.map((it, index) => {
                                const crop = statusPillCrop(it.cropStatus);
                                const fig = statusPillFigure(it.figureStatus);
                                const abnormal = crop.tone === "warn" || fig.tone !== "ok";
                                return (
                                    <button
                                        key={it.itemId}
                                        type="button"
                                        onClick={() => setActiveIndex(index)}
                                        className={cn(
                                            "mb-1 flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs",
                                            index === activeIndex
                                                ? "border-primary bg-primary/10"
                                                : "border-border hover:bg-muted/50"
                                        )}
                                    >
                                        <span className="font-semibold whitespace-nowrap">第 {index + 1} 题</span>
                                        <span className="min-w-0 flex-1 truncate text-muted-foreground">
                                            {(it.questionText ?? "").replace(/\s+/g, " ").slice(0, 18) || "（无题干）"}
                                        </span>
                                        {abnormal && (
                                            <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                                        )}
                                    </button>
                                );
                            })}
                        </aside>

                        {/* 右侧详情 */}
                        <section className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
                            {item && (
                                <>
                                    {/* 状态行 */}
                                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                                        <span className="font-semibold">第 {activeIndex + 1} / {total} 题</span>
                                        <span className="min-w-0 flex-1 truncate text-muted-foreground">
                                            {(item.questionText ?? "").replace(/\s+/g, " ").slice(0, 40)}
                                        </span>
                                        <span className={cn("rounded-full border px-2 py-0.5 text-[11px]", PILL_TONE[statusPillCrop(item.cropStatus).tone])}>
                                            {statusPillCrop(item.cropStatus).label}
                                        </span>
                                        {overrideLabel && (
                                            <span className="rounded-full border border-primary/50 bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
                                                {overrideLabel}
                                            </span>
                                        )}
                                    </div>

                                    {/* 大题前提：给光零零的小题补上下文（如「一 选出与画线单词同类的一项。」） */}
                                    {item.groupStem && (
                                        <div className="mb-2 rounded-md border border-dashed border-muted bg-muted/30 px-2.5 py-1">
                                            <p className="text-xs leading-relaxed text-muted-foreground">{item.groupStem}</p>
                                        </div>
                                    )}

                                    {/* 手机：A/B 焦点切换条（异常状态直接显示在标签上） */}
                                    <div className="mb-2 flex gap-1.5 md:hidden">
                                        <button
                                            type="button"
                                            onClick={() => setTab("crop")}
                                            className={cn(
                                                "flex-1 rounded-lg border px-2 py-1.5 text-center text-[13px] font-semibold",
                                                tab === "crop" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                                            )}
                                        >
                                            原题图
                                            <span className="block text-[10.5px] font-normal opacity-80">
                                                {statusPillCrop(item.cropStatus).label}
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTab("figure")}
                                            className={cn(
                                                "flex-1 rounded-lg border px-2 py-1.5 text-center text-[13px] font-semibold",
                                                tab === "figure" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                                            )}
                                        >
                                            配图
                                            <span
                                                className={cn(
                                                    "block text-[10.5px] font-normal",
                                                    tab === "figure" ? "opacity-90" : item.figureStatus === "none" ? "text-destructive" : "opacity-80"
                                                )}
                                            >
                                                {item.figureStatus === "none" ? "⚠ " : ""}
                                                {statusPillFigure(item.figureStatus).label}
                                            </span>
                                        </button>
                                    </div>

                                    <div className="space-y-3">
                                        {/* 原题图卡（桌面始终显示；手机仅在 tab=crop 时显示） */}
                                        <div className={cn("rounded-xl border border-border", tab !== "crop" && "hidden md:block")}>
                                            <div className="flex items-center justify-between border-b border-border px-3 py-2 text-xs font-semibold">
                                                <span>入库后的原题图</span>
                                                <span className={cn("rounded-full border px-2 py-0.5 text-[11px]", PILL_TONE[overrideRegionBox ? "ok" : statusPillCrop(item.cropStatus).tone])}>
                                                    {overrideRegionBox ? "已重框（待保存）" : statusPillCrop(item.cropStatus).label}
                                                </span>
                                            </div>
                                            {overrideRegionBox ? (
                                                <ManualFigurePreview
                                                    src={`/api/homework/${batchId}/pages/${item.pageIndex ?? 0}?w=1200`}
                                                    box={overrideRegionBox}
                                                />
                                            ) : (
                                                <div className="relative bg-muted/30">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={item.originalImageUrl}
                                                        alt="入库后的原题图"
                                                        className="mx-auto block max-h-[45vh] w-auto max-w-full cursor-pointer md:max-h-[38vh]"
                                                        onClick={() => setZoom(item.originalImageUrl)}
                                                    />
                                                </div>
                                            )}
                                            <div className="flex flex-wrap gap-2 border-t border-border p-2">
                                                <Button size="sm" variant="outline" onClick={() => setZoom(item.originalImageUrl)}>
                                                    放大查看
                                                </Button>
                                                <Button size="sm" variant="outline" onClick={() => setEditor({ itemId: item.itemId, mode: "region" })}>
                                                    ✎ 重框原题图
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant={currentOverride?.forceFallback ? "default" : "outline"}
                                                    onClick={() => updateOverride(item.itemId, { forceFallback: true })}
                                                >
                                                    整页直入
                                                </Button>
                                            </div>
                                        </div>

                                        {/* 配图卡 */}
                                        <div className={cn("rounded-xl border border-border", tab !== "figure" && "hidden md:block")}>
                                            <div className="flex items-center justify-between border-b border-border px-3 py-2 text-xs font-semibold">
                                                <span>配图（错题本里「如图」用的图）</span>
                                                <span
                                                    className={cn(
                                                        "rounded-full border px-2 py-0.5 text-[11px]",
                                                        PILL_TONE[manualFigure ? "ok" : statusPillFigure(item.figureStatus).tone],
                                                    )}
                                                >
                                                    {manualFigure ? "已手工框选配图" : statusPillFigure(item.figureStatus).label}
                                                </span>
                                            </div>
                                            {manualFigure ? (
                                                <ManualFigurePreview
                                                    src={`/api/homework/${batchId}/pages/${item.pageIndex ?? 0}?w=1200`}
                                                    box={manualFigure[0]}
                                                />
                                            ) : item.figureStatus === "ready" && item.figureImageUrl ? (
                                                <div className="relative bg-muted/30">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={item.figureImageUrl}
                                                        alt="配图"
                                                        className="mx-auto block max-h-[40vh] w-auto max-w-full cursor-pointer"
                                                        onClick={() => setZoom(item.figureImageUrl)}
                                                    />
                                                </div>
                                            ) : item.figureStatus === "drawing_area" ? (
                                                <div className="flex min-h-[140px] flex-col items-center justify-center gap-1.5 border-b border-dashed border-border bg-muted/30 p-4 text-center">
                                                    <p className="text-sm font-semibold text-muted-foreground">画图作答区（不是题目配图）</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        这题右侧是学生画图/写话的空框，已包含在原题图里；若还有别的题目配图，点「手动框选配图」框出来
                                                    </p>
                                                </div>
                                            ) : (
                                                <div className="flex min-h-[140px] flex-col items-center justify-center gap-1.5 border-b border-dashed border-border bg-destructive/5 p-4 text-center">
                                                    <p className="text-sm font-semibold text-destructive">
                                                        {item.figureStatus === "failed" ? "配图检测失败" : "AI 未检出配图 —— 这题实际有图吗？"}
                                                    </p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {item.figureStatus === "failed"
                                                            ? "可以重试，或点「手动框选配图」自己框"
                                                            : "有图就点「手动框选配图」在原图上框出来；确实没有就点「确认无图」"}
                                                    </p>
                                                </div>
                                            )}
                                            <div className="flex flex-wrap gap-2 border-t border-border p-2">
                                                {item.figureStatus === "ready" && item.figureImageUrl && (
                                                    <Button size="sm" variant="outline" onClick={() => setZoom(item.figureImageUrl!)}>
                                                        放大查看
                                                    </Button>
                                                )}
                                                <Button size="sm" variant="outline" onClick={() => setEditor({ itemId: item.itemId, mode: "figure" })}>
                                                    ✎ 手动框选配图
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant={currentOverride?.hasFigure === false ? "default" : "outline"}
                                                    onClick={() => updateOverride(item.itemId, { hasFigure: false, figureBoxes: undefined })}
                                                >
                                                    确认无图
                                                </Button>
                                            </div>
                                        </div>
                                    </div>
                                </>
                            )}
                        </section>
                    </div>
                )}

                {/* 底部固定 */}
                <div className="shrink-0 border-t border-border bg-background">
                    <div className="flex items-center justify-between gap-2 px-3 py-2">
                        <Button size="sm" variant="outline" disabled={activeIndex === 0} onClick={prev}>
                            <ChevronLeft className="mr-1 h-4 w-4" />
                            上一题
                        </Button>
                        <span className="text-xs text-muted-foreground">
                            {total > 0 ? `${activeIndex + 1} / ${total}` : "—"}
                        </span>
                        <Button size="sm" variant="outline" disabled={activeIndex >= total - 1} onClick={next}>
                            下一题
                            <ChevronRight className="ml-1 h-4 w-4" />
                        </Button>
                    </div>
                    <div className="px-3 pb-3">
                        <Button
                            className="w-full"
                            disabled={confirming || loading || total === 0}
                            onClick={() => void onConfirm(Object.values(overrides))}
                        >
                            {confirming && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                            确认导入（{total}）{Object.keys(overrides).length > 0 ? `· 已手工校正 ${Object.keys(overrides).length} 题` : ""}
                        </Button>
                    </div>
                </div>
            </div>

            {/* 放大查看 lightbox */}
            {zoom && (
                <div
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
                    onClick={() => setZoom(null)}
                    role="presentation"
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={zoom} alt="放大查看" className="max-h-full max-w-full rounded" />
                </div>
            )}

            {/* 手工框选：重框原题图 / 手动框选配图（复用 RegionEditorDialog，整页原图为底，最多 4 框） */}
            {editor && editorItem && (
                <div onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
                <RegionEditorDialog
                    open
                    imageUrl={`/api/homework/${batchId}/pages/${editorItem.pageIndex ?? 0}?w=1200`}
                    regions={editorRegions}
                    onClose={() => setEditor(null)}
                    onSave={(regions) => {
                        if (editor.mode === "region" && regions[0]) {
                            updateOverride(editor.itemId, {
                                overrideRegionJson: draftRegionToRegionJson(editorItem.pageIndex ?? 0, regions[0], editorBox),
                                forceFallback: false,
                            });
                        } else if (editor.mode === "figure" && regions.length > 0) {
                            updateOverride(editor.itemId, {
                                figureBoxes: regions.map((region) => ({
                                    x: region.x,
                                    y: region.y,
                                    w: region.width,
                                    h: region.height,
                                })),
                                hasFigure: true,
                            });
                        }
                        setEditor(null);
                    }}
                />
                </div>
            )}
        </div>
    );
}
/** 手工框选配图的即时预览：用整页图 + CSS 裁剪（框是相对整页的 0-1 分数） */
function ManualFigurePreview({ src, box }: { src: string; box: { x: number; y: number; w: number; h: number } }) {
    const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
    const w = Math.max(0.01, box.w);
    const h = Math.max(0.01, box.h);
    return (
        <div className="bg-muted/30 p-2">
            {!dim && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={src}
                    alt=""
                    className="hidden"
                    onLoad={(event) => setDim({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })}
                />
            )}
            <div
                className="mx-auto overflow-hidden rounded border border-border"
                style={
                    dim
                        ? { aspectRatio: `${w * dim.w} / ${h * dim.h}`, maxHeight: "40vh", maxWidth: "100%", width: "100%" }
                        : { height: 160 }
                }
            >
                {dim && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={src}
                        alt="手工框选配图"
                        className="block max-w-none"
                        style={{ width: `${100 / w}%`, transform: `translate(-${box.x * 100}%, -${box.y * 100}%)` }}
                    />
                )}
            </div>
        </div>
    );
}
