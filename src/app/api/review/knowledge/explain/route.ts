import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError, notFound } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { getKnowledgeExamples } from "@/lib/review/knowledge-points";

/**
 * POST /api/review/knowledge/explain
 * body: { knowledgePoint: string, refresh?: boolean }
 *
 * 生成该知识点的「复习卡」讲解：只用该知识点下的错题作素材，讲清楚考什么/常见错误/正确做法。
 * 明确不出题、不要求作答。结果缓存 7 天，避免重复消耗额度。
 */
const logger = createLogger("api:review:knowledge:explain");
export const maxDuration = 120;

const bodySchema = z.object({
    knowledgePoint: z.string().min(1).max(200),
    refresh: z.boolean().optional(),
});

const SYSTEM = `你是小学/初中学科老师，正在给学生做「知识点复习卡」。

硬性要求：
1. 不要出题、不要让学生作答、不要布置练习。只讲清楚这个知识点本身。
2. 严格按四段输出，用【】分段，不要用 Markdown 标题：
【考什么】一句话说清这个知识点考什么。
【常见错误】2-3 条，必须结合给出的学生错答来归纳（学生实际是怎么错的）。
【正确做法】3-4 条可操作的要点，分步骤，写成学生能照着做的动作。
【一句话记住】不超过 20 字。
3. 总字数 200-320 字，语言朴实，面向学生。
4. 只讲这一个知识点，不要扩展到关联知识点。
5. 如果素材不足以判断常见错误，就写该知识点最常见的典型错误，不要编造学生答案。`;

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let payload: unknown;
    try {
        payload = await req.json();
    } catch {
        return badRequest("INVALID_JSON");
    }
    const parsed = bodySchema.safeParse(payload);
    if (!parsed.success) return badRequest("INVALID_BODY");

    const { knowledgePoint, refresh } = parsed.data;

    try {
        const row = await prisma.knowledgeMastery.findUnique({
            where: { userId_knowledgePoint: { userId: user.id, knowledgePoint } },
        });
        if (!row) return notFound("KNOWLEDGE_POINT_NOT_FOUND");

        const fresh = row.explainAt && Date.now() - row.explainAt.getTime() < 7 * 24 * 3600 * 1000;
        if (!refresh && row.explainText && fresh) {
            return NextResponse.json({ cached: true, explainText: row.explainText });
        }

        const examples = await getKnowledgeExamples(user.id, knowledgePoint, 4);
        const material = examples.length
            ? examples
                  .map((item, index) => {
                      const parts = [`题目${index + 1}：${(item.questionText ?? "").slice(0, 300)}`];
                      if (item.answerText) parts.push(`正确答案：${(item.answerText ?? "").slice(0, 200)}`);
                      if (item.wrongAnswerText) parts.push(`学生当时的作答：${(item.wrongAnswerText ?? "").slice(0, 200)}`);
                      return parts.join("\n");
                  })
                  .join("\n\n")
            : "（该知识点下暂无可用错题素材）";

        const ai = await getAIService({ userId: user.id, kind: "reanswer" });
        if (!ai.chatWithContext) return internalError("AI_PROVIDER_UNSUPPORTED");

        const explainText = await ai.chatWithContext(SYSTEM, [
            {
                role: "user",
                content: `知识点：${knowledgePoint}\n\n该知识点下学生做错的题：\n${material}`,
            },
        ]);
        if (!explainText || explainText.trim().length === 0) return internalError("AI_EMPTY_EXPLAIN");
        // 推理模型偶发把思考过程也吐出来：只保留【考什么】之后的内容
        const cleaned = explainText.includes("【考什么】")
            ? explainText.slice(explainText.indexOf("【考什么】"))
            : explainText;

        await prisma.knowledgeMastery.update({
            where: { id: row.id },
            data: { explainText: cleaned.trim(), explainAt: new Date() },
        });

        logger.info({ userId: user.id, knowledgePoint, chars: cleaned.length }, "Knowledge explain generated");
        return NextResponse.json({ cached: false, explainText: cleaned.trim() });
    } catch (error) {
        logger.error({ error, knowledgePoint }, "Knowledge explain failed");
        return internalError("EXPLAIN_FAILED");
    }
});
