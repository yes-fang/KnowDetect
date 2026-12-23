"use client";

/**
 * 配图区块（多配图版）：
 *   一道题可挂多张配图，按数组顺序纵向依次显示/打印，最多 MAX_FIGURES 张。
 *   每张可单独调比例、居左/居中/居右、上下移动（拖拽或按钮）、删除；
 *   「再加一张」「自动切一张」从原图框选/自动定位后追加。
 * 数据统一存 figuresJson；保存时把整组交给父组件持久化（并把第一张写回单图字段）。
 */

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, GripVertical, ImagePlus, Loader2, Pencil, ScanSearch, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FigureEraserDialog } from "./figure-eraser-dialog";
import { FigureEnhanceDialog } from "./figure-enhance-dialog";
import { enhanceImage } from "@/lib/image/enhance-client";
import type { InkRemovalReport } from "@/lib/image/ink-removal";
import { QuestionFigures } from "@/components/question-figure";
import { QuestionStemWithFigures } from "@/components/question/figure-layout";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { apiClient } from "@/lib/api-client";
import { ImageCropper } from "@/components/image-cropper";
import { cropImageRegions } from "@/lib/image-crop";
import type { ImageRegion } from "@/lib/image-crop";
import { enhanceFigure } from "@/lib/figure-crop";
import { refineFigureBox } from "@/lib/figure-box";
import { figureSvgToDataUri } from "@/lib/figure-svg";
import { FIGURE_ALIGNS, FIGURE_LAYOUTS, MAX_FIGURE_SCALE, MIN_FIGURE_SCALE, normalizeFigureScale } from "@/lib/figure-scale";
import type { FigureAlign, FigureLayout } from "@/lib/figure-scale";
import { MAX_FIGURES } from "@/lib/question/figures";
import type { FigureItem } from "@/lib/question/figures";

interface FigureBlockProps {
    itemId: string;
    /** 当前配图列表（已由 resolveFigures 解析，旧单图视为第 1 张） */
    figures: FigureItem[];
    /** 原题图片（data URL）；为空表示文字录入，无法裁切配图 */
    originalImageUrl?: string | null;
    /** 保存整组配图 */
    onSaveFigures: (items: FigureItem[]) => Promise<void>;
    /** 是否显示「自动切一张」（草稿没有错题 id，无法调自动识别接口） */
    allowAutoDetect?: boolean;
    /** 有图时默认折叠编辑区，只显示效果预览（详情页用；录入批次不折叠） */
    collapsible?: boolean;
    /** 题干内容：传了就按「题干 + 配图」组合预览（右侧/左侧并排才会生效） */
    stem?: ReactNode;
    /** 工具栏里追加的按钮（如「AI 重新生成配图」），排在「再加一张配图」后面 */
    extraActions?: ReactNode;
}

interface DetectedBox { x: number; y: number; w: number; h: number }

async function loadImage(src: string): Promise<HTMLImageElement> {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image;
}

/** 超过草稿单图上限（1.5MB）就降分辨率重编码，避免整批保存被拒 */
async function shrinkDataUrl(dataUrl: string, maxChars = 1_400_000): Promise<string> {
    if (dataUrl.length <= maxChars) return dataUrl;
    let scale = 0.85;
    let current = dataUrl;
    while (current.length > maxChars && scale > 0.2) {
        const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        current = canvas.toDataURL("image/jpeg", 0.82);
        scale *= 0.85;
    }
    return current;
}

function sourceOf(figure: FigureItem): string | null {
    if (figure.imageUrl) return figure.imageUrl;
    if (figure.svg) return figureSvgToDataUri(figure.svg);
    return null;
}

