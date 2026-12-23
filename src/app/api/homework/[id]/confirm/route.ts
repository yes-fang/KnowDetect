import { NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { guessSubjectKey } from "@/lib/guess-subject";
import { DEFAULT_QUESTION_DUPLICATE_THRESHOLD, duplicateMatchScore } from "@/lib/question/question-identity";
import { buildImportCropContext } from "@/lib/homework/import-preview";
import { resolveImportOverride, type ImportOverrideInput } from "@/lib/homework/import-overrides";
import { cropPageToJpeg, cropRegionToJpeg, loadPageImage, parseRegion } from "@/lib/homework-crop";
import { generateUniqueShortId } from "@/lib/short-id/short-id";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { syncItemSchedule } from "@/lib/review/schedule-store";
import { settleBatchStatus } from "@/lib/homework/batch-status";

const logger = createLogger("api:homework:confirm");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const OVERRIDE_BODY = z.object({
    itemId: z.string().min(1),
    overrideRegionJson: z.string().optional(),
    forceFallback: z.boolean().optional(),
    figureBoxes: z.array(z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })).optional(),
    hasFigure: z.boolean().optional(),
});

const BODY = z.object({
    /** 不传 = 确认全部「错 + 存疑」条目 */
    itemIds: z.array(z.string().min(1)).optional(),
    /** 【错题入库核对】弹窗的人工校正（重框原题图 / 整页直入 / 手工框选配图 / 确认无图） */
    overrides: z.array(OVERRIDE_BODY).optional(),
});

/** 整页图（纸面裁 + JPEG data URL）——「整页直入」用 */
async function fullPageDataUrl(pageDataUrls: string[], pageIndex: number): Promise<string> {
    const page = await loadPageImage(pageDataUrls, pageIndex, new Map());
    if (!page) return pageDataUrls[pageIndex] ?? "";
    const buf = await cropPageToJpeg(page);
    return buf ? `data:image/jpeg;base64,${buf.toString("base64")}` : pageDataUrls[pageIndex] ?? "";
}

/** 手工框选的配图框（整图 0-1，≤4）→ 从整页原图裁出配图 data URL 列表 */
async function cropManualFigureBoxes(
    pageDataUrls: string[],
    pageIndex: number,
    boxes: Array<{ x: number; y: number; w: number; h: number }>,
): Promise<string[]> {
    const pageUrl = pageDataUrls[pageIndex];
    const match = pageUrl?.match(/^data:([^;]+);base64,([\s\S]+)$/);
    if (!match) return [];
    const buffer = Buffer.from(match[2], "base64");
    const meta = await sharp(buffer).metadata();
    if (!meta.width || !meta.height) return [];
    const urls: string[] = [];
    for (const box of boxes.slice(0, 4)) {
        const padX = Math.round(meta.width * 0.02);
        const padY = Math.round(meta.height * 0.02);
        const left = Math.max(0, Math.round(box.x * meta.width) - padX);
        const top = Math.max(0, Math.round(box.y * meta.height) - padY);
        const right = Math.min(meta.width, Math.round((box.x + box.w) * meta.width) + padX);
        const bottom = Math.min(meta.height, Math.round((box.y + box.h) * meta.height) + padY);
        if (right - left < 8 || bottom - top < 8) continue;
        const buf = await sharp(buffer)
            .extract({ left, top, width: right - left, height: bottom - top })
            .jpeg({ quality: 90 })
            .toBuffer();
        urls.push(`data:image/jpeg;base64,${buf.toString("base64")}`);
    }
    return urls;
}

const SUBJECT_NAME: Record<string, string> = {
    math: "数学",
    chinese: "语文",
    english: "英语",
    science: "科学",
};

/**
 * POST /api/homework/:id/confirm
 * 把确认后的错题写入错题库（未确认不入库，避免 AI 误判污染数据）。
 */
