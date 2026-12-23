import { useMemo } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { withHardBreaks } from "@/lib/print/hard-breaks";
import { splitChoiceOptions } from "@/lib/print/choice-options";
import { LEADING_OPTION, PAREN_HEAD_WITH_OPTIONS, textHasInlineOptions } from "@/lib/question/option-count";
import { cleanStemText, normalizeBracketSlot } from "@/lib/question/stem-text";
import { OptionGrid } from "@/components/question/option-grid";
import type { StructuredOption } from "@/components/question/structured-question";
import type { ChoiceColumns } from "@/lib/print/choice-options";

interface PrintQuestionTextProps {
    content: string;
    /** 选项快照（JSON 数组 [{label,text,imageUrl?}]）；有值且题干里没有选项行时按结构化渲染 */
    optionsJson?: string | null;
}

/** 解析 optionsJson 成结构化选项（在题干没选项行时兜底显示） */
function parseStructuredOptions(raw?: string | null): StructuredOption[] {
    if (!raw) return [];
    try {
        const v = JSON.parse(raw);
        if (!Array.isArray(v)) return [];
        return v
            .filter((entry): entry is { label: string; text: string; imageUrl?: string | null } => (
                typeof entry === "object" && entry !== null
                && typeof entry.label === "string" && typeof entry.text === "string"
            ))
            .map((entry) => ({ label: entry.label.trim(), text: entry.text.trim(), imageUrl: entry.imageUrl ?? null }))
            .filter((entry) => entry.label.length > 0 && entry.text.length > 0);
    } catch {
        return [];
    }
}

/** 题干文本里是否已含选项行（有就不要重复渲染 structures） */
function textHasOptionLines(text: string | null | undefined): boolean {
    const lines = (text ?? "").split("\n");
    return lines.some((line) => /^\s*([A-D])\s*[.．、)）]\s*/.test(line));
}

interface OptionImage { label: string; imageUrl: string }

function parseOptionImages(raw?: string | null): Record<string, string> {
    if (!raw) return {};
    try {
        const v = JSON.parse(raw);
        if (!Array.isArray(v)) return {};
        const out: Record<string, string> = {};
        for (const item of v as OptionImage[]) {
            if (item && typeof item.label === "string" && typeof item.imageUrl === "string" && item.imageUrl.startsWith("data:image")) {
                out[item.label] = item.imageUrl;
            }
        }
        return out;
    } catch {
        return {};
    }
}

/** 手机屏幕较窄时减半列数，打印和宽屏按估算的列数排 */
const COLUMN_CLASSES: Record<ChoiceColumns, string> = {
    4: "grid-cols-2 sm:grid-cols-4 print:grid-cols-4",
    2: "grid-cols-1 sm:grid-cols-2 print:grid-cols-2",
    1: "grid-cols-1",
};

/**
 * 打印用题干：逐行排列的选择题选项按长度横向排成多列，节省纸张；其余题目按原文渲染
 */
/**
 * 英语「（　）1. A. x B. y」形态：括号作答位 + 后面跟选项 → 每个小问一行。
 * 打印路径没有学科信息，所以按**结构**判断（用户 2026-11-20：别只认（）+数字）。
 */
