"use client";

import { CheckCircle2 } from "lucide-react";
import type { AllItem } from "@/lib/review/types";

export interface MasteredListProps {
    items: AllItem[];
}

/** 已掌握的知识点（折叠） */
export function MasteredList({ items }: MasteredListProps) {
    return (
        <details className="rounded-lg border px-3 py-2">
            <summary className="cursor-pointer text-sm text-muted-foreground">
                已掌握的知识点（{items.length}）
            </summary>
            <ul className="mt-2 space-y-1 text-sm">
                {items.map((item) => (
                    <li key={item.knowledgePoint} className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        <span>{item.knowledgePoint}</span>
                        <span className="text-xs text-muted-foreground">{item.errorCount} 道错题</span>
                    </li>
                ))}
            </ul>
        </details>
    );
}
