"use client";

/**
 * 订正单：给孩子讲题用的打印页。
 *
 * 两类题分开处理（避免「他的答案 == 参考答案」却要求订正造成的困惑与纸张浪费）：
 * - 有真差异的题 → 完整卡片 + 3 行订正区 + 错因勾选
 * - AI 无法判定（看图/语音/阅读）→ 固定列表格，一行一题，老师逐行核对勾选
 *
 * 打印友好：不依赖红绿底色，用 ✓ / ✗ 与文字标签区分（黑白打印同样可读）。
 */

import { use, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { usePageTitle } from "@/lib/page-title";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PrintHeader, PrintToolbar } from "@/components/print/print-shell";
import { compareAnswers } from "@/lib/answer-compare";
import { frontendLogger } from "@/lib/frontend-logger";

interface HomeworkItem {
    id: string;
    order: number;
    /** 大题前提 */
    groupStem?: string | null;
    questionText: string | null;
    answerText: string | null;
    studentAnswer: string | null;
    verdict: "correct" | "wrong" | "unknown" | string;
    confidence: number;
}

interface BatchDetail {
    id: string;
    createdAt?: string;
    subjectKey: string | null;
    totalCount: number;
    correctCount: number;
    wrongCount: number;
    pendingCount: number;
}

const SUBJECT_LABEL: Record<string, string> = {
    math: "数学",
    chinese: "语文",
    english: "英语",
    science: "科学",
};

const REASONS = ["看错题", "不会做", "粗心算错", "单位/书写"];



