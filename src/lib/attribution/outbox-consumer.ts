import "server-only";

import sharp from "sharp";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { mapLocalBoxToPage } from "@/lib/ai/figure-detect-page";
import { detectPaperBox } from "@/lib/homework-crop";
import { parseRegion, regionToRect } from "@/lib/homework/paper-overlay";
import { saveAttributions } from "@/lib/attribution/store";

/**
 * 异步错因归因 + 配图检测消费者（v2 P1-6 + 多模型共识）
 *
 * 归因：confirm 写 error_item.created 事件；本消费者轮询批量做 12 类行为错因。
 * 配图：confirm 写 error_item.figure 事件；本消费者基于**整页原图**做 detectFigureBoxesPage，
 *      把题干对应的图框裁出来写 figureImageUrl/figuresJson + figureStatus。
 *      （必须用整页原图：sdnTB3 的六组直线图在按题裁图的下方，裁图里没有。）
 *
 * 幂等：归因按 itemId 主键 upsert；配图按 figureStatus 可重跑，重复消费最终一致。
 * 失败可观测 + 自动重试：失败事件不标 processedAt，下轮继续进池 + 退避。
 */

const logger = createLogger("attribution:outbox");

/** 每轮最多处理的事件数，避免单轮把模型请求打满 */
const BATCH_LIMIT = 8;
/** 轮询间隔：确认错题后最多 ~30s 内补齐归因 */
const POLL_INTERVAL_MS = 30_000;
/** 启动后首个轮询延迟，避开启动迁移/初始化 */
const FIRST_POLL_DELAY_MS = 15_000;
/** 失败退避上限：账号失效/网关故障期间最长 10 分钟轮询一次，恢复后清零 */
const MAX_BACKOFF_MS = 10 * 60_000;

/** 进程内退避状态：每次失败翻倍，成功清零；重启自然重置 */
const runtime: { backoffMs: number } = { backoffMs: 0 };


type AttributionJob = {
    itemId: string;
    questionText: string;
    studentAnswer: string;
    answerText: string;
    analysis: string | null;
    userId: string;
};

let started = false;

/** 从事件里取出归因所需的题干/作答（事件 payload 没有完整文本，回查 ErrorItem） */
async function loadJobs(events: { id: string; userId: string | null; payload: string }[]): Promise<{
    jobs: AttributionJob[];
    dropIds: string[];
}> {
    const jobs: AttributionJob[] = [];
    const dropIds: string[] = [];
    for (const event of events) {
        try {
            const payload = JSON.parse(event.payload) as { errorItemId?: string };
            if (!payload.errorItemId) {
                logger.warn({ eventId: event.id }, "Attribution outbox: payload missing errorItemId, dropping");
                dropIds.push(event.id);
                continue;
            }
            const item = await prisma.errorItem.findUnique({
                where: { id: payload.errorItemId },
                select: {
                    id: true,
                    userId: true,
                    questionText: true,
                    answerText: true,
                    analysis: true,
                    wrongAnswerText: true,
                },
            });
            if (!item || !item.questionText?.trim()) {
                // 错题已删 / 只有图没有题干 → 归因没有输入，直接标记处理完
                dropIds.push(event.id);
                continue;
            }
            jobs.push({
                itemId: item.id,
                questionText: item.questionText,
                studentAnswer: item.wrongAnswerText ?? "",
                answerText: item.answerText ?? "",
                analysis: item.analysis,
                userId: item.userId,
            });
        } catch (error) {
            logger.warn({ error, eventId: event.id }, "Attribution outbox: load job failed, will retry");
        }
    }
    return { jobs, dropIds };
}

