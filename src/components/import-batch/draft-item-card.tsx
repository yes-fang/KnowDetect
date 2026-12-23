"use client";

import { useRef, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronDown, ChevronUp, Copy, Crop, FilePlus2, ImageIcon, Loader2, Merge, Scissors, Sparkles, Trash2, X } from "lucide-react";
import { DraftItemFields } from "@/components/import-batch/draft-item-fields";
import { StructuredQuestion } from "@/components/question/structured-question";
import { PlainStemWithOptions } from "@/components/question/plain-stem-with-options";
import { OptionCropRow } from "@/components/import-batch/option-crop-row";
import { RegionThumbnail } from "@/components/import-batch/region-thumbnail";
import { FigureBlock } from "@/components/error-detail/figure-block";
import { QuestionCropView } from "@/components/import-batch/question-crop-view";
import { TextFixPanel } from "@/components/import-batch/text-fix-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ImportBatchSource } from "@/lib/import/import-batch-types";
import { hasUnderlineMarkup } from "@/lib/question/underline-markup";
import { isItemReady } from "@/lib/question-split/draft";
import type { BatchDraft, DraftItem } from "@/lib/question-split/draft";
import type { FigureItem } from "@/lib/question/figures";
import type { FigureAlign } from "@/lib/figure-scale";
import { acceptTextFixes, duplicateItem, mergeWithPrevious, moveItem, rejectTextFix, removeItem, setSelected, splitItemAt, updateItem } from "@/lib/question-split/draft-ops";
import { cn } from "@/lib/utils";

interface DraftItemCardProps {
    item: DraftItem;
    index: number;
    total: number;
    source: ImportBatchSource;
    expanded: boolean;
    onToggleExpand: () => void;
    onEdit: (change: (draft: BatchDraft) => BatchDraft, group?: string) => void;
    /** 图片批次：整页图与尺寸，用于显示裁片 */
    image?: { url: string; width: number; height: number } | null;
    /** 批次 id：PDF 批次用 /api/import-batches/:id/pages/:n 取整页图，供手工重切配图 */
    batchId?: string;
    onAdjustRegion?: () => void;
    /** 高亮（在原图上点了这一题） */
    highlighted?: boolean;
    /** 文字批次：用 AI 修正这一题的文字 */
    onFixText?: () => void;
    /** 这一题正在修正；fixBusy 为有任何修正在进行 */
    fixing?: boolean;
    fixBusy?: boolean;
    /** 照片批次：这道题接到下一页（为空时不显示）；continuing 为正在处理 */
    onContinue?: () => void;
    continuing?: boolean;
}

/** 配图缩略图：录入阶段就能看到配图长什么样，点击放大核对（不用等详情页/打印才发现不能用） */
function FigureThumb({ figure }: { figure: FigureItem }) {
    const [enlarged, setEnlarged] = useState(false);
    const content = figure.imageUrl
        ? <img src={figure.imageUrl} alt="配图" className="max-h-24 w-auto rounded border bg-white object-contain" />
        : figure.svg
            ? <div className="max-h-24 [&>svg]:h-auto [&>svg]:max-h-24 [&>svg]:w-auto [&>svg]:max-w-full" dangerouslySetInnerHTML={{ __html: figure.svg }} />
            : null;
    if (!content) return null;
    return (
        <>
            <button type="button" className="shrink-0" onClick={() => setEnlarged(true)} title="点击放大">
                {content}
            </button>
            {enlarged && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setEnlarged(false)}>
                    <div className="max-h-full max-w-full overflow-auto rounded-lg bg-white p-3" onClick={(event) => event.stopPropagation()}>
                        {figure.imageUrl
                            ? <img src={figure.imageUrl} alt="配图" className="max-h-[80vh] w-auto" />
                            : <div className="[&>svg]:h-auto [&>svg]:max-h-[80vh] [&>svg]:w-auto" dangerouslySetInnerHTML={{ __html: figure.svg ?? "" }} />}
                    </div>
                </div>
            )}
        </>
    );
}

