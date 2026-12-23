"use client";

import { useState, Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Camera, FileUp, PenLine, Sparkles } from "lucide-react";
import { BatchImportPanel } from "@/components/batch-import-panel";
import { CorrectionEditor } from "@/components/correction-editor";
import { DirectTextEditor } from "@/components/direct-text-editor";
import { FileImportPanel } from "@/components/file-import/file-import-panel";
import { HomeHero } from "@/components/home-hero";
import { HomeStatsBar } from "@/components/home-stats-bar";
import { ImportRightRail } from "@/components/import-preview/import-right-rail";
import type { GradeSuggestion } from "@/components/import-preview/import-right-rail";
import { ImageCropper } from "@/components/image-cropper";
import { ImportResultBanner } from "@/components/import-result-banner";
import { PendingImportTask } from "@/components/import-tasks/pending-import-task";
import { QuestionPartsBar } from "@/components/question-parts-bar";
import { QuestionSaveError } from "@/components/question-save-error";
import { TextInputZone } from "@/components/text-input-zone";
import { UploadZone } from "@/components/upload-zone";
import { PageLoading } from "@/components/ui/page-loading";
import { ProgressFeedback } from "@/components/ui/progress-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";
import { MAX_QUESTION_PARTS, useQuestionImport } from "@/lib/hooks/use-question-import";
import { useStoredChoice } from "@/lib/hooks/use-stored-choice";
import { HOME_INPUT_MODES, INPUT_MODE_STORAGE_KEY } from "@/lib/ui-preferences";
import type { HomeInputMode } from "@/lib/ui-preferences";
import type { Notebook, PaginatedResponse } from "@/types/api";

/** 直接录入（不经 AI）提交的内容 */
interface DirectEntry {
    questionText: string;
    answerText: string;
    analysis: string;
    wrongAnswerText: string;
    mistakeAnalysis: string;
    mistakeStatus: string;
    knowledgePoints: string[];
    subjectId: string;
    gradeSemester?: string;
    paperLevel?: string;
}

