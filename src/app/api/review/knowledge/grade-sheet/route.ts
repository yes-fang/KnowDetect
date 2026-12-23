import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { getAIService } from "@/lib/ai";
import { getFallbackOpenAIModel } from "@/lib/config";
import { compareAnswerParts } from "@/lib/answer-parts";
import { normalizeChoiceAnswer } from "@/lib/review/choice-answer";
import { judgeAnswer } from "@/lib/review/judge";
import {
    computeMastered,
    getKnowledgeExamplesBatch,
    getKnowledgeOverview,
    questionFingerprint,
} from "@/lib/review/knowledge-points";

/**
 * POST /api/review/knowledge/grade-sheet
 * body: { imageBase64: string, mimeType: string }
 *
 * 复习单拍照批改：
 *   1. AI 只从照片里抄出学生手写作答（不判对错）
 *   2. 本地用 answer-parts 与标准答案比对（与「批改作业」同一套规则）
 *   3. 一个知识点下的题全对 → 记一次「懂了」；有错/没写 → 连击清零
 * 返回每题明细，家长可以复核 AI 读得对不对。
 */
const logger = createLogger("api:review:knowledge:grade-sheet");
export const maxDuration = 180;

const bodySchema = z.object({
    /** 单张模式；用 images 批量时可不传 */
    imageBase64: z.string().min(100).optional(),
    mimeType: z.string().default("image/jpeg"),
    /** 已有记录 id：多张照片追加到同一条记录（不传则新建） */
    sheetId: z.string().optional(),
    /** 这一张是第几页（0 起） */
    pageIndex: z.number().int().min(0).max(20).optional(),
    /**
     * 今日配额：必须与打印单一致，否则批改覆盖的知识点集合和纸上印的对不上。
     * 用户每天按时间选 3/5/8，这里不能写死（2026-11-16 修复硬编码 5 的坑）。
     */
    quota: z.number().int().min(1).max(10).optional(),
    /** 打印单快照 id：有就用「打印那天的清单」批改，没有则由服务端自动取最近一张未用的 */
    printSheetId: z.string().optional(),
    /** 一次上传多张：按顺序作为第 0、1、2… 页，服务端一次性批改并写成一条记录 */
    images: z.array(z.object({
        imageBase64: z.string().min(100),
        mimeType: z.string().default("image/jpeg"),
    })).min(1).max(12).optional(),
    /** 重新批改已上传的记录：不用再传图，按库里存的页面重识一遍（换新模型/新提示词后补救旧单） */
    regradeSheetId: z.string().min(1).optional(),
}).refine((data) => Boolean(data.images?.length) || Boolean(data.imageBase64) || Boolean(data.regradeSheetId), { message: "NEED_IMAGES" });

