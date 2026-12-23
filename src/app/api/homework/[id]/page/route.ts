import { compareAnswers } from "@/lib/answer-compare";
import { mergeByGroup } from "@/lib/homework-group";
import { guessSubjectKey } from "@/lib/guess-subject";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";



import { getAIService } from "@/lib/ai";
import type { AIService } from "@/lib/ai";
import { getFallbackOpenAIModel } from "@/lib/config";
import { solveWithFallback } from "@/lib/homework/solve-fallback";
import { withUser } from "@/lib/api-handler";
import { auditBlanks, countValues, withIncompleteNote } from "@/lib/homework/blank-audit";
import { itemOrder } from "@/lib/homework-group";
import { ocrImage } from "@/lib/import/ocr-client";
import { pageQuestionLabels } from "@/lib/import/page-labels";
import { assignItemColumns, detectColumnLayout, type ItemColumnHint } from "@/lib/homework/column-detect";
import { loadPageImage, cropRegionToJpeg, paperBoxFromOcr } from "@/lib/homework-crop";
import { verifyItemsByCrop, cropQuestionMatches } from "@/lib/homework/crop-verify";
import { refineBandsByOcrAnchors } from "@/lib/homework/band-anchor";
import { applyArithmeticCheck } from "@/lib/homework/arith-check";
import { findBankAnswers } from "@/lib/homework/bank-answer";
import { settleBatchStatus } from "@/lib/homework/batch-status";
import { splitMergedSolutions } from "@/lib/homework/sub-split";
import { withRecoverableResponse } from "@/lib/recoverable-response";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:homework:page");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const bodySchema = z.object({
    /** 要批改的页序号（0 开始），页图在创建批次时已存入 */
    index: z.number().int().min(0).max(19),
});