function HomeContent() {
    const { t } = useLanguage();
    usePageTitle(t.pageTitle.home);
    const searchParams = useSearchParams();
    const router = useRouter();
    const initialNotebookId = searchParams.get("notebook");
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);
    const [dueCount, setDueCount] = useState<number | null>(null);
    // Input mode: "image" for photo upload, "text" for AI solve, "direct" for manual entry, "file" for question bank files
    // 记住上次的录入方式
    const [inputMode, setInputMode] = useStoredChoice<HomeInputMode>(INPUT_MODE_STORAGE_KEY, HOME_INPUT_MODES, "image");

    // 右侧栏：目标错题本 / 年级学期
    const [selectedNotebookId, setSelectedNotebookId] = useState(initialNotebookId ?? "");
    const [gradeValue, setGradeValue] = useState("");
    /** 一次选了多张照片：先问这批怎么分题，再交给识别（自动 / 手工逐张框选） */
    const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
    const [gradeSuggestion, setGradeSuggestion] = useState<GradeSuggestion | null>(null);
    const [preview, setPreview] = useState<{ fileName: string; fileType: string; buffer?: ArrayBuffer; text?: string } | null>(null);
    const [, setPdfPage] = useState(1);

    const targetNotebookId = selectedNotebookId || null;
    const targetNotebook = targetNotebookId ? notebooks.find(n => n.id === targetNotebookId) : undefined;

    const flow = useQuestionImport({
        logPrefix: '[Home]',
        analyzeSubjectId: targetNotebookId,
        importSubjectId: initialNotebookId,
        textNotebook: targetNotebook && { id: targetNotebook.id, name: targetNotebook.name },
    });

    useEffect(() => {
        // Fetch notebooks for auto-selection
        apiClient.get<Notebook[]>("/api/notebooks")
            .then(data => setNotebooks(data))
            .catch(err => frontendLogger.error('[Home]', 'Failed to fetch notebooks', { error: err }));
        apiClient.get<PaginatedResponse<unknown>>("/api/review/due?pageSize=1")
            .then(data => setDueCount(data.total))
            .catch(err => frontendLogger.error('[Home]', 'Failed to fetch due reviews', { error: err }));
    }, []);

    // 年级/学期建议：拿到录入文字后请求一次（只给建议，用户可改）
    useEffect(() => {
        const text = preview?.text?.trim();
        if (!text || text.length < 8) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 录入文字变化时同步清空年级建议
            setGradeSuggestion(null);
            return;
        }
        let cancelled = false;
        fetch("/api/grade/guess", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: text.slice(0, 4000) }),
        })
            .then((response) => (response.ok ? response.json() as Promise<GradeSuggestion> : null))
            .then((data) => { if (!cancelled) setGradeSuggestion(data); })
            .catch(() => { if (!cancelled) setGradeSuggestion(null); });
        return () => { cancelled = true; };
    }, [preview?.text]);

    const handleDirectSave = async (data: DirectEntry): Promise<void> => {
        flow.setAnalysisStep('saving');
        await flow.saveQuestion({
            ...data,
            wrongAnswerText: data.wrongAnswerText || null,
            mistakeAnalysis: data.mistakeAnalysis || null,
            mistakeStatus: data.mistakeStatus || "unknown",
            originalImageUrl: "",
        });
        flow.setAnalysisStep('idle');
    };

    const totalItems = notebooks.reduce((sum, n) => sum + (n._count?.errorItems || 0), 0);
    const inputModes = [
        { value: "image" as const, icon: Camera, label: t.app?.uploadImage || "Take Photo" },
        { value: "text" as const, icon: Sparkles, label: t.app?.manualInput || "Manual Input" },
        { value: "file" as const, icon: FileUp, label: t.app?.fileImport || "Import File" },
        { value: "direct" as const, icon: PenLine, label: t.app?.directInput || "Manual Entry" },
    ];

    return (
        <main className="min-h-screen">
            <ProgressFeedback status={flow.analysisStep} completed={flow.completedStages} />

            <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
                <QuestionSaveError message={flow.saveError} onDismiss={flow.dismissSaveError} />
                {flow.step === "upload" && (
                    <>
                        {/* 顶部固定横栏：错题本 / 错题数 / 今日待复习 */}
                        <div className="sticky top-0 z-30 -mx-4 mb-6 border-b bg-muted/60 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-muted/50 md:-mx-8 md:px-8 dark:bg-muted/25">
                            <HomeStatsBar notebookCount={notebooks.length} itemCount={totalItems} dueCount={dueCount} />
                        </div>

                        {/* 两栏：主=录入区 右=目标错题本/年级 */}
                        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
                        <div className="order-1 min-w-0 space-y-6 lg:order-none">
                        <HomeHero
                            targetNotebook={initialNotebookId ? targetNotebook?.name : undefined}
                        />

                        <div className="space-y-4">
                            <SegmentedControl options={inputModes} value={inputMode} onChange={setInputMode} />

                            {flow.pendingTask && (
                                <PendingImportTask task={flow.pendingTask} onRefresh={flow.refreshPendingTask} onDismiss={flow.dismissPendingTask} />
                            )}

                            {flow.lastImported && (
                                <ImportResultBanner imported={flow.lastImported} onDismiss={flow.dismissImported} />
                            )}

                            {flow.batchImages ? (
                                <BatchImportPanel
                                    images={flow.batchImages}
                                    subjectId={initialNotebookId}
                                    onClose={flow.closeBatch}
                                />
                            ) : inputMode === "image" ? (
                                <>
                                {flow.parts.length > 0 && (
                                    <QuestionPartsBar
                                        parts={flow.parts.map((part) => part.dataUrl)}
                                        busy={flow.isBusy}
                                        onFinish={() => void flow.finishParts()}
                                        onDiscard={flow.discardParts}
                                    />
                                )}
                                <UploadZone
                                    onImageSelect={flow.selectImage}
                                    onImagesSelect={(files) => setPendingFiles(files)}
                                    isAnalyzing={flow.isBusy}
                                />
                            </>
                            ) : inputMode === "text" ? (
                                <TextInputZone
                                    onSubmit={flow.submitText}
                                    isAnalyzing={flow.isBusy}
                                    defaultNotebookName={targetNotebook?.name}
                                    onCreateBatch={flow.createTextBatch}
                                    creatingBatch={flow.creatingBatch}
                                    onSwitchToFileImport={() => setInputMode("file")}
                                />
                            ) : inputMode === "file" ? (
                                <FileImportPanel
                                    defaultNotebookId={selectedNotebookId || undefined}
                                    onPreview={(next) => {
                                        // 解析完成时只回传文字，buffer 要沿用上一次的，否则预览会被清空
                                        setPreview((previous) => (next ? { ...previous, ...next, buffer: next.buffer ?? previous?.buffer } : null));
                                        if (next?.buffer) setPdfPage(1);
                                    }}
                                />
                            ) : (
                                <DirectTextEditor
                                    onSubmit={handleDirectSave}
                                    defaultNotebookId={targetNotebookId || undefined}
                                    defaultNotebookName={targetNotebook?.name}
                                    isSaving={flow.analysisStep === 'saving'}
                                />
                            )}
                        </div>
                    </div>
                    <div className="order-3 min-w-0 lg:order-none">
                    <ImportRightRail
                        notebooks={notebooks}
                        notebookId={selectedNotebookId}
                        onNotebookChange={(id) => {
                            setSelectedNotebookId(id);
                            const next = new URLSearchParams(searchParams.toString());
                            if (id) next.set("notebook", id); else next.delete("notebook");
                            // 写到 /import 自己头上：根路径 / 已改成按角色分流的重定向，写 / 会把 ?notebook= 丢掉
                            router.replace(`/import${next.toString() ? `?${next.toString()}` : ""}`);
                        }}
                        grade={gradeValue}
                        onGradeChange={setGradeValue}
                        suggestion={gradeSuggestion}
                        onAdoptGrade={setGradeValue}
                    />
                    </div>
                    </div>
                    </>
                )}

                {flow.croppingImage && (
                    <ImageCropper
                        imageSrc={flow.croppingImage}
                        open={flow.isCropperOpen}
                        onClose={flow.closeCropper}
                        onRegionsSelected={flow.cropRegions}
                        allowMulti={flow.parts.length === 0}
                        onAutoSplit={flow.parts.length === 0 ? flow.autoSplitImage : undefined}
                        onAddPart={flow.parts.length < MAX_QUESTION_PARTS - 1 ? flow.addPart : undefined}
                        partCount={flow.parts.length}
                        onRotate={flow.rotateImage}
                    />
                )}

                {flow.step === "review" && flow.parsedData && (
                    <CorrectionEditor
                        initialData={flow.parsedData}
                        onSave={flow.saveReviewed}
                        onCancel={flow.cancelReview}
                        imagePreview={flow.currentImage}
                        initialSubjectId={targetNotebookId || undefined}
                        aiTimeout={flow.aiTimeout}
                    />
                )}
            </div>

            {pendingFiles && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
                    <div className="w-full max-w-md rounded-lg border bg-background p-5 shadow-xl">
                        <h3 className="text-base font-semibold">这批照片怎么分题？</h3>
                        <p className="mt-1 text-xs text-muted-foreground">共 {pendingFiles.length} 张。无论哪种方式，识别结果都会先进预览页，你确认后才入错题本。</p>
                        <div className="mt-4 space-y-2">
                            <button
                                type="button"
                                className="w-full rounded-md border bg-card px-3 py-2.5 text-left hover:bg-accent"
                                onClick={() => { const files = pendingFiles; setPendingFiles(null); void flow.selectImages(files, "auto"); }}
                            >
                                <span className="block text-sm font-medium">自动分题（推荐）</span>
                                <span className="block text-[11px] text-muted-foreground">每张照片交给 AI 自己找出题目边界并分题</span>
                            </button>
                            <button
                                type="button"
                                className="w-full rounded-md border bg-card px-3 py-2.5 text-left hover:bg-accent"
                                onClick={() => { const files = pendingFiles; setPendingFiles(null); void flow.selectImages(files, "manual"); }}
                            >
                                <span className="block text-sm font-medium">手工逐张框选</span>
                                <span className="block text-[11px] text-muted-foreground">逐张弹框选，自己圈出题目范围（可跳过剩下的）</span>
                            </button>
                        </div>
                        <div className="mt-4 flex justify-end">
                            <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setPendingFiles(null)}>取消</button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}

export default function Home() {
    return (
        <Suspense fallback={<PageLoading />}>
            <HomeContent />
        </Suspense>
    );
}