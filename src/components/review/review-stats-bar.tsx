"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { REVIEW_QUOTA_OPTIONS } from "@/lib/review/quota";
import type { Overview } from "@/lib/review/types";

export interface ReviewStatsBarProps {
    data: Overview;
    quota: number;
    onChangeQuota: (next: number) => void;
}

/** 未掌握/已掌握计数 + 「每天推几个」切换 */
export function ReviewStatsBar({ data, quota, onChangeQuota }: ReviewStatsBarProps) {
    return (
        <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="secondary" className="bg-amber-500/10 text-amber-700 dark:text-amber-400">
                未掌握 {data.stats.pending}
            </Badge>
            <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                已掌握 {data.stats.mastered}
            </Badge>
            <span className="text-muted-foreground">共 {data.stats.total} 个知识点</span>
            <span className="flex items-center gap-1 border-l pl-2 text-xs text-muted-foreground">
                每天推
                {REVIEW_QUOTA_OPTIONS.map((option) => (
                    <Button
                        key={option}
                        size="sm"
                        variant={option === quota ? "default" : "outline"}
                        className="h-7 px-2 text-xs"
                        onClick={() => onChangeQuota(option)}
                    >
                        {option}
                    </Button>
                ))}
            </span>
        </div>
    );
}
