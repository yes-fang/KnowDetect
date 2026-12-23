"use client";

/**
 * 作业帮式原卷视图（手机端批改结果页的主视图）：
 * 整页原图 + 每道题的题号框（对=绿 / 错=红 / 存疑=琥珀）+ 底部题号导航。
 * 点框或点底部题号都会选中该题，下方详情跟着切。
 *
 * 坐标系见 lib/homework/paper-overlay.ts —— 框与后端裁图同源，不要各写一套。
 */

import { useMemo } from "react";
import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { VERDICT_META } from "@/lib/homework/verdict-meta";
import { parseRegion, regionToRect } from "@/lib/homework/paper-overlay";
import type { HomeworkItem, PageBoxRatio } from "@/lib/homework/types";

export interface HomeworkPaperViewProps {
    batchId: string;
    items: HomeworkItem[];
    pageBoxes: PageBoxRatio[] | null | undefined;
    activeIndex: number;
    onSelect: (index: number) => void;
    /** 当前在看的页（多页时可切） */
    page: number;
    onPageChange: (page: number) => void;
}

const BAND_TONE: Record<string, string> = {
    correct: "border-emerald-500/70 bg-emerald-500/10",
    wrong: "border-destructive/70 bg-destructive/10",
    unknown: "border-amber-500/70 bg-amber-500/10",
};

export function HomeworkPaperView({
    batchId,
    items,
    pageBoxes,
    activeIndex,
    onSelect,
    page,
    onPageChange,
}: HomeworkPaperViewProps) {
    const boxes = pageBoxes ?? [];
    const current = boxes.find((box) => box.index === page) ?? boxes[0] ?? null;
    const pageCount = Math.max(boxes.length, 1);

    // 这一页上有坐标的题（题号、位置、判定）
    const bands = useMemo(() => {
        if (!current) return [];
        const result: Array<{
            index: number;
            item: HomeworkItem;
            top: number;
            bottom: number;
            left: number;
            right: number;
        }> = [];
        items.forEach((item, index) => {
            const region = parseRegion(item.regionJson);
            if ((region.page ?? 0) !== current.index) return;
            const rect = regionToRect(region, current.paperTop, current.paperBottom, current.paperLeft ?? 0, current.paperRight ?? 1);
            if (!rect) return;
            result.push({ index, item, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
        });
        return result;
    }, [items, current]);

    if (!current) {
        return (
            <div className="flex items-center justify-center rounded-lg border border-dashed py-16 text-xs text-muted-foreground">
                <ImageIcon className="mr-2 h-4 w-4" />
                这一批没有页图
            </div>
        );
    }

    const activeItem = items[activeIndex] ?? null;
    const activeVerDict = activeItem ? (VERDICT_META[activeItem.verdict] ?? VERDICT_META.unknown) : null;

    return (
        <div className="space-y-2">
            {pageCount > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto pb-1">
                    {Array.from({ length: pageCount }, (_, index) => (
                        <button
                            key={index}
                            type="button"
                            onClick={() => onPageChange(index)}
                            className={cn(
                                "inline-flex h-8 shrink-0 items-center rounded-full px-3 text-xs transition-colors",
                                index === current.index
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-muted text-muted-foreground",
                            )}
                        >
                            第 {index + 1} 页
                        </button>
                    ))}
                </div>
            )}

            {/* pb 给右下角悬浮按钮让位：否则固定 FAB 会压住最后一题的框、吞掉点击 */}
            <div className="overflow-hidden rounded-lg border bg-muted/30 pb-14 md:pb-0">
              <div className="relative">
                {/* 走鉴权接口 + 浏览器缓存，next/image 处理不了动态私有图 */}
                <img
                    src={`/api/homework/${batchId}/pages/${current.index}?w=1200`}
                    alt={`第 ${current.index + 1} 页原卷`}
                    className="block h-auto w-full select-none"
                    draggable={false}
                />

                {bands.map(({ index, item, top, bottom, left, right }) => {
                    const meta = VERDICT_META[item.verdict] ?? VERDICT_META.unknown;
                    const isActive = index === activeIndex;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelect(index)}
                            style={{
                                top: `${top * 100}%`,
                                height: `${(bottom - top) * 100}%`,
                                left: `${left * 100}%`,
                                width: `${(right - left) * 100}%`,
                            }}
                            className={cn(
                                "absolute border-2 transition-colors",
                                BAND_TONE[item.verdict] ?? BAND_TONE.unknown,
                                isActive ? "z-10 ring-2 ring-inset ring-primary" : "border-y",
                            )}
                            aria-label={`第 ${index + 1} 题，${meta.label}`}
                        >
                            <span
                                className={cn(
                                    "absolute left-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-br-md px-1 text-xs font-semibold text-white",
                                    item.verdict === "correct" ? "bg-emerald-600" : item.verdict === "wrong" ? "bg-destructive" : "bg-amber-500",
                                )}
                            >
                                {index + 1}
                                </span>
                        </button>
                    );
                })}

                {bands.length === 0 && (
                    <div className="absolute inset-x-0 bottom-2 flex justify-center">
                        <span className="rounded-full bg-background/90 px-3 py-1 text-xs text-muted-foreground shadow">
                            这一页没有题目坐标（AI 没给出位置），下方按题号看详情
                        </span>
                    </div>
                )}
              </div>
            </div>

            {activeVerDict && (
                <p className="text-xs text-muted-foreground">
                    当前第 {activeIndex + 1} 题 · {activeVerDict.label}
                    {bands.length > 0 ? "；点原卷上的框或题号切换" : ""}
                </p>
            )}
        </div>
    );
}