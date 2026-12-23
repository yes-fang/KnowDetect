"use client";

import { DifficultyStars } from "@/components/difficulty-stars";
import { GradeSemesterSelect } from "@/components/grade-semester-select";
import { NotebookSelector } from "@/components/notebook-selector";
import { PaperGroupSelect } from "@/components/paper-group-select";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { NO_QUESTION_TYPE, QUESTION_TYPES } from "@/lib/question/question-type";
import type { CorrectionDraft, UpdateDraft } from "./types";

interface MetaFieldsProps {
    data: CorrectionDraft;
    /** 未手工选卷时由星级推算的卷别分组 id */
    paperLevel: string;
    onChange: UpdateDraft;
    /** 校准页用的紧凑版：两行搞定，标签小一号 */
    compact?: boolean;
}

/** 归属错题本、题型、年级学期、卷别与难度星级 */
export function MetaFields({ data, paperLevel, onChange, compact = false }: MetaFieldsProps) {
    const { t } = useLanguage();

    const labelCls = compact ? "text-[10px] font-normal leading-none text-muted-foreground" : "";
    const controlCls = compact ? "[&_[role=combobox]]:h-8 [&_[role=combobox]]:text-xs [&>select]:h-8 [&>select]:text-xs" : "";

    const notebookNode = (
        <div className={compact ? "space-y-1" : "space-y-2"}>
            <Label className={labelCls}>{t.editor.selectNotebook || "Select Notebook"}</Label>
            <div className={controlCls}>
                <NotebookSelector value={data.subjectId} onChange={(subjectId) => onChange({ subjectId })} />
            </div>
        </div>
    );
    const typeNode = (
        <div className={compact ? "space-y-1" : "space-y-2"}>
            <Label className={labelCls}>{t.questionType.label || "Question Type"}</Label>
            <Select
                value={data.questionType || ""}
                onValueChange={(value) => onChange({ questionType: value === NO_QUESTION_TYPE ? null : value })}
            >
                <SelectTrigger className={compact ? "h-8 text-xs" : undefined}>
                    <SelectValue placeholder={t.questionType.notSet || "Not set"} />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={NO_QUESTION_TYPE}>{t.questionType.clear || "Clear"}</SelectItem>
                    {QUESTION_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                            {t.questionType.names?.[type] || type}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
    const gradeNode = (
        <div className={compact ? "space-y-1" : "space-y-2"}>
            <Label htmlFor="correction-grade-semester" className={labelCls}>{t.editor.gradeSemester || "Grade/Semester"}</Label>
            <div className={controlCls}>
                <GradeSemesterSelect
                    id="correction-grade-semester"
                    value={data.gradeSemester || ""}
                    onChange={(gradeSemester) => onChange({ gradeSemester })}
                />
            </div>
        </div>
    );
    const paperNode = (
        <div className={compact ? "space-y-1" : "space-y-2"}>
            <Label className={labelCls}>{t.editor.paperLevel || "Paper Level"}</Label>
            <div className={controlCls}>
                <PaperGroupSelect value={paperLevel} onChange={(val) => onChange({ paperLevel: val })} />
            </div>
        </div>
    );
    const difficultyNode = (
        <div className={compact ? "flex items-center gap-2" : "space-y-2"}>
            <Label className={labelCls}>{t.difficulty.label}</Label>
            <DifficultyStars size={compact ? "sm" : "md"} value={data.difficultyStars} onChange={(difficultyStars) => onChange({ difficultyStars })} />
        </div>
    );

    /* 校准页（compact）：属性压成两行——① 错题本｜题型 ② 年级｜卷别｜难度。
       原来 5 块竖排各占一行，一张屏只剩属性，正文全被挤到下面。 */
    if (compact) {
        /* 一行排完（用户两次强调）：错题本 / 题型 / 年级 / 卷别 / 难度。标签压到 10px，控件高 32px */
        return (
            <div className="flex flex-wrap items-end gap-x-2 gap-y-1 rounded-lg border bg-muted/20 px-2.5 py-1.5">
                <div className="min-w-[130px] flex-1 space-y-0.5">{notebookNode}</div>
                <div className="min-w-[96px] flex-none space-y-0.5">{typeNode}</div>
                <div className="min-w-[120px] flex-1 space-y-0.5">{gradeNode}</div>
                <div className="min-w-[84px] flex-none space-y-0.5">{paperNode}</div>
                <div className="flex-none pb-0.5">{difficultyNode}</div>
            </div>
        );
    }

    return (
        <>
            {notebookNode}
            {typeNode}
            <div className="grid grid-cols-2 gap-4">
                {gradeNode}
                {paperNode}
            </div>
            {difficultyNode}
        </>
    );
}
