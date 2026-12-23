"use client";

/**
 * 「一键增强」的前后对比弹窗。
 *
 * 用户明确要求：翻车时不要自动应用，保留对比让他自己选。
 * 所以这里只提供三个出口：保持原图 / 应用增强后 / 关闭，没有自动覆盖。
 */

import { Button } from "@/components/ui/button";
import type { InkRemovalReport } from "@/lib/image/ink-removal";

export interface FigureEnhanceDialogProps {
    open: boolean;
    before: string;
    after: string;
    report: InkRemovalReport;
    onKeep: () => void;
    onApply: () => void;
}

export function FigureEnhanceDialog({ open, before, after, report, onKeep, onApply }: FigureEnhanceDialogProps) {
    if (!open) return null;
    const warn = report.overRemoved || report.colorRemovalSkipped;
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-4xl rounded-lg bg-background p-4 shadow-xl">
                <h3 className="text-sm font-semibold">一键增强 · 前后对比</h3>
                <p className={`mt-1 text-xs ${warn ? "text-amber-600" : "text-muted-foreground"}`}>
                    {report.message}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                    <figure className="min-w-0">
                        <figcaption className="mb-1 text-[11px] text-muted-foreground">增强前（原图）</figcaption>
                        <div className="flex max-h-[52vh] items-start justify-center overflow-auto rounded border bg-white p-1">
                            <img src={before} alt="增强前" className="max-h-[50vh] w-auto max-w-full object-contain" />
                        </div>
                    </figure>
                    <figure className="min-w-0">
                        <figcaption className="mb-1 text-[11px] text-muted-foreground">增强后</figcaption>
                        <div className="flex max-h-[52vh] items-start justify-center overflow-auto rounded border bg-white p-1">
                            <img src={after} alt="增强后" className="max-h-[50vh] w-auto max-w-full object-contain" />
                        </div>
                    </figure>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
                        只处理了这张配图的范围，题干外的手写不会被擦；原图随时可以换回来。
                    </span>
                    <div className="flex gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={onKeep}>保持原图</Button>
                        <Button type="button" size="sm" onClick={onApply}>应用增强后</Button>
                    </div>
                </div>
            </div>
        </div>
    );
}