"use client";

import { useState } from "react";
import { MarkdownEditor } from "@/components/markdown-editor";
import { StructuredQuestion } from "@/components/question/structured-question";
import { RegenerateFigureButton } from "@/components/regenerate-figure-button";
import { ReplaceQuestionImageButton } from "@/components/replace-question-image-button";
import { DeleteOriginalImageButton } from "@/components/delete-original-image-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { EditButton, SaveCancelButtons, SectionHeader } from "./edit-controls";
import { FigureBlock } from "./figure-block";
import { resolveFigures, figureColumnsFrom } from "@/lib/question/figures";
import { DifficultyStars } from "@/components/difficulty-stars";
import { DetailChip } from "./detail-chips";
import { attributionLabel } from "@/lib/question/error-cause";
import { extractStemNumber } from "@/lib/question/stem-text";
import { sizeBlanksByAnswer } from "@/lib/question/answer-blanks";
import { QuestionTags } from "./question-tags";
import { ToggleImage } from "./toggle-image";
import type { ErrorItemDetail, UpdateErrorItem } from "./types";
import { useEditableField } from "./use-editable-field";

interface QuestionCardProps {
    item: ErrorItemDetail;
    educationStage?: string;
    /** 保存字段到服务端并合并到页面状态，失败时抛出 */
    saveFields: (fields: Partial<ErrorItemDetail>) => Promise<void>;
    /** 只合并到页面状态（服务端已更新） */
    onUpdate: UpdateErrorItem;
    reload: () => Promise<void>;
    /** 难度星级：改了就保存（详情页顶部不再放星级，挪到「题目」这一行） */
    onDifficultyChange?: (value: number | null) => void;
    difficultySaving?: boolean;
    onEnlarge: (src: string) => void;
}

/** 题目卡片：题干与配图、知识点标签、题目信息和原图 */
export function QuestionCard({ item, educationStage, saveFields, onUpdate, reload, onEnlarge, onDifficultyChange, difficultySaving }: QuestionCardProps) {
    const { t } = useLanguage();
    // 图形题（"如图…"）配图默认展开：以前默认折叠，用户看到题干没图就以为图丢了。
    // 用「用户是否手动隐藏」记录，item 切换时自动回到默认展开
    // 用户要求：进入详情页时原题图片默认折叠，需要看再点开
    const [imageHidden, setImageHidden] = useState(true);
    const showImage = Boolean(item.originalImageUrl) && !imageHidden;
    // 大题号（第5题 / 9.）抽出来放进标题旁的小标签，正文里不再出现；小题号保留
    // 大题号抽成标签；填空横线按答案长度放大（小朋友手写需要更长）
    const { number: stemNumber, rest: rawStem } = extractStemNumber(item.questionText);
    // 大题前提（如「一 选出与画线单词同类的一项。」）独立一行、灰字小一号渲染在题干前，
    // 保证「光零零的小题」有上下文（用户 2026-12-16：缺题干要求=错题质量差）
    const stemBody = sizeBlanksByAnswer(rawStem, item.answerText);
    const figures = resolveFigures({
        figuresJson: item.figuresJson,
        figureImageUrl: item.figureImageUrl,
        figureSvg: item.figureSvg,
        figureScale: item.figureScale,
        figureAlign: item.figureAlign,
    });
    const question = useEditableField({
        read: () => item.questionText,
        save: (questionText) => saveFields({ questionText }),
        logLabel: 'question',
    });

    return (
        <Card>
            <CardHeader>
                <SectionHeader
                    title={
                        <div className="flex flex-wrap items-center gap-2">
                            <CardTitle>{t.detail.question}</CardTitle>
                            {stemNumber && <DetailChip tone="number" label={stemNumber} title="大题号（原题里的编号）" />}
                            {(() => {
                                const attribution = (item as { attribution?: { behavior: string | null; ecode: string | null; confidence: number | null } | null }).attribution;
                                return attribution ? (
                                    <DetailChip
                                        tone="attribution"
                                        label={attributionLabel(attribution)}
                                        title={attribution.confidence ? `置信度 ${Math.round(attribution.confidence * 100)}%` : undefined}
                                    />
                                ) : null;
                            })()}
                            <DifficultyStars size="sm" value={item.difficultyStars} onChange={onDifficultyChange} disabled={difficultySaving} />
                        </div>
                    }
                    actions={!question.editing && <EditButton onClick={question.start} />}
                />
            </CardHeader>
            <CardContent className="space-y-4">
                {/* 大题要求（groupStem）放最前：小题前先给上下文，避免「光零零一道题」看不懂（2026-12-17 用户） */}
                {item.groupStem && (
                    <div className="rounded-md border border-dashed border-muted bg-muted/30 px-3 py-1.5">
                        <p className="text-sm leading-relaxed text-muted-foreground">{item.groupStem}</p>
                    </div>
                )}
                {question.editing ? (
                    <div className="space-y-3">
                        <MarkdownEditor value={question.value} onChange={question.setValue} placeholder="Enter question text..." rows={8} className="w-full font-mono text-sm" />
                        <SaveCancelButtons onSave={question.submit} onCancel={question.cancel} />
                    </div>
                ) : figures.length > 0 ? (
                    <FigureBlock
                        key={item.figuresJson ?? (item.figureImageUrl ? "img" : item.figureSvg ? "svg" : "none")}
                        itemId={item.id}
                        collapsible
                        figures={figures}
                        originalImageUrl={item.originalImageUrl}
                        /* 题干交给配图区组合渲染：这样「右侧 / 左侧」并排才排得起来 */
                        stem={<StructuredQuestion text={stemBody} subject={item.subject?.name ?? null} />}
                        /* 用户要求：「AI 重新生成配图」放在「再加一张配图」后面 */
                        extraActions={item.originalImageUrl ? (
                            <RegenerateFigureButton
                                errorItemId={item.id}
                                /* 整组配图一起回传：只更新单图字段会让列表与库不一致 */
                                onDone={(figure) => onUpdate({
                                    hasFigure: figure.hasFigure,
                                    figureSvg: figure.figureSvg,
                                    figuresJson: figure.figuresJson,
                                    figureImageUrl: figure.figureImageUrl,
                                    figureScale: figure.figureScale,
                                    figureAlign: figure.figureAlign ?? undefined,
                                })}
                            />
                        ) : null}
                        onSaveFigures={(items) => saveFields(figureColumnsFrom(items))}
                    />
                ) : (
                    <StructuredQuestion text={stemBody} subject={item.subject?.name ?? null} />
                )}

                <QuestionTags item={item} educationStage={educationStage} onChanged={reload} />

                <div className="pt-3">
                    <ToggleImage
                        src={item.originalImageUrl}
                        alt={t.detail.originalProblem || "Original Problem"}
                        showLabel={t.replaceImage?.view || "View original image"}
                        hideLabel={t.replaceImage?.hide || "Hide original image"}
                        variant="outline"
                        visible={showImage}
                        onVisibleChange={(visible) => setImageHidden(!visible)}
                        onEnlarge={onEnlarge}
                        actions={<>
                            <ReplaceQuestionImageButton
                                errorItemId={item.id}
                                hasImage={!!item.originalImageUrl}
                                onDone={(originalImageUrl) => { onUpdate({ originalImageUrl }); setImageHidden(false); }}
                            />
                            {item.originalImageUrl ? (
                                <DeleteOriginalImageButton
                                    errorItemId={item.id}
                                    onDeleted={() => { onUpdate({ originalImageUrl: "" }); setImageHidden(true); }}
                                />
                            ) : null}
                        </>}
                    />
                </div>
            </CardContent>
        </Card>
    );
}
