"use client";

import { Button } from "@/components/ui/button";
import type { HomeworkItem, HomeworkVerdictFilter } from "@/lib/homework/types";

export interface HomeworkVerdictFilterBarProps {
    items: HomeworkItem[];
    /** 点一下跳到下一道该判定的题（循环）；不会筛掉别的题 */
    onJump: (value: HomeworkVerdictFilter) => void;
}

/**
 * 判定快跳：全部 / 错 / 存疑 / 对（带各自题数）。
 * 题目列表已移除，这一条现在只做「跳到下一道这类题」的快捷跳转（数量随判定实时更新）。
 */
export function HomeworkVerdictFilterBar({ items, onJump }: HomeworkVerdictFilterBarProps) {
    const counts = {
        all: items.length,
        wrong: items.filter((i) => i.verdict === "wrong").length,
        unknown: items.filter((i) => i.verdict === "unknown").length,
        correct: items.filter((i) => i.verdict === "correct").length,
    };
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {([
                ["all", `全部 ${counts.all}`, "border-border"],
                ["wrong", `错 ${counts.wrong}`, "border-destructive/40 text-destructive"],
                ["unknown", `存疑 ${counts.unknown}`, "border-amber-500/40 text-amber-700 dark:text-amber-400"],
                ["correct", `对 ${counts.correct}`, "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"],
            ] as const).map(([filterValue, label, cls]) => (
                <Button
                    key={filterValue}
                    size="sm"
                    variant="outline"
                    disabled={counts[filterValue] === 0}
                    title={filterValue === "all" ? "跳到第 1 题" : "跳到下一道这类题"}
                    className={`h-8 whitespace-nowrap text-xs ${cls}`}
                    onClick={() => onJump(filterValue)}
                >
                    {label}
                </Button>
            ))}
        </div>
    );
}
