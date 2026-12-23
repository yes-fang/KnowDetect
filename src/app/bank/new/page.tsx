"use client";

/**
 * 录入题库：复用 AI 录题核心（分题 → 解题 → 按知识点库标标签），
 * 提取结果可逐题编辑后再保存；题库与错题库相互独立。
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Sparkles, Trash2, Upload } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePageTitle } from "@/lib/page-title";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const SUBJECTS = [
    { key: "math", label: "数学" },
    { key: "chinese", label: "语文" },
    { key: "english", label: "英语" },
    { key: "science", label: "科学" },
] as const;

const MAX_EDGE = 1600;

interface DraftItem {
    label: string | null;
    questionText: string;
    answerText: string;
    analysis: string;
    subjectKey: string | null;
    gradeSemester: string | null;
    tagIds: string[];
    tagNames: string[];
    hasFigure: boolean;
}

/** 复用批改页的图片压缩：长边 1600，质量 0.85 */
async function fileToDataUrl(file: File): Promise<string> {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unsupported");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
}

export default function BankEntryPage() {
    const [subject, setSubject] = useState<string>("math");
    const [image, setImage] = useState<string | null>(null);
    const [sourceName, setSourceName] = useState("");
    const [working, setWorking] = useState(false);
    const [saving, setSaving] = useState(false);
    const [items, setItems] = useState<DraftItem[] | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    usePageTitle("录入题库");

    useEffect(() => () => undefined, []);

    const handleFiles = async (files: FileList | null) => {
        const file = files?.[0];
        if (!file) return;
        try {
            const dataUrl = await fileToDataUrl(file);
            setImage(dataUrl);
            setItems(null);
        } catch (error) {
            frontendLogger.error("[BankEntry]", "读取图片失败", { error });
            toast.error("读取图片失败，请重试");
        }
    };

    const extract = async () => {
        if (!image) {
            toast.error("先选择一张题目图片");
            return;
        }
        setWorking(true);
        try {
            const result = await apiClient.post<{ items: DraftItem[] }>("/api/bank/extract", {
                image,
                subject,
            });
            setItems(result.items ?? []);
            if ((result.items ?? []).length === 0) toast.error("没识别出题目，换张更清晰的图片试试");
        } catch (error) {
            frontendLogger.error("[BankEntry]", "AI 提取失败", { error });
            toast.error("AI 提取失败，请重试");
        } finally {
            setWorking(false);
        }
    };

    const updateItem = (index: number, patch: Partial<DraftItem>) => {
        setItems((prev) => (prev ? prev.map((item, i) => (i === index ? { ...item, ...patch } : item)) : prev));
    };

    const removeItem = (index: number) => {
        setItems((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
    };

    const save = async () => {
        if (!items || items.length === 0) return;
        const payload = items
            .filter((item) => item.questionText.trim().length > 0)
            .map((item) => ({
                questionText: item.questionText,
                answerText: item.answerText,
                analysis: item.analysis,
                subjectKey: item.subjectKey ?? subject,
                gradeSemester: item.gradeSemester,
                tagIds: item.tagIds,
            }));
        if (payload.length === 0) {
            toast.error("没有可保存的题目");
            return;
        }
        setSaving(true);
        try {
            const result = await apiClient.post<{ created: number; skipped: number }>("/api/bank/questions", {
                items: payload,
                sourceName: sourceName.trim() || undefined,
            });
            toast.success(`已入库 ${result.created} 题${result.skipped ? `，跳过重复 ${result.skipped} 题` : ""}`);
            setItems(null);
            setImage(null);
        } catch (error) {
            frontendLogger.error("[BankEntry]", "保存题库失败", { error });
            toast.error("保存失败，请重试");
        } finally {
            setSaving(false);
        }
    };

    return (
        <main className="mx-auto min-h-screen max-w-4xl space-y-5 px-4 py-6 md:px-8 md:py-8">
            <PageHeader
                title="录入题库"
                backHref="/bank"
                description="拍教辅或网络题目 → AI 识别题干与答案 → 标注知识点 → 入库"
                actions={
                    <Button size="sm" variant="ghost" asChild>
                        <Link href="/bank">
                            <ArrowLeft className="mr-1.5 h-4 w-4" />
                            返回题库
                        </Link>
                    </Button>
                }
            />

            <Card className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">学科</span>
                    {SUBJECTS.map((item) => (
                        <button
                            key={item.key}
                            type="button"
                            onClick={() => setSubject(item.key)}
                            className={cn(
                                "rounded-full border px-3 py-1 text-xs transition-colors",
                                subject === item.key
                                    ? "border-primary bg-primary/10 font-medium text-primary"
                                    : "border-border text-muted-foreground hover:bg-accent"
                            )}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>

                <label className="sr-only" htmlFor="bank-file-input">选择题目图片</label>
                <input
                    id="bank-file-input"
                    ref={inputRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => void handleFiles(event.target.files)}
                />

                <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" asChild>
                        <label htmlFor="bank-file-input" className="cursor-pointer">
                            <Upload className="mr-1.5 h-4 w-4" />
                            {image ? "换一张" : "选择图片"}
                        </label>
                    </Button>
                    <Button size="sm" disabled={!image || working} onClick={extract}>
                        {working ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
                        {working ? "识别中…" : "AI 识别"}
                    </Button>
                    <input
                        className="ml-auto min-w-40 flex-1 rounded-md border px-2 py-1 text-sm sm:max-w-60"
                        placeholder="来源（可选）：如《五三》第 12 页"
                        value={sourceName}
                        onChange={(event) => setSourceName(event.target.value)}
                    />
                </div>

                {image && (
                    <img src={image} alt="待识别题目" className="max-h-72 w-auto rounded-md border object-contain" />
                )}
            </Card>

            {items && items.length > 0 && (
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <p className="text-xs text-muted-foreground">识别出 {items.length} 题，可逐题修改后保存</p>
                        <Button size="sm" disabled={saving} onClick={save}>
                            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                            保存 {items.length} 题
                        </Button>
                    </div>

                    {items.map((item, index) => (
                        <Card key={index} className="space-y-2 p-4">
                            <div className="flex items-center gap-2">
                                <Badge variant="secondary">第 {index + 1} 题</Badge>
                                {item.hasFigure && <Badge variant="outline">含配图</Badge>}
                                {item.gradeSemester && (
                                    <span className="text-[11px] text-muted-foreground">{item.gradeSemester}</span>
                                )}
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    className="ml-auto text-muted-foreground"
                                    onClick={() => removeItem(index)}
                                >
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>

                            <textarea
                                className="min-h-20 w-full rounded-md border p-2 text-sm leading-relaxed"
                                value={item.questionText}
                                onChange={(event) => updateItem(index, { questionText: event.target.value })}
                                placeholder="题干"
                            />

                            <div className="grid gap-2 sm:grid-cols-2">
                                <input
                                    className="rounded-md border p-2 text-sm"
                                    value={item.answerText}
                                    onChange={(event) => updateItem(index, { answerText: event.target.value })}
                                    placeholder="答案"
                                />
                                <input
                                    className="rounded-md border p-2 text-sm"
                                    value={item.analysis}
                                    onChange={(event) => updateItem(index, { analysis: event.target.value })}
                                    placeholder="解析（可选）"
                                />
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                                {item.tagNames.length === 0 ? (
                                    <span className="text-[11px] text-muted-foreground">未标注知识点</span>
                                ) : (
                                    item.tagNames.map((name) => (
                                        <Badge key={name} variant="outline">{name}</Badge>
                                    ))
                                )}
                            </div>
                        </Card>
                    ))}
                </div>
            )}
        </main>
    );
}