/** 处理一轮 error_item.figure 事件：整页配图检测 → 裁图 → 写 figureImageUrl/figuresJson + figureStatus → 标完成 */
async function processFigureEvents(): Promise<{ done: number; failed: number }> {
    const now = new Date();
    const events = await prisma.outboxEvent.findMany({
        where: { eventType: "error_item.figure", processedAt: null },
        orderBy: { createdAt: "asc" },
        take: BATCH_LIMIT,
        select: { id: true, userId: true, payload: true },
    });
    if (events.length === 0) return { done: 0, failed: 0 };

    let done = 0;
    let failed = 0;
    for (const event of events) {
        try {
            const payload = JSON.parse(event.payload) as { errorItemId?: string; batchId?: string; pageIndex?: number; questionText?: string };
            if (!payload.errorItemId || !payload.batchId) {
                logger.warn({ eventId: event.id }, "Figure outbox: payload missing errorItemId/batchId");
                await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
                continue;
            }
            const item = await prisma.errorItem.findUnique({
                where: { id: payload.errorItemId },
                select: { id: true, userId: true, questionText: true, humanFigureLocked: true },
            });
            if (item?.humanFigureLocked) {
                // 人工已定配图（手工框选/确认无图）→ 不得覆盖，直接标完成
                await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
                done += 1;
                continue;
            }
            const batch = await prisma.homeworkBatch.findUnique({
                where: { id: payload.batchId },
                select: { imagesJson: true },
            });
            if (!item || !batch || !item.questionText?.trim()) {
                // 错题已删 / 页图丢失 → 无输入，标记完成（figureStatus 保持原样）
                await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
                continue;
            }
            const pageIndex = payload.pageIndex ?? 0;
            const pages = JSON.parse(batch.imagesJson ?? "[]") as string[];
            const pageUrl = pages[pageIndex];
            if (!pageUrl) {
                await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
                continue;
            }

            const match = pageUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
            if (!match) {
                await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
                continue;
            }
            const mimeType = match[1];
            const base64 = match[2];

            // 双栏页（region 带 column）：先按该题 region 裁局部图再检测——整页双栏会把图转述成文字
            const hw = await prisma.homeworkItem.findFirst({
                where: { errorItemId: item.id },
                select: { regionJson: true },
            });
            const region = parseRegion(hw?.regionJson);
            let detectBase64 = base64;
            let detectMime = mimeType;
            let localRegionRect: { x: number; y: number; w: number; h: number } | null = null;
            if (region.column === "left" || region.column === "right") {
                try {
                    const pageBuf = Buffer.from(base64, "base64");
                    const pageMeta = await sharp(pageBuf).metadata();
                    if (pageMeta.width && pageMeta.height) {
                        const paper = await detectPaperBox(pageBuf);
                        const rect = regionToRect(
                            region,
                            paper ? paper.top / pageMeta.height : 0,
                            paper ? paper.bottom / pageMeta.height : 1,
                            paper ? paper.left / pageMeta.width : 0,
                            paper ? paper.right / pageMeta.width : 1,
                        );
                        if (rect && rect.right - rect.left > 0.02 && rect.bottom - rect.top > 0.02) {
                            const left = Math.max(0, Math.round(rect.left * pageMeta.width));
                            const top = Math.max(0, Math.round(rect.top * pageMeta.height));
                            const width = Math.max(1, Math.min(pageMeta.width - left, Math.round((rect.right - rect.left) * pageMeta.width)));
                            const height = Math.max(1, Math.min(pageMeta.height - top, Math.round((rect.bottom - rect.top) * pageMeta.height)));
                            const localBuf = await sharp(pageBuf).extract({ left, top, width, height }).jpeg({ quality: 85 }).toBuffer();
                            detectBase64 = localBuf.toString("base64");
                            detectMime = "image/jpeg";
                            localRegionRect = { x: rect.left, y: rect.top, w: rect.right - rect.left, h: rect.bottom - rect.top };
                        }
                    }
                } catch (error) {
                    logger.warn({ error, errorItemId: item.id }, "Figure outbox: local region crop failed, fallback to full page");
                }
            }

            const ai = await getAIService({ userId: item.userId, kind: "figure" });
            const results = await ai.detectFigureBoxesPage(detectBase64, detectMime, [
                {
                    key: item.id,
                    label: "",
                    text: (item.questionText ?? "").slice(0, 120),
                },
            ]);
            const result = results.find((entry) => entry.key === item.id);
            if (!result) {
                // 模型没返回这道题 → 标 failed 留待重试
                await prisma.errorItem.update({ where: { id: item.id }, data: { figureStatus: "failed" } });
                logger.warn({ errorItemId: item.id }, "Figure outbox: no result from model");
                failed += 1;
                continue;
            }

            if (!result.hasFigure || !result.box) {
                // 检测成功但无图；空画图框/学生画的图是作答区 → 标 drawing_area（中性），不是「没检出配图」警告
                const hasDrawingArea = (result.visualRegions ?? []).some(
                    (region) => region.kind === "drawing_area" || region.kind === "student_drawing",
                );
                await prisma.errorItem.update({
                    where: { id: item.id },
                    data: { figureStatus: hasDrawingArea ? "drawing_area" : "none", hasFigure: false },
                });
                await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
                done += 1;
                continue;
            }

            // 局部图检测的 box 相对局部图 → 映射回整页坐标（越界/退化 → 判无图）
            const pageBox = localRegionRect ? mapLocalBoxToPage(result.box, localRegionRect) : result.box;
            if (!pageBox) {
                await prisma.errorItem.update({ where: { id: item.id }, data: { figureStatus: "none", hasFigure: false } });
                await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
                done += 1;
                continue;
            }

            // 有图 → 按 box 从整页原图裁出配图
            const buffer = Buffer.from(base64, "base64");
            const meta = await sharp(buffer).metadata();
            if (!meta.width || !meta.height) throw new Error("page metadata missing");
            const padX = Math.round(meta.width * 0.02);
            const padY = Math.round(meta.height * 0.02);
            const left = Math.max(0, Math.round(pageBox.x * meta.width) - padX);
            const top = Math.max(0, Math.round(pageBox.y * meta.height) - padY);
            const right = Math.min(meta.width, Math.round((pageBox.x + pageBox.w) * meta.width) + padX);
            const bottom = Math.min(meta.height, Math.round((pageBox.y + pageBox.h) * meta.height) + padY);
            if (right - left < meta.width * 0.05 || bottom - top < meta.height * 0.02) {
                // 框太小 → 判定误检，按无图处理
                await prisma.errorItem.update({ where: { id: item.id }, data: { figureStatus: "none", hasFigure: false } });
                await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
                done += 1;
                continue;
            }
            const figure = await sharp(buffer)
                .extract({ left, top, width: right - left, height: bottom - top })
                .jpeg({ quality: 90 })
                .toBuffer();
            const figureDataUrl = `data:image/jpeg;base64,${figure.toString("base64")}`;
            await prisma.errorItem.update({
                where: { id: item.id },
                data: {
                    figureStatus: "ready",
                    hasFigure: true,
                    figureImageUrl: figureDataUrl,
                    figuresJson: JSON.stringify([{ imageUrl: figureDataUrl, scale: 100, align: "center" }]),
                },
            });
            await prisma.outboxEvent.update({ where: { id: event.id }, data: { processedAt: now } });
            done += 1;
        } catch (error) {
            // 失败不清 processedAt：留在池里下轮重试（含 AI 401 / sharp 错误）
            logger.warn({ error, eventId: event.id }, "Figure outbox: batch failed, will retry later");
            failed += 1;
        }
    }
    if (done > 0 || failed > 0) {
        logger.info({ done, failed }, "Figure outbox: batch processed");
    }
    return { done, failed };
}

