"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { figureSvgToDataUri } from "@/lib/figure-svg";
import { normalizeFigureAlign, normalizeFigureScale } from "@/lib/figure-scale";
import type { FigureAlign } from "@/lib/figure-scale";
import type { FigureItem } from "@/lib/question/figures";
import { cn } from "@/lib/utils";

interface QuestionFigureProps {
    svg?: string | null;
    /** 直接从原图裁切出的配图（data URL / 接口地址），优先于 svg */
    src?: string | null;
    scale?: number;
    align?: FigureAlign | string | null;
    className?: string;
}

const ALIGN_CLASS: Record<FigureAlign, string> = {
    left: "mr-auto",
    center: "mx-auto",
    right: "ml-auto",
};

/**
 * 题目的 SVG 配图。用 <img> 加载 data URI，SVG 中即使有脚本也不会执行；
 * 固定白色背景，深色模式和打印时黑色线条都清晰可见。
 */
export function QuestionFigure({ svg, src, scale, align, className }: QuestionFigureProps) {
    const { t } = useLanguage();
    const source = src ?? (svg ? figureSvgToDataUri(svg) : null);
    if (!source) return null;
    const figureScale = normalizeFigureScale(scale);
    const figureAlign = normalizeFigureAlign(align);
    const alignMargin = figureAlign === "left"
        ? { marginLeft: 0, marginRight: "auto" }
        : figureAlign === "right"
            ? { marginLeft: "auto", marginRight: 0 }
            : {};
    return (
        <figure className={cn("question-figure my-3", className)}>
            <img
                src={source}
                alt={t.figure.alt}
                className={cn(ALIGN_CLASS[figureAlign], "block h-auto max-w-full rounded border bg-white p-2")}
                // zoom 同时改变显示尺寸和布局占位，打印时也生效；宽图缩小时同步收紧宽度上限。
                style={{ ...alignMargin, maxHeight: 360, zoom: figureScale / 100, maxWidth: `${Math.min(figureScale, 100)}%` }}
            />
        </figure>
    );
}

/**
 * 多配图：按数组顺序纵向依次渲染，每张用自己的比例与对齐。
 * 单张时与 QuestionFigure 表现一致；供详情页、打印等多配图场景使用。
 */
export function QuestionFigures({ figures, className }: { figures: FigureItem[]; className?: string }) {
    if (!figures || figures.length === 0) return null;
    return (
        <div className={cn("space-y-2", className)}>
            {figures.map((figure, index) => (
                <QuestionFigure
                    key={`${index}-${figure.imageUrl ? "img" : "svg"}`}
                    svg={figure.svg}
                    src={figure.imageUrl}
                    scale={figure.scale}
                    align={figure.align}
                />
            ))}
        </div>
    );
}
