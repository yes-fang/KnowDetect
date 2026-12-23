import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, notFound } from "@/lib/api-errors";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { createLogger } from "@/lib/logger";
import { computeRuleMastery, masteryLevelFor } from "@/lib/mastery";
import { syncItemSchedule } from "@/lib/review/schedule-store";
import { computeMasteryScore, levelFromScore, MASTERY_THRESHOLDS, nextMasteryState } from "@/lib/review/stage";
import type { MasteryTrack } from "@/lib/review/stage";

/**
 * POST /api/review/sheets/:id/finalize
 * 「完成核对」：把家长逐题改判（verdict）固化为最终判定，重算答对数，
 * 并按最终结果更新这些知识点的掌握度（全部对→连击+1；有错→连击清零）。
 *
 * 2026-12-23（代码审查 F1）：整段「读单 → 更新掌握度 → 写 PracticeRecord → 置 reviewed」
 * 收进一个数据库事务（runSerializedTransaction，串行 + 30s 超时 + 写冲突重试）。
 * 关键顺序：最后才把 status 置 reviewed —— 中途任何一步失败整体回滚，重试仍是 firstFinalize，
 * 不会再出现「状态已完成、掌握度永久漏算」。
 * 幂等：同一张单重复点只重算知识点，不会重复累加 attemptCount / PracticeRecord。
 */
const logger = createLogger("api:review:sheets:finalize");

interface StoredQuestion {
    key?: string;
    shortId?: string | null;
    questionText?: string;
    knowledgePoint: string;
    studentAnswer: string;
    correct: boolean;
    uncertain: boolean;
    verdict?: "correct" | "wrong" | null;
}

type RouteContext = { params: Promise<{ id: string }> };

interface FinalizeSummary {
    total: number;
    correctCount: number;
    missingCount: number;
    updatedPoints: number;
    practiceWritten: number;
    firstFinalize: boolean;
}

