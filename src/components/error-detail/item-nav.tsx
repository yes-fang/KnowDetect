"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * 错题详情页的「上一题 / 下一题」：底部居中悬浮条，和批量录入页的缩放条同一套交互。
 * 桌面端可遮住内容底部留白区；移动端固定在底部，单手可点。
 */
export function ItemNav({
    prevId,
    nextId,
    index,
    total,
}: {
    prevId: string | null;
    nextId: string | null;
    index: number;
    total: number;
}) {
    if (total <= 1) return null;

    return (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center print:hidden">
            <div className="pointer-events-auto flex items-center gap-1 rounded-full border bg-background/95 px-1.5 py-1 shadow-[0_4px_16px_rgba(16,24,40,0.12)] backdrop-blur">
                {prevId ? (
                    <Link
                        href={`/error-items/${prevId}`}
                        className="inline-flex h-8 items-center gap-0.5 rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        title="上一题（键盘 ←）"
                    >
                        <ChevronLeft className="h-4 w-4" />
                        上一题
                    </Link>
                ) : (
                    <span className="inline-flex h-8 items-center gap-0.5 rounded-full px-2.5 text-xs text-muted-foreground/40">
                        <ChevronLeft className="h-4 w-4" />
                        上一题
                    </span>
                )}

                <span className="min-w-[64px] text-center text-xs font-medium tabular-nums text-muted-foreground">
                    {index} / {total}
                </span>

                {nextId ? (
                    <Link
                        href={`/error-items/${nextId}`}
                        className="inline-flex h-8 items-center gap-0.5 rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        title="下一题（键盘 →）"
                    >
                        下一题
                        <ChevronRight className="h-4 w-4" />
                    </Link>
                ) : (
                    <span className="inline-flex h-8 items-center gap-0.5 rounded-full px-2.5 text-xs text-muted-foreground/40">
                        下一题
                        <ChevronRight className="h-4 w-4" />
                    </span>
                )}
            </div>
        </div>
    );
}
