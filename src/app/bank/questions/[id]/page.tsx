"use client";

/**
 * 题库单题详情：题干（LaTeX 走 KaTeX）、答案、解析、知识点、来源。
 *
 * 之前题库列表点不开题，就是因为没有这个页面。来源书名从导入任务文件名带出来，
 * 用来回答「这题是哪本书的」——例如「希望学期中宝典 · 第3题」。
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, BookOpen, FileQuestion, Loader2, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { OPTION_LETTERS } from "@/lib/question/option-parser";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { StructuredQuestion } from "@/components/question/structured-question";
import { OptionCropper } from "@/components/question/option-cropper";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";

interface BankQuestionDetail {
    id: string;
    subjectKey: string | null;
    gradeSemester: string | null;
    questionText: string;
    optionsJson: string | null;
    answerText: string | null;
    analysis: string | null;
    questionType: string | null;
    difficulty: number | null;
    sourceImageUrl: string | null;
    sourceLabel: string | null;
    sourceName: string | null;
    pageIndex: number | null;
    status: string;
    answerSource: string | null;
    createdAt: string;
    tags: string[];
}

const SUBJECT_LABEL: Record<string, string> = { chinese: "语文", math: "数学", english: "英语", science: "科学" };

export default function BankQuestionPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const [deleting, setDeleting] = useState(false);
    // 原图优先：题目跟原卷不一样时，默认看原图最可靠
    const [view, setView] = useState<"image" | "text">("image");
    const [cropLabel, setCropLabel] = useState<string | null>(null);
    const [opts, setOpts] = useState<{ label: string; text: string; imageUrl?: string | null }[]>([]);
    const id = params?.id ?? "";
    const [item, setItem] = useState<BankQuestionDetail | null>(null);
    // 批量导入的题没有 sourceImageUrl，原页图走专用接口
    const pageImageUrl = item && !item.sourceImageUrl && item.pageIndex !== null ? `/api/bank/questions/${item.id}/page-image` : null;
    const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

    const load = useCallback(async () => {
        if (!id) return;
        try {
            const data = await apiClient.get<BankQuestionDetail>(`/api/bank/questions/${id}`);
            setItem(data);
            setState("ready");
        } catch (error) {
            frontendLogger.error("[BankQuestion]", "读取题目失败", { error });
            setState("missing");
        }
    }, [id]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进详情页加载一次
        void load();
    }, [load]);

    if (state === "loading") {
        return (
            <main className="mx-auto max-w-4xl px-4 py-16 text-center text-sm text-muted-foreground md:px-8">
                <Loader2 className="mx-auto mb-3 h-5 w-5 animate-spin" />正在加载题目…
            </main>
        );
    }

    if (state !== "ready" || !item) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-12 md:px-8">
                <EmptyState
                    icon={FileQuestion}
                    title="题目不存在或已删除"
                    description="题库里的题可能已被删除，回到题库重新找一道。"
                    action={<Button asChild><Link href="/bank">回到题库</Link></Button>}
                />
            </main>
        );
    }

    // 来源只写「书名 · 第几页」：原题号（第2题）对用户没意义，页码才能翻回原书核对
    const source = item.sourceName
        ? `${item.sourceName}${item.pageIndex !== null ? ` · 第 ${item.pageIndex + 1} 页` : ""}`
        : item.pageIndex !== null ? `第 ${item.pageIndex + 1} 页` : "手工录入";

    const saveOptionImage = async (label: string, imageUrl: string | null) => {
        if (!item) return;
        const next = opts.length > 0
            ? opts.map((o) => (o.label === label ? { ...o, imageUrl } : o))
            : OPTION_LETTERS.map((l) => ({ label: l, text: "", imageUrl: l === label ? imageUrl : null }));
        setOpts(next);
        try {
            await apiClient.patch(`/api/bank/questions/${item.id}/options`, { options: next.map((o) => ({ label: o.label, text: o.text, imageUrl: o.imageUrl ?? null })) });
            const fresh = await apiClient.get<BankQuestionDetail>(`/api/bank/questions/${item.id}`);
            setItem(fresh);
        } catch (error) {
            frontendLogger.error("[BankQuestion]", "保存选项图失败", { error });
            window.alert("保存失败，请重试");
        }
    };

    const handleDelete = async () => {
        if (!item || deleting) return;
        if (!window.confirm("删除这道题？删除后不会出现在题库、组卷和复习里，无法恢复。")) return;
        setDeleting(true);
        try {
            await apiClient.delete(`/api/bank/questions/${item.id}`);
            router.push("/bank");
        } catch (error) {
            frontendLogger.error("[BankQuestion]", "删除失败", { error });
            window.alert("删除失败，请重试");
        } finally {
            setDeleting(false);
        }
    };

    return (
        <main className="mx-auto max-w-4xl space-y-4 px-4 pb-20 pt-6 md:px-8 md:pb-8">
            <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="ghost" asChild>
                    <Link href="/bank"><ArrowLeft className="mr-1 h-4 w-4" />返回题库</Link>
                </Button>
                <Badge variant="outline" className="border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300">
                    <BookOpen className="mr-1 h-3 w-3" />{source}
                </Badge>
                {item.status === "pending" && (
                    <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400">待确认</Badge>
                )}
                {item.subjectKey && <span className="text-xs text-muted-foreground">{SUBJECT_LABEL[item.subjectKey] ?? item.subjectKey}</span>}
                {item.gradeSemester && <span className="text-xs text-muted-foreground">{item.gradeSemester}</span>}
                {item.questionType && <span className="text-xs text-muted-foreground">{item.questionType}</span>}
                {item.difficulty ? <span className="text-xs text-muted-foreground">难度 {item.difficulty}</span> : null}
                <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto border-destructive/40 text-destructive hover:bg-destructive/10"
                    disabled={deleting}
                    onClick={() => void handleDelete()}
                >
                    <Trash2 className="mr-1 h-4 w-4" />{deleting ? "删除中…" : "删除这题"}
                </Button>
            </div>

            <PageCropBlock questionId={item.id} pageIndex={item.pageIndex} />

            <Card className="p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold text-muted-foreground">题干</h2>
                    {item.sourceImageUrl ? (
                        <div className="flex items-center gap-1 rounded-md border p-0.5">
                            <button
                                type="button"
                                onClick={() => setView("image")}
                                className={`rounded px-2 py-0.5 text-[11px] ${view === "image" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                            >
                                原图
                            </button>
                            <button
                                type="button"
                                onClick={() => setView("text")}
                                className={`rounded px-2 py-0.5 text-[11px] ${view === "text" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                            >
                                文字版
                            </button>
                        </div>
                    ) : null}
                </div>
                {view === "image" && item.sourceImageUrl ? (
                    <img src={item.sourceImageUrl} alt="原题" className="mx-auto block max-h-[70vh] w-auto max-w-full object-contain" />
                ) : (
                    <StructuredQuestion text={item.questionText} optionsJson={item.optionsJson} className="text-sm" />
                )}
            </Card>

            {(item.sourceImageUrl || pageImageUrl) && (
                <Card className="p-4">
                    <h2 className="mb-2 text-xs font-semibold text-muted-foreground">选项图 · 手工框选（框到哪就是哪，100% 保真）</h2>
                    <div className="space-y-2">
                        {(opts.length > 0 ? opts : OPTION_LETTERS.map((l) => ({ label: l, text: "", imageUrl: null as string | null }))).map((o) => (
                            <div key={o.label} className="flex items-center gap-2">
                                <span className="w-5 shrink-0 font-semibold">{o.label}</span>
                                {o.imageUrl ? (
                                    <img src={o.imageUrl} alt={`选项 ${o.label}`} className="h-12 w-auto rounded border bg-white" />
                                ) : (
                                    <span className="text-xs text-muted-foreground">未框选（显示文字）</span>
                                )}
                                <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" onClick={() => setCropLabel(o.label)}>框选此项</Button>
                                {o.imageUrl ? (
                                    <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive" onClick={() => void saveOptionImage(o.label, null)}>清除</Button>
                                ) : null}
                            </div>
                        ))}
                    </div>
                </Card>
            )}

            {item.answerText && (
                <Card className="p-4">
                    <h2 className="mb-2 text-xs font-semibold text-muted-foreground">
                        答案{item.answerSource === "manual" ? "（来自你的答案页）" : "（AI 自解）"}
                    </h2>
                    <MarkdownRenderer content={item.answerText} className="text-sm" />
                </Card>
            )}

            {item.analysis && (
                <Card className="p-4">
                    <h2 className="mb-2 text-xs font-semibold text-muted-foreground">解析</h2>
                    <MarkdownRenderer content={item.analysis} className="text-sm" />
                </Card>
            )}

            {item.tags.length > 0 && (
                <Card className="p-4">
                    <h2 className="mb-2 text-xs font-semibold text-muted-foreground">知识点</h2>
                    <div className="flex flex-wrap gap-1.5">
                        {item.tags.map((tag) => (
                            <Badge key={tag} variant="secondary" className="text-xs">{tag}</Badge>
                        ))}
                    </div>
                </Card>
            )}

            {cropLabel && (item.sourceImageUrl || pageImageUrl) ? (
                <OptionCropper
                    imageUrl={item.sourceImageUrl ?? pageImageUrl!}
                    label={cropLabel}
                    onCancel={() => setCropLabel(null)}
                    onDone={(url: string) => {
                        const lab = cropLabel;
                        setCropLabel(null);
                        if (lab) void saveOptionImage(lab, url);
                    }}
                />
            ) : null}
        </main>
    );
}

/**
 * 原题切图：从原始扫描页按入库时记录的定位框裁出整道题（文字 + 图 + 选项）。
 * 用途是核对「这题从书上扒下来对不对」——切歪、串题、漏图一眼就能看出来。
 */
function PageCropBlock({ questionId, pageIndex }: { questionId: string; pageIndex: number | null }) {
    const [failed, setFailed] = useState(false);
    const [expanded, setExpanded] = useState(false);
    if (pageIndex === null || failed) return null;

    const cropUrl = `/api/bank/questions/${questionId}/page-crop`;
    return (
        <Card className="p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-muted-foreground">
                    原题切图（第 {pageIndex + 1} 页 · 按入库定位框裁切）
                </h2>
                <div className="flex items-center gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)}>
                        {expanded ? "收起" : "放大看"}
                    </Button>
                    <Button size="sm" variant="ghost" asChild>
                        <a href={`${cropUrl}?full=1`} target="_blank" rel="noreferrer">看整页</a>
                    </Button>
                </div>
            </div>
            <img
                src={cropUrl}
                alt="原题切图"
                loading="lazy"
                onError={() => setFailed(true)}
                className={`w-full rounded-md border bg-white object-contain ${expanded ? "max-h-none" : "max-h-[420px]"}`}
            />
            <p className="mt-2 text-[11px] text-muted-foreground">
                若切图歪了或带上邻题，说明入库定位框不准；点「看整页」可对照原书核对。
            </p>
        </Card>
    );
}