export const POST = withUser(async (req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const parsed = BODY.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return badRequest("INVALID_BODY");

        const batch = await prisma.homeworkBatch.findUnique({
            where: { id },
            select: { id: true, userId: true, gradeSemester: true, imagesJson: true },
        });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        const candidates = await prisma.homeworkItem.findMany({
            where: {
                batchId: id,
                confirmed: false,
                ...(parsed.data.itemIds ? { id: { in: parsed.data.itemIds } } : { verdict: { in: ["wrong", "unknown"] } }),
            },
            orderBy: { order: "asc" },
        });
        if (candidates.length === 0) {
            // 没有待确认的题（全对 / 已确认过）也要闭环：否则 status 永远停在 pending
            const status = await settleBatchStatus(id);
            return NextResponse.json({ created: 0, batchId: id, remaining: 0, status });
        }

        const subjects = await prisma.subject.findMany({ where: { userId: user.id }, select: { id: true, subjectKey: true, name: true } });

        // 年级学期兜底：批次没填就沿用用户最近一条错题的学年，避免入库后年级为空
        const recentGrade = batch.gradeSemester
            ? null
            : await prisma.errorItem.findFirst({
                where: { userId: user.id, gradeSemester: { not: null } },
                select: { gradeSemester: true },
                orderBy: { createdAt: "desc" },
            });
        const fallbackGrade = batch.gradeSemester ?? recentGrade?.gradeSemester ?? null;

        let pageDataUrls: string[] = [];
        try {
            pageDataUrls = JSON.parse(batch.imagesJson ?? "[]") as string[];
        } catch {
            pageDataUrls = [];
        }
        // 裁图上下文与入库预览共用（OCR 题号带 + 纸面框兜底 + 贴邻回退 + 大题块合并）
        const cropContext = buildImportCropContext(
            candidates.map((item) => ({ id: item.id, order: item.order, regionJson: item.regionJson })),
            pageDataUrls
        );
        const overrideByItem = new Map<string, ImportOverrideInput>(
            (parsed.data.overrides ?? []).map((override) => [override.itemId, override]),
        );

        let created = 0;
        // 错题本去重：同一份作业重复批改/重复确认时，归一化题干 + 同学科已存在就跳过，
        // 避免错题本里出现「只差几个空格」的两份同一道题。题库侧早有 fingerprint，错题本原先是裸 create。
        const normalizeForDedupe = (text: string | null | undefined) =>
            (text ?? "")
                .replace(/学生作答：[\s\S]*$/, "")
                .replace(/[\s\u3000，。；：、（）()【】\[\]“”\"'`|]/g, "")
                .slice(0, 80);
        const existing = await prisma.errorItem.findMany({
            where: { userId: user.id },
            orderBy: { createdAt: "desc" },
            take: 400,
            select: { id: true, shortId: true, questionText: true, subjectId: true },
        });
        const existingKeys = new Map<string, string>();
        for (const row of existing) {
            const key = `${row.subjectId ?? "-"}|${normalizeForDedupe(row.questionText)}`;
            if (!existingKeys.has(key)) existingKeys.set(key, row.id);
        }
        let skipped = 0;
        /**
         * 疑似重复提示（不阻断入库）。实测用户真实双导的两份同一份作业，题干相似度在 0.74~0.86；
         * 而不同题只有 0.05 左右。默认阈值 90 抓不到这种「切题漂移」，
         * 但自动删又太危险（数学题只差一个数字，相似度也很高），所以只在 70 以上给提示，由用户自己比对。
         */
        const SIMILAR_WARN_THRESHOLD = 70;
        /** 判重阈值取用户设置（默认 90）：相似度达到它、且数字串完全一致才算同一题 */
        const duplicateThreshold = user.questionDuplicateThreshold ?? DEFAULT_QUESTION_DUPLICATE_THRESHOLD;
        const similarWarnings: {
            shortId: string;
            questionText: string;
            existingShortId: string | null;
            existingQuestionText: string;
            similarity: number;
        }[] = [];

        for (const item of candidates) {
            // 学科兜底链：明细自带 → 题干关键词推断 → 该用户唯一学科
            // （学科为空时错题本按学科过滤会看不到这条题，等于"消失"）
            const subjectKey = item.subjectKey ?? guessSubjectKey(item.questionText) ?? null;
            const subject =
                subjects.find((row) => subjectKey && row.subjectKey === subjectKey) ??
                subjects.find((row) => subjectKey && row.name === SUBJECT_NAME[subjectKey]) ??
                (subjects.length === 1 ? subjects[0] : null);

            const dedupeKey = `${subject?.id ?? "-"}|${normalizeForDedupe(item.questionText)}`;
            const duplicateId = existingKeys.get(dedupeKey);
            if (duplicateId) {
                // 已经收过这道题：只把作业条目标记成已入库并指向原有错题，不再造第二条
                await runSerializedTransaction((tx) => tx.homeworkItem.update({
                    where: { id: item.id },
                    data: { confirmed: true, errorItemId: duplicateId },
                }));
                skipped += 1;
                continue;
            }

            // 精确键没命中：先按「相似度 ≥ 用户阈值 且 数字串完全一致」判重
            const candidateText = item.questionText ?? "";
            if (candidateText.trim().length >= 6) {
                let duplicate: { row: (typeof existing)[number]; similarity: number } | null = null;
                for (const row of existing) {
                    if (row.subjectId !== (subject?.id ?? null)) continue;
                    if (!row.questionText || row.questionText.trim().length < 6) continue;
                    // 用统一判重（剥题号/选项/填空符/来源标注/空格）——以前这里用最原始的相似度，
                    // 只差「第2题」三个字就放行，造成错题本重复（1aYFKJ 与 t99Jgr）。
                    // 只算一次：判重是最贵的 CPU 部分，之前同一条算了两次。
                    const similarity = duplicateMatchScore(candidateText, row.questionText, duplicateThreshold);
                    if (similarity === null) continue;
                    if (!duplicate || similarity > duplicate.similarity) {
                        duplicate = { row, similarity };
                    }
                }
                if (duplicate) {
                    // 同一道题又做错一次：只留做错记录，不再造第二条错题。
                    // 标记已入库 + 写练习记录必须原子，否则会出现「题指向了旧错题但没有做错记录」。
                    await runSerializedTransaction(async (tx) => {
                        await tx.homeworkItem.update({
                            where: { id: item.id },
                            data: { confirmed: true, errorItemId: duplicate.row.id },
                        });
                        await tx.practiceRecord.create({
                            data: {
                                userId: user.id,
                                errorItemId: duplicate.row.id,
                                result: "wrong",
                                isCorrect: false,
                                source: "duplicate_import",
                                questionText: candidateText,
                                answerText: item.answerText ?? null,
                                analysis: item.analysis ?? null,
                                wrongAnswerText: item.studentAnswer ?? null,
                            },
                        });
                    });
                    skipped += 1;
                    continue;
                }
            }

            // 没到判重条件（相似度不够，或数字不同）：只提示，不拦截
            if (candidateText.trim().length >= 6) {
                let best: { row: (typeof existing)[number]; similarity: number } | null = null;
                for (const row of existing) {
                    if (row.subjectId !== (subject?.id ?? null)) continue;
                    if (!row.questionText || row.questionText.trim().length < 6) continue;
                    const similarity = duplicateMatchScore(candidateText, row.questionText, SIMILAR_WARN_THRESHOLD);
                    if (similarity === null) continue;
                    if (!best || similarity > best.similarity) best = { row, similarity };
                }
                if (best) {
                    similarWarnings.push({
                        shortId: "",
                        questionText: candidateText.slice(0, 120),
                        existingShortId: best.row.shortId ?? null,
                        existingQuestionText: (best.row.questionText ?? "").slice(0, 120),
                        similarity: Math.round(best.similarity * 100),
                    });
                }
            }

            let itemRegion: { page?: number; top?: number; bottom?: number } = {};
            try {
                itemRegion = JSON.parse(item.regionJson ?? "{}") as typeof itemRegion;
            } catch {
                itemRegion = {};
            }
            const pageIndex = itemRegion.page ?? 0;

            // 题干只存题干本身：学生作答已单独写入 wrongAnswerText，
            // 早前把它拼进题干会把「学生作答：…」整段混到题目里（详情页难看且污染去重指纹）
            const questionText = item.questionText ?? "";

            // 人工校正（overrides）：重框原题图 / 整页直入 / 手工框选配图 / 确认无图
            const resolved = resolveImportOverride({ id: item.id, regionJson: item.regionJson }, overrideByItem.get(item.id));

            // 图片处理（sharp）放在事务外：不要在持写锁时做 CPU/IO 重活
            let originalImageUrl: string;
            let cropStatus: string | null;
            if (resolved.forceFallback) {
                originalImageUrl = await fullPageDataUrl(pageDataUrls, pageIndex);
                cropStatus = "FALLBACK";
            } else if (resolved.humanRegionLocked && resolved.cropRegionJson) {
                // 人工重框：按用户框的 region 精确裁（不加默认留白、不走 OCR 题号带）
                const page = await loadPageImage(pageDataUrls, pageIndex, new Map());
                const buf = page
                    ? await cropRegionToJpeg(page, parseRegion(resolved.cropRegionJson), { topPadRatio: 0, bottomPadRatio: 0 })
                    : null;
                if (buf) {
                    originalImageUrl = `data:image/jpeg;base64,${buf.toString("base64")}`;
                    cropStatus = "SUCCESS";
                } else {
                    originalImageUrl = pageDataUrls[pageIndex] ?? "";
                    cropStatus = "FALLBACK";
                }
            } else {
                ({ url: originalImageUrl, cropStatus } = await cropContext.cropFor({
                    id: item.id,
                    order: item.order,
                    regionJson: item.regionJson,
                }));
            }

            // 手工框选配图：直接从整页原图按用户框裁（≤4 框）
            const manualFigureUrls =
                resolved.figureDecision === "boxes"
                    ? await cropManualFigureBoxes(pageDataUrls, pageIndex, resolved.figureBoxes)
                    : [];

            // 建错题 + 首次作答记录 + 复习排期 + outbox 必须原子（M2 闭环）：
            // 缺一条就会「错题已建但复习时看不到」「有错题但从未做过记录」。
            const errorItem = await runSerializedTransaction(async (tx) => {
                // 并发保护：两个请求同时确认同一批时，只有一个能把 confirmed 从 false 改成 true。
                // 条件更新（updateMany where confirmed:false）保证后来的请求拿到 count=0 直接跳过。
                const claim = await tx.homeworkItem.updateMany({
                    where: { id: item.id, confirmed: false },
                    data: { confirmed: true },
                });
                if (claim.count === 0) return null;

                const shortId = await generateUniqueShortId(
                    tx as unknown as Parameters<typeof generateUniqueShortId>[0]
                );
                const created = await tx.errorItem.create({
                    data: {
                        shortId,
                        userId: user.id,
                        subjectId: subject?.id ?? null,
                        // 存整页原图（D 方案），能看到学生当时的做题笔迹；cropStatus 标记是否按题裁成功
                        originalImageUrl,
                        cropStatus,
                        // 配图检测异步做，先标 pending；检测成功/无图后由消费者更新
                        // 人工配图决定（框选/确认无图）直接落结果并锁字段
                        figureStatus:
                            resolved.figureDecision === "none"
                                ? "none"
                                : resolved.figureDecision === "boxes" && manualFigureUrls.length > 0
                                    ? "ready"
                                    : resolved.figureDecision === "boxes"
                                        ? "none"
                                        : "pending",
                        figureImageUrl: manualFigureUrls[0] ?? null,
                        figuresJson:
                            manualFigureUrls.length > 0
                                ? JSON.stringify(manualFigureUrls.map((imageUrl) => ({ imageUrl, scale: 100, align: "center" })))
                                : null,
                        humanRegionLocked: resolved.humanRegionLocked,
                        humanFigureLocked: resolved.humanFigureLocked,
                        questionText,
                        // 大题前提：展示层拼在题干前（「一 选出与画线单词同类的一项。\n（　）1. …」），存独立字段不污染去重指纹
                        groupStem: item.groupStem ?? null,
                        answerText: item.answerText ?? "",
                        analysis: item.analysis ?? null,
                        wrongAnswerText: item.studentAnswer ?? "",
                        gradeSemester: fallbackGrade,
                        masteryLevel: 0,
                        hasFigure: manualFigureUrls.length > 0,
                    },
                    select: { id: true },
                });
                await tx.homeworkItem.update({
                    where: { id: item.id },
                    data: { errorItemId: created.id },
                });
                // 首次作答记录：批改当场就是第一次做错。以前只在「重复导入」分支写，
                // 正常入库路径不写 → 复习排期看不到作答历史、统计里「从未做过」虚高（M2 修复）。
                await tx.practiceRecord.create({
                    data: {
                        userId: user.id,
                        errorItemId: created.id,
                        result: "wrong",
                        isCorrect: false,
                        source: "homework",
                        questionText: questionText || null,
                        answerText: item.answerText ?? null,
                        analysis: item.analysis ?? null,
                        wrongAnswerText: item.studentAnswer ?? null,
                        subject: subjectKey ?? null,
                    },
                });
                // 物化复习排期：批改入库的错题也要能进复习
                await syncItemSchedule(created.id, tx);
                // 事务外副作用埋桩（当前无消费者）
                await tx.outboxEvent.create({
                    data: {
                        userId: user.id,
                        eventType: "error_item.created",
                        payload: JSON.stringify({
                            errorItemId: created.id,
                            homeworkItemId: item.id,
                            batchId: id,
                            subjectKey: subjectKey ?? null,
                        }),
                    },
                });
                // 配图检测事件：消费者用原页图 + 题干片段定位（见 attribution/outbox-consumer）
                // 人工已定配图（框选/确认无图）→ 不排检测，避免覆盖人工结果
                if (!resolved.humanFigureLocked) {
                    await tx.outboxEvent.create({
                        data: {
                            userId: user.id,
                            eventType: "error_item.figure",
                            payload: JSON.stringify({
                                errorItemId: created.id,
                                batchId: id,
                                pageIndex,
                                questionText: (questionText ?? "").slice(0, 200),
                            }),
                        },
                    });
                }
                return created;
            });
            if (!errorItem) {
                // 已被并发请求抢先确认
                skipped += 1;
                continue;
            }
            created++;
        }

        // 归因已移出响应路径（v2 P1-6）：confirm 在事务里写的是 error_item.created
        // OutboxEvent，由 attribution/outbox-consumer 轮询批量补 12 类行为错因。
        // 这样「确认错题」接口不再等一次 6s+ 的模型归因，返回更快；
        // 归因失败也不影响错题入库，事件留在池里下轮重试。

        const remaining = await prisma.homeworkItem.count({
            where: { batchId: id, confirmed: false, verdict: { not: "correct" } },
        });
        // 判对的题不进错题本、永远不会被「确认入库」，若把它们算进来，left 永远 >0，
        // 批次状态就永远停在 pending（用户看到「都入库了还是待确认」）。settleBatchStatus 只统计该入库的题。
        await settleBatchStatus(id);

        logger.info({ batchId: id, created, skipped, remaining, similarWarnings: similarWarnings.length }, "Homework items confirmed into error bank");
        return NextResponse.json({ created, skipped, remaining, batchId: id, similarWarnings });
    } catch (error) {
        logger.error({ error }, "Error confirming homework items");
        return internalError("Failed to confirm homework items");
    }
});