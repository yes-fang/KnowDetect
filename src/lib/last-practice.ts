import { z } from 'zod';

/**
 * 每道错题暂存最近一次生成的举一反三题目与解答（存于 ErrorItem.lastPractice），
 * 再次进入练习页时直接显示，不必重新调用 AI 生成。
 */
const LastPracticeSchema = z.object({
    questionText: z.string().min(1),
    answerText: z.string(),
    analysis: z.string(),
    subject: z.string().optional(),
    figureSvg: z.string().nullable().optional(),
    difficulty: z.enum(['easy', 'medium', 'hard', 'harder']),
    generatedAt: z.string(),
    /** 题目来源：ai = 模型现编；bank = 题库同类题（2026-12-09 新增，旧数据无此字段按 ai 处理） */
    source: z.enum(['ai', 'bank']).optional(),
    /** source=bank 时题库原题 id，便于追溯与去重 */
    bankQuestionId: z.string().optional(),
});

export type LastPractice = z.infer<typeof LastPracticeSchema>;

export function serializeLastPractice(practice: LastPractice): string {
    return JSON.stringify(LastPracticeSchema.parse(practice));
}

/** 解析暂存内容；为空或格式不合法时返回 null，按未生成处理 */
export function parseLastPractice(raw: string | null | undefined): LastPractice | null {
    if (!raw) return null;
    try {
        const result = LastPracticeSchema.safeParse(JSON.parse(raw));
        return result.success ? result.data : null;
    } catch {
        return null;
    }
}
