import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { judgeAnswer, recountItems } from "@/lib/review/judge";
import type { Verdict } from "@/lib/review/judge";
import { getAIService } from "@/lib/ai";

/**
 * POST /api/review/sheets/:id/regrade
 *
 * 用「已存的作答 + 标准答案快照」重新判定，不重新识别图片（省额度、几秒钟）。
 * 用途：判定规则升级后，把旧复习单按新规则刷一遍；人工改判（verdict）保持不变。
 */
const logger = createLogger("api:review:sheets:regrade");

type RouteContext = { params: Promise<{ id: string }> };

interface SheetItem {
    label: string;
    questionText: string;
    answerText: string;
    studentAnswer: string;
    correct: boolean;
    uncertain: boolean;
    reason?: string;
    verdict?: Verdict;
    [key: string]: unknown;
}

export const POST = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    if (!id) return notFound("SHEET_NOT_FOUND");

    try {
        const sheet = await prisma.reviewSheet.findFirst({ where: { id, userId: user.id } });
        if (!sheet) return notFound("SHEET_NOT_FOUND");

        let items: SheetItem[];
        try {
            const parsed: unknown = JSON.parse(sheet.resultsJson || "[]");
            items = Array.isArray(parsed) ? (parsed as SheetItem[]) : [];
        } catch {
            return internalError("SHEET_RESULT_BROKEN");
        }
        if (items.length === 0) return NextResponse.json({ ok: true, correctCount: 0, totalCount: 0 });

        const pending: { index: number; questionText: string; studentAnswer: string; answerText: string }[] = [];
        const next: SheetItem[] = items.map((item, index) => {
            const judged = judgeAnswer(item.answerText ?? "", item.studentAnswer ?? "");
            if (judged.needsSemantic) {
                pending.push({
                    index: index + 1,
                    questionText: item.questionText ?? "",
                    studentAnswer: item.studentAnswer ?? "",
                    answerText: item.answerText ?? "",
                });
            }
            // 人工改判（verdict）保留，只刷新自动判定部分
            return { ...item, correct: judged.correct, uncertain: judged.uncertain, reason: judged.reason };
        });

        if (pending.length > 0) {
            try {
                const ai = await getAIService({ userId: user.id, kind: "reanswer" });
                if (ai.compareAnswerMeaning) {
                    const verdicts = await ai.compareAnswerMeaning({ items: pending });
                    const byIndex = new Map(verdicts.map((entry) => [entry.index, entry]));
                    for (const entry of pending) {
                        const verdict = byIndex.get(entry.index);
                        if (!verdict) continue;
                        const target = next[entry.index - 1];
                        if (!target) continue;
                        if (verdict.verdict === "same") {
                            target.correct = true;
                            target.uncertain = false;
                            target.reason = verdict.reason ? `句意一致（AI 判定）：${verdict.reason}` : "句意一致（AI 判定）";
                        } else if (verdict.verdict === "different") {
                            target.correct = false;
                            target.uncertain = false;
                            target.reason = verdict.reason ? `句意不一致（AI 判定）：${verdict.reason}` : "句意不一致（AI 判定）";
                        } else {
                            target.correct = false;
                            target.uncertain = true;
                            target.reason = verdict.reason ? `待人工确认：${verdict.reason}` : "待人工确认";
                        }
                    }
                }
            } catch (error) {
                logger.warn({ error, count: pending.length }, "Regrade semantic compare failed, keep uncertain");
            }
        }

        const { correctCount, missingCount } = recountItems(next.map((item) => ({
            correct: item.correct,
            verdict: item.verdict,
            studentAnswer: item.studentAnswer ?? "",
        })));

        await prisma.reviewSheet.update({
            where: { id },
            data: {
                resultsJson: JSON.stringify(next),
                correctCount,
                missingCount,
                updatedAt: new Date(),
            },
        });

        logger.info({ sheetId: id, items: next.length, correctCount, semantic: pending.length }, "Review sheet regraded");
        return NextResponse.json({ ok: true, correctCount, totalCount: next.length, missingCount });
    } catch (error) {
        logger.error({ error }, "Regrade failed");
        return internalError("REGRADE_FAILED");
    }
});