"use client";

import { useState } from "react";
import { ChevronDown, Crosshair } from "lucide-react";

interface AssistantContextProps {
    shortId?: string | null;
    subjectName?: string | null;
    gradeSemester?: string | null;
    questionType?: string | null;
    questionText: string;
    /** 孩子的作答 */
    wrongAnswerText?: string | null;
    /** 参考答案（未展开时也读得到，方便对照） */
    answerText?: string | null;
    /** 跳到页面上「解析」那张卡片 */
    onLocateAnalysis?: () => void;
}

/**
 * 会话顶部的「当前题」上下文条：长对话里防止串题。
 * 只读展示，不改数据；题干默认 3 行，可展开。
 */
export function AssistantContext({
    shortId,
    subjectName,
    gradeSemester,
    questionType,
    questionText,
    wrongAnswerText,
    answerText,
    onLocateAnalysis,
}: AssistantContextProps) {
    const [expanded, setExpanded] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const meta = [subjectName, gradeSemester, questionType].filter(Boolean).join(" · ");

    return (
        <div className="border-b bg-muted/40">
            <div className="flex items-center gap-2 px-3 py-1.5 text-[11px] text-muted-foreground">
                {shortId && <span className="rounded border bg-background px-1 font-mono text-[11px]">{shortId}</span>}
                <span className="truncate">{meta}</span>
                <button
                    type="button"
                    onClick={() => setCollapsed((prev) => !prev)}
                    className="ml-auto shrink-0 underline-offset-2 hover:underline"
                    aria-expanded={!collapsed}
                >
                    {collapsed ? "展开上下文" : "收起上下文"}
                </button>
            </div>

            {!collapsed && (
                <>
                    <p
                        className={`px-3 text-[12.5px] leading-relaxed text-foreground/90 ${
                            expanded ? "" : "line-clamp-3"
                        }`}
                    >
                        {questionText || "（这道题没有题干文本，可看原图）"}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5">
                        <button
                            type="button"
                            onClick={() => setExpanded((prev) => !prev)}
                            className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                            aria-expanded={expanded}
                        >
                            {expanded ? "收起题干" : "展开全文"}
                            <ChevronDown className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`} />
                        </button>
                        {wrongAnswerText && (
                            <span className="rounded border bg-background px-1.5 py-0.5 text-[11px]">
                                他的答案 <b className="text-destructive">{wrongAnswerText.slice(0, 24)}</b>
                            </span>
                        )}
                        {answerText && (
                            <span className="rounded border bg-background px-1.5 py-0.5 text-[11px]">
                                正确答案 <b className="text-success">{answerText.slice(0, 24)}</b>
                            </span>
                        )}
                        {onLocateAnalysis && (
                            <button
                                type="button"
                                onClick={onLocateAnalysis}
                                className="ml-auto inline-flex items-center gap-0.5 rounded border border-primary/30 bg-background px-1.5 py-0.5 text-[11px] text-primary hover:bg-primary/5"
                            >
                                <Crosshair className="h-3 w-3" />
                                定位到解析
                            </button>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
