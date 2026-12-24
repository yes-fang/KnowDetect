"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { MutableRefObject, ReactNode } from "react";
import { Loader2, RefreshCw, Save } from "lucide-react";
import { GeogebraDraft } from "@/components/correction-editor/geogebra-draft";
import { MetaFields } from "@/components/correction-editor/meta-fields";
import { MistakeFields } from "@/components/correction-editor/mistake-fields";
import { PreviewPanel } from "@/components/correction-editor/preview-panel";
import { MarkdownEditor } from "@/components/markdown-editor";
import { TagInput } from "@/components/tag-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getFixedQuestionGrade } from "@/lib/question/question-grade";
import { inferSubjectFromName } from "@/lib/tags/knowledge-tags";
import { normalizeMistakeStatusForSave } from "@/lib/question/mistake-status";
import { usePaperGroups } from "@/lib/hooks/use-paper-groups";
import { getReanswerErrorMessage } from "@/lib/question/reanswer-error";
import { buildReanswerRequestBody } from "@/lib/question/reanswer-request";
import type { CorrectionDraft } from "@/components/correction-editor/types";
import type { ReanswerQuestionResult } from "@/lib/ai/types";
import type { Notebook, UserProfile } from "@/types/api";

interface CorrectionEditorProps {
    initialData: CorrectionDraft;
    onSave: (data: CorrectionDraft) => Promise<void>;
    onCancel: () => void;
    imagePreview?: string | null;
    initialSubjectId?: string;
    aiTimeout?: number;
    /**
     * batch：批次校准页（图二）用的双列变体——左列=属性+题干+配图区+知识点，右列=答案+解析+错因。
     * 不显示原图卡片与预览面板（校准页左栏已单独展示切图与题干预览）。
     */
    variant?: "standalone" | "batch";
    /** batch 变体专用：在「题目内容」与「知识点」之间插入配图调整区 */
    figureSlot?: (data: CorrectionDraft, update: (fields: Partial<CorrectionDraft>) => void) => ReactNode;
    /** 编辑内容变化（实时）：父组件用它把「题目预览」跟编辑框同步 —— 以前预览读的是服务端快照，改了题干也不动 */
    onDataChange?: (data: CorrectionDraft) => void;
    /**
     * batch 变体专用：把「保存 / 取消」交给外部顶栏渲染（顶部固定栏），
     * 编辑器自己不再重复放一条标题行按钮。父组件拿到句柄后即可在顶栏触发保存。
     */
    actionsRef?: MutableRefObject<{ save: () => void; cancel: () => void } | null>;
    /** 句柄注册/注销时通知父组件（顶栏据此启用/禁用保存按钮） */
    onActionsReady?: (ready: boolean) => void;
    /** 不渲染内部标题行（按钮已移到顶部固定栏时用） */
    hideHeader?: boolean;
}

