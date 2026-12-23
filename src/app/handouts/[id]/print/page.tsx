"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { PrintToolbar } from "@/components/print/print-shell";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { apiClient } from "@/lib/api-client";
import type { HandoutDetailDto, QuestionSnapshot } from "@/lib/handouts/types";

/**
 * 讲义打印页（P2）：A4 排版 → 浏览器打印/另存 PDF。
 *
 * 与编辑器分离的两点设计：
 * 1) 题卡正文只出题干，答案与解析统一收进末尾「参考答案」，避免孩子边看答案边做；
 * 2) 「分页」块映射为 break-before-page，控制章节从新页开始。
 */

export default function HandoutPrintPage() {
    const params = useParams();
    const id = params.id as string;
    const [handout, setHandout] = useState<HandoutDetailDto | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        apiClient.get<HandoutDetailDto>(`/api/handouts/${id}`)
            .then(setHandout)
            .catch(() => setError("讲义加载失败"));
    }, [id]);

    /** 题号 → 快照，用于末尾答案页 */
    const answers = useMemo(() => {
        const list: Array<{ index: number; snapshot: QuestionSnapshot }> = [];
        let counter = 0;
        for (const section of handout?.sections ?? []) {
            for (const block of section.blocks) {
                if (block.type !== "question") continue;
                counter += 1;
                try {
                    const snapshot = JSON.parse(block.content) as QuestionSnapshot;
                    if (snapshot.answer || snapshot.analysis) list.push({ index: counter, snapshot });
                } catch {
                    // 损坏的块在正文里会显示占位，答案页跳过
                }
            }
        }
        return list;
    }, [handout]);

    /**
     * 题号表：渲染期不能改变量（eslint react-hooks/immutability），
     * 先按 section/block 位置算好 key→序号，渲染时直接查表。
     */
    const questionNumbers = useMemo(() => {
        const map = new Map<string, number>();
        let counter = 0;
        for (const section of handout?.sections ?? []) {
            section.blocks.forEach((block, index) => {
                if (block.type !== "question") return;
                counter += 1;
                map.set(`${section.id}-${index}`, counter);
            });
        }
        return map;
    }, [handout]);

    if (error) return <main className="p-8 text-sm text-destructive">{error}</main>;
    if (!handout) {
        return <main className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />加载中…</main>;
    }

    return (
        <main className="mx-auto max-w-[820px] bg-white px-6 py-8 text-black print:max-w-none print:px-0 print:py-0">
            <PrintToolbar onPrint={() => window.print()} />

            {/* 封面 */}
            <section className="mb-8 border-b pb-6 text-center">
                <h1 className="text-2xl font-bold">{handout.name}</h1>
                <p className="mt-2 text-sm text-neutral-600">
                    {handout.gradeSemester ?? ""}
                    {handout.gradeSemester ? " · " : ""}
                    {new Date(handout.updatedAt).toLocaleDateString()}
                </p>
                <p className="mt-1 text-xs text-neutral-500">姓名：____________　得分：________</p>
            </section>

            {handout.sections.map((section, sectionIndex) => (
                <section key={section.id} className={sectionIndex > 0 ? "mb-8 break-before-page" : "mb-8"}>
                    <h2 className="mb-3 border-l-4 border-neutral-800 pl-2 text-lg font-semibold">{section.title}</h2>
                    <div className="space-y-4">
                        {section.blocks.map((block, blockIndex) => {
                            const key = `${section.id}-${blockIndex}`;
                            if (block.type === "pagebreak") {
                                return <div key={key} className="break-before-page" />;
                            }
                            if (block.type === "image") {
                                return <img key={key} src={block.content} alt="讲义插图" className="mx-auto max-h-80 object-contain" />;
                            }
                            if (block.type === "text") {
                                return (
                                    <div key={key} className="text-sm leading-relaxed">
                                        <MarkdownRenderer content={block.content} />
                                    </div>
                                );
                            }
                            // 题卡：只出题干 + 作答留白
                            let snapshot: QuestionSnapshot | null = null;
                            try {
                                snapshot = JSON.parse(block.content) as QuestionSnapshot;
                            } catch {
                                snapshot = null;
                            }
                            if (!snapshot) {
                                return <p key={key} className="text-sm text-neutral-500">（题卡数据缺失）</p>;
                            }
                            const number = questionNumbers.get(key) ?? 0;
                            const lines = snapshot.stem.length > 120 ? 4 : 2;
                            return (
                                <div key={key} className="break-inside-avoid text-sm">
                                    <div className="flex gap-2">
                                        <span className="shrink-0 font-medium">{number}.</span>
                                        <div className="min-w-0 flex-1">
                                            <MarkdownRenderer content={snapshot.stem} />
                                            <div className="mt-2 space-y-4">
                                                {Array.from({ length: lines }).map((_, index) => (
                                                    <div key={index} className="border-b border-dashed border-neutral-300" />
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>
            ))}

            {/* 参考答案 */}
            {answers.length > 0 && (
                <section className="mt-10 break-before-page">
                    <h2 className="mb-3 border-l-4 border-neutral-800 pl-2 text-lg font-semibold">参考答案</h2>
                    <ol className="space-y-2 text-sm">
                        {answers.map(({ index, snapshot }) => (
                            <li key={`${snapshot.id}-${index}`} className="break-inside-avoid">
                                <span className="font-medium">{index}. </span>
                                {snapshot.answer && <span><MarkdownRenderer content={snapshot.answer} className="inline" /></span>}
                                {snapshot.analysis && (
                                    <details className="mt-1 text-xs text-neutral-600">
                                        <summary className="cursor-pointer">解析</summary>
                                        <MarkdownRenderer content={snapshot.analysis} className="mt-1" />
                                    </details>
                                )}
                            </li>
                        ))}
                    </ol>
                </section>
            )}
        </main>
    );
}