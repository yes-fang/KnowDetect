"use client";

/**
 * 选择题选项的并排渲染：1 行 4 个 / 2 行各 2 个 / 4 行各 1 个，三档由实测宽度决定。
 *
 * 关键点（用户 2026-11-15 明确要求）：
 *   1. 选项内部绝不折行 —— 放不下就整体降一档，而不是把字挤成两截；
 *   2. 不出现 3+1 这种参差布局 —— 只允许 4 / 2 / 1 三种列数；
 *   3. 宽度用真实字体实测（隐藏测量层量单行宽），不用字符数估算；
 *   4. 容器宽变化（窗口缩放、手机横竖屏）自动重新判定。
 */

import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import {
    OPTION_COLUMN_GAP_PX,
    chooseOptionColumns,
    maxColumnsForViewport,
    optionRequiresOwnRow,
} from "@/lib/question/option-columns";
import type { OptionColumns } from "@/lib/question/option-columns";
import type { StructuredOption } from "@/components/question/structured-question";

interface OptionGridProps {
    options: StructuredOption[];
    /** 外部传入的选项裁图（多题录入页手工框选的结果） */
    optionImages?: Record<string, string> | null;
}

/** 隐藏测量层：与真实选项同样的字号，nowrap 量出单行宽度 */
const measureLayerStyle: CSSProperties = {
    position: "absolute",
    visibility: "hidden",
    pointerEvents: "none",
    left: -9999,
    top: 0,
    display: "flex",
    flexDirection: "column",
    fontSize: "0.875rem",
    lineHeight: 1.5,
    whiteSpace: "nowrap",
};

export function OptionGrid({ options, optionImages }: OptionGridProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const measureRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLUListElement>(null);
    const [columns, setColumns] = useState<OptionColumns>(1);

    // 含图片 / 表格 / 选项裁图的，只能独占整行
    const forceSingle = options.some((option) =>
        optionRequiresOwnRow(option.text, Boolean(option.imageUrl ?? optionImages?.[option.label])),
    );

    useLayoutEffect(() => {
        if (forceSingle) return;
        const container = containerRef.current;
        const measure = measureRef.current;
        if (!container || !measure) return;

        const recompute = () => {
            const items = measure.querySelectorAll<HTMLElement>("[data-measure-option]");
            const widths: number[] = [];
            items.forEach((item) => {
                widths.push(item.getBoundingClientRect().width);
            });
            // 3 个选项里有过长项（英文句子常 20+ 字符）时按 2 列排：A/B 一行、C 单独一行（KPCcEd/KPCcCd）
            const hasLongOption = options.length === 3 && options.some((option) => option.text.length > 16);
            const maxColumns = hasLongOption ? 2 : maxColumnsForViewport(window.innerWidth);
            // ul 自带 paddingLeft: 3ch（给小题号让位）→ 可用宽度必须减掉它。
            // 不减会出现「判定 4 列刚好放下、实际每列少 27px」→ nowrap 文本撑出横向滚动条（Dkdgr8 用户实测）
            const list = listRef.current;
            const padLeft = list ? parseFloat(getComputedStyle(list).paddingLeft) || 0 : 0;
            const available = Math.max(0, container.clientWidth - padLeft);
            // 按每个选项的实际宽度逐行判定（A+B 单独能量就排 2+1 / 2+2，而不是最宽 × 列数）
            const planned = chooseOptionColumns(widths, available, maxColumns);
            // 任何一项比"列宽"还宽时降为单列，否则 nowrap 会撑出横向滚动条（Dkdgr8）
            const gap = OPTION_COLUMN_GAP_PX;
            const columnWidth = Math.floor((available - gap * (planned - 1)) / Math.max(1, planned));
            const fits = planned === 1 || widths.every((width) => width <= columnWidth);
            setColumns(fits ? planned : 1);
        };

        // 首帧放进 rAF：避免在 effect 体内同步 setState 触发级联渲染（eslint react-hooks/set-state-in-effect）
        const raf = requestAnimationFrame(recompute);
        let observer: ResizeObserver | null = null;
        if (typeof ResizeObserver !== "undefined") {
            observer = new ResizeObserver(recompute);
            observer.observe(container);
        }
        window.addEventListener("resize", recompute);
        return () => {
            cancelAnimationFrame(raf);
            observer?.disconnect();
            window.removeEventListener("resize", recompute);
        };
    }, [forceSingle, options]);

    // 含图片/表格的选项强制单列；其余用实测判定结果
    const effectiveColumns: OptionColumns = forceSingle ? 1 : columns;
    // 多列时锁定单行；单列允许正常折行
    const singleLine = effectiveColumns > 1;

    return (
        <div ref={containerRef} className="relative mt-1.5">
            {/* 用 ul/li 而不是 div：保留列表语义（读屏能念出「选项列表，共 4 项」），
                网格只负责排布。历史上测试也断言过 <li>，别为了排版丢掉语义。 */}
            <ul
                ref={listRef}
                style={{
                    // 固定缩进 3 个字符宽，且不可能越过行首的小题号（用户 2026-11-20 5tSQVs/4RtjGP）
                    paddingLeft: "3ch",
                    display: "grid",
                    gridTemplateColumns: `repeat(${effectiveColumns}, minmax(0, 1fr))`,
                    gap: `10px ${OPTION_COLUMN_GAP_PX}px`,
                    listStyle: "none",
                    // 只清零其它三边，保留 paddingLeft 的固定缩进（padding:0 会把它覆盖掉）
                    paddingTop: 0,
                    paddingRight: 0,
                    paddingBottom: 0,
                    margin: 0,
                }}
            >
                {options.map((option) => {
                    const image = option.imageUrl ?? optionImages?.[option.label];
                    return (
                        <li key={option.label} className="flex min-w-0 items-start gap-1.5 text-sm leading-relaxed">
                            <span className="shrink-0 font-semibold">{option.label}.</span>
                            <span className="min-w-0 flex-1 [&_.markdown-content]:mb-0" style={singleLine ? { whiteSpace: "nowrap" } : undefined}>
                                {image ? (
                                    <img src={image} alt={`选项 ${option.label}`} className="block max-h-24 w-auto rounded border bg-white" />
                                ) : (
                                    <MarkdownRenderer content={option.text} className="text-sm" />
                                )}
                            </span>
                        </li>
                    );
                })}
            </ul>

            {/* 测量层：不可见，只用来量单行宽度 */}
            <div ref={measureRef} aria-hidden style={measureLayerStyle}>
                {options.map((option) => (
                    <span key={option.label} data-measure-option style={{ display: "inline-block" }}>
                        {option.label}. {option.text}
                    </span>
                ))}
            </div>
        </div>
    );
}