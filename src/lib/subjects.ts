/**
 * 本项目只维护四科（小学四年级）：语文 / 数学 / 英语 / 科学。
 * AI 提示词、解析器、入库都按这份白名单收敛，避免再冒出「物理 / 化学 / 生物」这类科目。
 */
export const SUPPORTED_SUBJECTS = ["语文", "数学", "英语", "科学"] as const;
export type SupportedSubject = (typeof SUPPORTED_SUBJECTS)[number];

export function isSupportedSubject(value: string | null | undefined): value is SupportedSubject {
    return (SUPPORTED_SUBJECTS as readonly string[]).includes((value ?? "").trim());
}

/**
 * 把模型返回的学科名收敛到四科：
 *   物理 / 化学 / 生物 / 自然 / 地球与宇宙 等 → 科学
 *   其余不认识的一律 → 科学（小学阶段跨学科内容都在科学里）
 */
export function normalizeSubjectName(raw: string | null | undefined): SupportedSubject {
    const value = (raw ?? "").trim();
    if (isSupportedSubject(value)) return value;
    return "科学";
}
