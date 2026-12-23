"use client";

/**
 * 纯文本题干 + 结构化选项（排版规范 v1.0 收口组件）。
 *
 * 背景（规范 v1.0，2026-12-15）：
 *   校准页预览（batch-question-preview）、多题录入草稿卡（draft-item-card）历史用
 *   `<p className="whitespace-pre-*">` 直接输出题干文本，选项 `A.\nB.\nC.` 被换行符
 *   拆成「一行一个」，与详情页（StructuredQuestion → OptionGrid 三档网格）不一致。
 *
 * 为什么不能直接把这两处换成 StructuredQuestion：
 *   用户 2026-11-27 明确要求「预览不用 Markdown 渲染题干」——Markdown 块级 p margin 会把
 *   短题干撑到两倍高，打印感全丢。所以这里**题干文本段保持纯文本紧凑**（whitespace-pre-wrap），
 *   只有**检测到选项组**时才把选项段交给共享的 OptionGrid 走三档网格。
 *
 * 判据收口：选项识别统一走 option-parser 的 splitOptionGroups（行首 A./B．/(A) 等，字母递增≥2 才成组）。
 *   识别不出选项 → 完全退回纯文本（不误拆正文），与旧行为一致。
 */
import { OptionGrid } from "@/components/question/option-grid";
import { splitOptionGroups } from "@/lib/question/option-parser";

interface PlainStemWithOptionsProps {
    text: string;
    className?: string;
    /** 选项裁图（多题录入页手工框选），有则选项用图显示 */
    optionImages?: Record<string, string> | null;
}

export function PlainStemWithOptions({ text, className, optionImages }: PlainStemWithOptionsProps) {
    const segments = splitOptionGroups(text);
    const hasOptions = segments.some((segment) => segment.type === "options");

    // 没有可识别选项组 → 纯文本直出（保持紧凑，不撑高）
    if (!hasOptions) {
        return <div className={`whitespace-pre-wrap break-words ${className ?? ""}`}>{text}</div>;
    }

    // 有选项组 → 文本段纯文本、选项段走共享 OptionGrid（与其他入口同一套三档排版）
    return (
        <div className={className}>
            {segments.map((segment, index) =>
                segment.type === "text" ? (
                    <div key={`text-${index}`} className="whitespace-pre-wrap break-words">
                        {segment.text}
                    </div>
                ) : (
                    <OptionGrid key={`options-${index}`} options={segment.options} optionImages={optionImages} />
                ),
            )}
        </div>
    );
}