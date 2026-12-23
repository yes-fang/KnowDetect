"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, FileQuestion, PenLine, RefreshCw, Trash2 } from "lucide-react";
import { DetailChip } from "@/components/error-detail/detail-chips";
import { ItemNav } from "@/components/error-detail/item-nav";
import { questionTypeLabel } from "@/lib/question/question-type-label";
import { ErrorAssistant } from "@/components/error-detail/ai-assistant";
import { GeogebraSection } from "@/components/error-detail/geogebra-section";
import { ImageViewer } from "@/components/error-detail/image-viewer";
import { MarkdownFieldCard } from "@/components/error-detail/markdown-field-card";
import { attributionLabel } from "@/lib/question/error-cause";
import { NotesCard } from "@/components/error-detail/notes-card";
import { QuestionCard } from "@/components/error-detail/question-card";
import { ToggleImage } from "@/components/error-detail/toggle-image";
import { WrongAnswerCard } from "@/components/error-detail/wrong-answer-card";
import { FixLatexButton } from "@/components/fix-latex-button";
import { MasteryPanel } from "@/components/mastery-panel";
import { MasteryStatusBadge } from "@/components/mastery-status-badge";
import { RegenerateAnswerButton } from "@/components/regenerate-answer-button";
import { ShortIdBadge } from "@/components/short-id-badge";
import { SvgAnimationExplainer } from "@/components/svg-animation-explainer";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageLoading } from "@/components/ui/page-loading";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";
import type { ErrorItemDetail } from "@/components/error-detail/types";
import type { MasteryStatus } from "@/lib/mastery-status";
import type { UserProfile } from "@/types/api";