/** 处理一轮 error_item.created 事件：归因 → 落库 → 标记完成 */
export async function processOnce(): Promise<void> {
    const now = new Date();
    const events = await prisma.outboxEvent.findMany({
        where: { eventType: "error_item.created", processedAt: null },
        orderBy: { createdAt: "asc" },
        take: BATCH_LIMIT,
        select: { id: true, userId: true, payload: true },
    });
    if (events.length === 0) return;

    const { jobs, dropIds } = await loadJobs(events);
    if (dropIds.length > 0) {
        await prisma.outboxEvent.updateMany({
            where: { id: { in: dropIds } },
            data: { processedAt: now },
        });
    }
    if (jobs.length === 0) return;

    // 没有学生作答的题不能调用模型硬猜（会浪费额度并产生噪声）：
    // 直接落「待补作答」行（behavior/ecode 为空），补录错答后由 PATCH 重新排队。
    const pendingJobs = jobs.filter((job) => !job.studentAnswer.trim());
    const activeJobs = jobs.filter((job) => job.studentAnswer.trim());
    if (pendingJobs.length > 0) {
        await saveAttributions(pendingJobs.map((job) => ({
            itemId: job.itemId,
            behavior: null,
            ecode: null,
            evidence: "缺少学生作答，无法归因",
            confidence: 0,
            model: "pending",
        })));
        const pendingItemIds = new Set(pendingJobs.map((job) => job.itemId));
        const pendingEventIds = events.filter((event) => {
            try {
                const payload = JSON.parse(event.payload) as { errorItemId?: string };
                return !!payload.errorItemId && pendingItemIds.has(payload.errorItemId);
            } catch {
                return false;
            }
        }).map((event) => event.id);
        if (pendingEventIds.length > 0) {
            await prisma.outboxEvent.updateMany({
                where: { id: { in: pendingEventIds } },
                data: { processedAt: now },
            });
        }
    }
    if (activeJobs.length === 0) return;

    try {
        const ai = await getAIService({ userId: activeJobs[0].userId, kind: "grade" });
        const outputs: import("@/lib/ai/error-attribution").AttributionOutput[] = [];
        const CHUNK = 8;
        for (let start = 0; start < activeJobs.length; start += CHUNK) {
            const slice = activeJobs.slice(start, start + CHUNK);
            const result = await ai.attributeErrorCauses(
                slice.map((job) => ({
                    questionText: job.questionText,
                    studentAnswer: job.studentAnswer,
                    answerText: job.answerText,
                    analysis: job.analysis,
                })),
            );
            outputs.push(...result);
        }
        // 输出与输入按序一一对应（provider 契约）；数量不符的轮次丢弃，避免错位
        if (outputs.length !== activeJobs.length) {
            logger.warn({ want: activeJobs.length, got: outputs.length }, "Attribution outbox: output count mismatch, keep events pending");
            return;
        }
        // 关键：attributeErrorCauses 失败时不抛异常，而是整批返回
        // { behavior:null, ecode:null, evidence:'归因失败', confidence:0 } 兜底。
        // 识别出失败项：不写脏行、不标 done、事件留池等账号恢复后重试。
        const failedItemIds = new Set(
            activeJobs.filter((_, index) => {
                const out = outputs[index];
                return !out || (out.behavior === null && out.ecode === null && (out.evidence ?? "").includes("归因失败"));
            }).map((job) => job.itemId),
        );
        if (failedItemIds.size === activeJobs.length) {
            // 整批失败：不写 ErrorAttribution（避免「归因失败」脏行），事件留池
            logger.warn({ total: activeJobs.length }, "Attribution outbox: all failed (likely AI auth/gateway), keep events pending");
            runtime.backoffMs = Math.min(runtime.backoffMs * 2, MAX_BACKOFF_MS);
            return;
        }
        // 只保存成功的子集，避免把失败项盖成「归因失败」脏行
        const okIndices = activeJobs.map((job, index) => (failedItemIds.has(job.itemId) ? -1 : index)).filter((i) => i >= 0);
        const successfulJobs = okIndices.map((index) => activeJobs[index]);
        const written = await saveAttributions(
            okIndices.map((index) => ({
                itemId: activeJobs[index].itemId,
                behavior: outputs[index]?.behavior ?? null,
                ecode: outputs[index]?.ecode ?? null,
                evidence: outputs[index]?.evidence ?? "未归因",
                confidence: outputs[index]?.confidence ?? 0,
                model: "ai",
            })),
        );
        const succeededItemIds = new Set(successfulJobs.map((job) => job.itemId));
        const doneEventIds = events
            .filter((event) => {
                try {
                    const payload = JSON.parse(event.payload) as { errorItemId?: string };
                    return payload.errorItemId ? succeededItemIds.has(payload.errorItemId) : true;
                } catch {
                    return false;
                }
            })
            .map((event) => event.id);
        if (doneEventIds.length > 0) {
            await prisma.outboxEvent.updateMany({
                where: { id: { in: doneEventIds } },
                data: { processedAt: new Date() },
            });
        }
        logger.info(
            { wrote: written, total: activeJobs.length, done: doneEventIds.length, failed: failedItemIds.size },
            "Attribution outbox: batch attributed",
        );
        // 退避：本轮有失败（AI 网关 401/超时等）时，延长下轮轮询，避免每 30s 锤一次网关。
        // 状态由进程内 runtime 持有，重启后自然清零重试。
        if (failedItemIds.size > 0) {
            runtime.backoffMs = Math.min(runtime.backoffMs * 2, MAX_BACKOFF_MS);
        } else {
            runtime.backoffMs = 0;
        }
    } catch (error) {
        // 失败不清 processedAt：事件留在池里，下轮自动重试
        runtime.backoffMs = Math.min(runtime.backoffMs * 2, MAX_BACKOFF_MS);
        logger.warn({ error, events: activeJobs.length, backoffMs: runtime.backoffMs }, "Attribution outbox: batch failed, will retry later");
    }
}

/** 常驻进程里启动定时归因 + 配图消费者（与 telemetry/checkin scheduler 平级，instrumentation 里调用） */
export function startAttributionConsumer(): void {
    if (started) return;
    started = true;
    const run = () => {
        processOnce().catch(() => undefined);
        processFigureEvents().catch(() => undefined);
    };
    // 动态间隔：正常 30s；失败退避期按 runtime.backoffMs；成功清零
    const schedule = () => {
        const delay = runtime.backoffMs > 0 ? Math.max(runtime.backoffMs, POLL_INTERVAL_MS) : POLL_INTERVAL_MS;
        setTimeout(() => {
            run();
            schedule();
        }, delay).unref();
    };
    setTimeout(() => {
        run();
        schedule();
    }, FIRST_POLL_DELAY_MS).unref();
}
