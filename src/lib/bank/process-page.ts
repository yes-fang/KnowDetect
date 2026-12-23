import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { createLogger } from "@/lib/logger";
import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import { ocrImage } from "@/lib/import/ocr-client";
import { chunkLabels, labelsFromText, pageQuestionLabels } from "@/lib/import/page-labels";
import { assessQuestionText } from "@/lib/bank/question-guard";

const logger = createLogger("lib:bank:process-page");

const SUBJECT_NAME: Record<string, string> = { math: "数学", chinese: "语文", english: "英语", science: "科学" };

/** 业务错误：带 HTTP 语义，路由层负责翻译成响应 */
export class BankProcessError extends Error {
    constructor(message: string, readonly status: number) {
        super(message);
        this.name = "BankProcessError";
    }
}

export type ProcessPageResult =
    | { skipped: true; reason: string }
    | {
          pageIndex: number;
          created: number;
          skipped: number;
          /** 被题级闸门拦掉（答案页占位/答案串）的条数 */
          dropped?: number;
          /** 被拦的具体原因计数，写进 verifyJson 便于排查 */
          rejected?: Record<string, number>;
          total: number;
          expected: number;
          degraded: boolean;
          retried: boolean;
          missing: string[];
      };

function importDir(jobId: string): string {
    const base = process.env.BANK_IMPORT_DIR || path.resolve(process.cwd(), "..", "data", "bank-import");
    return path.join(base, jobId);
}

/** 指纹：题干归一后哈希，用于跨页/跨教辅去重 */
async function fingerprintOf(text: string): Promise<string> {
    const normalized = text.replace(/\s+/g, "").replace(/[，。；：、（）()]/g, "").toLowerCase();
    return createHash("sha1").update(normalized).digest("hex").slice(0, 32);
}

/** 答案页标记：卷末「参考答案」之类整页跳过，不花 token */
const ANSWER_PAGE_MARKERS = ["参考答案", "答案与解析", "答案全解", "答案速查", "答案专区"];

