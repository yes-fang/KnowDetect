"use client";

import { AlertCircle, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { stripMathSource, stripUnderlineMarkup } from "@/lib/question/underline-markup";
import type { GradeResult } from "@/lib/review/types";

export interface GradeResultCardProps {
    result: GradeResult;
    /** 收起卡片 */
    onDismiss: () => void;
}

/** 复习单批改结果：逐题对错 + 掌握度回写摘要 */
export function GradeResultCard({ result, onDismiss }: GradeResultCardProps) {
    if (result.results.length === 0) return null;

    return (
        <Card className="gap-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-medium">批改结果</span>
                <span className="text-xs text-muted-foreground">
                    共 {result.results.length} 题 · 对{" "}
                    {result.results.filter((item) => item.correct).length} · 待核{" "}
                    {result.results.filter((item) => item.uncertain).length}
                </span>
                <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto h-8 text-xs"
                    onClick={onDismiss}
                >
                    收起
                </Button>
            </div>
            {result.unread && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                    照片里没识别到作答，可能是没拍到写字部分或太模糊，建议重拍
                </p>
            )}
            <div className="space-y-1.5">
                {result.results.map((item) => (
                    <div
                        key={item.label}
                        className="rounded-md border border-dashed px-2.5 py-1.5 text-[13px] leading-[1.6]"
                    >
                        <div className="flex items-center gap-1.5">
                            {item.uncertain ? (
                                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                            ) : item.correct ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            ) : (
                                <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                            )}
                            <span className="text-xs text-muted-foreground">{item.knowledgePoint}</span>
                            <span className="ml-auto text-xs text-muted-foreground">
                                {item.uncertain ? "待确认" : item.correct ? "对" : "错"}
                            </span>
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
                            {stripUnderlineMarkup(item.questionText).replace(/\s+/g, " ").slice(0, 60)}
                        </p>
                        <p className="mt-0.5">
                            学生：<span className={item.correct ? "text-emerald-700" : "text-destructive"}>{item.studentAnswer || "（空）"}</span>
                            {"　"}答案：<span className="text-muted-foreground">{stripMathSource(item.answerText).slice(0, 40)}</span>
                        </p>
                    </div>
                ))}
            </div>
            {result.updated.length > 0 && (
                <p className="text-xs text-muted-foreground">
                    已按批改结果更新掌握度：
                    {result.updated
                        .map((item) => `${item.knowledgePoint}${item.mastered ? "（已掌握）" : item.ok ? `（还差 ${item.remaining} 次）` : "（明天再推）"}`)
                        .join("；")}
                </p>
            )}
        </Card>
    );
}
