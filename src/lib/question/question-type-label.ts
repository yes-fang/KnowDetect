import { QUESTION_TYPE_NAMES_ZH, normalizeQuestionType } from "@/lib/question/question-type";

/** 题型 key → 中文显示名；认不出时原样返回，避免显示空白 */
export function questionTypeLabel(value: string | null | undefined): string {
    if (!value) return "";
    const normalized = normalizeQuestionType(value);
    return normalized ? QUESTION_TYPE_NAMES_ZH[normalized] : value;
}