export function englishParenLines(text: string): string[] | null {
    const lines = text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
    // 判据统一走 lib/question/option-count（2026-11-28 规则收口，避免同一特征多处不同步）
    const optionLines = lines.filter((line) => LEADING_OPTION.test(line)).length;
    // 同一行里挤了 ≥2 个选项（Markdown 会拆散，也要按每小问一行处理）
    if (optionLines < 2 && !textHasInlineOptions(lines)) return null;

    /* 小问头有两种形态，都要认：
         A.「（ ）1. xxx」括号 + 数字
         B.「( ) A.cook B.cleaner …」括号 + 选项字母（CbXnF7：每行一个独立小题，
           认不出来就会落到选项分栏逻辑，4 行合并成一组 A–D，预览只剩第一行） */
    const NUMBERED_HEAD = /^[（(]\s*[_＿\s]{0,8}[）)]\s*\d{1,2}\s*[.．、]/;
    const OPTION_HEAD = PAREN_HEAD_WITH_OPTIONS;
    if (!lines.some((line) => NUMBERED_HEAD.test(line) || OPTION_HEAD.test(line))) return null;

    const items: string[] = [];
    for (const line of lines) {
        const isHead = NUMBERED_HEAD.test(line) || OPTION_HEAD.test(line);
        const isOption = LEADING_OPTION.test(line);
        if (isHead) items.push(line);
        else if (isOption && items.length > 0) items[items.length - 1] += `\u3000\u3000${line}`;
        else items.push(line);
    }
    return items;
}

export function PrintQuestionText({ content, optionsJson }: PrintQuestionTextProps) {
    // 打印路径与详情页共用同一套括号作答位归一化（用户 2026-11-20 5n4KQi）：
    // 题号在前的「1. ( ) A. x B. y」若不先重排，这里的按行解析认不到小问起点，
    // 会退回整体选项拆栏，打印出来的排版和详情页不一致。
    const cleaned = useMemo(() => normalizeBracketSlot(cleanStemText(content)).text, [content]);
    const layout = useMemo(() => splitChoiceOptions(cleaned), [cleaned]);
    const optionImages = useMemo(() => parseOptionImages(optionsJson), [optionsJson]);
    // 英语括号题：每个小问一行（打印时也要这样，否则题干与选项会被拆成网格）
    const parenLines = englishParenLines(cleaned);
    if (parenLines) {
        return (
            <div className="text-sm leading-relaxed">
                {parenLines.map((line, index) => (
                    <div key={index} className="whitespace-pre-wrap break-words">{line}</div>
                ))}
            </div>
        );
    }
    // 题干里没有选项行、但 optionsJson 有结构化选项 → 题干 + OptionGrid（题库选择题快照）。
    // 必须放在 `if (!layout)` 之前：题干无选项行时 layout 为 null，会提前 return 丢失选项。
    const structuredOptions = parseStructuredOptions(optionsJson);
    if (structuredOptions.length > 0 && !textHasOptionLines(cleaned)) {
        return (
            <>
                {cleaned ? <MarkdownRenderer content={withHardBreaks(cleaned)} className="[&_p]:whitespace-pre-wrap" /> : null}
                <div className="my-2">
                    <OptionGrid options={structuredOptions} optionImages={parseOptionImages(optionsJson)} />
                </div>
            </>
        );
    }

    // 保留原换行：题干里靠换行分列的小题，不能被 Markdown 折叠成一行
    if (!layout) return <MarkdownRenderer content={withHardBreaks(cleaned)} className="[&_p]:whitespace-pre-wrap" />;

    return (
        <>
            {layout.stem && <MarkdownRenderer content={withHardBreaks(layout.stem)} className="[&_p]:whitespace-pre-wrap" />}
            <div className={`choice-options mb-3 grid gap-x-6 gap-y-1 ${COLUMN_CLASSES[layout.columns]}`}>
                {layout.options.map((option) => (
                    <div key={option.label} className="flex min-w-0 items-baseline gap-1.5">
                        <span className="shrink-0">{option.label}</span>
                        {optionImages[option.label.replace(/[.．、\s]/g, "")] ? (
                            <img src={optionImages[option.label.replace(/[.．、\s]/g, "")]} alt={`选项 ${option.label}`} className="max-h-24 w-auto" />
                        ) : null}
                        <MarkdownRenderer content={option.content} className="flex-1 [&_p]:mb-0" />
                    </div>
                ))}
            </div>
            {layout.after && <MarkdownRenderer content={withHardBreaks(layout.after)} className="[&_p]:whitespace-pre-wrap" />}
        </>
    );
}