/** 给 AI 调用加超时，避免一个慢请求把整页拖成十几分钟 */
async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T, label: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
        return await Promise.race([
            promise,
            new Promise<T>((resolve) => {
                timer = setTimeout(() => {
                    logger.warn({ label, ms }, "AI call timed out, using fallback");
                    resolve(fallback);
                }, ms);
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/** 多数票决定批次学科；差异大则记为 mixed */
function pickBatchSubject(subjects: (string | null)[]): string | null {
    const counts = new Map<string, number>();
    let total = 0;
    for (const subject of subjects) {
        if (!subject) continue;
        counts.set(subject, (counts.get(subject) ?? 0) + 1);
        total++;
    }
    if (total === 0) return null;
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const [top, topCount] = sorted[0];
    return topCount / total >= 0.85 ? top : "mixed";
}

/** POST /api/homework/:id/page — 批改某一页，写入逐题结果 */
const handlePost = withUser(async (req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const parsed = bodySchema.safeParse(await req.json());
        if (!parsed.success) return badRequest("INVALID_INDEX");

        const batch = await prisma.homeworkBatch.findUnique({
            where: { id },
            select: { id: true, userId: true, imagesJson: true, totalCount: true },
        });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        const images: string[] = batch.imagesJson ? JSON.parse(batch.imagesJson) : [];
        const image = images[parsed.data.index];
        if (!image) return badRequest("PAGE_NOT_FOUND");

        const match = image.match(/^data:([^;]+);base64,([\s\S]+)$/);
        if (!match) return badRequest("INVALID_IMAGE");

        let ai = await getAIService({ userId: user.id, kind: "grade" });
        // 两段式 + 逐题双采样：
        //   ① 看图解题跑两次，两次答案一致才采信（不一致 → 待确认）
        //   ② 单独读学生作答
        // 三者按「出现顺序」(index) 对齐 —— 一页有多个大题时题号会重复（三个「第1题」），
        // 按题号做 Map 会串题，这是之前三次结果漂移的真正原因。
        const startedAt = Date.now();
        // OCR 审计与 solve 并发（本地 8805 服务，不走模型网关）—— 结果在判题前汇合
        const ocrPromise = ocrImage(`data:image/jpeg;base64,${match[2]}`).catch(() => null);

        // 一次调用直出五项：题干 / 学生作答 / 分步解析 / 答案 / 纵向区间。
        // 实测：这版模型在同一页 10 题全对，且学生作答与题严格配对、不串题（68s/页）。
        // 不再做二次采样、半页合并、独立 bands 调用——那些会污染本来正确的答案。
        // 主模型（看图模型处理密集作业图实测 43~150s 波动，150s 太紧会误杀，放宽 240s）超时/报错/返回 0 题
        // → 换备用型号（app-config 的 openai.fallbackModel）再跑一次（150s）；主备都没结果就报错，
        // 不再静默返回 0 题让页面显示成「这页没有题」。
        const fallbackModel = getFallbackOpenAIModel();
        let fallbackAi: AIService | null = null;
        const getFallbackAi = async (): Promise<AIService> => {
            if (!fallbackAi) {
                fallbackAi = await getAIService({ userId: user.id, kind: "grade" }, { model: fallbackModel });
            }
            return fallbackAi;
        };
        const solved = await solveWithFallback({
            primary: (signal) => ai.solveHomeworkPageMarkdown(match[2], match[1], undefined, signal),
            fallback: fallbackModel
                ? async (signal) => (await getFallbackAi()).solveHomeworkPageMarkdown(match[2], match[1], undefined, signal)
                : null,
            primaryTimeoutMs: 240_000,
            fallbackTimeoutMs: 150_000,
            onEvent: (event) => logger.warn({ batchId: id, page: parsed.data.index, ...event }, "Homework page: solve attempt"),
        });
        if (solved.failed) {
            throw new Error("AI_TIMEOUT: 主模型与备用模型均超时或失败");
        }
        if (solved.usedFallback) {
            // 后续补抽/定向补答也走备用型号，避免再等一次已经挂掉的主模型
            ai = await getFallbackAi();
            logger.warn({ batchId: id, page: parsed.data.index, fallbackModel }, "Homework page: graded by fallback model");
        }
        let solutions = solved.solutions;
        // 模型偶尔把同一大题的 (1)(2)(3) 合并成一条（算盘/连一连页实测）→ 确定性后处理强拆，
        // 多条件齐全才拆：行首标号严格递增 + 每题有实质内容 + 答案条数对得上（见 lib/homework/sub-split.ts）
        solutions = splitMergedSolutions(solutions);

        if (solutions.length === 0) {
            logger.warn({ batchId: id }, "Homework page: model returned no questions");
        }
        const tSolveMs = Date.now() - startedAt;

        // 逐小问先判对错，再按 GROUP 合并成「一道大题一条」（组内有任一错 → 整组判错）。
        // 抽成函数：闸门 3（OCR 题号缺题补抽）往 solutions 追加后要**重算**一遍，
        // 否则补抽的题只进了 solutions 没进 audited → 白抽（2026-12-16 实测：主调用超时 → 补抽 58s 成功 → 仍 0 题）。
        const buildAudited = (sols: typeof solutions) => {
            const mergedRaw = mergeByGroup(
                sols.map((solution, index) => ({
                    solution,
                    no: solution.no || `第${index + 1}题`,
                    judgement: compareAnswers(solution.answer, solution.studentAnswer, solution.question, solution.answerMode),
                    // 逐小问做空数对账：题干空数 > 答案值数 → 标记识别不全（会随组合并到整题）
                    incomplete: (() => {
                        const audit = auditBlanks(solution.question, solution.answer, solution.studentAnswer);
                        return audit.suspicious ? audit.reason : undefined;
                    })(),
                })),
            );

            // 学科兜底：模型不给时按题干关键词判，避免入库后学科为空、在错题本里「看不见」
            const merged = mergedRaw.map((item) => ({
                ...item,
                subject: guessSubjectKey(`${item.question}\n${item.studentAnswer}`),
            }));
            // 整页多数票作为批次学科
            const subjectVotes = merged.map((item) => item.subject).filter(Boolean) as string[];
            const batchSubject = subjectVotes.length > 0
                ? subjectVotes.sort((a, b) => subjectVotes.filter((v) => v === b).length - subjectVotes.filter((v) => v === a).length)[0]
                : null;

            // 组内任一小问识别不全 → 整题判存疑（绝不判错），原因写进解析供界面显示
            merged.forEach((item) => {
                if (!item.incomplete) return;
                item.analysis = `${"【识别不全】"}${item.incomplete}\n${item.analysis ?? ""}`.trim();
                // v2 收敛：不再在这里就把 wrong 降成 unknown（空数差异只是识别完整性信号，还要走二次采样）
                item.confidence = Math.min(item.confidence, 0.4);
            });

            // 二次兜底：整题级空数对账（题干空数 > 答案值数）→ 判定「识别不全」，强制存疑（绝不判错），
            // 并把原因写进解析，界面能显示「题干 5 个空，答案只给了 4 个值」。
            const audited = merged.map((item) => {
                const audit = auditBlanks(item.question, item.correctAnswer, item.studentAnswer);
                const analysis = withIncompleteNote(item.analysis, audit);
                if (!audit.suspicious) return { ...item, analysis };
                return {
                    ...item,
                    analysis,
                    confidence: Math.min(item.confidence, 0.4),
                };
            });
            return { audited, batchSubject };
        };

        let { audited, batchSubject } = buildAudited(solutions);
        if (audited.some((item) => item.analysis?.startsWith("【识别不全】"))) {
            logger.info({ batchId: id, page: parsed.data.index }, "Homework page: blank audit flagged incomplete (待二次采样)");
        }

        // 闸门 3：页级题号校验 —— 用 OCR 数出这一页有多少个题号，
        // 与模型抽出的条数比对；少了就点名补抽（防「整题被漏掉」）。
        try {
            const ocr = await ocrPromise;
            const expected = ocr ? pageQuestionLabels(ocr.lines).map((entry) => String(entry.label)) : [];
            if (expected.length >= 2 && expected.length <= 40) {
                const got = new Set(
                    solutions.map((solution) => (solution.no ?? "").match(/\d{1,2}/)?.[0]).filter(Boolean) as string[],
                );
                const missing = expected.filter((label) => !got.has(label));
                if (missing.length > 0 && missing.length <= 6) {
                    const hint = `补充要求：这一页还有这些题号没有被抽出：${missing.join("、")}。请只补这些题，按约定 JSON 输出。`;
                    const extra = await withTimeout(
                        ai.solveHomeworkPageMarkdown(match[2], match[1], hint),
                        120_000,
                        [],
                        "solve-missing",
                    );
                    const have = new Set(solutions.map((solution) => solution.no));
                    const added = extra.filter((solution) => solution.no && !have.has(solution.no));
                    if (added.length > 0) {
                        solutions.push(...added);
                        // 补抽的题必须重算进 audited：audited 是补抽前算的，
                        // 不重算的话补抽出来的题只进了 solutions、最后落库还是 0 条（2026-12-16 实测）
                        const rebuilt = buildAudited(solutions);
                        audited = rebuilt.audited;
                        batchSubject = rebuilt.batchSubject;
                        logger.info({ batchId: id, page: parsed.data.index, missing, added: added.length }, "Homework page: missing questions refilled");
                    } else {
                        logger.warn({ batchId: id, page: parsed.data.index, missing }, "Homework page: OCR saw labels the model never returned");
                    }
                }
            }
        } catch (error) {
            logger.warn({ error, batchId: id }, "Homework page: label audit failed (ignored)");
        }
        const tOcrMs = Date.now() - startedAt;

        // 闸门 2：识别不全的题做一次「定向补抽」——只请模型补齐缺的答案，不重判整页。
        const incomplete = audited.filter((item) => item.analysis?.startsWith("【识别不全】"));
        if (incomplete.length > 0) {
            try {
                const hint = [
                    "补充要求：下面这些小问第一次识别时答案不全，请**只针对这些题**重新作答。",
                    "每个空都要给出答案，多个空按顺序用「；」分隔；不要输出其他题目。",
                    ...incomplete.map((item) => `题号 ${item.no}：${item.question.replace(/\s+/g, " ").slice(0, 80)}`),
                ].join("\n");
                const refill = await withTimeout(
                    ai.solveHomeworkPageMarkdown(match[2], match[1], hint),
                    60_000,
                    [],
                    "solve-refill",
                );
                const byNo = new Map(refill.map((solution) => [solution.no, solution]));
                for (const item of audited) {
                    if (!item.analysis?.startsWith("【识别不全】")) continue;
                    const better = byNo.get(item.no);
                    if (!better) continue;
                    // 只有「值更多」才替换，避免补抽把本来完整的答案弄丢
                    if (countValues(better.answer) <= countValues(item.correctAnswer)) continue;
                    // 先记下主解判定：补抽与主解冲突时不能覆盖主解，留人工复核
                    const mainVerdict = item.verdict;
                    const mainConfidence = item.confidence;
                    item.correctAnswer = better.answer;
                    const recheck = auditBlanks(item.question, item.correctAnswer, item.studentAnswer);
                    item.analysis = withIncompleteNote(
                        (item.analysis ?? "").replace(/^【识别不全】[^\n]*\n?/, ""),
                        recheck,
                    );
                    if (!recheck.suspicious) {
                        const judged = compareAnswers(item.correctAnswer, item.studentAnswer, item.question, item.answerMode ?? null);
                        // v2 收敛：不覆盖主解 —— 补抽判定与主解冲突时保留主解判定，标 unknown 交人工复核
                        if (judged.verdict === mainVerdict) {
                            item.verdict = judged.verdict;
                            item.confidence = Math.max(judged.confidence, mainConfidence);
                        } else if (mainVerdict === "wrong" || mainVerdict === "correct") {
                            item.analysis = `【补抽存在分歧】主解判「${mainVerdict === "wrong" ? "错" : "对"}」，补抽判「${judged.verdict === "wrong" ? "错" : judged.verdict === "correct" ? "对" : "存疑"}」，需人工复核\n${item.analysis ?? ""}`.trim();
                            item.verdict = "unknown";
                            item.confidence = Math.min(mainConfidence ?? 1, 0.5);
                        } else {
                            item.verdict = judged.verdict;
                            item.confidence = judged.confidence;
                        }
                    }
                }
                logger.info({ batchId: id, page: parsed.data.index, refilled: refill.length }, "Homework page: targeted refill done");
            } catch (error) {
                // 补抽失败不影响主流程：这些题仍标「识别不全」，交人工
                logger.warn({ error, batchId: id }, "Homework page: targeted refill failed");
            }
        }

        const tRefillMs = Date.now() - startedAt;
        // v2 收敛：二次采样后仍「识别不全」→ 才标待复核（unknown）；主观题不因空数差异硬降级
        for (const item of audited) {
            if (!item.analysis?.startsWith("【识别不全】")) continue;
            if (item.type === "subjective") continue;
            if (item.verdict !== "correct" && item.verdict !== "wrong") continue;
            item.verdict = "unknown";
            item.confidence = Math.min(item.confidence, 0.4);
        }

        // 裁图重解复核（2026-12-18 多模型讨论后定）：整页一次解容易看错小图/算错多步应用题。
        // 对「判错/存疑 + 带图 + 应用题」按纵向区间整页宽裁出单题（含配图）再解一次；
        // 题干对不上（裁歪）不采信；两次不一致以「看到完整配图的重解」为准；重解失败保持原样。
        try {
            const verifyPage = await loadPageImage(images, parsed.data.index, new Map());
            if (verifyPage) {
                // 用 OCR 内容外框修正纸面边界（照片底部阴影会把 detectPaperBox 截短）
                try {
                    const ocrForBox = await ocrPromise;
                    const fixedPaper = paperBoxFromOcr(
                        ocrForBox?.lines ?? [],
                        verifyPage.width,
                        verifyPage.height,
                        verifyPage.paper,
                    );
                    if (fixedPaper) verifyPage.paper = fixedPaper;
                } catch {
                    /* 失败则沿用原纸面 */
                }
            }
            if (verifyPage && Date.now() - startedAt < 200_000) {
                // 先用 OCR 行锚定每题区间：模型自报的 BAND 在密集页会重叠/偏位（实测 14 题裁出邻题）
                try {
                    const ocr = await ocrPromise;
                    if (ocr && ocr.lines.length > 0) {
                        const refined = refineBandsByOcrAnchors(
                            audited.map((it) => ({ question: it.question, no: it.no, top: it.top, bottom: it.bottom })),
                            ocr.lines,
                            verifyPage.paper,
                            verifyPage.height,
                            verifyPage.width,
                        );
                        let anchoredCount = 0;
                        let sideCount = 0;
                        audited.forEach((it, i) => {
                            const band = refined[i];
                            it.bandAnchored = Boolean(band?.anchored);
                            if (band?.anchored) {
                                it.top = band.top;
                                it.bottom = band.bottom;
                                anchoredCount += 1;
                            }
                            if (band?.left !== undefined && band?.right !== undefined) {
                                it.bandLeft = band.left;
                                it.bandRight = band.right;
                                sideCount += 1;
                            }
                        });
                        logger.info({ batchId: id, page: parsed.data.index, sideCount }, "Homework page: side-by-side bands split");
                        logger.info({ batchId: id, page: parsed.data.index, anchoredCount, total: audited.length }, "Homework page: bands anchored by OCR");
                    }
                } catch (anchorError) {
                    logger.warn({ error: anchorError, batchId: id }, "Homework page: band anchor failed (ignored)");
                }
                const verifyAi = ai;
                const summary = await verifyItemsByCrop(audited, {
                    concurrency: 3,
                    maxItems: 18,
                    t0: startedAt,
                    isExpired: (ms) => ms > 300_000,
                    sameAnswer: (a, b, question, mode) => compareAnswers(a, b, question, mode).verdict === "correct",
                    resolve: async (item) => {
                        const region = {
                            page: parsed.data.index,
                            top: item.top ?? 0,
                            bottom: item.bottom ?? 999,
                            ...(item.bandLeft !== undefined && item.bandRight !== undefined
                                ? { left: item.bandLeft, right: item.bandRight }
                                : {}),
                        };
                        const buf = await cropRegionToJpeg(verifyPage, region, { topPadRatio: 0.03, bottomPadRatio: 0.08 });
                        if (!buf) return null;
                        // 同一张裁片可以问两次（两遍一致才采信；只在「结果会变」时才问第二遍，控制耗时）
                        const ask = async (tag: string) => {
                            const solved = await withTimeout(
                                verifyAi.solveHomeworkPageMarkdown(
                                    buf.toString("base64"),
                                    "image/jpeg",
                                    "上面这张图只包含一道题（可能带配图、选项）。请只解这一道题：先逐字抄出题干与图上标注，再独立解答，给 ANSWER。",
                                ),
                                45_000,
                                null,
                                tag,
                            );
                            if (!solved || solved.length === 0) return null;
                            return solved.slice().sort((x, y) => (y.question?.length ?? 0) - (x.question?.length ?? 0))[0];
                        };
                        const verdictOf = (answer: string) =>
                            compareAnswers(answer, item.studentAnswer, item.question, item.answerMode ?? null).verdict;
                        const first = await ask("verify-crop");
                        if (!first) return null;
                        const differs =
                            compareAnswers(first.answer, item.correctAnswer, item.question, item.answerMode ?? null).verdict !== "correct";
                        if (!differs) return { reSolved: first, verdict: verdictOf(first.answer), confidence: 0.85 };
                        // 首轮本来「存疑」的题：改判也不会更糟，不需要第二遍（省时间、少噪音）
                        if (item.verdict === "unknown") {
                            return { reSolved: first, verdict: verdictOf(first.answer), confidence: 0.8 };
                        }
                        // 会改答案/改判 → 再解一遍确认（两遍一致才采信）
                        if (Date.now() - startedAt > 270_000) {
                            return { reSolved: first, verdict: verdictOf(first.answer), confidence: 0.5 };
                        }
                        const second = await ask("verify-crop-confirm");
                        // 第二遍如果读到的根本不是这道题（裁歪/包含邻题）→ 不算「模型不一致」，按只有一遍处理，不降级
                        if (!second || !cropQuestionMatches(item.question, second.question ?? "")) {
                            return { reSolved: first, verdict: verdictOf(first.answer), confidence: 0.6 };
                        }
                        const agree =
                            compareAnswers(first.answer, second.answer, item.question, item.answerMode ?? null).verdict === "correct";
                        if (!agree) {
                            return {
                                reSolved: first,
                                verdict: "unknown" as const,
                                confidence: 0.3,
                                conflict: true,
                                conflictDetail: `「${first.answer.trim().slice(0, 30)}」/「${second.answer.trim().slice(0, 30)}」`,
                            };
                        }
                        return { reSolved: first, verdict: verdictOf(first.answer), confidence: 0.92 };
                    },
                    onEvent: (event) => logger.info({ batchId: id, page: parsed.data.index, ...event }, "Homework page: crop verify"),
                });
                logger.info({ batchId: id, page: parsed.data.index, ...summary }, "Homework page: crop verify done");
            }
        } catch (error) {
            logger.warn({ error, batchId: id }, "Homework page: crop verify failed (ignored)");
        }

        // 算式确定性校验（2026-12-19）：口算/竖式按题面复算，模型看错/算错也改回确定值
        try {
            const arithFixed = applyArithmeticCheck(audited);
            if (arithFixed > 0) {
                logger.info({ batchId: id, page: parsed.data.index, arithFixed }, "Homework page: arithmetic check applied");
            }
        } catch (error) {
            logger.warn({ error, batchId: id }, "Homework page: arithmetic check failed (ignored)");
        }

        // 题库撞库（2026-12-19）：命中题库原题就用题库标准答案（比模型现算可靠）
        try {
            if (Date.now() - startedAt < 240_000) {
                const hits = await findBankAnswers(
                    audited.map((item) => `${item.groupStem ? `${item.groupStem}\n` : ""}${item.question}`),
                    batchSubject ?? null,
                );
                let bankFixed = 0;
                audited.forEach((item, index) => {
                    const hit = hits[index];
                    if (!hit) return;
                    const equivalent =
                        compareAnswers(hit.answer, item.correctAnswer, item.question, item.answerMode ?? null).verdict === "correct";
                    if (equivalent) return;
                    const newVerdict = compareAnswers(hit.answer, item.studentAnswer ?? "", item.question, item.answerMode ?? null).verdict;
                    const note = `【题库对照】题库答案「${hit.answer.slice(0, 40)}」（相似度 ${hit.score}）与原答案「${item.correctAnswer.slice(0, 30)}」不一致 → 以题库为准`;
                    item.correctAnswer = hit.answer;
                    item.verdict = newVerdict;
                    item.confidence = 0.95;
                    item.analysis = `${note}\n${item.analysis ?? ""}`.trim();
                    bankFixed += 1;
                });
                if (bankFixed > 0) {
                    logger.info({ batchId: id, page: parsed.data.index, bankFixed, candidates: hits.filter(Boolean).length }, "Homework page: bank answers applied");
                }
            }
        } catch (error) {
            logger.warn({ error, batchId: id }, "Homework page: bank lookup failed (ignored)");
        }

        const result = {
            subject: batchSubject,
            grade: null as string | null,
            items: audited,
        };

        logger.info({ batchId: id, page: parsed.data.index, ms: Date.now() - startedAt, items: result.items.length }, "Homework page solved (single-pass)");

        // 幂等：同一页重跑（客户端重试/断线补发）先清该页旧结果，
        // 否则会把同一页写两遍，出现「第1题、第1题」这种重复。
        // 已确认入库的题（errorItemId 非空）不动。
        const existingRows = await prisma.homeworkItem.findMany({
            where: { batchId: id },
            select: { id: true, regionJson: true, questionText: true, confirmed: true, errorItemId: true },
        });
        const pageOf = (regionJson: string | null): number => {
            try {
                return Number(JSON.parse(regionJson ?? "{}")?.page ?? 0);
            } catch {
                return 0;
            }
        };
        const staleIds = existingRows
            .filter((row) => pageOf(row.regionJson) === parsed.data.index && !row.confirmed && !row.errorItemId)
            .map((row) => row.id);
        if (staleIds.length > 0) {
            await prisma.homeworkItem.deleteMany({ where: { id: { in: staleIds }, batchId: id } });
            logger.info({ batchId: id, page: parsed.data.index, removed: staleIds.length }, "Homework page reprocessed: stale items removed");
        }

        // 同一页内模型偶尔会重复输出同一道题：按题干（去空白标点）去重
        const normalizeForDedupe = (text: string | null | undefined) =>
            (text ?? "").replace(/[\s　，。；：、（）()【】\[\]]/g, "").toLowerCase();
        // 多模型共识（2026-12-17）：模型重复输出时会把数字写错（7位→8位），精确匹配抓不住 →
        // 再按「去掉数字后的题干」做 LCS 相似度去重（≥0.8 判同题，保留先出现的那条）
        const digitsStripped = (text: string | null | undefined) => normalizeForDedupe(text).replace(/\d+/g, "");
        const lcsLen2 = (a: string, b: string) => {
            let best = 0;
            let prev = new Array<number>(b.length + 1).fill(0);
            for (let i = 1; i <= a.length; i += 1) {
                const cur = new Array<number>(b.length + 1).fill(0);
                for (let j = 1; j <= b.length; j += 1) {
                    if (a[i - 1] === b[j - 1]) {
                        cur[j] = prev[j - 1] + 1;
                        if (cur[j] > best) best = cur[j];
                    }
                }
                prev = cur;
            }
            return best;
        };
        const seenTexts = new Set(
            existingRows
                .filter((row) => pageOf(row.regionJson) !== parsed.data.index || row.confirmed || row.errorItemId)
                .map((row) => normalizeForDedupe(row.questionText)),
        );
        const seenStripped: string[] = [];

        // 2026-12-18 修：去掉数字后的题干若只剩「标题 + 运算符」（口算/竖式整栏模板，如
        // 「直接写出得数。＋＝____」），所有口算题彼此都像 → 会被当成重复题整批删掉（实测一次丢了 17 条）。
        // 只有去数字后还剩足够多的汉字（≥8）才允许按「去数字相似度」判重。
        const strippedHasTextBody = (text: string) =>
            text.replace(/[^\u4e00-\u9fff]/g, "").length >= 8;
        const freshItems = result.items.filter((item) => {
            const key = normalizeForDedupe(item.question);
            if (seenTexts.has(key)) return false;
            seenTexts.add(key);
            const stripped = digitsStripped(item.question);
            if (
                stripped.length >= 8 &&
                strippedHasTextBody(stripped) &&
                seenStripped.some((prev) => {
                    const shorter = stripped.length <= prev.length ? stripped : prev;
                    const longer = stripped.length <= prev.length ? prev : stripped;
                    return lcsLen2(shorter, longer) / shorter.length >= 0.8;
                })
            ) {
                return false;
            }
            if (stripped.length >= 8 && strippedHasTextBody(stripped)) seenStripped.push(stripped);
            return true;
        });

        // 双栏页：按 OCR 几何给每题写 column/left/right（只在 two_column 时；失败不影响批改）
        let columnHints: (ItemColumnHint | null)[] = freshItems.map(() => null);
        try {
            const ocr = await ocrPromise;
            if (ocr && ocr.lines.length > 0) {
                const layout = detectColumnLayout(ocr.lines);
                if (layout.kind === "two_column") {
                    const page = await loadPageImage([image], 0, new Map());
                    if (page) {
                        const paper = page.paper;
                        columnHints = assignItemColumns(
                            freshItems.map((it) => ({ top: it.top, bottom: it.bottom, text: it.question })),
                            ocr.lines,
                            layout,
                            paper ? paper.top / page.height : 0,
                            paper ? (paper.bottom - paper.top) / page.height : 1,
                            paper ? paper.left / page.width : 0,
                            paper ? (paper.right - paper.left) / page.width : 1,
                        );
                    }
                }
            }
        } catch (error) {
            logger.warn({ error, batchId: id }, "Homework page: column detect failed (ignored)");
        }

        // 序号按「页 * 10000 + 页内序号」，并发批改也不会撞号（见 itemOrder 注释）
        const created = await prisma.$transaction(
            freshItems.map((item, offset) =>
                prisma.homeworkItem.create({
                    data: {
                        batchId: id,
                        order: itemOrder(parsed.data.index, offset),
                        subjectKey: item.subject ?? null,
                        // 题干里通常已带题号，不再二次加前缀（否则出现「第第1题题」）
                        questionText: item.question || `第${item.no}题`,
                        answerText: item.correctAnswer,
                        analysis: item.analysis,
                        studentAnswer: item.studentAnswer,
                        recognizeOk: item.verdict !== "unknown",
                        verdict: item.verdict,
                        confidence: item.confidence,
                        answerMode: item.answerMode ?? null,
                        groupStem: item.groupStem ?? null,
                        // 页序号 + 纵向区间（双栏页再带 column/left/right）：入库错题时按此从整页图裁出「带学生笔迹」的原图
                        regionJson: JSON.stringify({
                            page: parsed.data.index,
                            ...(columnHints[offset]?.top !== undefined && columnHints[offset]?.bottom !== undefined
                                ? { top: columnHints[offset]!.top, bottom: columnHints[offset]!.bottom }
                                : item.top !== null && item.bottom !== null
                                  ? { top: item.top, bottom: item.bottom }
                                  : {}),
                            ...(columnHints[offset]
                                ? {
                                      column: columnHints[offset]!.column,
                                      left: columnHints[offset]!.left,
                                      right: columnHints[offset]!.right,
                                  }
                                : item.bandLeft !== undefined && item.bandRight !== undefined
                                  ? { left: item.bandLeft, right: item.bandRight }
                                  : {}),
                        }),
                    },
                    select: { id: true, verdict: true },
                })
            )
        );

        logger.info({ batchId: id, page: parsed.data.index, dupSkipped: result.items.length - freshItems.length, totalMs: Date.now() - startedAt, tSolveMs, tOcrMs, tRefillMs, tDbMs: Date.now() - startedAt - tRefillMs, items: result.items.length }, "Homework page graded");
        const correct = result.items.filter((item) => item.verdict === "correct").length;
        const wrong = result.items.filter((item) => item.verdict === "wrong").length;
        const pending = result.items.filter((item) => item.verdict === "unknown").length;

        // 汇总：跨页累加，学科取所有题目的多数票
        const allSubjects = await prisma.homeworkItem.findMany({
            where: { batchId: id },
            select: { subjectKey: true },
        });

        // 全量重算而不是累加：同一页重跑时累加会把计数翻倍（题数、对错数都要准）
        const allItems = await prisma.homeworkItem.findMany({
            where: { batchId: id },
            select: { subjectKey: true, verdict: true, confirmed: true, regionJson: true },
        });
        await prisma.homeworkBatch.update({
            where: { id },
            data: {
                totalCount: allItems.length,
                correctCount: allItems.filter((item) => item.verdict === "correct").length,
                wrongCount: allItems.filter((item) => item.verdict === "wrong").length,
                pendingCount: allItems.filter((item) => item.verdict === "unknown" && !item.confirmed).length,
                subjectKey: pickBatchSubject(allSubjects.map((row) => row.subjectKey)),
                gradeSemester: result.grade ?? undefined,
            },
        });

        // 兜底自动 finish：所有页都出题后，服务端直接置为待确认。
        // 慢批改（240s+）时客户端容易超时/关闭页面、没调 /finish，会让批次永远卡在「批改中」（2026-12-17 实测）。
        try {
            const pagesDone = new Set(
                allItems.map((row) => {
                    try {
                        return Number(JSON.parse(row.regionJson ?? "{}")?.page ?? 0);
                    } catch {
                        return 0;
                    }
                }),
            );
            if (images.length > 0 && pagesDone.size >= images.length) {
                await settleBatchStatus(id);
            }
        } catch {
            // 兜底失败不影响批改结果
        }

        logger.info(
            { batchId: id, page: parsed.data.index, total: result.items.length, correct, wrong, pending },
            "Homework page graded"
        );

        return NextResponse.json({
            page: parsed.data.index,
            subject: result.subject,
            grade: result.grade,
            items: created.length,
            correct,
            wrong,
            pending,
            // 本页是否由备用型号兜底完成（主模型超时/报错时）
            fallbackModel: solved.usedFallback ? fallbackModel : undefined,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, "Error grading homework page");
        return internalError(message.startsWith("AI_") ? message.split(":")[0] : "Failed to grade page");
    }
});

// 单页批改耗时 60–155 秒；浏览器中断后可通过 /api/requests/:id 轮询取回结果
export const POST = withRecoverableResponse(handlePost);

export const maxDuration = 300;