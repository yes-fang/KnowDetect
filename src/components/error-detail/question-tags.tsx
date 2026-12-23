"use client";

// 知识点标签的颜色轮转：同一道题的多个知识点用不同底色，扫一眼能区分开
const TAG_TONES = [
    "border-[#d3e2fd] bg-[#e8f0fe] text-[#2563eb]",
    "border-[#e6dbfb] bg-[#f2eafe] text-[#7c3aed]",
    "border-[#c9ecdc] bg-[#e7f6ef] text-[#059669]",
    "border-[#f5e2c4] bg-[#fef4e6] text-[#b8791a]",
    "border-[#f9d5de] bg-[#fdeaef] text-[#e11d48]",
    "border-[#c9e8f2] bg-[#e6f6fb] text-[#0e7490]",
] as const;
import { RetagItemButton } from "@/components/retag-item-button";
import { TagInput } from "@/components/tag-input";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { inferSubjectFromName } from "@/lib/tags/knowledge-tags";
import { EditButton, SaveCancelButtons, SectionHeader } from "./edit-controls";
import { getItemTags } from "./types";
import type { ErrorItemDetail } from "./types";
import { useEditableField } from "./use-editable-field";

interface QuestionTagsProps {
    item: ErrorItemDetail;
    educationStage?: string;
    /** 标签保存或 AI 重新识别后重新加载错题 */
    onChanged: () => Promise<void> | void;
}

/** 题目的知识点标签：查看、手动编辑或由 AI 重新识别 */
export function QuestionTags({ item, educationStage, onChanged }: QuestionTagsProps) {
    const { t } = useLanguage();
    const tags = getItemTags(item);
    const field = useEditableField<string[]>({
        read: () => getItemTags(item),
        save: async (value) => {
            // 直接传递标签名称数组，后端会处理关联
            await apiClient.put(`/api/error-items/${item.id}`, { knowledgePoints: value });
            await onChanged();
        },
        logLabel: 'tags',
        successMessage: t.common?.messages?.tagUpdateSuccess || 'Tags updated successfully!',
        failureMessage: t.common?.messages?.updateFailed || 'Update failed',
    });

    return (
        <div className="space-y-2 pt-4">
            {/* 知识点分区用「虚线」分隔：作答横线是实线，虚线与之一眼能区分
                （用户 2026-11-20：先试色块嫌别扭，定虚线方案） */}
            <div className="border-t border-dashed border-[#cbd5e1] pt-3">
                <SectionHeader
                    title={<h4 className="text-sm font-semibold">{t.editor?.tags || "Knowledge Tags"}</h4>}
                    actions={!field.editing && <div className="flex"><RetagItemButton errorItemId={item.id} onDone={onChanged} onReload={onChanged} /><EditButton onClick={field.start} /></div>}
                />
            </div>
            {field.editing ? (
                <div className="space-y-3">
                    <TagInput value={field.value} onChange={field.setValue} placeholder={t.editor?.tagsPlaceholder || "Enter or select knowledge tags..."} subject={inferSubjectFromName(item.subject?.name || null) || undefined} gradeStage={educationStage} />
                    <p className="text-xs text-muted-foreground">{t.editor?.tagsHint || "Select from standard or custom tags"}</p>
                    <SaveCancelButtons onSave={field.submit} onCancel={field.cancel}>
                        <RetagItemButton errorItemId={item.id} onSuggested={field.setValue} />
                    </SaveCancelButtons>
                </div>
            ) : (
                <div className="flex flex-wrap gap-1.5">
                                {tags.map((tag, index) => (
                                    <span
                                        key={tag}
                                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${TAG_TONES[index % TAG_TONES.length]}`}
                                    >
                                        {tag}
                                    </span>
                                ))}
                            </div>
                        )}
        </div>
    );
}