/** AI 识别后的校对页：左侧编辑，右侧预览，确认后保存到错题本 */
export function CorrectionEditor({ initialData, onSave, onCancel, imagePreview, initialSubjectId, aiTimeout, variant = "standalone", figureSlot, actionsRef, onActionsReady, hideHeader = false, onDataChange }: CorrectionEditorProps) {
    const { timeZone } = useTimeZone();
    const { t, language } = useLanguage();
    // 「按原样入库」路径用占位空格通过 ParsedQuestionSchema 的 min(1) 校验，此处还原为空串，
    // 与手工录入留空时的编辑体验一致
    const blankToEmpty = (text: string) => (text.trim() ? text : "");
    const [data, setData] = useState<CorrectionDraft>({
        ...initialData,
        answerText: blankToEmpty(initialData.answerText),
        analysis: blankToEmpty(initialData.analysis),
        wrongAnswerText: initialData.wrongAnswerText || "",
        mistakeAnalysis: initialData.mistakeAnalysis || "",
        mistakeStatus: initialData.mistakeStatus || "unknown",
        subjectId: initialSubjectId,
        gradeSemester: initialData.gradeSemester || "",
    });
    const gradeEdited = useRef(false);
    /** 用户手动选过错题本后，不再用 AI 识别的科目覆盖 */
    const subjectTouched = useRef(false);
    const update = (fields: Partial<CorrectionDraft>) => {
        if ('gradeSemester' in fields) gradeEdited.current = true;
        if ('subjectId' in fields) subjectTouched.current = true;
        setData(prev => ({ ...prev, ...fields }));
    };

    /* 把编辑中的内容实时同步给父组件（左栏「题目预览」要用它）；
       用 ref 保存回调，避免父组件每次渲染换函数导致重复通知 */
    const onDataChangeRef = useRef(onDataChange);
    useEffect(() => { onDataChangeRef.current = onDataChange; }, [onDataChange]);
    const notifiedRef = useRef<CorrectionDraft | null>(null);
    useEffect(() => {
        if (notifiedRef.current === data) return;
        notifiedRef.current = data;
        onDataChangeRef.current?.(data);
    }, [data]);
    // 未手工选卷时随星级更新默认值，手工选择后优先保留。
    const { groups: paperGroups } = usePaperGroups();
    const defaultPaperLevelId = (() => {
        if (data.paperLevel) return data.paperLevel;
        const key = typeof data.difficultyStars === "number" && data.difficultyStars >= 4 ? "b" : "a";
        return paperGroups.find((g) => g.key === key && g.isActive)?.id || "";
    })();
    const paperLevel = data.paperLevel || defaultPaperLevelId;
    const [isReanswering, setIsReanswering] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    // GeoGebra 动态演示默认关闭，用户在设置中开启后才显示
    const [geogebraEnabled, setGeogebraEnabled] = useState(false);
    const [educationStage, setEducationStage] = useState<string | undefined>(undefined);
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);

    // 加载错题本（推断知识点学科）和用户信息（计算当前年级）
    useEffect(() => {
        apiClient.get<Notebook[]>("/api/notebooks")
            .then(list => {
                setNotebooks(list);
                // 科目自动填充：AI 解析结果里有 subject（如"英语"），错题本按科目命名，直接选中；
                // 用户手动改过 subjectId 就不再覆盖（subjectTouched）。
                setData(prev => {
                    if (prev.subjectId || subjectTouched.current || !prev.subject) return prev;
                    const name = prev.subject.trim();
                    const match = list.find(notebook => notebook.name === name)
                        ?? list.find(notebook => notebook.name.includes(name) || name.includes(notebook.name));
                    return match ? { ...prev, subjectId: match.id } : prev;
                });
            })
            .catch(err => frontendLogger.error('[CorrectionEditor]', 'Failed to fetch notebooks', { error: err }));

        apiClient.get<UserProfile>("/api/user")
            .then(user => {
                setGeogebraEnabled(!!user?.enableGeogebra);
                if (user) {
                    const grade = getFixedQuestionGrade(user, timeZone);
                    setData(prev => prev.gradeSemester || gradeEdited.current ? prev : { ...prev, gradeSemester: grade || '' });
                    setEducationStage(user.educationStage || undefined);
                }
            })
            .catch(err => frontendLogger.error('[CorrectionEditor]', 'Failed to fetch user info for grade calculation', { error: err }));
    }, [language, timeZone]);

    // 按修正后的题目重新解题
    const handleReanswer = async () => {
        if (!data.questionText.trim()) {
            toast.warning(t.editor.enterQuestionFirst || 'Please enter question text first');
            return;
        }

        setIsReanswering(true);
        try {
            const requestBody = buildReanswerRequestBody({
                questionText: data.questionText,
                language,
                subject: data.subject,
                imagePreview,
                gradeSemester: data.gradeSemester ?? undefined,
                subjectId: data.subjectId,
            });
            frontendLogger.info('[Reanswer]', requestBody.imageBase64 ? 'Sending image + text (image available for mistake analysis)' : 'Sending text only (no image available)', { timeout: aiTimeout });

            const result = await apiClient.post<ReanswerQuestionResult>("/api/reanswer", requestBody, { timeout: aiTimeout || 180000, recoverable: true });
            setData(prev => ({
                ...prev,
                answerText: result.answerText,
                analysis: result.analysis,
                knowledgePoints: result.knowledgePoints,
                wrongAnswerText: result.wrongAnswerText || "",
                mistakeAnalysis: result.mistakeAnalysis || "",
                mistakeStatus: normalizeMistakeStatusForSave(result.mistakeStatus, result.wrongAnswerText),
                // 重新解题给出星级时更新，否则保留原星级
                difficultyStars: result.difficultyStars ?? prev.difficultyStars,
                // 重新解题给出题型时更新，否则保留原题型
                questionType: result.questionType ?? prev.questionType,
            }));
            toast.success(t.editor.reanswerSuccess || '✅ Answer and analysis updated!');
        } catch (error) {
            frontendLogger.error('[CorrectionEditor]', 'Reanswer failed', { error });
            toast.error(getReanswerErrorMessage(error, t));
        } finally {
            setIsReanswering(false);
        }
    };

    const handleSave = useCallback(async () => {
        if (!data.subjectId) {
            toast.warning(t.editor.messages?.selectNotebook || "Please select a notebook");
            return;
        }
        if (isSaving) return; // 防止重复点击
        setIsSaving(true);
        try {
            await onSave({ ...data, paperLevel, mistakeStatus: normalizeMistakeStatusForSave(data.mistakeStatus, data.wrongAnswerText) });
        } finally {
            setIsSaving(false);
        }
    }, [data, paperLevel, onSave, isSaving, t]);

    // 把保存/取消句柄交给父组件顶栏（顶部固定栏）；卸载时清空，避免顶栏点到已消失的编辑器
    useEffect(() => {
        if (!actionsRef) return;
        actionsRef.current = { save: () => { void handleSave(); }, cancel: onCancel };
        onActionsReady?.(true);
        return () => { actionsRef.current = null; onActionsReady?.(false); };
    }, [actionsRef, onActionsReady, onCancel, handleSave]);

    const markdownPlaceholder = t.editor.placeholder || "Supports Markdown and LaTeX...";
    const tagSubject = inferSubjectFromName(notebooks.find(n => n.id === data.subjectId)?.name || null) || inferSubjectFromName(data.subject || null) || undefined;

    const isBatch = variant === "batch";
    const metaFields = <MetaFields data={data} paperLevel={paperLevel} onChange={update} compact={variant === "batch"} />;
    const questionBlock = (
        <div className="space-y-2">
            <Label>{t.editor.question}</Label>
            <MarkdownEditor
                value={data.questionText}
                onChange={(questionText) => update({ questionText })}
                defaultMode="preview"
                className="min-h-[150px] font-mono text-sm"
                placeholder={markdownPlaceholder}
            />
            {/* 校准页里「重新解题」是低频兜底动作：降成次级小按钮，右侧对齐；解析页保持原样 */}
            <div className={isBatch ? "flex items-center justify-between gap-2" : "contents"}>
                <Button
                    variant={isBatch ? "ghost" : "default"}
                    size="sm"
                    onClick={handleReanswer}
                    disabled={isReanswering || !data.questionText.trim()}
                    className={isBatch ? "h-7 px-2 text-xs text-muted-foreground hover:text-primary" : "w-full bg-gradient-to-r from-indigo-600 to-violet-500 hover:from-indigo-700 hover:to-violet-600 text-white font-medium"}
                >
                    {isReanswering ? (
                        <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{t.editor.reanswering || 'AI solving...'}</>
                    ) : (
                        <><RefreshCw className={isBatch ? "mr-1 h-3.5 w-3.5" : "mr-2 h-4 w-4"} />{t.editor.reanswer || '🔄 Reanswer (based on corrected question)'}</>
                    )}
                </Button>
                <p className={isBatch ? "text-[11px] text-muted-foreground" : "text-xs text-muted-foreground"}>
                    {t.editor.reanswerHint || '💡 If the question was misrecognized, correct it and click to regenerate answer'}
                </p>
            </div>
        </div>
    );
    const tagsBlock = (
        <div className="space-y-2">
            <Label>{t.editor.tags}</Label>
            <TagInput
                value={data.knowledgePoints}
                onChange={(knowledgePoints) => update({ knowledgePoints })}
                placeholder={t.editor.tagsPlaceholder || "Enter knowledge tags..."}
                enterHint={t.editor.createTagHint}
                subject={tagSubject}
                gradeStage={educationStage}
            />
            <p className="text-xs text-muted-foreground">
                {t.editor.tagsHint || "💡 Tag suggestions will appear as you type"}
            </p>
        </div>
    );
    const editorHeight = isBatch ? "min-h-[64px]" : "min-h-[100px]";
    const analysisHeight = isBatch ? "min-h-[120px]" : "min-h-[200px]";
    const answerBlock = (
        <div className="space-y-2">
            <Label>{t.editor.answer}</Label>
            <MarkdownEditor value={data.answerText} onChange={(answerText) => update({ answerText })} defaultMode="preview" className={`${editorHeight} font-mono text-sm`} placeholder={markdownPlaceholder} />
        </div>
    );
    const analysisBlock = (
        <div className="space-y-2">
            <Label>{t.editor.analysis}</Label>
            <MarkdownEditor value={data.analysis} onChange={(analysis) => update({ analysis })} defaultMode="preview" className={`${analysisHeight} font-mono text-sm`} placeholder={markdownPlaceholder} />
        </div>
    );

    return (
        <div className="space-y-4">
            {!hideHeader && <div className="flex items-center justify-between gap-2">
                <h2 className={isBatch ? "text-base font-semibold" : "text-2xl font-bold"}>{t.editor.title}</h2>
                <div className="flex gap-2">
                    <Button variant="outline" size={isBatch ? "sm" : "default"} onClick={onCancel}>
                        {t.editor.cancel}
                    </Button>
                    <Button onClick={handleSave} disabled={isSaving} size={isBatch ? "sm" : "default"}>
                        {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        {isSaving ? (t.common?.pleaseWait || "Please wait...") : t.editor.save}
                    </Button>
                </div>
            </div>}

            {isBatch ? (
                /* 批次校准页：**单列**到底。三栏时每栏都太窄，解析/题干被挤成窄条、底部还被裁掉
                   （2026-11-27 用户反馈）。改成一条纵轴：题干区 → 答案区 → 错因，靠分隔线分组。 */
                <div className="space-y-5">
                    <section className="space-y-4" aria-label="题目">
                        {metaFields}
                        {questionBlock}
                        {/* eslint-disable-next-line react-hooks/refs -- 渲染插槽需要把 update 交给配图区；update 只做 setData，不读 ref */}
                        {figureSlot?.(data, update)}
                        {tagsBlock}
                    </section>
                    <section className="space-y-4 border-t border-border/70 pt-5" aria-label="答案与解析">
                        {answerBlock}
                        {analysisBlock}
                        <MistakeFields data={data} onChange={update} compact={variant === "batch"} />
                    </section>
                </div>
            ) : (
                <div className="grid gap-6 lg:grid-cols-2">
                    {/* 左侧：编辑区 */}
                    <div className="space-y-6">
                        {imagePreview && (
                            <Card>
                                <CardContent className="p-4">
                                    <img src={imagePreview} alt="Original" className="w-full rounded-md" />
                                </CardContent>
                            </Card>
                        )}
                        {metaFields}
                        {questionBlock}
                        {tagsBlock}
                        {answerBlock}
                        {analysisBlock}
                        <MistakeFields data={data} onChange={update} />
                    </div>

                    {/* 右侧：预览区 */}
                    <PreviewPanel data={data}>
                        {geogebraEnabled && <GeogebraDraft data={data} onChange={update} />}
                    </PreviewPanel>
                </div>
            )}
        </div>
    );
}