/** 题目原图缩略图：点击放大，可删除 */
function ItemImageThumbnail({ image, alt, onRemove }: { image: string; alt: string; onRemove: () => void }) {
    const [enlarged, setEnlarged] = useState(false);
    return (
        <div className="relative inline-block rounded-lg border border-dashed border-border bg-muted/30 p-2">
            <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                <ImageIcon className="h-3 w-3" />原图 · 题目截图
            </div>
            <button
                type="button"
                onClick={() => setEnlarged(true)}
                className="block overflow-hidden rounded-md border"
                aria-label={alt}
            >
                <img src={image} alt={alt} className="max-h-72 w-auto object-contain" />
            </button>
            <Button
                type="button"
                size="icon"
                variant="ghost"
                className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-background border shadow-sm"
                onClick={onRemove}
                aria-label="删除图片"
            >
                <X className="h-3 w-3" />
            </Button>
            {enlarged && (
                <button
                    type="button"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
                    onClick={() => setEnlarged(false)}
                    aria-label="关闭大图"
                >
                    <img src={image} alt={alt} className="max-h-full max-w-full object-contain" />
                </button>
            )}
        </div>
    );
}

/** 分题预览中的一道题：默认折叠显示开头几行，展开后可编辑、拆分、合并、移动、删除 */
export function DraftItemCard({ item, index, total, source, expanded, onToggleExpand, onEdit, image, batchId, onAdjustRegion, highlighted, onFixText, fixing, fixBusy, onContinue, continuing }: DraftItemCardProps) {
    const { t } = useLanguage();
    const textRef = useRef<HTMLTextAreaElement>(null);
    /** 表格题默认展示预览（Markdown 排版），可切回编辑原文 */
    const [showPreview, setShowPreview] = useState(() => (item.text ?? "").includes("| --- |"));
    /** 题目显示方式：默认文字版（可编辑）；有整题切图时可切过去核对切得对不对 */
    const [viewMode, setViewMode] = useState<"text" | "crop">("text");
    const figurePageUrl = batchId && item.page ? `/api/import-batches/${batchId}/pages/${item.page}` : null;
    // 框选源：优先按页号取页图；拍照批次没有页号（item.page 为空）时回退到批次整页图，
    // 否则选项框选、手动切配图都会因“没有原图”被禁用。
    const cropSourceUrl = figurePageUrl ?? image?.url ?? null;
    /** 有整页图 + 区域才能现场裁出"整题切图"（多题录入的草稿里不存单题图） */
    const canShowCrop = !!cropSourceUrl && item.regions.length > 0;

    const ready = isItemReady(item, source);
    const id = `draft-item-${item.key}`;
    // 建议生成后文字又被改过时不再显示（接受时也不会覆盖）
    const pendingFix = item.fix && item.fix.original === item.text ? item.fix : null;

    const splitAtCursor = () => {
        const offset = textRef.current?.selectionStart ?? 0;
        onEdit((draft) => splitItemAt(draft, item.key, offset));
    };

    /** 配图面板（多配图）：文本框分支与只读分支共用 */
    const draftFigures: FigureItem[] = (item.figures && item.figures.length > 0
        ? item.figures
        : (item.figureImage ? [{ imageUrl: item.figureImage }] : [])
    ).map((figure) => ({
        imageUrl: figure.imageUrl ?? null,
        svg: figure.svg ?? null,
        scale: figure.scale ?? 100,
        align: (figure.align ?? "center") as FigureAlign,
    }));

    const figurePanel = (
        <FigureBlock
            key={`${item.key}:${draftFigures.length}`}
            itemId=""
            allowAutoDetect={false}
            figures={draftFigures}
            originalImageUrl={cropSourceUrl}
            onSaveFigures={async (figures) => {
                onEdit((draft) => updateItem(draft, item.key, {
                    // layout(左侧/右侧/下方)必须一起存，否则校准页/详情页排成默认"下方"
                    figures: figures.map((figure) => ({ imageUrl: figure.imageUrl ?? null, svg: figure.svg ?? null, scale: figure.scale, align: figure.align, layout: figure.layout })),
                    figureImage: figures[0]?.imageUrl ?? null,
                }));
            }}
        />
    );

    return (
        <li
            id={id}
            className={cn("rounded-lg border bg-card p-2.5 transition-colors", !item.selected && "opacity-70", highlighted && "border-primary ring-2 ring-primary/30")}
            data-testid="draft-item"
            data-selected={item.selected}
            data-fix-pending={pendingFix ? "true" : undefined}
        >
            <OptionCropRow
                images={(item as { optionImages?: Record<string, string> | null }).optionImages}
                pageUrl={cropSourceUrl}
                onChange={(next) => onEdit((draft) => updateItem(draft, item.key, { optionImages: next }))}
            />
            <div className="flex items-start gap-3">
                <Checkbox
                    className="mt-1 h-5 w-5"
                    checked={item.selected}
                    disabled={!ready}
                    onCheckedChange={(checked) => onEdit((draft) => setSelected(draft, item.key, checked === true))}
                    aria-label={t.importBatch.question.replace("{index}", String(index + 1))}
                />
                <button type="button" className="min-w-0 flex-1 text-left" onClick={onToggleExpand} aria-expanded={expanded} aria-controls={`${id}-body`}>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold">{t.importBatch.question.replace("{index}", String(index + 1))}</span>
                        {item.label && <span className="text-xs text-muted-foreground">{t.importBatch.originalLabel.replace("{label}", item.label)}</span>}
                        {item.material && <Badge variant="secondary">{t.importBatch.material}</Badge>}
                        {item.hasFigure && <Badge variant="outline">{t.importBatch.hasFigure}</Badge>}
                        {pendingFix && <Badge className="bg-violet-600 text-white hover:bg-violet-600">{t.importBatch.fixText.pending}</Badge>}
                        {item.section && <span className="truncate text-xs text-muted-foreground">{item.section.split("\n")[0]}</span>}
                    </div>
                    {!expanded && !pendingFix && item.text && (
                        item.text.includes("| --- |") || item.text.includes("$") ? (
                            <div className="mt-1 text-sm text-muted-foreground">
                                <StructuredQuestion text={item.text} optionImages={(item as { optionImages?: Record<string, string> | null }).optionImages} className="text-sm" />
                            </div>
                        ) : (
                            <div className="mt-1 line-clamp-3 break-words text-[13px] leading-[1.5] text-muted-foreground">
                                <StructuredQuestion text={item.text} optionImages={(item as { optionImages?: Record<string, string> | null }).optionImages} className="text-sm" />
                            </div>
                        )
                    )}
                    {item.flags.length > 0 && (
                        <ul className="mt-1 space-y-0.5">
                            {item.flags.map((flag) => (
                                <li key={flag} className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                    {t.importBatch.flags[flag]}
                                </li>
                            ))}
                        </ul>
                    )}
                </button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={onToggleExpand} aria-label={expanded ? t.importBatch.collapse : t.importBatch.edit}>
                    {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </Button>
            </div>

            {image && item.regions.length > 0 && (
                <button type="button" className="mt-2 block w-full max-w-md pl-8" onClick={onAdjustRegion} aria-label={t.importBatch.adjustRegion}>
                    <RegionThumbnail imageUrl={image.url} imageSize={image} regions={item.regions} heightPx={140} />
                </button>
            )}

            {/* 配图：录入阶段直接可见，避免到详情页/打印时才发现配图不能用 */}
            {draftFigures.length > 0 ? (
                <div className="mt-2 pl-8">
                    <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                        <ImageIcon className="h-3 w-3" />配图 · {draftFigures.length} 张（点击放大核对）
                    </div>
                    <div className="flex flex-wrap items-start gap-2">
                        {draftFigures.map((figure, index) => (
                            <FigureThumb key={index} figure={figure} />
                        ))}
                    </div>
                </div>
            ) : item.hasFigure ? (
                <div className="mt-2 ml-8 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    ⚠️ 这题有配图，但没切到配图 —— 展开后从原图切一张，否则打印出来没法做
                </div>
            ) : null}

            {onContinue && (
                <div className="mt-2 pl-8">
                    <Button type="button" size="sm" variant="outline" onClick={onContinue} disabled={continuing} data-testid="draft-continue">
                        {continuing ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FilePlus2 className="mr-1 h-4 w-4" />}
                        {continuing ? t.importBatch.continuation.working : t.importBatch.continuation.button}
                    </Button>
                </div>
            )}

            {pendingFix && (
                <div className="mt-2 pl-8">
                    <TextFixPanel
                        fix={pendingFix}
                        onAccept={() => onEdit((draft) => acceptTextFixes(draft, [item.key]))}
                        onReject={() => onEdit((draft) => rejectTextFix(draft, item.key))}
                    />
                </div>
            )}

            {expanded && (
                <div id={`${id}-body`} className="mt-3 space-y-3 pl-8">
                    {item.material && (
                        <div className="rounded-lg bg-muted/60 p-2 text-sm">
                            <div className="mb-1 flex items-center justify-between gap-2">
                                <span className="text-xs font-medium">{t.importBatch.material} · {t.importBatch.materialHint}</span>
                                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => onEdit((draft) => updateItem(draft, item.key, { material: null }))}>
                                    {t.importBatch.removeMaterial}
                                </Button>
                            </div>
                            <p className="line-clamp-6 whitespace-pre-line break-words text-muted-foreground">{item.material}</p>
                        </div>
                    )}
                    {/* 题目显示切换：有整页图 + 区域时才出现；默认文字版，切过去可核对"这题切得对不对" */}
                    {canShowCrop && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-1.5">
                            <span className="pl-1 text-xs text-muted-foreground">{t.importBatch.questionView}</span>
                            <span className="flex items-center gap-1">
                                <Button type="button" size="sm" variant={viewMode === "text" ? "default" : "outline"} className="h-7 px-2 text-xs" aria-pressed={viewMode === "text"} onClick={() => setViewMode("text")}>
                                    {t.importBatch.viewText}
                                </Button>
                                <Button type="button" size="sm" variant={viewMode === "crop" ? "default" : "outline"} className="h-7 px-2 text-xs" aria-pressed={viewMode === "crop"} onClick={() => setViewMode("crop")}>
                                    {t.importBatch.viewCrop}
                                </Button>
                            </span>
                        </div>
                    )}
                    {source === "text" ? (
                        viewMode === "crop" && canShowCrop ? (
                            <QuestionCropView
                                sourceUrl={cropSourceUrl as string}
                                regions={item.regions}
                                alt={t.importBatch.viewCrop}
                                hint={t.importBatch.cropHint}
                                loadingText={t.importBatch.cropLoading}
                                failedText={t.importBatch.cropFailed}
                            />
                        ) : (
                        <>
                            {/* 表格题：纯文本框看不出表格结构，提供 Markdown 预览（图片、公式、表格都会排版） */}
                            {item.text.includes("| --- |") ? (
                                <div className="mb-1 flex justify-end">
                                    <Button type="button" size="sm" variant="ghost" onClick={() => setShowPreview((value) => !value)}>
                                        {showPreview ? "编辑原文" : "预览表格"}
                                    </Button>
                                </div>
                            ) : null}
                            {showPreview && item.text.includes("| --- |") ? (
                                <div className="min-h-28 rounded-md border bg-muted/30 p-3 text-sm">
                                    <StructuredQuestion text={item.text} optionImages={(item as { optionImages?: Record<string, string> | null }).optionImages} className="text-sm" />
                                </div>
                            ) : (
                                <Textarea
                                    ref={textRef}
                                    aria-label={t.importBatch.questionText}
                                    value={item.text}
                                    onChange={(event) => onEdit((draft) => updateItem(draft, item.key, { text: event.target.value }), `text-${item.key}`)}
                                    className="min-h-28 font-mono text-sm"
                                />
                            )}
                            <p className="text-xs text-muted-foreground">{t.importBatch.splitHint}</p>
{figurePanel}
                            {item.image && (
                                <ItemImageThumbnail
                                    image={item.image}
                                    alt={t.importBatch.questionImage}
                                    onRemove={() => onEdit((draft) => updateItem(draft, item.key, { image: null }))}
                                />
                            )}
                            <DraftItemFields item={item} onEdit={(change) => onEdit(change)} />
                        </>
                        )
                    ) : (
                        viewMode === "crop" && canShowCrop ? (
                            <QuestionCropView
                                sourceUrl={cropSourceUrl as string}
                                regions={item.regions}
                                alt={t.importBatch.viewCrop}
                                hint={t.importBatch.cropHint}
                                loadingText={t.importBatch.cropLoading}
                                failedText={t.importBatch.cropFailed}
                            />
                        ) : (
                        <>
                            {item.text && ((item.text.includes("| --- |") || item.text.includes("$") || hasUnderlineMarkup(item.text)) ? (
                                <div className="rounded-md border bg-muted/30 p-3 text-sm">
                                    <StructuredQuestion text={item.text} optionImages={(item as { optionImages?: Record<string, string> | null }).optionImages} className="text-sm" />
                                </div>
                            ) : (
                                <PlainStemWithOptions text={item.text} className="text-sm text-muted-foreground" optionImages={(item as { optionImages?: Record<string, string> | null }).optionImages} />
                            ))}
                            <p className="text-xs text-muted-foreground">{t.importBatch.imageTextHint}</p>
                            {figurePanel}
                        </>
                        )
                    )}
                    <div className="flex flex-wrap gap-2">
                        {source === "text" ? (
                            <>
                                <Button type="button" size="sm" variant="outline" onClick={splitAtCursor}>
                                    <Scissors className="mr-1 h-4 w-4" />{t.importBatch.splitHere}
                                </Button>
                                {onFixText && (
                                    <Button type="button" size="sm" variant="outline" onClick={onFixText} disabled={fixBusy || !item.text.trim()}>
                                        {fixing ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}
                                        {fixing ? t.importBatch.fixText.running : t.importBatch.fixText.one}
                                    </Button>
                                )}
                            </>
                        ) : (
                            <>
                                <Button type="button" size="sm" variant="outline" onClick={onAdjustRegion}>
                                    <Crop className="mr-1 h-4 w-4" />{item.regions.length ? t.importBatch.adjustRegion : t.importBatch.locate}
                                </Button>
                                <Button type="button" size="sm" variant="outline" onClick={() => onEdit((draft) => duplicateItem(draft, item.key))}>
                                    <Copy className="mr-1 h-4 w-4" />{t.importBatch.duplicate}
                                </Button>
                            </>
                        )}
                        <Button type="button" size="sm" variant="outline" disabled={index === 0} onClick={() => onEdit((draft) => mergeWithPrevious(draft, item.key))}>
                            <Merge className="mr-1 h-4 w-4" />{t.importBatch.mergeUp}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" disabled={index === 0} onClick={() => onEdit((draft) => moveItem(draft, item.key, -1))} aria-label={t.importBatch.moveUp}>
                            <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button type="button" size="sm" variant="ghost" disabled={index === total - 1} onClick={() => onEdit((draft) => moveItem(draft, item.key, 1))} aria-label={t.importBatch.moveDown}>
                            <ArrowDown className="h-4 w-4" />
                        </Button>
                        <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => onEdit((draft) => removeItem(draft, item.key))}>
                            <Trash2 className="mr-1 h-4 w-4" />{t.importBatch.delete}
                        </Button>
                    </div>
                </div>
            )}
        </li>
    );
}
