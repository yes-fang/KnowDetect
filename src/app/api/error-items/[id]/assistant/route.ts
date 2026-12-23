import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:error-items:assistant");

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const BODY = z.object({
    messages: z
        .array(
            z.object({
                role: z.enum(["user", "assistant"]),
                content: z.string().min(1).max(4000),
            }),
        )
        .min(1)
        .max(40),
});

type RouteContext = { params: Promise<{ id: string }> };

/** 从模型回答里抽出 ```json {...}``` 补丁块 */
function extractPatch(reply: string): { text: string; patch: Record<string, unknown> | null } {
    const match = reply.match(/```json\s*([\s\S]*?)```/i) ?? reply.match(/(\{[\s\S]*"analysis"[\s\S]*\})/);
    if (!match) return { text: reply.trim(), patch: null };
    try {
        const parsed = JSON.parse(match[1].trim().replace(/,\s*([}\]])/g, "$1")) as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        for (const key of ["analysis", "answerText", "questionText", "knowledgePoints"]) {
            if (key in parsed && parsed[key] !== null && parsed[key] !== "") patch[key] = parsed[key];
        }
        if (Object.keys(patch).length === 0) return { text: reply.trim(), patch: null };
        const text = reply.replace(match[0], "").trim();
        return { text, patch };
    } catch {
        return { text: reply.trim(), patch: null };
    }
}

/**
 * POST /api/error-items/:id/assistant
 * 错题详情页右侧 AI 助手：带题面上下文聊天，用户确认后可一键应用修正。
 */
export const POST = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const parsed = BODY.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return badRequest("INVALID_BODY");

        const item = await prisma.errorItem.findFirst({
            where: { id, userId: user.id },
            include: { tags: { select: { name: true } }, subject: { select: { name: true } } },
        });
        if (!item) return notFound("Item not found");

        const tagNames = item.tags.map((tag) => tag.name).join("、") || "（无）";
        const system = `你是错题本里的 AI 助教，正在和一位小学四年级学生的家长一起检查这道题。

【题目】
${(item.questionText ?? "").slice(0, 3000)}

【学生当时的作答】
${item.wrongAnswerText ?? "（未记录）"}

【当前答案】
${(item.answerText ?? "").slice(0, 1500)}

【当前解析】
${(item.analysis ?? "").slice(0, 3000)}

【当前知识点】
${tagNames}

【学科/年级】
${item.subject?.name ?? "未知"} / ${item.gradeSemester ?? "未知"}

【回答规则】
1. 先判断家长指出的问题是否成立；成立就直说哪里错、为什么错，不要含糊。
2. 讲题必须围绕知识点：考什么规律/方法 → 怎么用 → 易错点。判断/比较类题目不要罗列具体得数，不要写计算流水账。
3. LaTeX 用 $...$（行内）和 $$...$$（块级），不要转义成双反斜杠。
4. 如果结论是"要改库里的内容"，在回答末尾追加一个 JSON 代码块，只写需要改的字段：
\`\`\`json
{"analysis": "修正后的解析（【考什么】【怎么用】【易错点】三小段）"}
\`\`\`
可选字段：analysis、answerText、questionText、knowledgePoints（字符串数组，用现有知识点的完整名称）。不需要改的字段不要出现在 JSON 里。
5. JSON 之外的正文用中文口语，简洁，不要重复贴题干。`;

        const ai = await getAIService({ userId: user.id, kind: "analyze" });
        if (!ai.chatWithContext) return internalError("Assistant unavailable");
        const reply = await ai.chatWithContext(system, parsed.data.messages);
        const { text, patch } = extractPatch(reply);

        logger.info({ itemId: id, hasPatch: Boolean(patch) }, "Assistant replied");
        return NextResponse.json({ reply: text, patch });
    } catch (error) {
        logger.error({ error }, "Error in error-item assistant");
        return internalError("Assistant failed");
    }
});