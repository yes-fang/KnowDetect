import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { createLogger } from "@/lib/logger";

/**
 * POST /api/review/sheets/:id/attribution
 * 对「判错」的题批量重新归因（12 类行为错因 + E1–E9）。
 * - 只处理判错题：判对、存疑、家长已改判为对的都跳过；
 * - 输入用这次真实读到的学生作答 + 标准答案（有作答才归因，没作答不硬判）；
 * - 结果写回 results JSON 的 attribution 字段，家长可在页面上改。
 */
const logger = createLogger("api:review:sheets:attribution");

interface StoredQuestion {
    key?: string;
    label: string;
    knowledgePoint: string;
    questionText: string;
    studentAnswer: string;
    answerText: string;
    correct: boolean;
    uncertain: boolean;
    verdict?: "correct" | "wrong" | null;
    attribution?: { behavior?: string | null; ecode?: string | null; evidence?: string; confidence?: number; source?: "ai" | "parent" };
}

type RouteContext = { params: Promise<{ id: string }> };

const CHUNK = 15;

export const POST = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const sheet = await prisma.reviewSheet.findFirst({
        where: { id, userId: user.id },
        select: { id: true, resultsJson: true },
    });
    if (!sheet) return notFound("SHEET_NOT_FOUND");

    let results: StoredQuestion[] = [];
    try {
        results = JSON.parse(sheet.resultsJson) as StoredQuestion[];
    } catch {
        return notFound("SHEET_CORRUPT");
    }

    const isWrong = (item: StoredQuestion) => {
        if (item.verdict === "correct") return false;
        if (item.verdict === "wrong") return Boolean(item.studentAnswer.trim());
        return !item.correct && !item.uncertain && Boolean(item.studentAnswer.trim());
    };
    const targets = results
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => isWrong(item));

    if (targets.length === 0) {
        return NextResponse.json({ ok: true, attributed: 0, message: "没有需要归因的判错题" });
    }

    try {
        const ai = await getAIService({ userId: user.id, kind: "grade" });
        let attributed = 0;
        for (let start = 0; start < targets.length; start += CHUNK) {
            const chunk = targets.slice(start, start + CHUNK);
            const outputs = await ai.attributeErrorCauses(
                chunk.map(({ item }) => ({
                    questionText: item.questionText,
                    studentAnswer: item.studentAnswer,
                    answerText: item.answerText,
                })),
            );
            outputs.forEach((output, offset) => {
                const target = chunk[offset];
                if (!target) return;
                results[target.index] = {
                    ...results[target.index],
                    attribution: {
                        behavior: output.behavior ?? null,
                        ecode: output.ecode ?? null,
                        evidence: output.evidence || "未归因",
                        confidence: output.confidence ?? 0,
                        source: "ai",
                    },
                };
                attributed += 1;
            });
        }
        await prisma.reviewSheet.update({
            where: { id: sheet.id },
            data: { resultsJson: JSON.stringify(results) },
        });
        logger.info({ sheetId: id, attributed }, "复习单判错题归因完成");
        return NextResponse.json({ ok: true, attributed });
    } catch (error) {
        logger.error({ error, sheetId: id }, "复习单归因失败");
        return internalError("ATTRIBUTION_FAILED");
    }
});
