"use client";

import { useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";

/** 提案里可被 AI 改的字段；知识点在旧数据里可能是 JSON 字符串 */
export type AssistantPatch = {
    analysis?: string;
    answerText?: string;
    questionText?: string;
    knowledgePoints?: string[] | string;
};

export type AssistantField = keyof AssistantPatch;

/** 字段的中文名 */
export const FIELD_LABEL: Record<AssistantField, string> = {
    analysis: "解析",
    answerText: "参考答案",
    questionText: "题干",
    knowledgePoints: "知识点",
};

/** 知识点字段兼容「字符串数组」与「JSON 字符串」两种历史形态 */
export function toTagList(value: string[] | string | undefined | null): string[] {
    if (Array.isArray(value)) return value.filter((tag) => typeof tag === "string" && tag.trim());
    if (typeof value !== "string" || !value.trim()) return [];
    try {
        const parsed: unknown = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === "string" && Boolean(tag.trim())) : [];
    } catch {
        return [];
    }
}

/** 文本按行做差集：before 有、after 没有的算删除，反之算新增 */
function lineDiff(before: string, after: string) {
    const toLines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);
    const beforeLines = toLines(before);
    const afterLines = toLines(after);
    const beforeSet = new Set(beforeLines);
    const afterSet = new Set(afterLines);
    return {
        removed: beforeLines.filter((line) => !afterSet.has(line)),
        added: afterLines.filter((line) => !beforeSet.has(line)),
    };
}

interface AssistantProposalProps {
    /** 第几条 / 共几条，让家长知道还有没有别的改动 */
    index: number;
    total: number;
    field: AssistantField;
    value: string | string[];
    /** 这个字段的现值：算「改了什么」，也是撤销快照 */
    before: string | string[] | undefined;
    applying: boolean;
    onApply: () => void;
    onSkip: () => void;
}

/**
 * 单字段改动提案：红删绿增对照 + 单独应用。
 * AI 助手会直接改错题本里的解析/答案，家长必须先看见改动再点应用。
 */
export function AssistantProposal({ index, total, field, value, before, applying, onApply, onSkip }: AssistantProposalProps) {
    const [collapsed, setCollapsed] = useState(false);
    const label = FIELD_LABEL[field] ?? field;

    if (field === "knowledgePoints") {
        const next = toTagList(value as string[] | string);
        const prev = toTagList(before as string[] | string | undefined);
        const added = next.filter((tag) => !prev.includes(tag));
        const removed = prev.filter((tag) => !next.includes(tag));
        return (
            <div className="rounded-lg border border-primary/40 bg-background" role="group" aria-label={`提案 ${index}/${total}：${label}`}>
                <div className="flex items-center gap-2 border-b bg-primary/5 px-2 py-1.5 text-[11px] font-medium">
                    <span>
                        提案 {index}/{total}
                    </span>
                    <span className="font-normal text-muted-foreground">{label}</span>
                    <span className="ml-auto font-normal text-muted-foreground">+{added.length} / −{removed.length}</span>
                </div>
                <div className="flex flex-wrap gap-1 px-2 py-2">
                    {removed.map((tag) => (
                        <span key={`r-${tag}`} className="rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive line-through">
                            {tag}
                        </span>
                    ))}
                    {added.map((tag) => (
                        <span key={`a-${tag}`} className="rounded bg-success/10 px-1.5 py-0.5 text-[11px] text-success">
                            + {tag}
                        </span>
                    ))}
                    {added.length === 0 && removed.length === 0 && (
                        <span className="text-[11px] text-muted-foreground">没有变化</span>
                    )}
                </div>
                <div className="flex items-center gap-2 border-t px-2 py-1.5">
                    <span className="mr-auto text-[11px] text-muted-foreground">只改这道题</span>
                    <button
                        type="button"
                        onClick={onApply}
                        disabled={applying}
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
                    >
                        <Check className="h-3 w-3" />
                        {applying ? "写入中…" : "应用"}
                    </button>
                    <button type="button" onClick={onSkip} className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px]">
                        <X className="h-3 w-3" />
                        忽略
                    </button>
                </div>
            </div>
        );
    }

    const nextText = typeof value === "string" ? value : "";
    const beforeText = typeof before === "string" ? before : "";
    const { removed, added } = lineDiff(beforeText, nextText);

    return (
        <div className="rounded-lg border border-primary/40 bg-background" role="group" aria-label={`提案 ${index}/${total}：${label}`}>
            <button
                type="button"
                onClick={() => setCollapsed((prev) => !prev)}
                aria-expanded={!collapsed}
                className="flex w-full items-center gap-2 border-b bg-primary/5 px-2 py-1.5 text-left text-[11px] font-medium"
            >
                <span>
                    提案 {index}/{total}
                </span>
                <span className="font-normal text-muted-foreground">{label}</span>
                <span className="ml-auto font-normal text-muted-foreground">
                    {removed.length ? `替换 ${removed.length} 段` : `新增 ${added.length} 段`}
                </span>
                <ChevronDown className={`h-3 w-3 transition-transform ${collapsed ? "-rotate-90" : ""}`} />
            </button>

            {!collapsed && (
                <div className="space-y-0.5 px-2 py-1.5 text-[12px] leading-relaxed">
                    {removed.slice(0, 6).map((line, i) => (
                        <p key={`d-${i}`} className="flex gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-destructive">
                            <span aria-hidden>−</span>
                            <span>{line}</span>
                        </p>
                    ))}
                    {removed.length > 6 && <p className="px-1.5 text-[11px] text-muted-foreground">还有 {removed.length - 6} 行未展开</p>}
                    {added.slice(0, 6).map((line, i) => (
                        <p key={`a-${i}`} className="flex gap-1 rounded bg-success/10 px-1.5 py-0.5 text-success">
                            <span aria-hidden>+</span>
                            <span>{line}</span>
                        </p>
                    ))}
                    {added.length > 6 && <p className="px-1.5 text-[11px] text-muted-foreground">还有 {added.length - 6} 行未展开</p>}
                    {removed.length === 0 && added.length === 0 && (
                        <p className="text-[11px] text-muted-foreground">内容没有变化</p>
                    )}
                </div>
            )}

            <div className="flex items-center gap-2 border-t px-2 py-1.5">
                <span className="mr-auto text-[11px] text-muted-foreground">原句不算错时也可以先忽略</span>
                <button
                    type="button"
                    onClick={onApply}
                    disabled={applying}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
                >
                    <Check className="h-3 w-3" />
                    {applying ? "写入中…" : "应用"}
                </button>
                <button type="button" onClick={onSkip} className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px]">
                    <X className="h-3 w-3" />
                    忽略
                </button>
            </div>
        </div>
    );
}
