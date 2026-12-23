"use client";

import { BookOpen, Lightbulb, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { Notebook } from "@/types/api";

/**
 * 录入错题页右侧栏（2026-11-13 按手绘布局重排）：
 *   ① 识别范围：学科（目标错题本）+ 年级/学期，带说明
 *   ② 识别小贴士：4 条可操作建议
 * 桌面大屏（xl）才显示；手机上折叠到主区下方。
 */
export interface GradeSuggestion {
    suggestion: string | null;
    confidence: number;
    reason: string;
}

export interface ImportRightRailProps {
    notebooks: Notebook[];
    notebookId: string;
    onNotebookChange: (id: string) => void;
    grade: string;
    onGradeChange: (value: string) => void;
    suggestion: GradeSuggestion | null;
    onAdoptGrade: (value: string) => void;
}

const TIPS = [
    "只框选题目区域，避开页眉页脚与广告",
    "图片清晰、公式完整，识别更准确",
    "选好年级学期，可自动匹配知识点与单元",
    "识别后可逐题改判、补答案、重切配图",
];

export function ImportRightRail({
    notebooks,
    notebookId,
    onNotebookChange,
    grade,
    onGradeChange,
    suggestion,
    onAdoptGrade,
}: ImportRightRailProps) {
    const adoptable = suggestion?.suggestion && suggestion.suggestion !== grade && suggestion.confidence >= 0.45;
    return (
        <aside className="space-y-4">
            <Card className="rounded-2xl shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                <CardContent className="space-y-3 p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                        <span className="grid h-6 w-6 place-items-center rounded-md bg-primary/10 text-primary">
                            <BookOpen className="h-3.5 w-3.5" />
                        </span>
                        识别范围
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="target-notebook" className="text-xs font-medium text-muted-foreground">
                            学段学科（课程）<span className="text-destructive">*</span>
                        </label>
                        <select
                            id="target-notebook"
                            value={notebookId}
                            onChange={(event) => onNotebookChange(event.target.value)}
                            className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                            title="不指定时按识别结果自动归入对应学科"
                        >
                            <option value="">不指定（自动归入学科）</option>
                            {notebooks.map((notebook) => (
                                <option key={notebook.id} value={notebook.id}>
                                    {notebook.name}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="grade-semester" className="text-xs font-medium text-muted-foreground">
                            年级 / 学期（可选）
                        </label>
                        <input
                            id="grade-semester"
                            value={grade}
                            onChange={(event) => onGradeChange(event.target.value)}
                            placeholder="如：四年级上册"
                            className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                        />
                        {adoptable && suggestion?.suggestion && (
                            <div className="rounded-lg border border-dashed bg-muted/30 p-2">
                                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                    <Sparkles className="h-3.5 w-3.5" />
                                    建议：{suggestion.suggestion}（{Math.round(suggestion.confidence * 100)}%）
                                </p>
                                <p className="mt-0.5 text-[11px] text-muted-foreground">{suggestion.reason}</p>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="mt-2 h-7 px-2 text-xs"
                                    onClick={() => onAdoptGrade(suggestion.suggestion!)}
                                >
                                    采用建议
                                </Button>
                            </div>
                        )}
                    </div>

                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                        选定学科后识别结果直接归入该错题本；不指定则按内容自动判断。
                    </p>
                </CardContent>
            </Card>

            <Card className="rounded-2xl shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                <CardContent className="space-y-2 p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                        <span className="grid h-6 w-6 place-items-center rounded-md bg-amber-500/15 text-amber-600">
                            <Lightbulb className="h-3.5 w-3.5" />
                        </span>
                        识别小贴士
                    </div>
                    <ul className="space-y-1.5">
                        {TIPS.map((tip) => (
                            <li key={tip} className="flex gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                                <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-primary/60" />
                                {tip}
                            </li>
                        ))}
                    </ul>
                </CardContent>
            </Card>
        </aside>
    );
}