export default function ErrorDetailPage() {
    const params = useParams();
    const router = useRouter();
    const { t, language } = useLanguage();
    const [item, setItem] = useState<ErrorItemDetail | null>(null);
    usePageTitle(t.detail.title, item?.subject?.name, item?.shortId);
    const [loading, setLoading] = useState(true);
    // 放大查看的图片地址，为空时不显示查看器
    const [viewerImageUrl, setViewerImageUrl] = useState<string | null>(null);
    const [showReferenceImage, setShowReferenceImage] = useState(false);
    const [educationStage, setEducationStage] = useState<string | undefined>(undefined);
    // GeoGebra 动态演示默认关闭，用户在设置中开启后才显示
    const [geogebraEnabled, setGeogebraEnabled] = useState(false);
    // SVG 动画讲解默认开启，用户可在设置中关闭
    const [svgAnimationEnabled, setSvgAnimationEnabled] = useState(true);
    // 复习状态由举一反三记录和掌握概率决定，随掌握面板的数据更新
    const [masteryStatus, setMasteryStatus] = useState<MasteryStatus | null>(null);
    const [savingDifficulty, setSavingDifficulty] = useState(false);
    const [nav, setNav] = useState<{ prevId: string | null; nextId: string | null; index: number; total: number } | null>(null);

    const fetchItem = useCallback(async (id: string) => {
        try {
            const data = await apiClient.get<ErrorItemDetail>(`/api/error-items/${id}`);
            setItem(data);
        } catch (error) {
            frontendLogger.error('[ErrorDetail]', 'Failed to fetch error item', { error });
            toast.error(t.common?.messages?.loadFailed || 'Failed to load item');
            router.push("/notebooks");
        } finally {
            setLoading(false);
        }
    }, [router, t]);

    useEffect(() => {
        apiClient.get<UserProfile>("/api/user")
            .then(user => {
                if (user && user.educationStage) {
                    setEducationStage(user.educationStage);
                }
                setGeogebraEnabled(!!user?.enableGeogebra);
                setSvgAnimationEnabled(user?.enableSvgAnimation !== false);
            })
            .catch(err => frontendLogger.error('[ErrorDetail]', 'Failed to fetch user info', { error: err }));

        if (params.id) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入页面或条件变化时加载，请求前后更新加载状态和结果
            fetchItem(params.id as string);
        }
    }, [params.id, fetchItem]);

    const updateItem = useCallback((fields: Partial<ErrorItemDetail>) => {
        setItem((current) => current && { ...current, ...fields });
    }, []);

    // 保存字段并合并到页面状态，失败时抛出，由各卡片提示
    const saveFields = async (fields: Partial<ErrorItemDetail>) => {
        if (!item) return;
        await apiClient.put(`/api/error-items/${item.id}`, fields);
        updateItem(fields);
    };

    // 同错题本内的上一题/下一题（底部导航条 + 键盘 ← →）
    useEffect(() => {
        if (!item?.id) return;
        let cancelled = false;
        apiClient.get<{ prevId: string | null; nextId: string | null; index: number; total: number }>(`/api/error-items/${item.id}/neighbors`)
            .then((data) => { if (!cancelled) setNav(data); })
            .catch(() => { if (!cancelled) setNav(null); });
        return () => { cancelled = true; };
    }, [item?.id]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!nav) return;
            const target = event.target as HTMLElement | null;
            // 正在输入框/编辑器里打字时不要抢方向键
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
            if (event.key === "ArrowLeft" && nav.prevId) router.push(`/error-items/${nav.prevId}`);
            if (event.key === "ArrowRight" && nav.nextId) router.push(`/error-items/${nav.nextId}`);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [nav, router]);

    useEffect(() => {
        if (!nav) return;
        if (nav.prevId) router.prefetch(`/error-items/${nav.prevId}`);
        if (nav.nextId) router.prefetch(`/error-items/${nav.nextId}`);
    }, [nav, router]);

    const reload = async () => {
        if (item) await fetchItem(item.id);
    };

    const handleDifficultyChange = async (difficultyStars: number | null) => {
        if (!item) return;
        const previous = item.difficultyStars ?? null;
        updateItem({ difficultyStars });
        setSavingDifficulty(true);
        try {
            const updated = await apiClient.put<Pick<ErrorItemDetail, "paperLevel">>(`/api/error-items/${item.id}`, { difficultyStars });
            updateItem({ paperLevel: updated.paperLevel });
        } catch (error) {
            updateItem({ difficultyStars: previous });
            frontendLogger.error('[ErrorDetail]', 'Failed to save difficulty', { error });
            toast.error(t.difficulty.saveFailed);
        } finally {
            setSavingDifficulty(false);
        }
    };

    // 动画按语言分别保存，生成或删除只影响对应语言的版本
    const handleSvgAnimationChange = useCallback((animationLanguage: 'zh' | 'en', svgAnimation: string | null) => {
        updateItem({ [animationLanguage === 'en' ? 'svgAnimationEn' : 'svgAnimation']: svgAnimation });
    }, [updateItem]);

    const deleteItem = async () => {
        if (!item) return;
        if (!(await confirmDialog(t.common?.messages?.confirmDelete || 'Are you sure you want to delete this error item?', { destructive: true }))) return;

        try {
            await apiClient.delete(`/api/error-items/${item.id}/delete`);
            toast.success(t.common?.messages?.deleteSuccess || 'Deleted successfully');
            router.push(item.subjectId ? `/notebooks/${item.subjectId}` : '/notebooks');
        } catch (error) {
            frontendLogger.error('[ErrorDetail]', 'Failed to delete error item', { error });
            toast.error(t.common?.messages?.deleteFailed || 'Delete failed');
        }
    };

    if (loading) return <PageLoading label={t.common.loading} />;
    if (!item) return <EmptyState icon={FileQuestion} title={t.detail.notFound || "Item not found"} className="m-4 md:m-8" />;

    return (
        <main className="min-h-screen transition-[padding-right] duration-300 lg:pr-[var(--assistant-w,0px)]">
            <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="-ml-2"
                            aria-label="返回"
                            onClick={() => {
                                // 用浏览器后退回到「进去时的那个列表状态」（筛选、页码、滚动位置都还在）；
                                // 直接打开详情链接时没有上一页，退回该学科列表。
                                if (typeof window !== "undefined" && window.history.length > 1) {
                                    router.back();
                                } else {
                                    router.push(item.subjectId ? `/notebooks/${item.subjectId}` : "/notebooks");
                                }
                            }}
                        >
                            <ArrowLeft className="h-5 w-5" />
                        </Button>
                        <h1 className="text-2xl font-bold tracking-tight">{t.detail.title}</h1>
                        <ShortIdBadge shortId={item.shortId} />
                        {item.subject?.name && <DetailChip tone="subject" label={item.subject.name} />}
                        {item.gradeSemester && <DetailChip tone="grade" label={item.gradeSemester} />}
                        {item.questionType && <DetailChip tone="type" label={questionTypeLabel(item.questionType)} />}
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <FixLatexButton errorItemId={item.id} fields={item} onDone={updateItem} onReload={reload} />
                        <Link href={`/error-items/${item.id}/talk-through`}>
                            <Button variant="outline" size="sm">
                                <PenLine className="mr-2 h-4 w-4" />
                                {t.detail.talkThrough || "说题单"}
                            </Button>
                        </Link>
                        <Link href={`/practice?id=${item.id}`}>
                            <Button variant="outline" size="sm">
                                <RefreshCw className="mr-2 h-4 w-4" />
                                {t.detail.practice}
                            </Button>
                        </Link>
                        {masteryStatus && <MasteryStatusBadge status={masteryStatus} className="h-8 self-center px-3" />}
                        <Button variant="ghost" size="sm" onClick={deleteItem} className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40">
                            <Trash2 className="mr-2 h-4 w-4" />
                            {t.detail.delete || "Delete"}
                        </Button>
                    </div>
                </div>

                <QuestionCard
                    item={item}
                    educationStage={educationStage}
                    saveFields={saveFields}
                    onUpdate={updateItem}
                    reload={reload}
                    onEnlarge={setViewerImageUrl}
                    onDifficultyChange={handleDifficultyChange}
                    difficultySaving={savingDifficulty}
                />

                <MasteryPanel errorItemId={item.id} onMasteryStatusChange={setMasteryStatus} />

                <div className="grid gap-6 lg:grid-cols-2">
                    <MarkdownFieldCard
                        title={t.detail.correctAnswer}
                        value={item.answerText}
                        onSave={(answerText) => saveFields({ answerText })}
                        logLabel="answer"
                        rows={5}
                        placeholder="Enter answer..."
                        cardClassName="border-primary/20"
                        titleClassName="text-primary"
                        contentClassName="font-semibold"
                        headerActions={<RegenerateAnswerButton errorItemId={item.id} onDone={(updated) => updateItem({ answerText: updated.answerText ?? "", analysis: updated.analysis ?? "" })} onReload={reload} />}
                        collapsible
                        collapsedHint="点击查看答案（先自己再想一遍）"
                    >
                        {item.referenceImageUrl && (
                            <div className="pt-3">
                                <ToggleImage src={item.referenceImageUrl} alt={t.detail.referenceImageAlt} showLabel={t.detail.viewImage} hideLabel={t.detail.hideImage} visible={showReferenceImage} onVisibleChange={setShowReferenceImage} onEnlarge={setViewerImageUrl} />
                            </div>
                        )}
                    </MarkdownFieldCard>
                    <WrongAnswerCard item={item} saveFields={saveFields} onEnlarge={setViewerImageUrl} />
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                    <div id="detail-analysis" className="min-w-0">
                    <MarkdownFieldCard
                        title={t.detail.analysis}
                        value={item.analysis}
                        onSave={(analysis) => saveFields({ analysis })}
                        logLabel="analysis"
                        rows={12}
                        placeholder="Enter analysis..."
                        collapsible
                        collapsedHint="点击查看解析（做完再对）"
                    />
                    </div>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-medium text-muted-foreground">错因归类</span>
                        <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] ${
                                item.attribution?.behavior
                                    ? "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-300"
                                    : "border-muted bg-muted/40 text-muted-foreground"
                            }`}
                            title={item.attribution?.confidence ? `置信度 ${Math.round(item.attribution.confidence * 100)}%` : undefined}
                        >
                            {attributionLabel(item.attribution)}
                        </span>
                        <span className="text-[11px] text-muted-foreground">按 12 类行为错因（E1–E9）判定</span>
                    </div>
                    {item.attribution?.evidence && (
                        <p className="mb-2 text-xs text-muted-foreground">归因依据：{item.attribution.evidence}</p>
                    )}
                    <MarkdownFieldCard
                        title={t.detail?.mistakeAnalysis || "Mistake Analysis"}
                        value={item.mistakeAnalysis}
                        onSave={(mistakeAnalysis) => saveFields({ mistakeAnalysis })}
                        logLabel="mistake analysis"
                        rows={8}
                        editorLabel={t.editor?.mistakeAnalysis || "Mistake Cause Analysis"}
                        emptyText={t.detail?.noMistakeAnalysis || "No mistake analysis yet."}
                    />
                </div>

                <div className="space-y-6">
                    {svgAnimationEnabled && (
                        // 切换界面语言时自动显示对应语言的动画；key 让播放器随语言重新加载
                        <SvgAnimationExplainer
                            key={language}
                            errorItemId={item.id}
                            svgAnimation={language === 'en' ? item.svgAnimationEn : item.svgAnimation}
                            hasOtherLanguage={!!(language === 'en' ? item.svgAnimation : item.svgAnimationEn)}
                            onChange={handleSvgAnimationChange}
                        />
                    )}

                    {geogebraEnabled && <GeogebraSection errorItemId={item.id} commands={item.geogebraCommands} onUpdate={updateItem} />}

                    <NotesCard item={item} onUpdate={updateItem} />
                </div>
            </div>

            <ErrorAssistant
                itemId={item.id}
                item={{
                    shortId: item.shortId,
                    subjectName: item.subject?.name,
                    gradeSemester: item.gradeSemester,
                    questionType: item.questionType,
                    questionText: item.questionText ?? "",
                    wrongAnswerText: item.wrongAnswerText,
                    answerText: item.answerText ?? "",
                    analysis: item.analysis ?? "",
                    knowledgePoints: item.knowledgePoints,
                }}
                onApplied={reload}
                onLocateAnalysis={() => {
                    // 助手在右侧时，把解析卡片滚到可视区（配合抽屉让位，不遮挡）
                    document.getElementById("detail-analysis")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
            />

            {nav && <ItemNav prevId={nav.prevId} nextId={nav.nextId} index={nav.index} total={nav.total} />}

            <ImageViewer src={viewerImageUrl} onClose={() => setViewerImageUrl(null)} />
        </main>
    );
}
