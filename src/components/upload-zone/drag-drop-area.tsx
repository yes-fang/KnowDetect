"use client";

import type { HTMLAttributes, InputHTMLAttributes } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { ClipboardPaste, ImagePlus, Loader2, MousePointerClick, UploadCloud } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";

interface DragDropAreaProps {
    getRootProps: () => HTMLAttributes<HTMLElement>;
    getInputProps: () => InputHTMLAttributes<HTMLInputElement>;
    isDragActive: boolean;
    isAnalyzing: boolean;
}

/**
 * 拖拽/点击上传区域。
 * 2026-11-13 视觉对齐（参考同类产品的舒适度）：1px 浅虚线 + 白底 + 浅蓝图标块 +
 * 主文案加粗 + 三枚能力胶囊（点击选择/拖拽上传/支持粘贴）+ 快捷键提示。
 */
export function DragDropArea({ getRootProps, getInputProps, isDragActive, isAnalyzing }: DragDropAreaProps) {
    const { t } = useLanguage();

    return (
        <Card
            {...getRootProps()}
            className={`group cursor-pointer rounded-2xl border border-dashed shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all hover:border-primary/50 hover:bg-primary/[0.02] hover:shadow-[0_4px_16px_rgba(16,24,40,0.06)] ${
                isDragActive ? "border-primary bg-primary/5" : "border-primary/25 bg-card"
            }`}
        >
            <CardContent className="flex min-h-[260px] flex-col items-center justify-center gap-4 px-6 py-10 text-center md:min-h-[300px]">
                <input {...getInputProps()} />
                <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary transition-transform group-hover:scale-105">
                    {isAnalyzing ? <Loader2 className="h-7 w-7 animate-spin" /> : <UploadCloud className="h-7 w-7" />}
                </div>

                <div className="space-y-1.5">
                    <h3 className="text-lg font-semibold tracking-tight">
                        {isAnalyzing ? t.app.analyzing : t.upload.analyze}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                        {isAnalyzing ? t.app.analyzing : t.app.dragDrop}
                    </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground">
                        <MousePointerClick className="h-3 w-3" />点击选择
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground">
                        <ImagePlus className="h-3 w-3" />拖拽上传
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground">
                        <ClipboardPaste className="h-3 w-3" />支持粘贴
                    </span>
                </div>

                <p className="flex flex-wrap items-center justify-center gap-1 text-xs text-muted-foreground">
                    支持
                    <kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-[10px] text-foreground/70">Ctrl</kbd>
                    <span className="text-[10px]">/</span>
                    <kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-[10px] text-foreground/70">⌘</kbd>
                    <span className="text-[10px]">+</span>
                    <kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-[10px] text-foreground/70">V</kbd>
                    直接粘贴截图 · {t.upload.support}
                </p>
            </CardContent>
        </Card>
    );
}
