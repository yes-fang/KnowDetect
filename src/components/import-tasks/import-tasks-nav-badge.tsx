"use client";

import { Loader2 } from "lucide-react";
import { useImportTaskList } from "@/lib/hooks/use-import-tasks";
import { cn } from "@/lib/utils";

/**
 * 侧栏「识别任务」导航项上的状态徽标：
 * 执行中显示转圈，有未读结果显示数字。没有任务时不渲染，避免占位。
 *
 * 与页头的 ImportTasksIndicator 共用同一份 useImportTaskList 数据，
 * 但**只保留一个入口**——侧栏有导航项时不再重复放页头图标入口。
 */
export function ImportTasksNavBadge() {
    const { data } = useImportTaskList();
    if (!data) return null;
    const { activeCount, unreadCount } = data;
    if (activeCount === 0 && unreadCount === 0) return null;

    if (activeCount > 0) {
        return (
            <span className="ml-auto flex items-center text-muted-foreground" aria-label={`执行中 ${activeCount}`}>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </span>
        );
    }
    return (
        <span
            className={cn(
                "ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground"
            )}
            aria-label={`未读 ${unreadCount}`}
        >
            {unreadCount > 99 ? "99+" : unreadCount}
        </span>
    );
}