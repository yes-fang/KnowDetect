"use client";

/**
 * 校准页（图二）的配图调整区：放在「题目内容」与「知识点」之间。
 *
 * 与解析前页的区别（用户拍板）：解析前已把每题的切图调准，所以这里**不再从整卷原图重新框选**；
 * 只针对这一题已裁好的配图做「去笔迹 / 放大 1.5× / 删除」。要换框选范围请回解析前页。
 */
import { useState } from "react";
import { Loader2, Trash2, Wand2, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { enhanceFigure } from "@/lib/figure-crop";
import { frontendLogger } from "@/lib/frontend-logger";

interface ReviewFigureProps {
    /** 当前配图（data URL）；没有配图时为 null */
    image: string | null;
    onChange: (next: string | null) => void;
    /** 配图相对题干的位置（左侧并排 / 下方 / 右侧并排）——与「居左」等图块内对齐是两件事 */
    layout?: "left" | "below" | "right";
    onLayoutChange?: (next: "left" | "below" | "right") => void;
}

export function ReviewFigure({ image, onChange, layout = "below", onLayoutChange }: ReviewFigureProps) {
    const [busy, setBusy] = useState<"ink" | "zoom" | null>(null);
    const [zoomed, setZoomed] = useState(false);
    /* 只处理「配图」本身：配图来自解析前页人工框选的那张（figureImageData）。
       整题切图是左栏的「原图」，绝不能再当配图用——那正是用户看到"配图变成原题图"的原因。 */
    const source = image ?? null;

    const transform = async (mode: "ink" | "zoom") => {
        if (!source) return;
        setBusy(mode);
        try {
            const blob = await (await fetch(source)).blob();
            const next = await enhanceFigure(blob, { removeInk: mode === "ink", upscale: mode === "zoom" ? (zoomed ? 1 / 1.5 : 1.5) : 1 });
            if (mode === "zoom") setZoomed(!zoomed);
            onChange(next);
        } catch (error) {
            frontendLogger.error("[ReviewFigure]", "Enhance failed", { mode, error });
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="space-y-2">
            <Label>配图</Label>
            <div className="rounded-lg border bg-muted/20 p-2">
                {source ? (
                    <img src={source} alt="figure" className="mx-auto max-h-40 rounded object-contain" />
                ) : (
                    <p className="py-6 text-center text-xs text-muted-foreground">本题没有配图（要加配图请回解析前页框选）</p>
                )}
                {onLayoutChange && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-muted-foreground">位置</span>
                        {([
                            { key: "left" as const, label: "左侧并排" },
                            { key: "below" as const, label: "下方" },
                            { key: "right" as const, label: "右侧并排" },
                        ]).map((option) => (
                            <Button
                                key={option.key}
                                type="button"
                                size="sm"
                                variant={layout === option.key ? "default" : "outline"}
                                className="h-7 px-2 text-[11px]"
                                onClick={() => onLayoutChange(option.key)}
                            >
                                {option.label}
                            </Button>
                        ))}
                    </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={!source || busy !== null} onClick={() => void transform("ink")}>
                        {busy === "ink" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Wand2 className="mr-1 h-3.5 w-3.5" />}
                        去笔迹
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={!source || busy !== null} onClick={() => void transform("zoom")}>
                        {busy === "zoom" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <ZoomIn className="mr-1 h-3.5 w-3.5" />}
                        {zoomed ? "还原" : "放大 1.5×"}
                    </Button>
                    {image && (
                        <Button type="button" size="sm" variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy !== null} onClick={() => onChange(null)}>
                            <Trash2 className="mr-1 h-3.5 w-3.5" />删除
                        </Button>
                    )}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    切图范围已在解析前调准；这里只处理这一题的配图。要重新框选请回解析前页。
                </p>
            </div>
        </div>
    );
}