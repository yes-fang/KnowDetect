"use client";

import Link from "next/link";
import { AlertCircle, BookOpen, CheckCircle2, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { TodayItem } from "@/lib/review/types";

export interface ReviewItemCardProps {
    item: TodayItem;
    /** 已生成的讲解正文；未生成过为 undefined */
    explainText: string | undefined;
    isExplainLoading: boolean;
    examplesOpen: boolean;
    /** 该知识点的自评请求是否进行中 */
    feedbackLoading: boolean;
    onShowExplain: () => void;
    onToggleExamples: () => void;
    onFeedback: (ok: boolean) => void;
}

/** 今日推送的单个知识点：讲解 + 典型错题回顾 + 自评 */
export function ReviewItemCard({
    item,
    explainText: text,
    isExplainLoading,
    examplesOpen,
    feedbackLoading,
    onShowExplain,
    onToggleExamples,
    onFeedback,
}: ReviewItemCardProps) {
    return (
        <Card className="gap-2 p-3 md:p-4">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-medium">{item.knowledgePoint}</span>
                {item.subjectKey && (
                    <Badge variant="outline" className="text-[11px] font-normal">
                        {item.subjectKey}
                    </Badge>
                )}
                <span className="text-xs text-muted-foreground">{item.errorCount} 道错题</span>
                <span className="ml-auto text-xs text-muted-foreground">已自评懂了 {item.selfOkStreak}/2</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <Button
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={onShowExplain}
                    disabled={isExplainLoading}
                >
                    {isExplainLoading ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                        <BookOpen className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    {text ? "收起讲解" : "看讲解"}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 text-muted-foreground"
                    onClick={onToggleExamples}
                >
                    {examplesOpen ? <ChevronUp className="mr-1 h-3.5 w-3.5" /> : <ChevronDown className="mr-1 h-3.5 w-3.5" />}
                    典型错题（{item.examples.length}）
                </Button>
            </div>

            {text && (
                <div className="whitespace-pre-wrap rounded-md border bg-muted/30 px-3 py-2 text-[13px] leading-[1.7]">
                    {text}
                </div>
            )}

            {examplesOpen && (
                <div className="space-y-2">
                    {item.examples.length === 0 && (
                        <p className="text-xs text-muted-foreground">这个知识点下暂时没有可回看的错题</p>
                    )}
                    {item.examples.map((example) => (
                        <div key={example.id} className="rounded-md border border-dashed px-3 py-2">
                            {/* 有些错题 AI 只抓到「第23题」这种题号，内容还在原图里：
                                明确提示并给原题链接，避免看起来像「只有答案没有题干」 */}
                            {(example.questionText ?? "").trim().length < 10 && (
                                <p className="mb-1 text-[11px] text-amber-600 dark:text-amber-400">
                                    这题只识别到题号，题干内容请看原题
                                </p>
                            )}
                            {/* 题干/答案里带 $...$ 公式：必须走 MarkdownRenderer，
                                且不能按字数截断（截断会把公式切成半截导致渲染失败、露出 \times 这种源码） */}
                            <MarkdownRenderer
                                content={example.questionText}
                                className="max-h-40 overflow-auto text-[13px] leading-[1.6]"
                            />
                            {example.answerText && (
                                <div className="mt-1.5 border-l-2 border-emerald-500/40 pl-2">
                                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400">正确答案</span>
                                    <MarkdownRenderer
                                        content={example.answerText}
                                        className="max-h-32 overflow-auto text-[13px] leading-[1.6] text-emerald-700 dark:text-emerald-400"
                                    />
                                </div>
                            )}
                            {example.wrongAnswerText && (
                                <div className="mt-1 border-l-2 border-destructive/40 pl-2">
                                    <span className="text-[11px] text-destructive">当时作答</span>
                                    <MarkdownRenderer
                                        content={example.wrongAnswerText}
                                        className="max-h-32 overflow-auto text-[13px] leading-[1.6] text-destructive"
                                    />
                                </div>
                            )}
                            <Link
                                href={`/error-items/${example.id}`}
                                className="mt-1 inline-block text-[11px] text-primary underline-offset-2 hover:underline"
                            >
                                看原题（含原图）→
                            </Link>
                        </div>
                    ))}
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                <Button
                    size="sm"
                    className="h-9"
                    onClick={() => onFeedback(true)}
                    disabled={feedbackLoading}
                >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" />
                    懂了
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    className="h-9"
                    onClick={() => onFeedback(false)}
                    disabled={feedbackLoading}
                >
                    <AlertCircle className="mr-1.5 h-4 w-4" />
                    还没懂
                </Button>
                <span className="ml-auto text-xs text-muted-foreground">
                    讲解看懂了点「懂了」，连续 2 次且不再错才算掌握
                </span>
            </div>
        </Card>
    );
}