export const POST = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    let summary: FinalizeSummary = {
        total: 0,
        correctCount: 0,
        missingCount: 0,
        updatedPoints: 0,
        practiceWritten: 0,
        firstFinalize: false,
    };

    try {
        await runSerializedTransaction(async (tx) => {
            // 事务内重读：并发双击时第二个请求会看到前一个已提交的 reviewed，从而不重复累计
            const sheet = await tx.reviewSheet.findFirst({
                where: { id, userId: user.id },
                select: { id: true, resultsJson: true, status: true },
            });
            if (!sheet) throw new Error("SHEET_NOT_FOUND");

            let results: StoredQuestion[] = [];
            try {
                results = JSON.parse(sheet.resultsJson) as StoredQuestion[];
            } catch {
                throw new Error("SHEET_CORRUPT");
            }

            // 固化改判
            for (const item of results) {
                if (item.verdict === "correct") {
                    item.correct = true;
                    item.uncertain = false;
                } else if (item.verdict === "wrong") {
                    item.correct = false;
                    item.uncertain = false;
                }
            }
            const correctCount = results.filter((item) => item.correct).length;
            const missingCount = results.filter((item) => !item.studentAnswer.trim()).length;

            const firstFinalize = sheet.status !== "reviewed";
            const byPoint = new Map<string, StoredQuestion[]>();
            for (const item of results) {
                const list = byPoint.get(item.knowledgePoint) ?? [];
                list.push(item);
                byPoint.set(item.knowledgePoint, list);
            }

            const now = new Date();
            let updatedPoints = 0;
            for (const [knowledgePoint, items] of byPoint) {
                const row = await tx.knowledgeMastery.findUnique({
                    where: { userId_knowledgePoint: { userId: user.id, knowledgePoint } },
                });
                if (!row) continue;
                const decided = items.filter((item) => !item.uncertain);
                // 两轮闭环：首次核对才推进状态机（幂等），原题全对 → 待变式(变式 1 题，隔 1 天)；有错 → 待加练(2 题，立即)
                if (firstFinalize && decided.length > 0) {
                    const ok = decided.every((item) => item.correct);
                    const track = row as unknown as MasteryTrack;
                    const patch = nextMasteryState(track, "original", ok, now);
                    if (decided.length > 1) {
                        patch.origAttempt = (track.origAttempt ?? 0) + decided.length;
                        patch.origCorrect = (track.origCorrect ?? 0) + decided.filter((item) => item.correct).length;
                        patch.score = computeMasteryScore({ ...track, ...patch, origAttempt: patch.origAttempt, origCorrect: patch.origCorrect }, now);
                        patch.level = levelFromScore(patch.score);
                        patch.mastered = patch.score >= MASTERY_THRESHOLDS.mastered;
                    }
                    await tx.knowledgeMastery.update({
                        where: { id: row.id },
                        data: {
                            ...patch,
                            selfOkStreak: ok ? row.selfOkStreak + 1 : row.selfOkStreak,
                        },
                    });
                } else {
                    await tx.knowledgeMastery.update({
                        where: { id: row.id },
                        data: { lastReviewedAt: now },
                    });
                }
                updatedPoints += 1;
            }

            // 把核对结果写回每道错题的练习记录（题级闭环）：以前只更新知识点，80 题做完不留任何作答记录
            // 匹配：错题编号（大小写不敏感）优先；没有编号的按题干前 14 字包含 + 知识点一致唯一命中
            let practiceWritten = 0;
            const source = `review:${sheet.id}`;
            const existing = await tx.practiceRecord.count({ where: { userId: user.id, source } });
            if (existing === 0) {
                const bank = await tx.errorItem.findMany({
                    where: { userId: user.id },
                    select: { id: true, shortId: true, questionText: true, knowledgePoints: true, subject: { select: { name: true } } },
                });
                const norm = (text: string | null | undefined) => (text ?? "").replace(/[\s，。、；：？！“”‘’（）()\[\]【】．.…·\-—=×÷+*/]/g, "").toLowerCase();
                const byShort = new Map<string, (typeof bank)[number]>();
                for (const row of bank) if (row.shortId) byShort.set(row.shortId.toLowerCase(), row);
                const matched = new Map<string, { row: (typeof bank)[number]; results: StoredQuestion[] }>();
                for (const item of results) {
                    let row = item.shortId ? byShort.get(item.shortId.toLowerCase()) : undefined;
                    if (!row) {
                        const q = norm(item.questionText);
                        if (q.length >= 6) {
                            const candidates = bank.filter((candidate) => {
                                const text = norm(candidate.questionText);
                                if (!text) return false;
                                const sameText = q.slice(0, 14).includes(text.slice(0, 14)) || text.slice(0, 14).includes(q.slice(0, 14));
                                if (!sameText) return false;
                                try {
                                    const kps = JSON.parse(candidate.knowledgePoints || "[]") as unknown;
                                    return Array.isArray(kps) && kps.includes(item.knowledgePoint);
                                } catch {
                                    return false;
                                }
                            });
                            if (candidates.length === 1) row = candidates[0];
                        }
                    }
                    if (!row) continue;
                    const entry = matched.get(row.id) ?? { row, results: [] };
                    entry.results.push(item);
                    matched.set(row.id, entry);
                }
                const nowTs = new Date();
                const threshold = (await tx.user.findUnique({ where: { id: user.id }, select: { masteryThreshold: true } }))?.masteryThreshold ?? 50;
                for (const { row, results: group } of matched.values()) {
                    const decided = group.filter((entry) => !entry.uncertain);
                    if (decided.length === 0) continue;
                    const result = decided.some((entry) => !entry.correct)
                        ? "wrong"
                        : decided.some((entry) => !(entry.studentAnswer ?? "").trim())
                          ? "not_attempted"
                          : "correct";
                    await tx.practiceRecord.create({
                        data: {
                            userId: user.id,
                            errorItemId: row.id,
                            subject: row.subject?.name ?? null,
                            difficulty: "medium",
                            result,
                            isCorrect: result === "correct",
                            source,
                            questionText: group[0].questionText ?? null,
                            wrongAnswerText: group[0].studentAnswer ?? null,
                            createdAt: nowTs,
                        },
                    });
                    practiceWritten += 1;
                    const history = await tx.practiceRecord.findMany({
                        where: { errorItemId: row.id, result: { not: null } },
                        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                        select: { result: true, difficulty: true },
                    });
                    const probability = computeRuleMastery(
                        history.map((h) => ({ result: h.result as "correct" | "wrong" | "not_attempted", difficulty: h.difficulty })),
                    );
                    if (probability !== null) {
                        await tx.errorItem.update({
                            where: { id: row.id },
                            data: {
                                masteryProbability: probability,
                                masteryReason: `复习单核对：本轮${result === "correct" ? "做对" : result === "wrong" ? "做错" : "未作答"}（规则估算）`,
                                masterySource: "rule",
                                masteryEvaluatedAt: nowTs,
                                masteryLevel: masteryLevelFor(probability, threshold),
                            },
                        });
                    }
                    await syncItemSchedule(row.id, tx);
                }
            }

            // 最后才置 reviewed：上面任何一步失败都不会留下“已完成”的假状态
            await tx.reviewSheet.update({
                where: { id: sheet.id },
                data: {
                    resultsJson: JSON.stringify(results),
                    correctCount,
                    missingCount,
                    status: "reviewed",
                },
            });

            summary = {
                total: results.length,
                correctCount,
                missingCount,
                updatedPoints,
                practiceWritten,
                firstFinalize,
            };
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message === "SHEET_NOT_FOUND") return notFound("SHEET_NOT_FOUND");
        if (message === "SHEET_CORRUPT") return notFound("SHEET_CORRUPT");
        logger.error({ error, sheetId: id }, "复习单核对失败（已整体回滚）");
        return internalError("FINALIZE_FAILED");
    }

    logger.info({ sheetId: id, ...summary }, "复习单核对完成");
    return NextResponse.json({ ok: true, ...summary });
});