interface GradedQuestion {
    label: string;
    /** 判定依据（判错/存疑时给家长看） */
    reason?: string;
    knowledgePoint: string;
    questionText: string;
    studentAnswer: string;
    answerText: string;
    correct: boolean;
    /** 读不到/比对不确定，需要人工看一眼 */
    uncertain: boolean;
}

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let payload: unknown;
    try {
        payload = await req.json();
    } catch {
        return badRequest("INVALID_JSON");
    }
    const parsed = bodySchema.safeParse(payload);
    if (!parsed.success) return badRequest("INVALID_BODY");

    const mimeType = parsed.data.mimeType;
    /** F3 幂等键：同一批图片的 sha256（重新批改时不用，按 regradeSheetId 覆盖） */
    let contentHash: string | null = null;

    try {
        // 【清单来源：打印单快照优先】
        // 复习单是纸质的，常见「今天打印、隔天做完上传」。批改必须用**打印那一刻**的清单，
        // 不能用上传时重算的今日知识点——否则纸上的题不在当天清单里会被静默丢弃
        // （2026-12-12 报障：纸上 5 题只认出 2 题，就是这个原因）。
        const quota = parsed.data.quota ?? 5;
        type FlatItem = { label: string; knowledgePoint: string; questionText: string; answerText: string };
        let flat: FlatItem[] = [];
        let usedPrintSheetId: string | null = null;

        const pickPrintSheet = async () => {
            if (parsed.data.printSheetId) {
                const row = await prisma.reviewPrintSheet.findFirst({
                    where: { id: parsed.data.printSheetId, userId: user.id },
                });
                if (row) return row;
            }
            // 没带 id（换设备/清缓存/分批上传）：优先未用的；没有则取 24h 内最近一张（同一张纸分批传也要能对上）
            const unused = await prisma.reviewPrintSheet.findFirst({
                where: {
                    userId: user.id,
                    usedSheetId: null,
                    createdAt: { gte: new Date(Date.now() - 7 * 24 * 3600 * 1000) },
                },
                orderBy: { createdAt: "desc" },
            });
            if (unused) return unused;
            return prisma.reviewPrintSheet.findFirst({
                where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } },
                orderBy: { createdAt: "desc" },
            });
        };

        // 【重新批改】用库里已存的页面照片 + 上次识别出的题目清单，重跑一遍识别与判分
        let regradePages: { imageBase64: string; mimeType: string }[] | null = null;
        let regradePrevResults: Array<Record<string, unknown>> | null = null;
        if (parsed.data.regradeSheetId) {
            const saved = await prisma.reviewSheet.findFirst({
                where: { id: parsed.data.regradeSheetId, userId: user.id },
                include: { pages: { orderBy: { pageIndex: "asc" } } },
            });
            if (!saved) return badRequest("SHEET_NOT_FOUND");
            regradePages = saved.pages.length
                ? saved.pages.map((page) => ({ imageBase64: page.imageData, mimeType: page.imageMime }))
                : [{ imageBase64: saved.imageData ?? "", mimeType: saved.imageMime ?? "image/jpeg" }];
            try {
                regradePrevResults = JSON.parse(saved.resultsJson) as Array<Record<string, unknown>>;
            } catch {
                regradePrevResults = null;
            }
            // 清单来源：题库里的本人错题（canonical），不再用上一轮结果——
            // 上一轮结果本身可能已被串错，拿它当清单会把错越传越远（2026-12-22 实测）。
            try {
                const bankRows = await prisma.errorItem.findMany({
                    where: { userId: user.id },
                    select: { questionText: true, answerText: true, knowledgePoints: true, questionType: true },
                    orderBy: { createdAt: "desc" },
                });
                const seenFlat = new Set<string>();
                for (const row of bankRows) {
                    if (!row.questionText || !row.answerText) continue;
                    const key = row.questionText.replace(/\s+/g, "").slice(0, 60);
                    if (seenFlat.has(key)) continue;
                    seenFlat.add(key);
                    let point = "复习单（清单外）";
                    try {
                        const points = JSON.parse(row.knowledgePoints ?? "[]");
                        if (Array.isArray(points) && typeof points[0] === "string") point = points[0];
                    } catch {
                        /* ignore */
                    }
                    flat.push({
                        label: String(flat.length + 1),
                        knowledgePoint: point,
                        questionText: row.questionText,
                        answerText: normalizeChoiceAnswer(row.questionText, row.answerText, row.questionType),
                    });
                }
            } catch {
                // 读题库失败就走打印快照/当日清单
            }
            logger.info({ sheetId: parsed.data.regradeSheetId, pages: regradePages.length, flat: flat.length }, "重新批改已存记录");
        }

        const printSheet = flat.length > 0 ? null : await pickPrintSheet();
        if (printSheet) {
            try {
                const parsedItems = JSON.parse(printSheet.itemsJson) as FlatItem[];
                if (Array.isArray(parsedItems) && parsedItems.length > 0) {
                    flat = parsedItems;
                    usedPrintSheetId = printSheet.id;
                    logger.info(
                        { printSheetId: printSheet.id, questions: flat.length, printQuota: printSheet.quota },
                        "按打印单快照批改",
                    );
                }
            } catch {
                // 快照坏了就走老逻辑重算，不阻断批改
            }
        }

        if (flat.length === 0) {
            // 老逻辑兜底：没有打印快照（比如从相册补传旧单）时按今日知识点现算
            const overview = await getKnowledgeOverview(user.id, quota);
            if (overview.today.length === 0) {
                return NextResponse.json({ ok: true, results: [], updated: [], message: "今天没有要批改的知识点" });
            }
            const exampleMap = await getKnowledgeExamplesBatch(
                user.id,
                overview.today.map((row) => row.knowledgePoint),
                2,
                { withOriginalImage: false },
            );
            const built: FlatItem[] = [];
            overview.today.forEach((row, kpIndex) => {
                const examples = exampleMap.get(row.knowledgePoint) ?? [];
                examples.forEach((example, questionIndex) => {
                    built.push({
                        label: `${kpIndex + 1}-${questionIndex + 1}`,
                        knowledgePoint: row.knowledgePoint,
                        questionText: example.questionText ?? "",
                        answerText: example.answerText ?? "",
                    });
                });
            });
            // 同一道错题可能同时挂在两个知识点下 → 铺平时重复，按题干归一后去重
            const seenStems = new Set<string>();
            flat = built.filter((item) => {
                const key = item.questionText.replace(/\s+/g, "").slice(0, 120);
                if (!key) return true;
                if (seenStems.has(key)) return false;
                seenStems.add(key);
                return true;
            });
        }

        if (flat.length === 0) {
            return NextResponse.json({ ok: true, results: [], updated: [], message: "这些知识点下没有可批改的题" });
        }

        // 错题编号 → 题库原题（印在每道题右下方「错题编号 XXXXX」）：读到编号就直接对回原题和标准答案，
        // 不靠题干模糊匹配（这是「自己出的卷子自己对不上答案」的根治办法）。
        const codeRows = await prisma.errorItem.findMany({
            where: { userId: user.id, shortId: { not: null } },
            select: { shortId: true, questionText: true, answerText: true, knowledgePoints: true, questionType: true },
        });
        const codeMap = new Map<string, { questionText: string; answerText: string; knowledgePoint: string }>();
        // 编号是模型读的小字，可能串行/读错：用编号取答案前，必须确认编号对应题干的字和眼前这道题对得上，
        // 否则宁可按题干匹配，也不能把别的题的标准答案套上来（实测串过：呼吸顺序题套成了填空2的答案）。
        const gramSet = (text: string) => {
            const norm = (text ?? "").replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, "");
            const set = new Set<string>();
            for (let i = 0; i + 1 < norm.length; i += 1) set.add(norm.slice(i, i + 2));
            return { norm, set };
        };
        const textSimilar = (a: string, b: string, threshold = 0.35) => {
            const x = gramSet(a);
            const y = gramSet(b);
            if (x.norm.length < 4 || y.norm.length < 4) return true; // 太短没法比，不拦
            if (y.norm.includes(x.norm.slice(0, 10)) || x.norm.includes(y.norm.slice(0, 10))) return true;
            let inter = 0;
            for (const g of x.set) if (y.set.has(g)) inter += 1;
            return inter / Math.min(x.set.size, y.set.size) >= threshold;
        };
        for (const row of codeRows) {
            if (!row.shortId) continue;
            let point = "复习单（清单外）";
            try {
                const points = JSON.parse(row.knowledgePoints ?? "[]");
                if (Array.isArray(points) && typeof points[0] === "string") point = points[0];
            } catch {
                /* ignore */
            }
            codeMap.set(row.shortId.toUpperCase(), {
                questionText: row.questionText ?? "",
                answerText: normalizeChoiceAnswer(row.questionText ?? "", row.answerText ?? "", row.questionType),
                knowledgePoint: point,
            });
        }

        const ai = await getAIService({ userId: user.id, kind: "reanswer" });
        const readSheetAnswers = ai.readSheetAnswers?.bind(ai);
        if (!readSheetAnswers) return internalError("AI_PROVIDER_UNSUPPORTED");
        // 与「批改作业」同款兜底：单页识别超过 90s 或报错 → 换备用型号再来一次，
        // 不让一页卡死拖垮整张单（批改作业那边是 solveWithFallback，这里是 readSheetFallback）。
        const withTimeout = <T,>(promise: Promise<T>, ms: number) =>
            new Promise<T>((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error(`TIMEOUT_${ms}`)), ms);
                promise.then(
                    (value) => {
                        clearTimeout(timer);
                        resolve(value);
                    },
                    (error) => {
                        clearTimeout(timer);
                        reject(error);
                    },
                );
            });
        const readPageWithFallback = async (page: { imageBase64: string; mimeType: string }) => {
            const payload = {
                imageBase64: page.imageBase64.replace(/^data:[^;]+;base64,/, ""),
                mimeType: page.mimeType,
                questions: flat.map((item) => ({ label: item.label, text: item.questionText })),
            };
            try {
                return await withTimeout(readSheetAnswers(payload), 90_000);
            } catch (error) {
                const fallbackModel = getFallbackOpenAIModel();
                if (!fallbackModel) throw error;
                logger.warn({ error, fallbackModel }, "主模型读复习单超时/失败，切备用型号");
                const fallbackService = await getAIService({ userId: user.id, kind: "reanswer" }, { model: fallbackModel });
                const fallbackRead = fallbackService.readSheetAnswers?.bind(fallbackService);
                if (!fallbackRead) throw error;
                return await withTimeout(fallbackRead(payload), 90_000);
            }
        };

        // 一次上传多张时按页批改：每页都把整份复习单的题问一遍，模型只答它在那一页看得到的。
        // 关键点：多页必须在同一个请求里完成，才不会出现「第二三张没发出去／没挂到同一条记录」。
        const pagesIn = regradePages
            ? regradePages
            : parsed.data.images?.length
              ? parsed.data.images
              : [{ imageBase64: parsed.data.imageBase64 ?? "", mimeType }];

        // F3：同一批图片内容哈希 → 重复提交直接复用已有记录（不等 AI 跑完，也不重复累计掌握度）
        if (!parsed.data.regradeSheetId) {
            const hash = createHash("sha256");
            for (const page of pagesIn) hash.update(page.imageBase64);
            contentHash = hash.digest("hex");
            const existing = await prisma.reviewSheet.findFirst({
                where: { userId: user.id, contentHash },
                select: { id: true, resultsJson: true },
            });
            if (existing) {
                let existingResults: unknown = [];
                try {
                    existingResults = JSON.parse(existing.resultsJson);
                } catch {
                    existingResults = [];
                }
                return NextResponse.json({ ok: true, sheetId: existing.id, results: existingResults, updated: [], deduped: true });
            }
        }

        const results: (GradedQuestion & { key: string; pageIndex: number })[] = [];
        let codeHitCount = 0;
        /** 规则层比不出来的题：整张单收集完再一次性交给 AI 判句意 */
        const pending: { resultIndex: number; questionText: string; studentAnswer: string; answerText: string }[] = [];
        // 多页并行识别（并发 2）：12 页串行要等 12 次模型往返；并发 2 基本砍半。
        // 并发再高会撞模型的并发上限（limitModelConcurrency），反而排队。
        const readByPage: { index: number; answer: string; present: boolean; text?: string; code?: string }[][] = new Array(pagesIn.length);
        {
            const PAGE_CONCURRENCY = 2;
            let next = 0;
            const worker = async () => {
                while (true) {
                    const pageIndex = next;
                    next += 1;
                    if (pageIndex >= pagesIn.length) return;
                    readByPage[pageIndex] = await readPageWithFallback(pagesIn[pageIndex]);
                }
            };
            await Promise.all(Array.from({ length: Math.min(PAGE_CONCURRENCY, pagesIn.length) }, () => worker()));
        }
        for (let pageIndex = 0; pageIndex < pagesIn.length; pageIndex += 1) {
            const read = readByPage[pageIndex] ?? [];
            // 【宽松识别】q=0 的条目 = 照片上清单之外的题（纸是前几天打印的）。
            // 按题干指纹回错题库找标准答案；找不到就标存疑让家长核对，绝不瞎判。
            // 清单外条目要「像一道题」才收：只有题号/标点（如「5.」）、没作答的垃圾行（页脚残留）直接丢
            // ① 编号优先：q>0 但带 printed 短ID 的条目，按编号定身份（不再相信 q 的位置，
            //    避免「Read choose write 的内容被塞进 Look read tick 那道题」——2026-12-22 用户实测）
            const codeHandledQ = new Set<number>();
            for (const entry of read) {
                if (!entry.code || entry.index <= 0) continue;
                const bank = codeMap.get(entry.code.toUpperCase());
                if (!bank) continue;
                if (!textSimilar(entry.text ?? "", bank.questionText, 0.25)) continue;
                codeHandledQ.add(entry.index);
                codeHitCount += 1;
                const studentAnswer = (entry.answer ?? "").trim();
                const parts = compareAnswerParts(bank.answerText, studentAnswer);
                const judged = judgeAnswer(bank.answerText, studentAnswer, parts);
                if (judged.needsSemantic) {
                    pending.push({
                        resultIndex: results.length,
                        questionText: bank.questionText,
                        studentAnswer,
                        answerText: bank.answerText,
                    });
                }
                results.push({
                    label: entry.code,
                    shortId: entry.code,
                    knowledgePoint: bank.knowledgePoint,
                    questionText: bank.questionText,
                    studentAnswer,
                    answerText: bank.answerText,
                    correct: judged.correct,
                    uncertain: judged.uncertain,
                    reason: judged.reason,
                    key: `${pageIndex}-c${entry.code}`,
                    pageIndex,
                } as (typeof results)[number] & { shortId?: string });
            }

            const extras = read.filter((entry) => {
                if (entry.index !== 0) return false;
                const text = (entry.text ?? "").trim();
                const answer = (entry.answer ?? "").trim();
                if (!text && !answer) return false;
                if (/^[\d.、\s()（）]+$/.test(text) && !answer) return false;
                return text.length >= 6 || answer.length > 0;
            });
            if (extras.length > 0) {
                const bankRows = await prisma.errorItem.findMany({
                    where: { userId: user.id },
                    select: { questionText: true, answerText: true, knowledgePoints: true, questionType: true },
                    orderBy: { createdAt: "desc" },
                    take: 600,
                });
                const bankByFingerprint = new Map<string, { answerText: string; knowledgePoint: string }>();
                const bankList: { norm: string; grams: Set<string>; answerText: string; knowledgePoint: string }[] = [];
                const toGrams = (text: string) => {
                    const norm = text.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, "");
                    const set = new Set<string>();
                    for (let i = 0; i + 1 < norm.length; i++) set.add(norm.slice(i, i + 2));
                    return { norm, grams: set };
                };
                for (const row of bankRows) {
                    const fp = questionFingerprint(row.questionText);
                    let point0 = "复习单（清单外）";
                    try {
                        const points = JSON.parse(row.knowledgePoints ?? "[]");
                        if (Array.isArray(points) && typeof points[0] === "string") point0 = points[0];
                    } catch {
                        /* ignore */
                    }
                    if (row.questionText) {
                        const g = toGrams(row.questionText);
                        if (g.norm.length >= 8) bankList.push({ norm: g.norm, grams: g.grams, answerText: normalizeChoiceAnswer(row.questionText ?? "", row.answerText ?? "", row.questionType), knowledgePoint: point0 });
                    }
                    if (!fp || bankByFingerprint.has(fp)) continue;
                    let point = "复习单（清单外）";
                    try {
                        const points = JSON.parse(row.knowledgePoints ?? "[]");
                        if (Array.isArray(points) && typeof points[0] === "string") point = points[0];
                    } catch {
                        // 知识点字段坏了不影响判分
                    }
                    bankByFingerprint.set(fp, { answerText: normalizeChoiceAnswer(row.questionText ?? "", row.answerText ?? "", row.questionType), knowledgePoint: point });
                }
                // 照片里读到的题干只有前 60 字（还不含选项），错题库里的题干是完整版（含 ABCD 选项），
                // 用对称 Jaccard 会被长题干稀释（实测同一道题只有 0.3 分）。改成「短文本覆盖率」：
                // 以较短一方为分母，短题干的字二元组有多少出现在长题干里。
                const fuzzyMatch = (text: string) => {
                    const g = toGrams(text);
                    if (g.norm.length < 6) return undefined;
                    const probe = g.norm.slice(0, 24);
                    let best: { answerText: string; knowledgePoint: string } | undefined;
                    let bestScore = 0;
                    for (const row of bankList) {
                        // 题干开头能对上（错题库题干常带「第4题」「1.」前缀，所以两边都探一下）
                        if (row.norm.includes(probe) || g.norm.includes(row.norm.slice(0, 24))) return row;
                        let inter = 0;
                        for (const x of g.grams) if (row.grams.has(x)) inter += 1;
                        const score = inter / Math.min(g.grams.size, row.grams.size);
                        if (score > bestScore) { bestScore = score; best = row; }
                    }
                    return bestScore >= 0.6 ? best : undefined;
                };
                extras.forEach((entry, extraIndex) => {
                    const fp = questionFingerprint(entry.text);
                    const byCodeRaw = entry.code ? codeMap.get(entry.code.toUpperCase()) : undefined;
                    const byCode = byCodeRaw && textSimilar(entry.text ?? "", byCodeRaw.questionText) ? byCodeRaw : undefined;
                    if (byCode) codeHitCount += 1;
                    const matched = byCode ?? (fp ? bankByFingerprint.get(fp) : undefined) ?? fuzzyMatch(entry.text ?? "");
                    const studentAnswer = (entry.answer ?? "").trim();
                    if (!matched) {
                        results.push({
                            label: `X${extraIndex + 1}`,
                            knowledgePoint: "复习单（清单外）",
                            questionText: entry.text ?? "",
                            studentAnswer,
                            answerText: "",
                            correct: false,
                            uncertain: true,
                            reason: "这张纸上的题不在本次清单里，错题库也找不到原题，请人工核对",
                            key: `${pageIndex}-x${extraIndex}`,
                            pageIndex,
                        });
                        return;
                    }
                    if (!matched.answerText.trim()) {
                        results.push({
                            label: `X${extraIndex + 1}`,
                            knowledgePoint: matched.knowledgePoint,
                            questionText: entry.text ?? "",
                            studentAnswer,
                            answerText: "",
                            correct: false,
                            uncertain: true,
                            reason: "错题库里这道题没有标准答案，无法自动判定，请人工核对",
                            key: `${pageIndex}-x${extraIndex}`,
                            pageIndex,
                        });
                        return;
                    }
                    const parts = compareAnswerParts(matched.answerText, studentAnswer);
                    const judged = judgeAnswer(matched.answerText, studentAnswer, parts);
                    // 清单外题目同样可能落到「需要句意比对」（长答案/阅读题）：
                    // 以前这里没进 pending，对比对永远停在存疑（实测 23 题卡在这）
                    if (judged.needsSemantic) {
                        pending.push({
                            resultIndex: results.length,
                            questionText: entry.text ?? "",
                            studentAnswer,
                            answerText: matched.answerText ?? "",
                        });
                    }
                    results.push({
                        ...(byCode ? { shortId: entry.code } : {}),
                        label: `X${extraIndex + 1}`,
                        knowledgePoint: matched.knowledgePoint,
                        questionText: entry.text ?? "",
                        studentAnswer,
                        answerText: matched.answerText,
                        correct: judged.correct,
                        uncertain: judged.uncertain,
                        reason: judged.reason,
                        key: `${pageIndex}-x${extraIndex}`,
                        pageIndex,
                    });
                });
            }

            const entryByIndex = new Map(read.map((entry) => [entry.index, entry]));
            flat.forEach((item, index) => {
                const entry = entryByIndex.get(index + 1);
                // 这一题已经按 printed 短ID 处理过（编号优先），不要再按位置重复收一遍
                if (entry && entry.code && codeHandledQ.has(entry.index)) return;
                // 这一页上没有这道题就不收进来（否则每页都会列满全部题）
                if (!entry || entry.present === false) return;
                const studentAnswer = (entry.answer ?? "").trim();
                // 「这页到底有没有这道题」要有证据：编号，或模型抄到的题干与清单题干相似；
                // 既没编号、抄来的题干又对不上、还没有作答 → 是模型把清单里的题硬套到这页（实测第9页幻影题）。
                const entryText = (entry.text ?? "").trim();
                const hasEvidence = Boolean(entry.code) || (entryText.length >= 4 && textSimilar(entryText, item.questionText, 0.3));
                if (!hasEvidence && !studentAnswer) return;
                const base = { ...item, key: `${pageIndex}-${index}`, pageIndex };
                if (!studentAnswer) {
                    results.push({ ...base, studentAnswer: "", correct: false, uncertain: true, reason: "没读到作答：可能空白、字迹太淡或漏拍" });
                    return;
                }
                // 读到错题编号就以编号对回的原题为准（每次打印/生成时间不同，答案以题库当前为准）
                const byCodeRaw = entry.code ? codeMap.get(entry.code.toUpperCase()) : undefined;
                // 优先用「模型从照片上抄到的题干」校验编号（清单项也要求返回 t）；
                // 只有 t 缺失时才退回清单里的题干——清单本身可能被上一轮串错，不能当唯一依据。
                const codeProbeText = (entry.text ?? "").trim() || item.questionText || "";
                const byCode = byCodeRaw && textSimilar(codeProbeText, byCodeRaw.questionText, 0.25) ? byCodeRaw : undefined;
                if (byCode) codeHitCount += 1;
                const effective = byCode
                    ? {
                          ...item,
                          questionText: byCode.questionText || item.questionText,
                          answerText: byCode.answerText || item.answerText,
                          knowledgePoint: byCode.knowledgePoint || item.knowledgePoint,
                      }
                    : item;
                const parts = compareAnswerParts(effective.answerText, studentAnswer);
                const judged = judgeAnswer(effective.answerText, studentAnswer, parts);
                // correct/uncertain 走 judgeAnswer（含归一化，避免「约」字/全半角被判错），
                // reason 记录判定依据，前端在判错时展示「为什么判错」
                if (judged.needsSemantic) {
                    pending.push({
                        resultIndex: results.length,
                        questionText: effective.questionText ?? "",
                        studentAnswer,
                        answerText: effective.answerText ?? "",
                    });
                }
                results.push({
                    ...base,
                    questionText: effective.questionText ?? item.questionText,
                    answerText: effective.answerText ?? item.answerText,
                    knowledgePoint: effective.knowledgePoint ?? item.knowledgePoint,
                    studentAnswer,
                    correct: judged.correct,
                    uncertain: judged.uncertain,
                    reason: judged.reason,
                });
            });
        }

        // 规则比不出来的题：一次 AI 请求判「句意是否相同」，避免长答案被当成错
        const semanticDebug: { pending: number; has: boolean; verdicts: number; error: string; codeHits: number } = {
            pending: pending.length,
            codeHits: codeHitCount,
            has: typeof ai.compareAnswerMeaning === "function",
            verdicts: 0,
            error: "",
        };
        if (pending.length > 0 && ai.compareAnswerMeaning) {
            try {
                const verdicts = await ai.compareAnswerMeaning({
                    items: pending.map((entry, index) => ({
                        index: index + 1,
                        questionText: entry.questionText,
                        studentAnswer: entry.studentAnswer,
                        answerText: entry.answerText,
                    })),
                });
                const byIndex = new Map(verdicts.map((entry) => [entry.index, entry]));
                pending.forEach((entry, index) => {
                    const verdict = byIndex.get(index + 1);
                    if (!verdict) return;
                    const target = results[entry.resultIndex];
                    if (!target) return;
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
                });
                semanticDebug.verdicts = verdicts.length;
            } catch (error) {
                semanticDebug.error = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
                logger.warn({ error, count: pending.length }, 'Semantic answer compare failed, keep uncertain');
            }
        }

        // 重新批改时保留家长的人工改判/备注/归因（以前重批会全部清空，用户白审一遍）
        if (regradePrevResults && regradePrevResults.length > 0) {
            const normKey = (text: unknown) => String(text ?? "").replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, "").slice(0, 24);
            const prevByShort = new Map<string, Record<string, unknown>>();
            const prevByText = new Map<string, Record<string, unknown>>();
            for (const prev of regradePrevResults) {
                const sid = typeof prev.shortId === "string" ? prev.shortId.toUpperCase() : "";
                if (sid) prevByShort.set(sid, prev);
                prevByText.set(normKey(prev.questionText), prev);
            }
            for (const item of results as unknown as Array<Record<string, unknown>>) {
                const sid = typeof item.shortId === "string" ? item.shortId.toUpperCase() : "";
                const prev = (sid ? prevByShort.get(sid) : undefined) ?? prevByText.get(normKey(item.questionText));
                if (!prev) continue;
                if (prev.verdict) item.verdict = prev.verdict;
                if (prev.note) item.note = prev.note;
                if (prev.attribution && !item.attribution) item.attribution = prev.attribution;
            }
        }

        // 跨页去重：同一道题可能「带编号的条目」和「按清单位置匹配的条目」各来一次
        // （实测同一题同时出现 0-cWRQLXY 与 0-75 两条；以前只按 shortId 或只按题干当身份 → 漏去重）。
        // 现在同时按「短ID」和「题干前 30 字」两个键查重，命中任一即合并，优先保留有作答的那条。
        {
            const stemKey = (text: string | undefined) => `t:${String(text ?? "").replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, "").slice(0, 30)}`;
            const shortKey = (sid: unknown) => (typeof sid === "string" && sid ? `s:${sid.toUpperCase()}` : null);
            const seen = new Map<string, number>();
            const deduped: typeof results = [];
            for (const item of results as Array<(typeof results)[number] & { shortId?: string }>) {
                const keys = [stemKey(item.questionText), shortKey(item.shortId)].filter((k): k is string => Boolean(k));
                const existingIndex = keys.map((k) => seen.get(k)).find((idx) => idx !== undefined);
                if (existingIndex === undefined) {
                    const idx = deduped.length;
                    deduped.push(item);
                    for (const k of keys) seen.set(k, idx);
                } else {
                    const existing = deduped[existingIndex] as (typeof results)[number] & { shortId?: string };
                    if (!existing.studentAnswer.trim() && item.studentAnswer.trim()) {
                        deduped[existingIndex] = item;
                        for (const k of keys) seen.set(k, existingIndex);
                    }
                    if (!existing.shortId && item.shortId) {
                        (deduped[existingIndex] as { shortId?: string }).shortId = item.shortId;
                    }
                }
            }
            results.length = 0;
            results.push(...deduped);
        }

        // 按知识点汇总：该知识点所有题都对才算「懂了」
        const byPoint = new Map<string, GradedQuestion[]>();
        for (const item of results) {
            const list = byPoint.get(item.knowledgePoint) ?? [];
            list.push(item);
            byPoint.set(item.knowledgePoint, list);
        }

        const updated: { knowledgePoint: string; ok: boolean; mastered: boolean; remaining: number }[] = [];
        let sheetId: string | null = null;
        let dedupedSheetId: string | null = null;

        // 代码审查 F2/F3：掌握度累加 + ReviewSheet 保存 + 打印单标记放进同一串行事务。
        // - 保存失败整体回滚并返回 500（不再 catch 后返回 ok:true）
        // - 同一打印单并发/重试时，事务内二次检查 usedSheetId，直接复用已有记录，避免重复累计/两张单
        await runSerializedTransaction(async (tx) => {
            if (usedPrintSheetId) {
                const ps = await tx.reviewPrintSheet.findFirst({
                    where: { id: usedPrintSheetId, userId: user.id },
                    select: { usedSheetId: true },
                });
                if (ps?.usedSheetId) {
                    dedupedSheetId = ps.usedSheetId;
                    return;
                }
            }

            const now = new Date();
            updated.length = 0;
            // 重新批改不重复累计掌握度（上次已经记过一次，再记会把 attempt/连击算两遍）
            for (const [knowledgePoint, items] of parsed.data.regradeSheetId ? [] : byPoint) {
                // 有存疑题时不动连击：既不+1 也不清零，避免误判把孩子进度打回原点
                const hasUncertain = items.some((item) => item.correct === false && item.uncertain);
                const ok = items.every((item) => item.correct);
                const row = await tx.knowledgeMastery.findUnique({
                    where: { userId_knowledgePoint: { userId: user.id, knowledgePoint } },
                });
                if (!row) continue;
                const streak = ok ? row.selfOkStreak + 1 : hasUncertain ? row.selfOkStreak : 0;
                const lastSelfOkAt = ok ? now : row.lastSelfOkAt;
                const mastered = computeMastered(streak, lastSelfOkAt, row.lastNewErrorAt);
                // 2026-12-19 复习改版：同步新掌握度字段（连续正确/等级/下次应复习日）
                const decided = items.filter((g) => !g.uncertain);
                const newStreak = ok ? (row.consecutiveCorrect ?? 0) + 1 : hasUncertain ? (row.consecutiveCorrect ?? 0) : 0;
                const days = newStreak >= 4 ? 30 : newStreak >= 3 ? 14 : newStreak >= 2 ? 7 : 1;
                await tx.knowledgeMastery.update({
                    where: { id: row.id },
                    data: {
                        selfOkStreak: streak,
                        lastSelfOkAt,
                        mastered,
                        lastReviewedAt: now,
                        attemptCount: (row.attemptCount ?? 0) + decided.length,
                        correctCount: (row.correctCount ?? 0) + decided.filter((g) => g.correct).length,
                        consecutiveCorrect: newStreak,
                        level: ok ? (newStreak >= 2 ? "green" : "yellow") : hasUncertain ? (row.level ?? "yellow") : "red",
                        lastResult: ok ? "correct" : hasUncertain ? (row.lastResult ?? null) : "wrong",
                        nextDue: new Date(now.getTime() + days * 86400000),
                    },
                });
                updated.push({
                    knowledgePoint,
                    ok,
                    mastered,
                    remaining: mastered ? 0 : Math.max(0, 2 - streak),
                });
            }

            // 落库：一次请求 = 一条记录 + N 页，页序与上传顺序一致
            const missingCount = results.filter((item) => !item.studentAnswer.trim()).length;
            const correctCount = results.filter((item) => {
                const verdict = (item as unknown as { verdict?: string | null }).verdict;
                if (verdict === "correct") return true;
                if (verdict === "wrong") return false;
                return item.correct;
            }).length;
            if (parsed.data.regradeSheetId) {
                await tx.reviewSheet.update({
                    where: { id: parsed.data.regradeSheetId },
                    data: {
                        resultsJson: JSON.stringify(results),
                        pointsCount: byPoint.size,
                        totalCount: results.length,
                        correctCount,
                        missingCount,
                        status: "graded",
                    },
                });
                sheetId = parsed.data.regradeSheetId;
            } else {
                const sheet = await tx.reviewSheet.create({
                    data: {
                        userId: user.id,
                        contentHash,
                        // 兼容老字段：存第一页
                        imageData: pagesIn[0].imageBase64,
                        imageMime: pagesIn[0].mimeType,
                        resultsJson: JSON.stringify(results),
                        pointsCount: byPoint.size,
                        totalCount: results.length,
                        correctCount,
                        missingCount,
                        pages: {
                            create: pagesIn.map((page, pageIndex) => ({
                                pageIndex,
                                imageData: page.imageBase64,
                                imageMime: page.mimeType,
                            })),
                        },
                    },
                    select: { id: true },
                });
                sheetId = sheet.id;
            }

            // 打印单快照标记已用（同一事务提交，下次上传不会再把同一份清单套到另一张纸上）
            if (usedPrintSheetId && sheetId) {
                await tx.reviewPrintSheet.update({ where: { id: usedPrintSheetId }, data: { usedSheetId: sheetId } });
            }
        });

        if (dedupedSheetId) {
            return NextResponse.json({ ok: true, sheetId: dedupedSheetId, results: [], updated: [], deduped: true });
        }

        logger.info(
            { userId: user.id, questions: results.length, pages: pagesIn.length, points: byPoint.size, sheetId },
            "复习单批改完成",
        );

        return NextResponse.json({
            ok: true,
            sheetId,
            results,
            updated,
            debug: semanticDebug,
            unread: results.every((item) => !item.studentAnswer.trim()),
        });
    } catch (error) {
        // 并发竞态：两个请求都过了预检查，唯一索引会挡住第二个 create；此时直接复用已存在的那张单
        if (contentHash && (error as { code?: string })?.code === "P2002") {
            const existing = await prisma.reviewSheet.findFirst({
                where: { userId: user.id, contentHash },
                select: { id: true, resultsJson: true },
            });
            if (existing) {
                let existingResults: unknown = [];
                try {
                    existingResults = JSON.parse(existing.resultsJson);
                } catch {
                    existingResults = [];
                }
                return NextResponse.json({ ok: true, sheetId: existing.id, results: existingResults, updated: [], deduped: true });
            }
        }
        logger.error({ error }, "复习单批改失败");
        return internalError("GRADE_SHEET_FAILED");
    }
});
