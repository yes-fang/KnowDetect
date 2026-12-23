/**
 * 题库检索的关键字条件。
 *
 * 2026-11-17 用户报障：试卷上显示题库题的短号（如 1hq2pquy，题库 id 的尾 8 位），
 * 拿到题库搜索框里查不到，只能按题干搜。
 * 因此关键字除了匹配题干，还要能命中 id 尾号/完整 id。
 */
const ID_LIKE = /^[a-z0-9]{4,}$/i;

export type BankKeywordFilter =
    | Record<string, never>
    | { OR: Array<{ questionText: { contains: string } } | { id: { endsWith: string } }> };

/**
 * 生成 Prisma 的 where 片段：
 * - 空关键字 → 空对象（不参与过滤）
 * - 纯字母数字且长度 ≥4（短号/完整 id）→ 题干 OR id 尾号
 * - 其他 → 只按题干
 */
export function buildBankKeywordFilter(keyword: string | null | undefined): BankKeywordFilter {
    const text = (keyword ?? "").trim();
    if (!text) return {};
    const clauses: Array<{ questionText: { contains: string } } | { id: { endsWith: string } }> = [
        { questionText: { contains: text } },
    ];
    if (ID_LIKE.test(text)) {
        clauses.push({ id: { endsWith: text } });
    }
    return { OR: clauses };
}