/** 去掉空白与标点做粗比对，用于判断「题干和答案是不是同一段文字」 */
function normalizeLoose(text: string): string {
    return (text ?? "").replace(/[\s，。,.：:；;（）()[\]【】_\-—…·"'“”]/g, "").toLowerCase();
}

/**
 * 处理导入任务的某一页：AI 提取 → 配图裁切 → 写「待确认」题库。
 *
 * 从 `/api/bank/import-jobs/[id]/pages/[index]` 的 POST 里抽出，供两处复用：
 *   1. 前端逐页调用（浏览器驱动）
 *   2. `scripts/bank-night-run.ts`（服务端夜间执行器，不经浏览器）
 */
export async function processBankPage(params: {
    userId: string;
    jobId: string;
    pageIndex: number;
}): Promise<ProcessPageResult> {
    const { userId, jobId, pageIndex } = params;

    const job = await prisma.bankImportJob.findFirst({ where: { id: jobId, userId } });
    if (!job) throw new BankProcessError("Job not found", 404);
    const page = await prisma.bankImportPage.findFirst({ where: { jobId, pageIndex } });
    if (!page) throw new BankProcessError("Page not found", 404);

    // 抢占：只有 pending/failed 才处理，避免两个客户端重复写
    const claimed = await prisma.bankImportPage.updateMany({
        where: { jobId, pageIndex, status: { in: ["pending", "failed"] } },
        data: { status: "running", error: null },
    });
    if (claimed.count === 0) return { skipped: true, reason: page.status };

    try {
        const dir = importDir(jobId);
        const imgPath = path.join(dir, `p${String(pageIndex + 1).padStart(3, "0")}.jpg`);
        const buf = await fs.readFile(imgPath);
        const base64 = buf.toString("base64");

        const tags = await prisma.knowledgeTag.findMany({
            where: {
                code: { contains: "-4A-" },
                ...(job.subjectKey ? { subject: job.subjectKey } : {}),
            },
            select: { id: true, name: true, code: true },
            orderBy: { code: "asc" },
        });
        const tagByName = new Map(tags.map((tag) => [tag.name, tag]));

        const ai = await getAIService({ userId, kind: "analyze" });
        if (!ai.extractBankPage) throw new BankProcessError("Extractor unavailable", 500);

        const tagList = tags.filter((tag) => Boolean(tag.code)).map((tag) => ({ code: tag.code as string, name: tag.name }));
        const subjectName = SUBJECT_NAME[job.subjectKey ?? ""] ?? "数学";
        const gradeSemester = job.gradeSemester ?? "四年级上册";

        // ① 数出这一页的题号（不花 token）：PDF 文字层优先，OCR 兜底
        const ocr = await ocrImage(`data:image/jpeg;base64,${base64}`);
        const pageLabels = ocr ? pageQuestionLabels(ocr.lines) : [];
        const textLabels = labelsFromText(page.textLayer);
        const expectedLabels = textLabels.length >= pageLabels.length
            ? textLabels.map((label) => ({ label }))
            : pageLabels.map((entry) => ({ label: entry.label }));
        const expectedCount = expectedLabels.length;

        // 卷末答案页：整页跳过，不花 token。第 0 页可能是封面/说明页，不按此判定。
        const ocrText = (ocr?.lines ?? []).map((line) => line.text).join("\n") || (page.textLayer ?? "");
        if (pageIndex > 0 && ANSWER_PAGE_MARKERS.some((marker) => ocrText.includes(marker))) {
            await prisma.bankImportPage.update({
                where: { id: page.id },
                data: { status: "done", itemsCount: 0, degraded: true, error: "答案页，已跳过" },
            });
            const doneNow = await prisma.bankImportPage.count({ where: { jobId, status: "done" } });
            const failedNow = await prisma.bankImportPage.count({ where: { jobId, status: "failed" } });
            await prisma.bankImportJob.update({
                where: { id: jobId },
                data: { donePages: doneNow, failedPages: failedNow, status: doneNow + failedNow >= job.totalPages ? "done" : "running" },
            });
            logger.info({ jobId, pageIndex }, "bank page skipped (answer page)");
            return { skipped: true, reason: "answer-page" };
        }

        // ② 题多时按题号分批抽取，避免单次输出超长被截断
        const BATCH_SIZE = 6;
        let items: Awaited<ReturnType<NonNullable<typeof ai.extractBankPage>>> = [];
        if (expectedCount > BATCH_SIZE) {
            for (const batch of chunkLabels(expectedLabels, BATCH_SIZE)) {
                const got = await ai.extractBankPage(
                    base64, "image/jpeg", tagList, subjectName, gradeSemester, page.textLayer,
                    batch.map((entry) => entry.label),
                );
                items.push(...got);
            }
            // 分批时不同批可能给出同一题，按题干去重
            const seen = new Set<string>();
            items = items.filter((item) => {
                const key = item.questionText.replace(/\s+/g, "").slice(0, 60);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
        } else {
            items = await ai.extractBankPage(base64, "image/jpeg", tagList, subjectName, gradeSemester, page.textLayer, null);
        }

        // ③ 数量校验：抽出的题数少于 OCR 题号数 → 重试一次整页，取更完整的那次
        let retried = false;
        if (expectedCount > 0 && items.length < expectedCount) {
            retried = true;
            logger.info({ pageIndex, expectedCount, got: items.length }, "bank page count mismatch, retrying");
            try {
                const again = await ai.extractBankPage(base64, "image/jpeg", tagList, subjectName, gradeSemester, page.textLayer, null);
                if (again.length > items.length) items = again;
            } catch (error) {
                logger.warn({ error, pageIndex }, "bank page retry failed");
            }
        }

        const expectedSet = new Set(expectedLabels.map((entry) => String(Number(entry.label) || entry.label)));
        // 只按「题号有没有被覆盖」判断：合并大题（「三、1、2、4」）本来就比 OCR 题号少，
        // 用数量比较会把 55% 的正常页误标成降级。
        const gotNums = new Set<string>();
        for (const item of items) {
            for (const n of (item.label ?? "").match(/\d+/g) ?? []) gotNums.add(String(Number(n)));
            for (const n of item.questionText.match(/[（(]\s*(\d{1,2})\s*[）)]/g) ?? []) {
                const digits = n.replace(/\D/g, "");
                if (digits) gotNums.add(String(Number(digits)));
            }
        }
        const missing = [...expectedSet].filter((label) => !gotNums.has(label));
        const degraded = expectedCount > 0 && missing.length > 0;
        const rejected: Record<string, number> = {};
        const verify = { ocrCount: expectedCount, extracted: items.length, missing, retried, rejected };

        logger.info({ pageIndex, items: items.length, expected: expectedCount, degraded, retried, tagsOfFirst: items[0]?.rawTags ?? null, okTags: items.map((i) => i.tagsPrimary) }, "bank page parsed");

        // ⑥ 题级闸门：答案串、答案页占位说明（`（本页为参考答案页…）答案：B`）一律不入库。
        //    判定规则见 src/lib/bank/question-guard.ts（用 109 条真实垃圾 + 2092 条真题回归过）
        const beforeFilter = items.length;
        const reject = (reason: string) => {
            rejected[reason] = (rejected[reason] ?? 0) + 1;
        };
        items = items.filter((item) => {
            const verdict = assessQuestionText(item.questionText);
            if (!verdict.ok) {
                reject(verdict.reason ?? "unknown");
                return false;
            }
            // 题干和答案完全同一段文字 → 模型把答案当题干返回了
            if (item.answerText && normalizeLoose(item.questionText) === normalizeLoose(item.answerText)) {
                reject("answer-equals-stem");
                return false;
            }
            return true;
        });
        if (items.length !== beforeFilter) {
            logger.info({ pageIndex, dropped: beforeFilter - items.length, rejected }, "bank page dropped answer-key items");
        }

        // ⑦ 整页比例闸门：被拦的比例过半（且至少 4 条）→ 这一页就是答案页，
        //    剩下的条目多半是「六、1. 示例：…」这类长答案，一条都不录，整页跳过。
        const droppedCount = beforeFilter - items.length;
        if (beforeFilter >= 4 && droppedCount / beforeFilter >= 0.5) {
            logger.info({ pageIndex, droppedCount, kept: items.length }, "bank page looks like answer page, skip whole page");
            items = [];
            rejected["page-answer-like"] = droppedCount;
            verify.rejected = rejected;
            await prisma.bankImportPage.update({
                where: { id: page.id },
                data: {
                    status: "done",
                    itemsCount: 0,
                    ocrCount: expectedCount,
                    extractedCount: beforeFilter,
                    verifyJson: JSON.stringify(verify),
                    degraded: true,
                    error: "疑似答案页，整页未入库",
                },
            });
            const donePages = await prisma.bankImportPage.count({ where: { jobId, status: "done" } });
            const failedPages = await prisma.bankImportPage.count({ where: { jobId, status: "failed" } });
            await prisma.bankImportJob.update({
                where: { id: jobId },
                data: { donePages, failedPages, status: donePages + failedPages >= job.totalPages ? "done" : "running" },
            });
            return { pageIndex, created: 0, skipped: 0, dropped: droppedCount, rejected,
                     total: 0, expected: expectedCount, degraded: true, retried, missing };
        }

        let created = 0;
        let skipped = 0;
        for (const item of items) {
            const fp = await fingerprintOf(item.questionText);
            const exists = await prisma.bankQuestion.findFirst({ where: { userId, fingerprint: fp } });
            if (exists) {
                skipped += 1;
                continue;
            }

            let figureImageUrl: string | null = null;
            if (item.hasFigure && item.figureTop !== null && item.figureBottom !== null) {
                try {
                    const meta = await sharp(buf).metadata();
                    const height = meta.height ?? 0;
                    const top = Math.max(0, Math.round((item.figureTop / 1000) * height));
                    const bottom = Math.min(height, Math.round((item.figureBottom / 1000) * height));
                    if (bottom - top >= 40) {
                        const crop = await sharp(buf)
                            .extract({ left: 0, top, width: meta.width ?? 0, height: bottom - top })
                            .jpeg({ quality: 85 })
                            .toBuffer();
                        figureImageUrl = `data:image/jpeg;base64,${crop.toString("base64")}`;
                    }
                } catch (error) {
                    logger.warn({ error, pageIndex }, "figure crop failed");
                }
            }

            // ④ 原图坐标：按题号匹配 OCR 区间，存下来日后可重新裁图
            //    合并大题（如「三、1、2、4」）取首尾两题区间；单个题号取它自己那一段。
            const labelNums = [...new Set((item.label ?? "").match(/\d+/g)?.map(Number) ?? [])]
                .filter((n) => Number.isFinite(n))
                .sort((a, b) => a - b);
            const bandOf = (n: number) => pageLabels.find((entry) => Number(entry.label) === n);
            let bboxJson: string | null = null;
            if (labelNums.length > 0) {
                const first = bandOf(labelNums[0]);
                const last = bandOf(labelNums[labelNums.length - 1]);
                if (first && last) {
                    const y = Math.max(0, first.y);
                    const endY = Math.min(0.995, last.y + last.height);
                    bboxJson = JSON.stringify({
                        x: 0, y, width: 1, height: Math.max(0.02, Number((endY - y).toFixed(4))),
                        pageWidth: ocr?.width ?? null, pageHeight: ocr?.height ?? null,
                        estimated: false,
                    });
                } else if (first || last) {
                    const only = (first ?? last)!;
                    bboxJson = JSON.stringify({
                        x: 0, y: only.y, width: 1, height: only.height,
                        pageWidth: ocr?.width ?? null, pageHeight: ocr?.height ?? null,
                        estimated: false,
                    });
                }
            }
            // 一个题号都对不上时才估算（并标注 estimated，不假装精确）
            if (!bboxJson && labelNums.length > 0 && pageLabels.length > 0) {
                const numeric = labelNums[0];
                const lower = [...pageLabels].reverse().find((entry) => Number(entry.label) < numeric);
                const upper = pageLabels.find((entry) => Number(entry.label) > numeric);
                const startY = lower ? Math.min(0.98, lower.y + lower.height) : 0.02;
                const endY2 = upper ? Math.max(startY + 0.02, upper.y) : 0.98;
                bboxJson = JSON.stringify({
                    x: 0, y: Number(startY.toFixed(4)), width: 1, height: Number((endY2 - startY).toFixed(4)),
                    pageWidth: ocr?.width ?? null, pageHeight: ocr?.height ?? null,
                    estimated: true,
                });
            }

            // ⑤ 配图兜底：模型没给图的题，如果题干/小题头提到图、表、看图，
            //    就按题号区间把原页那一段裁下来当配图（宁多一张，也不要丢图）
            if (!figureImageUrl && bboxJson) {
                const head = item.questionText.slice(0, 60);
                const needsFigure = item.hasFigure || /图|图片|看图|下图|如图|表|数轴|钟面/.test(head);
                if (needsFigure) {
                    try {
                        const meta = await sharp(buf).metadata();
                        const height = meta.height ?? 0;
                        const width = meta.width ?? 0;
                        const box = JSON.parse(bboxJson) as { y: number; height: number };
                        const top = Math.max(0, Math.round(box.y * height));
                        const bottom = Math.min(height, Math.round((box.y + box.height) * height));
                        if (bottom - top >= 40) {
                            const crop = await sharp(buf)
                                .extract({ left: 0, top, width, height: bottom - top })
                                .jpeg({ quality: 82 })
                                .toBuffer();
                            figureImageUrl = `data:image/jpeg;base64,${crop.toString("base64")}`;
                        }
                    } catch (error) {
                        logger.warn({ error, pageIndex }, "band figure crop failed");
                    }
                }
            }

            const question = await prisma.bankQuestion.create({
                data: {
                    userId,
                    subjectKey: job.subjectKey,
                    gradeSemester: job.gradeSemester,
                    questionText: item.questionText,
                    groupStem: item.groupStem ?? null,
                    answerText: item.answerText,
                    analysis: item.analysis,
                    difficulty: item.difficulty,
                    figureImageUrl,
                    fingerprint: fp,
                    status: "pending",
                    importJobId: jobId,
                    sourceLabel: item.label,
                    pageIndex,
                    bboxJson,
                    answerSource: "ai",
                },
            });

            const tagIds = [item.tagsPrimary, ...item.tagsSecondary]
                .filter((name): name is string => Boolean(name))
                .map((name) => tagByName.get(name)?.id)
                .filter((tagId): tagId is string => Boolean(tagId));
            for (const tagId of tagIds) {
                await prisma.bankTagLink.create({ data: { questionId: question.id, tagId } }).catch(() => undefined);
            }
            created += 1;
        }

        await prisma.bankImportPage.update({
            where: { id: page.id },
            data: {
                status: "done",
                itemsCount: created,
                ocrCount: expectedCount,
                extractedCount: items.length,
                verifyJson: JSON.stringify(verify),
                degraded,
            },
        });
        const donePages = await prisma.bankImportPage.count({ where: { jobId, status: "done" } });
        const failedPages = await prisma.bankImportPage.count({ where: { jobId, status: "failed" } });
        await prisma.bankImportJob.update({
            where: { id: jobId },
            data: {
                donePages,
                failedPages,
                status: donePages + failedPages >= job.totalPages ? "done" : "running",
            },
        });

        logger.info({ jobId, pageIndex, created, skipped }, "bank page extracted");
        return { pageIndex, created, skipped, dropped: beforeFilter - items.length, rejected, total: items.length, expected: expectedCount, degraded, retried, missing };
    } catch (error) {
        logger.error({ error, pageIndex }, "bank page extract failed");
        await prisma.bankImportPage.updateMany({
            where: { jobId, pageIndex },
            data: { status: "failed", error: String(error).slice(0, 300) },
        }).catch(() => undefined);
        throw error;
    }
}
