import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, notFound } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { serializeLastPractice } from "@/lib/last-practice";
import type { LastPractice } from "@/lib/last-practice";
import type { ParsedQuestion } from "@/lib/ai/types";
import { studentVisibleWhere } from "@/lib/bank/quality";

const logger = createLogger("api:practice:bank-similar");

/** 中文名 → 题库 subjectKey（BankQuestion.subjectKey 用英文 key） */
const NAME_TO_KEY: Record<string, string> = {
    数学: "math", 语文: "chinese", 英语: "english", 科学: "science",
    物理: "physics", 化学: "chemistry", 生物: "biology",
    历史: "history", 地理: "geography", 政治: "politics",
};

/**
 * GET /api/practice/bank-similar?errorItemId=xxx
 *
 * 「举一反三 · 从题库来」：按错题的知识点标签，到题库里捞同知识点的原题。
 *
 * 为什么这么做：
 *   - AI 现编的题质量不稳、答案还要再验；题库题有答案/解析，且同知识点更贴近考点。
 *   - 题库 97.7% 有答案、77.7% 有解析；错题知识点与 KnowledgeTag 精确命中的比例很高。
 *
 * 流程：错题知识点 → KnowledgeTag 精确/包含匹配 → BankTagLink → BankQuestion
 *       → 排除和原题高度相似的 → 随机取一道 → 写入 lastPractice（判分链路复用现有逻辑）
 *
 * 捞不到时返回 404，前端提示并引导用「AI 生成」。
 */
async function handleGet(req: Request, { user }: AuthenticatedContext) {
    try {
        const errorItemId = new URL(req.url).searchParams.get("errorItemId");
        if (!errorItemId) return notFound("Item not found");

        const item = await prisma.errorItem.findUnique({
            where: { id: errorItemId },
            include: { subject: true, tags: { select: { name: true } } },
        });
        if (!item || item.userId !== user.id) return notFound("Item not found");

        // ① 知识点：优先用 ErrorItem.tags（KnowledgeTag 正式关联，2026-12-22 起），旧字段 knowledgePoints 兜底
        let knowledgePoints: string[] = item.tags.map((tag) => tag.name).filter((v) => v.trim() !== "");
        if (knowledgePoints.length === 0) {
            try {
                const parsed = JSON.parse(item.knowledgePoints || "[]");
                if (Array.isArray(parsed)) knowledgePoints = parsed.filter((v): v is string => typeof v === "string" && v.trim() !== "");
            } catch {
                knowledgePoints = [];
            }
        }
        const subjectKey = item.subject?.name ? NAME_TO_KEY[item.subject.name] : undefined;

        // ② 知识点 → 标签：先精确，再包含（只接受唯一命中，避免跨考点串味）
        const tagIds: string[] = [];
        for (const kp of knowledgePoints) {
            const exact = await prisma.knowledgeTag.findMany({
                where: { name: kp, ...(subjectKey ? { subject: subjectKey } : {}) },
                select: { id: true },
            });
            if (exact.length > 0) {
                tagIds.push(...exact.map((t) => t.id));
                continue;
            }
            const fuzzy = await prisma.knowledgeTag.findMany({
                where: {
                    ...(subjectKey ? { subject: subjectKey } : {}),
                    name: { contains: kp },
                },
                select: { id: true },
                take: 3,
            });
            if (fuzzy.length === 1) tagIds.push(fuzzy[0].id);
        }

        // ③ 标签 → 题库题（三级兜底：知识点精确 → 同学科同年级 → 同学科）
        // 为什么要兜底：错题的知识点标签由 AI 打，偶尔会打错（如小学题标成「有理数的乘法」），
        // 严格按知识点匹配就会 404，用户点了没反应。兜底保证「总能出题」。
        type Q = { id: string; questionText: string; answerText: string | null; analysis: string | null; figureSvg: string | null; difficulty: number | null };
        const baseWhere = { userId: user.id, status: "approved", answerText: { not: null }, ...studentVisibleWhere() } as const;
        let questions: Q[] = [];

        if (tagIds.length > 0) {
            const links = await prisma.bankTagLink.findMany({ where: { tagId: { in: tagIds } }, select: { questionId: true }, take: 400 });
            const qIds = [...new Set(links.map((l) => l.questionId))];
            if (qIds.length > 0) {
                questions = await prisma.bankQuestion.findMany({
                    where: { id: { in: qIds }, ...baseWhere, ...(subjectKey ? { subjectKey } : {}) },
                    select: { id: true, questionText: true, answerText: true, analysis: true, figureSvg: true, difficulty: true },
                    take: 200,
                });
            }
        }
        // 兜底 1：同学科 + 同年级
        if (questions.length === 0 && subjectKey && item.gradeSemester) {
            questions = await prisma.bankQuestion.findMany({
                where: { ...baseWhere, subjectKey, gradeSemester: item.gradeSemester },
                select: { id: true, questionText: true, answerText: true, analysis: true, figureSvg: true, difficulty: true },
                take: 200,
            });
        }
        // 兜底 2：同学科
        if (questions.length === 0 && subjectKey) {
            questions = await prisma.bankQuestion.findMany({
                where: { ...baseWhere, subjectKey },
                select: { id: true, questionText: true, answerText: true, analysis: true, figureSvg: true, difficulty: true },
                take: 200,
            });
        }

        // ④ 排除与本题高度相似的（避免"举一反三"举出同一道题）
        const original = (item.questionText || "").trim();
        const compact = (s: string) => s.replace(/\s+/g, "").slice(0, 120);
        const originalHead = compact(original);
        const candidates = questions.filter((q) => {
            const head = compact(q.questionText || "");
            if (!head) return false;
            return !(originalHead.length > 20 && (head === originalHead || originalHead.includes(head.slice(0, 40))));
        });
        if (candidates.length === 0) return notFound("BANK_QUESTION_NOT_FOUND");

        // ⑤ 随机取一道（每次点「题库精选题」都能换一道）
        const pick = candidates[Math.floor(Math.random() * candidates.length)];

        const lastPractice: LastPractice = {
            questionText: pick.questionText,
            answerText: pick.answerText || "",
            analysis: pick.analysis || "",
            subject: item.subject?.name || undefined,
            figureSvg: pick.figureSvg ?? null,
            difficulty: "medium",
            generatedAt: new Date().toISOString(),
            source: "bank",
            bankQuestionId: pick.id,
        };
        try {
            await prisma.errorItem.update({ where: { id: errorItemId }, data: { lastPractice: serializeLastPractice(lastPractice) } });
        } catch (error) {
            logger.warn({ error }, "缓存题库练习题失败（不影响本次返回）");
        }

        const payload: ParsedQuestion & { generatedAt: string; source: "bank"; bankQuestionId: string } = {
            questionText: lastPractice.questionText,
            answerText: lastPractice.answerText,
            analysis: lastPractice.analysis,
            subject: (lastPractice.subject || "其他") as ParsedQuestion["subject"],
            knowledgePoints,
            wrongAnswerText: "",
            mistakeAnalysis: "",
            mistakeStatus: "unknown",
            requiresImage: false,
            figureSvg: lastPractice.figureSvg ?? null,
            generatedAt: lastPractice.generatedAt,
            source: "bank",
            bankQuestionId: pick.id,
        };
        return NextResponse.json(payload);
    } catch (error) {
        logger.error({ error }, "从题库取同类题失败");
        return internalError("Failed to pick a bank question", { error, scope: "api:practice:bank-similar" });
    }
}

export const GET = withUser(handleGet);