export function FigureBlock({ itemId, figures, originalImageUrl, onSaveFigures, allowAutoDetect = true, collapsible = false, stem, extraActions }: FigureBlockProps) {
    const [drafts, setDrafts] = useState<FigureItem[]>(figures);
    /** 比例输入框的临时文本：打字过程中不 clamp（否则打「4」立刻变 10），失焦/回车才生效 */
    const [scaleDraft, setScaleDraft] = useState<Record<number, string>>({});
    const [editing, setEditing] = useState(!collapsible || figures.length === 0);
    const [cropOpen, setCropOpen] = useState(false);
    /** 框选器用的图源：接口 URL 先取成 blob 再给 ImageCropper（它只认 blob:/data:） */
    const [cropSrc, setCropSrc] = useState<string | null>(null);
    /** 正在裁剪的已有配图下标（null = 从原图新增一张） */
    const [cropTarget, setCropTarget] = useState<number | null>(null);
    const [detecting, setDetecting] = useState(false);
    const [saving, setSaving] = useState(false);
    // 2026-11-15 用户要求：默认不擦笔迹。
    // 「去掉红/蓝笔」会把蓝/红色印刷内容一起擦白（彩色插画、彩色标注的练习册），
    // 结果整张图泛白看不清。需要擦的时候自己勾选。
    /* 默认开（2026-11-28 按用户 A 方案：红/蓝笔自动去，配图是下次出题用的，不该带批改痕迹）。
       安全性由 ink-removal 的两道护栏保证：整图彩色跳过 + 彩色线稿空间分布跳过。
       铅笔/黑笔不在自动范围内（与印刷体同色，实测误检大，走半自动）。 */
    const [removeInk, setRemoveInk] = useState(true);
    /** 一键增强：当前处理中的配图下标 / 对比结果（用户确认后才应用） */
    const [enhanceBusy, setEnhanceBusy] = useState<number | null>(null);
    const [enhancePreview, setEnhancePreview] = useState<{ index: number; before: string; after: string; report: InkRemovalReport } | null>(null);
    const [upscale, setUpscale] = useState(1.5);
    /** 自动切图的候选（先预览可橡皮擦修，再追加） */
    const [candidate, setCandidate] = useState<{ dataUrl: string } | null>(null);
    const [dragFrom, setDragFrom] = useState<number | null>(null);
    /** 正在删除（已发起落库）的配图下标：删除即保存，期间禁止重复点 */
    const [removing, setRemoving] = useState<number | null>(null);
    const busyRef = useRef(false);

    const canCrop = !!originalImageUrl;
    const canAdd = canCrop && drafts.length < MAX_FIGURES;
    const dirty = JSON.stringify(drafts) !== JSON.stringify(figures);

    const patchAt = (index: number, patch: Partial<FigureItem>) =>
        setDrafts((prev) => prev.map((figure, i) => (i === index ? { ...figure, ...patch } : figure)));
    /**
     * 删除一张配图 → **立即落库**（用户 2026-11-20 拍板）。
     * 以前只改本地 drafts，用户删完切走/刷新，图又回来（实测 100% 复原）。
     * 落库失败则把界面回滚，避免"看着删了、库里还在"。
     */
    const removeNow = async (index: number) => {
        if (saving || removing !== null) return;
        const previous = drafts;
        const next = drafts.filter((_, i) => i !== index);
        setRemoving(index);
        setDrafts(next);
        try {
            await onSaveFigures(next);
            toast.success("已删除 1 张配图");
        } catch (error) {
            setDrafts(previous);
            frontendLogger.error("[FigureBlock]", "删除配图落库失败", { error });
            toast.error("删除失败，已恢复");
        } finally {
            setRemoving(null);
        }
    };
    const move = (from: number, to: number) => setDrafts((prev) => {
        if (to < 0 || to >= prev.length || from === to) return prev;
        const next = [...prev];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        return next;
    });

    /**
     * 裁剪/替换配图后**立即**写草稿（onSaveFigures → 批次草稿 onEdit → 自动保存），
     * 不再要求用户另点「保存配图」。若不立即提交，用户裁完直接点「解析」，
     * 草稿里没有配图，解析后的校准页就显示「本题没有配图」（2026-11-27 实测：batch version=1 从未保存）。
     */
    const commitFigures = async (next: FigureItem[] | ((prev: FigureItem[]) => FigureItem[])): Promise<boolean> => {
        // 注意：裁剪路径的调用方（handleRegions）在自己 try 前已置 busyRef=true，
        // 这里不能再挡 busyRef，否则「裁完立即落库」永远失败。由调用方各自管理并发。
        const previous = drafts;
        const resolved = typeof next === "function" ? (next as (prev: FigureItem[]) => FigureItem[])(previous) : next;
        busyRef.current = true;
        setDrafts(resolved);
        try {
            await onSaveFigures(resolved);
            return true;
        } catch (error) {
            setDrafts(previous);
            frontendLogger.error("[FigureBlock]", "提交配图失败，已回滚", { error });
            toast.error("保存配图失败，已恢复");
            return false;
        } finally {
            busyRef.current = false;
        }
    };

    const cropAndEnhance = async (box: DetectedBox, refine = false): Promise<string> => {
        const image = await loadImage(originalImageUrl as string);
        const finalBox = refine ? refineFigureBox(image, box) : box;
        const [blob] = await cropImageRegions(image, [{ x: finalBox.x, y: finalBox.y, width: finalBox.w, height: finalBox.h }]);
        if (!blob) throw new Error("empty crop");
        return shrinkDataUrl(await enhanceFigure(blob, { removeInk, upscale }));
    };

    /** 打开框选器：接口 URL 先取成 blob，ImageCropper 只接受 blob:/data: */
    const openCropper = async () => {
        if (!originalImageUrl) return;
        if (/^(blob:|data:)/.test(originalImageUrl)) {
            setCropSrc(originalImageUrl);
            setCropOpen(true);
            return;
        }
        try {
            const response = await fetch(originalImageUrl);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();
            setCropSrc(URL.createObjectURL(blob));
            setCropOpen(true);
        } catch (error) {
            frontendLogger.error("[FigureBlock]", "取整页图失败", { error });
            toast.error("取整页图失败，请重试");
        }
    };

    const autoDetect = async () => {
        if (!canAdd || detecting || busyRef.current) return;
        setDetecting(true);
        try {
            const result = await apiClient.post<{ hasFigure: boolean; box: DetectedBox | null }>(
                `/api/error-items/${itemId}/figure-detect`, {},
            );
            if (!result.hasFigure || !result.box) {
                toast.error("没识别到新配图，请手动框选");
                void openCropper();
                return;
            }
            const image = await loadImage(originalImageUrl as string);
            const refined = refineFigureBox(image, result.box);
            setCandidate({ dataUrl: await cropAndEnhance(refined) });
        } catch (error) {
            frontendLogger.error("[FigureBlock]", "自动识别配图失败", { error });
            toast.error("自动识别失败，可手动框选");
        } finally {
            setDetecting(false);
        }
    };

    const handleRegions = async (regions: ImageRegion[]) => {
        const region = regions[0];
        setCropOpen(false);
        // 裁剪「已有配图」（含 AI 生成的 SVG）：裁完直接替换这一张，不新增
        if (cropTarget !== null && cropSrc && region) {
            try {
                // cropImageRegions 需要已解码的 <img>（用 naturalWidth 换算），先加载再裁
                const sourceImage = await loadImage(cropSrc);
                const [blob] = await cropImageRegions(sourceImage, [{ x: region.x, y: region.y, width: region.width, height: region.height }]);
                // 裁剪「已有配图」时也要走一遍增强（含勾选的去笔迹），
                // 否则用户在配图上勾了「裁切时去笔迹」看不到任何变化（用户 2026-11-20 反馈）
                if (blob && removeInk) {
                    try {
                        return await enhanceFigure(blob, { removeInk: true, upscale });
                    } catch {
                        // 增强失败就退回原裁剪图，不影响主流程
                    }
                }
                const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result));
                    reader.onerror = () => reject(reader.error);
                    reader.readAsDataURL(blob);
                });
                await commitFigures((prev) => prev.map((figure, i) => (i === cropTarget ? { ...figure, imageUrl: dataUrl, svg: null } : figure)));
                toast.success("已裁剪该配图");
            } catch (error) {
                frontendLogger.error("[FigureBlock]", "裁剪已有配图失败", { error });
                toast.error("裁剪失败，请重试");
            } finally {
                setCropTarget(null);
            }
            return;
        }
        if (!region || !canCrop || busyRef.current) return;
        busyRef.current = true;
        try {
            const dataUrl = await cropAndEnhance({ x: region.x, y: region.y, w: region.width, h: region.height });
            const ok = await commitFigures((prev) => (prev.length >= MAX_FIGURES ? prev : [...prev, { imageUrl: dataUrl, scale: 100, align: "center" }]));
            toast.success(ok ? "已添加配图" : "添加配图失败");
        } catch (error) {
            frontendLogger.error("[FigureBlock]", "裁切配图失败", { error });
            toast.error("裁切配图失败，请重试");
        } finally {
            busyRef.current = false;
        }
    };

    /** 一键增强：只处理这张配图（题目框），出对比让用户选 */
    const runEnhance = async (index: number) => {
        const figure = drafts[index];
        if (!figure?.imageUrl || enhanceBusy !== null) return;
        setEnhanceBusy(index);
        try {
            const result = await enhanceImage(figure.imageUrl);
            setEnhancePreview({ index, before: figure.imageUrl, after: result.dataUrl, report: result.report });
        } catch (error) {
            frontendLogger.error("[FigureBlock]", "一键增强失败", { error });
            toast.error("增强失败，请重试");
        } finally {
            setEnhanceBusy(null);
        }
    };

    const save = async () => {
        if (saving) return;
        setSaving(true);
        try {
            await onSaveFigures(drafts);
            toast.success("配图已保存");
        } catch (error) {
            frontendLogger.error("[FigureBlock]", "保存配图失败", { error });
            toast.error("保存失败，请重试");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-2">
            {drafts.length === 0 && (
                <p className="text-xs text-muted-foreground">暂无配图{canCrop ? "，可点下方「再加一张配图」从原图框选" : ""}。</p>
            )}

            {drafts.length > 0 && (
                <div className="rounded-md border bg-white p-2">
                    <div className="mb-1 text-[11px] text-muted-foreground">效果预览（题目页与打印按此顺序/比例）</div>
                    {/* 固定高度 + 内部滚动：改比例时预览不会把整页撑高撑低，编辑区就不会乱跳 */}
                    <div className="max-h-[60vh] overflow-auto">
                        {stem
                            ? <QuestionStemWithFigures stem={stem} figures={drafts} />
                            : <QuestionFigures figures={drafts} />}
                    </div>
                </div>
            )}

            {/* 折叠态：只留效果预览 + 一行按钮；展开后才显示缩略图与比例/对齐控件 */}
            {collapsible && drafts.length > 0 && !editing ? (
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">共 {drafts.length} 张配图</span>
                    <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setEditing(true)}>
                        <Pencil className="mr-1 h-3.5 w-3.5" />编辑配图
                    </Button>
                    {canCrop && (
                        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={!canAdd || saving} onClick={() => void openCropper()}>
                            <ImagePlus className="mr-1 h-3.5 w-3.5" />再加一张
                        </Button>
                    )}
                    {/* 用户要求：AI 重新生成配图 紧跟在「再加一张」后面（折叠态也要有） */}
                    {extraActions}
                    {dirty && (
                        <Button type="button" size="sm" className="h-7 px-2 text-xs" disabled={saving} onClick={() => void save()}>
                            {saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}保存配图
                        </Button>
                    )}
                </div>
            ) : (
            <>
            <ul className="space-y-2">
                {drafts.map((figure, index) => {
                    const src = sourceOf(figure);
                    return (
                        <li
                            key={index}
                            className="rounded-md border bg-muted/20 p-2"
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={() => { if (dragFrom !== null) move(dragFrom, index); setDragFrom(null); }}
                        >
                            <div className="flex gap-2">
                                <div className="flex flex-col items-center gap-1 text-muted-foreground">
                                    {/* 只有手柄可拖：整行 draggable 会和输入框选字、按钮点击打架 */}
                                    <span draggable onDragStart={() => setDragFrom(index)} onDragEnd={() => setDragFrom(null)} className="cursor-grab active:cursor-grabbing">
                                        <GripVertical className="h-4 w-4" aria-hidden />
                                    </span>
                                    <span className="text-[10px]">{index + 1}</span>
                                </div>
                                {src ? (
                                    <div className="relative">
                                        <img src={src} alt={`配图 ${index + 1}`} className="h-20 w-auto max-w-[180px] rounded border bg-white object-contain" />
                                        {/* 来源标记：AI 重绘的图和裁切图长得像，不标出来用户分不清哪张能替换 */}
                                        {figure.svg ? (
                                            <span className="absolute left-1 top-1 rounded bg-primary px-1 text-[10px] leading-4 text-primary-foreground">AI 重绘</span>
                                        ) : null}
                                    </div>
                                ) : (
                                    <div className="flex h-20 w-24 items-center justify-center rounded border text-xs text-muted-foreground">无图</div>
                                )}
                                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                        <span>比例</span>
                                        <Input
                                            type="number"
                                            inputMode="numeric"
                                            aria-label="配图显示比例"
                                            min={MIN_FIGURE_SCALE}
                                            max={MAX_FIGURE_SCALE}
                                            step={1}
                                            value={scaleDraft[index] ?? String(figure.scale)}
                                            onChange={(event) => setScaleDraft((prev) => ({ ...prev, [index]: event.target.value }))}
                                            onBlur={() => {
                                                const raw = scaleDraft[index];
                                                setScaleDraft((prev) => {
                                                    const next = { ...prev };
                                                    delete next[index];
                                                    return next;
                                                });
                                                if (raw === undefined || raw.trim() === "") return;
                                                const value = Number(raw);
                                                if (Number.isFinite(value)) patchAt(index, { scale: normalizeFigureScale(value) });
                                            }}
                                            onKeyDown={(event) => {
                                                if (event.key === "Enter") event.currentTarget.blur();
                                            }}
                                            className="h-7 w-16"
                                        />
                                        <span>%</span>
                                        <span className="ml-2 text-muted-foreground">位置</span>
                                        {FIGURE_ALIGNS.map((option: FigureAlign) => (
                                            <Button
                                                key={option}
                                                type="button"
                                                size="sm"
                                                variant={figure.align === option ? "default" : "outline"}
                                                className="h-7 px-2 text-xs"
                                                aria-pressed={figure.align === option}
                                                onClick={() => patchAt(index, { align: option })}
                                            >
                                                {option === "left" ? "居左" : option === "right" ? "居右" : "居中"}
                                            </Button>
                                        ))}
                                        <span className="ml-2 text-muted-foreground">排布</span>
                                        {FIGURE_LAYOUTS.map((option: FigureLayout) => (
                                            <Button
                                                key={option}
                                                type="button"
                                                size="sm"
                                                variant={(figure.layout ?? "below") === option ? "default" : "outline"}
                                                className="h-7 px-2 text-xs"
                                                aria-pressed={(figure.layout ?? "below") === option}
                                                onClick={() => patchAt(index, { layout: option })}
                                            >
                                                {option === "below" ? "下方" : option === "right" ? "右侧" : "左侧"}
                                            </Button>
                                        ))}
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-7 px-2 text-xs"
                                            disabled={!figure.imageUrl || enhanceBusy !== null}
                                            onClick={() => void runEnhance(index)}
                                            title={figure.imageUrl ? "去水印 / 去红蓝黑笔迹（出前后对比）" : "AI 绘制的图无需增强"}
                                        >
                                            {enhanceBusy === index ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}
                                            一键增强
                                        </Button>
                                        {src && (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                className="h-7 px-2 text-xs"
                                                onClick={() => { setCropTarget(index); setCropSrc(src); setCropOpen(true); }}
                                                title="裁掉这张配图里多余的部分（AI 图把题干也画进去时用它）"
                                            >
                                                <ScanSearch className="mr-1 h-3.5 w-3.5" />裁剪
                                            </Button>
                                        )}
                                        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={index === 0} onClick={() => move(index, index - 1)} title="上移">
                                            <ArrowUp className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={index === drafts.length - 1} onClick={() => move(index, index + 1)} title="下移">
                                            <ArrowDown className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                                            disabled={removing !== null || saving}
                                            onClick={() => void removeNow(index)}
                                        >
                                            {removing === index
                                                ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                                : <Trash2 className="mr-1 h-3.5 w-3.5" />}
                                            {removing === index ? "删除中" : "删除"}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </li>
                    );
                })}
            </ul>

            {canCrop && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                    <label className="flex cursor-pointer items-center gap-1">
                        <input type="checkbox" className="h-3.5 w-3.5" checked={removeInk} onChange={(event) => setRemoveInk(event.target.checked)} />
                        裁切时去笔迹（红/蓝/黑+水印）
                    </label>
                    <label className="flex cursor-pointer items-center gap-1">
                        <input type="checkbox" className="h-3.5 w-3.5" checked={upscale > 1} onChange={(event) => setUpscale(event.target.checked ? 1.5 : 1)} />
                        放大 1.5×
                    </label>
                    <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={!canAdd || detecting || saving} onClick={() => void openCropper()}>
                        <ImagePlus className="mr-1 h-3.5 w-3.5" />再加一张配图
                    </Button>
                    {extraActions}
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        disabled={drafts.length === 0}
                        title="把所有配图设成排在题干右侧（省纵向空间）"
                        onClick={() => setDrafts((prev) => prev.map((item) => ({ ...item, layout: "right" as const })))}
                    >
                        全部放右侧
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        disabled={drafts.length === 0}
                        onClick={() => setDrafts((prev) => prev.map((item) => ({ ...item, layout: "below" as const })))}
                    >
                        全部放下方
                    </Button>
                    {allowAutoDetect && (
                        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={!canAdd || detecting || saving} onClick={() => void autoDetect()}>
                            {detecting ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="mr-1 h-3.5 w-3.5" />}自动切一张
                        </Button>
                    )}
                    <span className="text-[11px] opacity-80">最多 {MAX_FIGURES} 张 · 拖左侧 ⠿ 手柄可调顺序 · 比例改完按回车或点空白处生效</span>
                </div>
            )}

            <div className="flex justify-end gap-2">
                {collapsible && drafts.length > 0 && (
                    <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setEditing(false)}>收起</Button>
                )}
                <Button type="button" size="sm" className="h-8" disabled={!dirty || saving} onClick={() => void save()}>
                    {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}保存配图
                </Button>
            </div>
            </>
            )}

            {cropSrc && (
                <ImageCropper
                    imageSrc={cropSrc ?? ""}
                    open={cropOpen && !!cropSrc}
                    onClose={() => setCropOpen(false)}
                    allowMulti={false}
                    onRegionsSelected={(regions) => { void handleRegions(regions); }}
                />
            )}

            {enhancePreview && (
                <FigureEnhanceDialog
                    open
                    before={enhancePreview.before}
                    after={enhancePreview.after}
                    report={enhancePreview.report}
                    onKeep={() => setEnhancePreview(null)}
                    onApply={() => {
                        patchAt(enhancePreview.index, { imageUrl: enhancePreview.after });
                        setEnhancePreview(null);
                        toast.success("已应用增强，记得点「保存配图」");
                    }}
                />
            )}

            {candidate && (
                <FigureEraserDialog
                    open
                    imageSrc={candidate.dataUrl}
                    title="确认自动裁切的配图（可用橡皮擦修掉多余手写）"
                    saving={saving}
                    onCancel={() => setCandidate(null)}
                    onConfirm={async (dataUrl) => {
                        setCandidate(null);
                        const ok = await commitFigures((prev) => (prev.length >= MAX_FIGURES ? prev : [...prev, { imageUrl: dataUrl, scale: 100, align: "center" }]));
                        toast.success(ok ? "已添加配图" : "添加配图失败");
                    }}
                />
            )}
        </div>
    );
}