export default function CorrectionSheetPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const [batch, setBatch] = useState<BatchDetail | null>(null);
    const [items, setItems] = useState<HomeworkItem[]>([]);
    const [loading, setLoading] = useState(true);

    usePageTitle("订正单");

    useEffect(() => {
        fetch(`/api/homework/${id}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                setBatch(data?.batch ?? null);
                setItems(data?.items ?? []);
            })
            .catch((error) => {
                frontendLogger.error("[CorrectionSheet]", "加载批改结果失败", { error });
                setBatch(null);
                setItems([]);
            })
            .finally(() => setLoading(false));
    }, [id]);

    const todo = items.filter((item) => item.verdict !== "correct");
    // 分类复用同一套等价规则：只有「数值题真的不等」才算需要订正，
    // 逗号/空格/顺序/单位写法差异不算错，看图语音类一律进核对表
    const realErrors = todo.filter((item) => {
        if (!item.answerText) return false;
        return compareAnswers(item.answerText, item.studentAnswer ?? "", item.questionText).verdict === "wrong";
    });
    const realIds = new Set(realErrors.map((item) => item.id));
    const toVerify = todo.filter((item) => !realIds.has(item.id));

    const dateText = batch?.createdAt
        ? new Date(batch.createdAt).toLocaleDateString("zh-CN", { month: "long", day: "numeric" })
        : "";

    if (loading) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-10 text-center text-sm text-muted-foreground">
                <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin" />
                加载中…
            </main>
        );
    }

    return (
        <main className="mx-auto max-w-3xl px-4 py-6 md:py-8">
            <PrintToolbar
                backHref={`/homework/${id}`}
                backLabel="返回批改结果"
                onPrint={() => window.print()}
                className="mb-5"
            />

            <PrintHeader
                title="作业订正单"
                subtitle={
                    <>
                        {dateText}
                        {batch?.subjectKey ? ` · ${SUBJECT_LABEL[batch.subjectKey] ?? batch.subjectKey}` : ""}
                        {batch ? ` · 共 ${batch.totalCount} 题，做对 ${batch.correctCount} 题` : ""}
                    </>
                }
                metaRight="姓名：____________ 班级：________"
            />

            {realErrors.length === 0 && toVerify.length === 0 ? (
                <Card className="p-8 text-center">
                    <p className="text-sm text-muted-foreground">这次作业没有需要订正的题目</p>
                </Card>
            ) : (
                <div className="space-y-4">
                    {realErrors.length > 0 && (
                        <section className="space-y-3">
                            <p className="text-xs font-medium">一、需要订正（{realErrors.length} 题）</p>
                            {realErrors.map((item, index) => (
                                <Card
                                    key={item.id}
                                    className="print:break-inside-avoid space-y-2 p-4 shadow-none print:border print:shadow-none"
                                >
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm font-semibold">第 {index + 1} 题</span>
                                        <span className="text-xs text-muted-foreground">（原卷第 {item.order + 1} 题）</span>
                                        <span className="text-xs font-medium">✗ 需订正</span>
                                    </div>

                                    {item.groupStem && (index === 0 || (realErrors[index - 1].groupStem ?? "").trim() !== item.groupStem.trim()) && (
                                        <p className="mb-1 rounded border border-dashed border-muted px-2 py-0.5 text-xs leading-relaxed text-muted-foreground">
                                            {item.groupStem}
                                        </p>
                                    )}
                                    {item.questionText ? (
                                        <MarkdownRenderer content={item.questionText} className="text-sm leading-relaxed" />
                                    ) : (
                                        <p className="text-sm leading-relaxed">（题干未识别，请对照原卷）</p>
                                    )}

                                    <div className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
                                        <div className="rounded border px-2 py-1.5">
                                            <span className="text-xs font-medium">他的答案：</span>
                                            {item.studentAnswer ? (
                                                <MarkdownRenderer content={item.studentAnswer} className="font-semibold" />
                                            ) : (
                                                <span className="font-semibold">（未写）</span>
                                            )}
                                        </div>
                                        <div className="rounded border px-2 py-1.5">
                                            <span className="text-xs font-medium">正确答案：</span>
                                            {item.answerText ? (
                                                <MarkdownRenderer content={item.answerText} className="font-semibold" />
                                            ) : (
                                                <span className="font-semibold">（以老师批改为准）</span>
                                            )}
                                        </div>
                                    </div>

                                    <div>
                                        <p className="text-xs">错因：{REASONS.map((reason) => `□ ${reason}`).join("　")}</p>
                                        <p className="mt-1 text-xs">订正：</p>
                                        <div className="mt-1 space-y-4">
                                            <div className="border-b border-dashed border-muted-foreground/40" />
                                            <div className="border-b border-dashed border-muted-foreground/40" />
                                            <div className="border-b border-dashed border-muted-foreground/40" />
                                        </div>
                                    </div>
                                </Card>
                            ))}
                        </section>
                    )}

                    {toVerify.length > 0 && (
                        <section className="print:break-inside-avoid">
                            <p className="mb-1.5 text-xs font-medium">
                                二、请核对（{toVerify.length} 题，AI 无法判定看图/语音/阅读类题目）
                            </p>
                            <table className="w-full table-fixed border-collapse text-xs">
                                <thead>
                                    <tr className="border-y bg-muted/40 text-left">
                                        <th className="w-14 px-1.5 py-1 font-medium">原卷</th>
                                        <th className="px-1.5 py-1 font-medium">题目</th>
                                        <th className="w-24 px-1.5 py-1 font-medium">学生答案</th>
                                        <th className="w-24 px-1.5 py-1 font-medium">参考答案</th>
                                        <th className="w-16 px-1.5 py-1 font-medium">核对</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {toVerify.map((item) => (
                                        <tr key={item.id} className="border-b align-top">
                                            <td className="px-1.5 py-1.5 font-medium">{item.order + 1}</td>
                                            <td className="px-1.5 py-1.5">
                                                <div className="line-clamp-2 leading-snug">
                                                    {item.questionText || "（题干未识别，见原卷）"}
                                                </div>
                                            </td>
                                            <td className="px-1.5 py-1.5">{item.studentAnswer || "（未写）"}</td>
                                            <td className="px-1.5 py-1.5">{item.answerText || "—"}</td>
                                            <td className="px-1.5 py-1.5 whitespace-nowrap">□对 □错</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                                「原卷」= 作业照片上的题号；请核对后勾选，勾「错」的题目再补进订正区
                            </p>
                        </section>
                    )}
                </div>
            )}

            <div className="mt-6 flex items-center justify-between border-t pt-3 text-xs print:mt-4">
                <span className="text-muted-foreground">
                    AI 只对数值题判对错；看图、语音、阅读类可能误判，以老师红笔为准
                </span>
                <span className="whitespace-nowrap">家长签字：__________</span>
            </div>
        </main>
    );
}