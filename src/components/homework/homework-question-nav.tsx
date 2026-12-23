"use client";

/**
 * 批改结果页的题号条（桌面：右栏详情上方固定；手机：原卷下方吸底）。
 * 每格按判定整块填色：对=绿 / 错=红 / 存疑=黄；当前题加外圈 ring，不只靠颜色区分。
 * 点题号切题（多页时由父级 useEffect 把原卷翻到该题所在页）。
 */

import { cn } from "@/lib/utils";
import { VERDICT_META } from "@/lib/homework/verdict-meta";
import { parseRegion } from "@/lib/homework/paper-overlay";
import type { HomeworkItem } from "@/lib/homework/types";

export interface HomeworkQuestionNavProps {
    items: HomeworkItem[];
    activeIndex: number;
    onSelect: (index: number) => void;
    /** 额外类名（父级控制 sticky / 显示时机） */
    className?: string;
}

const FILL: Record<string, string> = {
    correct: "border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700",
    wrong: "border-destructive bg-destructive text-white hover:bg-destructive/90",
    unknown: "border-amber-600 bg-amber-500 text-white hover:bg-amber-600",
};

function pageOf(item: HomeworkItem): number {
    return parseRegion(item.regionJson).page ?? 0;
}

export function HomeworkQuestionNav({ items, activeIndex, onSelect, className }: HomeworkQuestionNavProps) {
    if (items.length === 0) return null;
    return (
        <div
            className={cn("flex items-center gap-1.5 overflow-x-auto pb-1",
                // 细滚动条，避免在桌面右栏里显得很突兀
                "[scrollbar-width:thin]",
                className,
            )}
            role="tablist"
            aria-label="题号导航"
            data-testid="homework-question-nav"
        >
            {items.map((item, index) => {
                const meta = VERDICT_META[item.verdict] ?? VERDICT_META.unknown;
                const isActive = index === activeIndex;
                const showPageDivider = index > 0 && pageOf(item) !== pageOf(items[index - 1]);
                return (
                    <span key={item.id} className="flex shrink-0 items-center gap-1.5">
                        {showPageDivider && <span className="h-5 w-px shrink-0 bg-border" aria-hidden />}
                        <button
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            aria-label={`第 ${index + 1} 题，${meta.label}`}
                            onClick={() => onSelect(index)}
                            className={cn(
                                "h-8 shrink-0 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition-all",
                                FILL[item.verdict] ?? FILL.unknown,
                                isActive
                                    ? "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                                    : "opacity-90 hover:opacity-100",
                            )}
                        >
                            第{index + 1}题
                        </button>
                    </span>
                );
            })}
        </div>
    );
}
