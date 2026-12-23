"use client";

/**
 * 配图排布：题干与配图按每题设置组合成「下方 / 右侧 / 左侧」。
 *
 * 2026-11-17 用户要求：配图可以自由调整位置，题干右边并排能省纵向空间。
 * 详情页、复习单打印共用这一套；窄屏（或图太宽）自动回落到下方 —— 靠 flex-wrap + min-width 实现，
 * 不写死断点，容器多宽都能自适应。
 */

import type { ReactNode } from "react";
import type { FigureItem } from "@/lib/question/figures";
import { DEFAULT_FIGURE_SCALE } from "@/lib/figure-scale";

export interface FigureSplit {
    /** 放在题干下方的图（默认） */
    below: FigureItem[];
    /** 与题干并排的图 */
    aside: FigureItem[];
    /** 并排图在哪一侧（取第一张的设置；混合时以第一张为准） */
    side: "right" | "left" | null;
    /** 并排栏宽度（%），取并排图里最大的比例 */
    asideWidth: number;
}

export function splitFiguresByLayout(figures: FigureItem[]): FigureSplit {
    const below: FigureItem[] = [];
    const aside: FigureItem[] = [];
    for (const figure of figures) {
        if (figure.layout === "right" || figure.layout === "left") aside.push(figure);
        else below.push(figure);
    }
    const side = aside.length > 0 ? (aside[0].layout === "left" ? "left" : "right") : null;
    const asideWidth = aside.reduce((max, figure) => Math.max(max, figure.scale || DEFAULT_FIGURE_SCALE), 0);
    // 并排时最多占 40%：再宽题干就挤没了，flex 会直接换行回落到下方（用户看到的就是「没生效」）
    return { below, aside, side, asideWidth: Math.min(40, Math.max(20, asideWidth)) };
}

/** 单张配图（SVG 或裁切图），按比例与对齐渲染。
 *  fill=true 时铺满父容器宽度（并排场景由父级按比例分配宽度，避免百分比叠加超过 100% 导致换行）
 */
export function FigureImage({ figure, fill = false }: { figure: FigureItem; fill?: boolean }) {
    const pct = Math.min(100, Math.max(10, figure.scale || DEFAULT_FIGURE_SCALE));
    const widthStyle = fill ? { width: "100%" } : { width: `${pct}%` };
    if (figure.svg) {
        return (
            <div
                className="max-h-[6cm] [&>svg]:h-auto [&>svg]:max-h-[6cm] [&>svg]:w-auto [&>svg]:max-w-full"
                style={widthStyle}
                dangerouslySetInnerHTML={{ __html: figure.svg }}
            />
        );
    }
    if (figure.imageUrl) {
        return (
            <img
                src={figure.imageUrl}
                alt="配图"
                className="max-h-[6cm] w-auto object-contain"
                style={widthStyle}
            />
        );
    }
    return null;
}

/** 一组图纵向排列，每张按自己的对齐方式摆放 */
export function FigureStack({ figures, className = "" }: { figures: FigureItem[]; className?: string }) {
    if (figures.length === 0) return null;

    // 两张及以上的普通图（非 SVG、缩放 ≤60%）可以并排一行（用户 2026-11-20 5LUoTJ）
    const canInline = figures.length >= 2
        && figures.every((figure) => !figure.svg && (figure.scale || DEFAULT_FIGURE_SCALE) <= 60);
    if (canInline) {
        // 关键：不能给每张图直接写 `width: 50%` / `40%` —— 两张相加 90% 再加 gap 就超过 100%，
        // flex 会把第二张挤到下一行（5LUoTJ 一直是这个原因"两张图永远不同行"）。
        // 改成父级按比例分配 flex 宽度，图铺满自己的格子。
        return (
            <div className={`flex flex-wrap items-start gap-3 ${className}`.trim()}>
                {figures.map((figure, index) => {
                    const pct = Math.min(100, Math.max(10, figure.scale || DEFAULT_FIGURE_SCALE));
                    return (
                        <div
                            key={`figure-${index}`}
                            className="min-w-0"
                            style={{ flex: `1 1 ${pct}%`, maxWidth: `${pct}%` }}
                        >
                            <FigureImage figure={figure} fill />
                        </div>
                    );
                })}
            </div>
        );
    }

    return (
        <div className={`space-y-1.5 ${className}`.trim()}>
            {figures.map((figure, index) => (
                <div
                    key={`figure-${index}`}
                    className="flex"
                    style={{ justifyContent: figure.align === "left" ? "flex-start" : figure.align === "right" ? "flex-end" : "center" }}
                >
                    <FigureImage figure={figure} />
                </div>
            ))}
        </div>
    );
}

/**
 * 题干 + 配图组合排版：有并排图时左右分栏，否则图和原来一样在下方。
 * stem 由调用方传入（详情页是 StructuredQuestion，打印页是 Markdown 行）。
 */
export function QuestionStemWithFigures({
    stem,
    figures,
    className = "",
}: {
    stem: ReactNode;
    figures: FigureItem[];
    className?: string;
}) {
    const { below, aside, side, asideWidth } = splitFiguresByLayout(figures);
    if (aside.length === 0) {
        return (
            <div className={className}>
                {stem}
                <FigureStack figures={below} className="mt-1.5" />
            </div>
        );
    }
    const asideBlock = (
        <div className="shrink-0" data-figure-aside style={{ width: `${asideWidth}%`, minWidth: 110 }}>
            <FigureStack figures={aside} />
        </div>
    );
    return (
        <div className={className}>
            {/* flex-wrap + 题干最小宽度：容器窄到放不下两栏时，图自动落到题干下方 */}
            <div className="flex flex-wrap items-start gap-3">
                {side === "left" ? asideBlock : null}
                <div className="min-w-[52%] flex-1" data-question-text>
                    {stem}
                    <FigureStack figures={below} className="mt-1.5" />
                </div>
                {side === "right" ? asideBlock : null}
            </div>
        </div>
    );
}