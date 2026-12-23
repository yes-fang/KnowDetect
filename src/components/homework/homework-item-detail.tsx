"use client";

import { useState } from "react";
import type { RefObject } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ImageIcon, Loader2, Pencil, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { HomeworkItemEditForm } from "@/components/homework/homework-item-edit-form";
import { VERDICT_META } from "@/lib/homework/verdict-meta";
import { compareAnswerParts, countMismatch, shouldShowParts } from "@/lib/answer-parts";
import { cn } from "@/lib/utils";
import type { HomeworkDetailActions, HomeworkItem } from "@/lib/homework/types";

export interface HomeworkItemDetailProps {
    /** 当前打开的题；列表为空时为 null（右栏显示「没有识别到题目」） */
    item: HomeworkItem | null;
    index: number;
    totalCount: number;
    /** 还没批的页数，用于空状态里提示是不是模型超时 */
    missingPageCount: number;
    sectionRef: RefObject<HTMLElement | null>;
    actions: HomeworkDetailActions;
    onPreview: (itemId: string) => void;
    onPrev: () => void;
    onNext: () => void;
}

/** 右栏：题目详情（判定 / 一键改判 / 题干 / 他的答案 / 正确答案 / 解析 / 上下题） */
export function HomeworkItemDetail({
    item,
    index,
    totalCount,
    missingPageCount,
    sectionRef,
    actions,
    onPreview,
    onPrev,
    onNext,
}: HomeworkItemDetailProps) {
    /** AI 助手输入框：家长/学生原话描述「这题哪里解析错了」 */
    const [assistantMsg, setAssistantMsg] = useState("");
    const meta = item ? (VERDICT_META[item.verdict] ?? VERDICT_META.unknown) : VERDICT_META.unknown;

    // 语文填空这类一题多空：逐空比对，写错的那一空标红圈出来，家长扫一眼就能核对
    // 纯字符串运算，很便宜，不用 useMemo（eslint 的 preserve-manual-memoization 也不允许依赖可选对象）
    const answerParts = compareAnswerParts(item?.answerText, item?.studentAnswer, { answerMode: item?.answerMode });
    const showParts = shouldShowParts(answerParts);
    const mismatchCount = countMismatch(answerParts);

    return (
        <section ref={sectionRef} className="min-w-0 md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-1">
            {item ? (
                <Card className="space-y-3 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-muted-foreground">
                            题目 {index + 1} / 共 {totalCount} 题
                        </div>
                        <div className="flex items-center gap-2">
                            <div className={cn("flex items-center gap-1.5 text-xs font-medium", meta.className)}>
                                <meta.icon className="h-4 w-4" />
                                判定：{meta.label}
                                <span className="font-normal text-muted-foreground">置信 {item.confidence.toFixed(2)}</span>
                            </div>
                            {item.confirmed ? (
                                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={actions.confirming} onClick={() => void actions.unconfirm()}>
                                    取消入库
                                </Button>
                            ) : null}
                        </div>
                    </div>

                    {/* 一键判定：点一下就改，不用打开「纠错」面板 */}
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="mr-0.5 text-xs text-muted-foreground">改判定</span>
                        {(["correct", "wrong", "unknown"] as const).map((value) => {
                            const isActive = item.verdict === value;
                            const tint = value === "correct"
                                ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                : value === "wrong"
                                    ? "border-destructive/60 bg-destructive/10 text-destructive"
                                    : "border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-400";
                            return (
                                <Button
                                    key={value}
                                    size="sm"
                                    variant="outline"
                                    disabled={item.confirmed || actions.switchingVerdict}
                                    className={cn("h-9 whitespace-nowrap px-3 text-xs md:h-8 md:px-2.5 md:text-[13px]", isActive && tint)}
                                    onClick={() => void actions.quickVerdict(value)}
                                >
                                    {actions.switchingVerdict && isActive ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                                    {VERDICT_META[value].label}
                                    {isActive ? " ✓" : ""}
                                </Button>
                            );
                        })}
                        {item.confirmed && (
                            item.errorItemId ? (
                                <Link
                                    href={`/error-items/${item.errorItemId}`}
                                    className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                                >
                                    已入库，去错题本改这道题 →
                                </Link>
                            ) : (
                                <span className="text-xs text-muted-foreground">已入库，要改请到错题本</span>
                            )
                        )}
                    </div>

                    {actions.editingId === item.id ? (
                        <HomeworkItemEditForm
                            draft={actions.draft}
                            savingEdit={actions.savingEdit}
                            onUpdateDraft={actions.updateDraft}
                            onCancel={actions.cancelEdit}
                            onSave={actions.saveEdit}
                        />
                    ) : (
                        <>
                            {/* 题干：压掉 Markdown 段落的默认外边距，否则与下面的答案条之间会出现 50px 空带 */}
                            {item.groupStem && (
                                <div className="mb-1.5 rounded-md border border-dashed border-muted bg-muted/30 px-2.5 py-1">
                                    <p className="text-[13px] leading-relaxed text-muted-foreground">{item.groupStem}</p>
                                </div>
                            )}
                            {item.questionText ? (
                                <div className="[&_p]:my-0 [&_p]:mb-0.5">
                                    <MarkdownRenderer content={item.questionText} className="text-base leading-relaxed" />
                                </div>
                            ) : (
                                <p className="text-base leading-relaxed">（题干未识别，请点「原图」查看原卷）</p>
                            )}
                            {/* 学生答案紧跟题干下方：多空的题逐空比对，写错的那一空标红圈出来 */}
                            <div
                                className={
                                    showParts
                                        ? "rounded-md border border-border bg-[#f8fafc] px-2.5 py-1.5 text-[13px] dark:bg-muted/40"
                                        : item.verdict === "wrong"
                                            ? "rounded-md border border-destructive/50 bg-destructive/5 px-2.5 py-1.5 text-[13px] text-destructive"
                                            : item.verdict === "correct"
                                                ? "rounded-md border border-emerald-500/50 bg-emerald-500/5 px-2.5 py-1.5 text-[13px] text-emerald-700 dark:text-emerald-400"
                                                : "rounded-md border border-border bg-[#f8fafc] px-2.5 py-1.5 text-[13px] text-muted-foreground dark:bg-muted/40"
                                }
                            >
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="mr-1 whitespace-nowrap text-xs text-muted-foreground">他的答案</span>
                                    {!item.studentAnswer && <span className="font-medium">（未作答/未识别）</span>}
                                    {item.studentAnswer && !showParts && (
                                        <span className="font-medium">
                                            <MarkdownRenderer content={item.studentAnswer} className="inline font-medium" />
                                        </span>
                                    )}
                                    {item.studentAnswer && showParts && answerParts.map((part, partIndex) => (
                                        <span key={`${part.text}-${partIndex}`} className="inline-flex items-baseline gap-1">
                                            {part.label && <span className="text-xs text-muted-foreground">{part.label}：</span>}
                                            <span
                                                className={
                                                    part.status === "mismatch"
                                                        ? "rounded-full px-1.5 font-medium text-destructive ring-1 ring-destructive/70"
                                                        : part.status === "match"
                                                            ? "font-medium"
                                                            : "font-medium text-muted-foreground"
                                                }
                                                title={
                                                    part.status === "mismatch"
                                                        ? `正确答案：${part.expected ?? "（对不上）"}`
                                                        : part.status === "match"
                                                            ? "与答案一致"
                                                            : "无法自动对齐，请人工核对"
                                                }
                                            >
                                                {part.text}
                                            </span>
                                        </span>
                                    ))}
                                    {!showParts && item.verdict === "wrong" && <Badge variant="destructive" className="ml-1 align-middle">答错</Badge>}
                                    {!showParts && item.verdict === "correct" && <Badge className="ml-1 align-middle">答对</Badge>}
                                </div>
                                {showParts && (
                                    <div className="mt-1 text-xs text-muted-foreground">
                                        共 {answerParts.length} 空
                                        {mismatchCount > 0 ? `，其中 ${mismatchCount} 空与答案不同（红圈）` : "，逐空都能对上"}
                                    </div>
                                )}
                                {showParts && mismatchCount > 0 && item.verdict === "correct" && (
                                    <div className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                                        ⚠ 与「判定：答对」冲突 — 可能是学生写的错别字被识成了正确写法，请点「原图」核对这几空
                                    </div>
                                )}
                            </div>
                            {item.verdict === "unknown" && (
                                <p className="text-xs text-amber-600 dark:text-amber-400">
                                    {item.analysis?.includes("【识别不全】")
                                        ? item.analysis.slice(item.analysis.indexOf("【识别不全】")).split("\n")[0]
                                        : item.studentAnswer
                                            ? "存疑原因：看图 / 语音 / 阅读类题目不自动判定对错，请点「原图」对照老师批改"
                                            : "存疑原因：未读到学生作答，请点「原图」核对后用「纠错」标记对错"}
                                </p>
                            )}

                            <div>
                                <div className="mb-1 text-[13px] font-medium">答案</div>
                                {/* 他的答案已经放到题干上方，这里只留正确答案（绿框）方便对照 */}
                                <div className="rounded-md border border-border bg-[#f8fafc] p-2.5 dark:bg-muted/40">
                                    <div className="flex flex-wrap items-baseline gap-2 text-[13px] leading-[1.55]">
                                        <span className="text-[11px] font-semibold text-emerald-700/80 dark:text-emerald-400/80">正确答案</span>
                                        {item.answerText ? (
                                            <MarkdownRenderer content={item.answerText} className="font-medium" />
                                        ) : (
                                            <span className="font-medium">—</span>
                                        )}
                                    </div>
                                </div>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <Button size="sm" variant="outline" onClick={() => onPreview(item.id)}>
                                        <ImageIcon className="mr-1.5 h-4 w-4" />
                                        原图
                                    </Button>
                                    <Button size="sm" variant="outline" onClick={() => actions.startEdit(item)}>
                                        <Pencil className="mr-1.5 h-4 w-4" />
                                        纠错
                                    </Button>
                                    {item.subjectKey && <Badge variant="outline">{item.subjectKey}</Badge>}
                                    {item.confirmed && <Badge variant="secondary">已入库</Badge>}
                                </div>
                            </div>

                            {/* 解析：判对/判错都能看、都能重算（判对默认不自动生成，省额度） */}
                            {item.id ? (
                                <div>
                                    <div className="mb-1 flex items-center justify-between gap-2">
                                        <span className="text-[13px] font-medium">解析</span>
                                        {item.analysis ? (
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                className="h-7 whitespace-nowrap px-2 text-xs text-muted-foreground"
                                                disabled={actions.generatingAnalysis}
                                                onClick={() => void actions.reanalyze(item.id, "上一次的解析有误，请重新完整解析一遍")}
                                            >
                                                {actions.generatingAnalysis ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                                                重算解析
                                            </Button>
                                        ) : (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-7 whitespace-nowrap px-2 text-xs"
                                                disabled={actions.generatingAnalysis}
                                                onClick={() => void actions.generateAnalysis(item.id)}
                                            >
                                                {actions.generatingAnalysis ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                                                {actions.generatingAnalysis ? "生成中…" : "生成解析"}
                                            </Button>
                                        )}
                                    </div>
                                    {item.analysis ? (
                                        <div className="rounded-md border border-border bg-[#f8fafc] p-2.5 dark:bg-muted/40">
                                            <MarkdownRenderer content={item.analysis} className="text-[13px] leading-[1.55]" />
                                        </div>
                                    ) : (
                                        <p className="text-xs text-muted-foreground">
                                            {item.verdict === "correct"
                                                ? "这题判的是「对」，默认不生成解析；需要的话点「生成解析」（约 10~40 秒）"
                                                : "批改时没生成解析，点「生成解析」约 10~40 秒"}
                                        </p>
                                    )}
                                </div>
                            ) : null}

                            {/* AI 助手：解析/答案不对，直接用一句话告诉它，它按这句话重算解析 */}
                            <div className="rounded-lg border border-dashed border-primary/40 bg-primary/[0.04] p-2.5">
                                <p className="flex items-center gap-1.5 text-[13px] font-medium">
                                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                                    AI 助手 · 解析不对直接说
                                </p>
                                <textarea
                                    className="mt-1.5 w-full resize-y rounded-md border bg-background p-2 text-[13px] leading-relaxed"
                                    rows={2}
                                    placeholder="例：这题解析错了，正确答案是 B，最后一步应该除以 4 不是乘 4"
                                    value={assistantMsg}
                                    onChange={(event) => setAssistantMsg(event.target.value)}
                                    disabled={actions.generatingAnalysis}
                                />
                                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                    <Button
                                        size="sm"
                                        className="h-7 px-2 text-xs"
                                        disabled={!assistantMsg.trim() || actions.generatingAnalysis}
                                        onClick={() => {
                                            const hint = assistantMsg.trim();
                                            if (!hint) return;
                                            void actions.reanalyze(item.id, hint);
                                            setAssistantMsg("");
                                        }}
                                    >
                                        {actions.generatingAnalysis ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                                        发送并重新解析
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 px-2 text-xs"
                                        disabled={actions.generatingAnalysis}
                                        onClick={() => {
                                            const hint = assistantMsg.trim();
                                            void actions.resolveAnswer(item.id, hint);
                                            setAssistantMsg("");
                                        }}
                                    >
                                        {actions.generatingAnalysis ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                                        重算正确答案并重新判定
                                    </Button>
                                    <span className="text-[11px] text-muted-foreground">「解析」只改解析；「重算正确答案」会重新解题、改答案并重判对错</span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={index === 0}
                                    onClick={onPrev}
                                >
                                    <ChevronLeft className="mr-1 h-4 w-4" />
                                    上一题
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={index >= totalCount - 1}
                                    onClick={onNext}
                                >
                                    下一题
                                    <ChevronRight className="ml-1 h-4 w-4" />
                                </Button>
                            </div>
                        </>
                    )}
                </Card>
            ) : (
                <Card className="space-y-2 p-8 text-center text-sm text-muted-foreground">
                    <p>这一页没有识别到题目</p>
                    <p className="text-xs">
                        {missingPageCount > 0
                            ? "如果刚才是模型超时（页面上的「继续批改未完成页」还在），点它重试这一页即可"
                            : "题干确实是空的，可以点上面的「纠错」手工补录"}
                    </p>
                </Card>
            )}
        </section>
    );
}