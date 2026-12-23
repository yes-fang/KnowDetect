import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, validationError, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { DEFAULT_EXAM_PICK_RULE, EXAM_DIFFICULTIES, EXAM_MODES, EXAM_PICK_RULES, EXAM_SCOPES, MAX_EXAM_QUESTIONS, createExamPaperFromSources } from "@/lib/exam/exam";
import type { CreateExamPaperFromSourcesArgs } from "@/lib/exam/exam";
import { splitParallelSources } from "@/lib/exam/exam-parallel";
import { DEFAULT_EXAM_SOURCE, getExamSourceProvider } from "@/lib/exam/exam-sources";
import { createExamPaperFromBank } from "@/lib/exam/exam-bank";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { studentVisibleWhere } from "@/lib/bank/quality";
import { countBucket } from "@/lib/telemetry/schema";
import { recordEvent } from "@/lib/telemetry/server";

const logger = createLogger('api:exams');

const createSchema = z.object({
    // 题库出卷不需要错题本 id；错题出卷的路径自己会校验「必须选一个错题本」
    subjectIds: z.array(z.string().min(1)).max(50).default([]),
    tagNames: z.array(z.string().trim().min(1)).max(50).optional(),
    paperLevelIds: z.array(z.string().min(1)).max(20).optional(),
    // 宽松：数组元素为字符串即可，未知题型 key 由 buildSourceWhere 忽略
    questionTypes: z.array(z.string()).max(20).optional(),
    scope: z.enum(EXAM_SCOPES).default('all'),
    count: z.number().int().min(1).max(MAX_EXAM_QUESTIONS),
    pickRule: z.enum(EXAM_PICK_RULES).default(DEFAULT_EXAM_PICK_RULE),
    difficulty: z.enum(EXAM_DIFFICULTIES).optional(),
    mode: z.enum(EXAM_MODES).default('generate'),
    title: z.string().trim().max(100).optional(),
    language: z.enum(['zh', 'en']).optional(),
    source: z.string().trim().min(1).max(50).optional(),
    /** 题库出卷：直接指定题目 id（手动挑题） */
    bankQuestionIds: z.array(z.string().min(1)).max(200).optional(),
    /** 题库出卷：按条件自动抽题 */
    bankFilter: z.object({
        subjectKey: z.string().trim().max(20).optional(),
        unitCode: z.string().trim().max(60).optional(),
        /** 多单元出卷（薄弱点入口）：任一单元命中即算 */
        unitCodes: z.array(z.string().trim().max(60)).max(6).optional(),
        examPointId: z.string().trim().max(60).optional(),
    }).optional(),
    /** 同时生成 A/B 平行卷（两卷题目互不重复） */
    parallel: z.boolean().default(false),
});

/**
 * GET /api/exams
 * 当前用户的试卷列表（按创建时间倒序）
 */
export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        const papers = await prisma.examPaper.findMany({
            where: { userId: user.id },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                title: true,
                status: true,
                scope: true,
                difficulty: true,
                mode: true,
                requestedCount: true,
                resultsRecordedAt: true,
                createdAt: true,
                questions: { select: { status: true, _count: { select: { practiceRecords: true } } } },
            },
        });

        return NextResponse.json(papers.map(({ questions, ...paper }) => ({
            ...paper,
            questionCount: questions.length,
            readyCount: questions.filter((question) => question.status === 'ready').length,
            recordedCount: questions.filter((question) => question._count.practiceRecords > 0).length,
        })));
    } catch (error) {
        logger.error({ error }, 'Error listing exam papers');
        return internalError("Failed to list exam papers", { error, scope: "api:exams" });
    }
});

/**
 * POST /api/exams
 * 按条件与抽题规则（默认优先练习较少的题目）抽取错题，创建试卷并在后台生成举一反三题目
 */
export const POST = withUser(async (req: Request, context: AuthenticatedContext) => {
    const response = await createExam(req, context);
    // 匿名埋点：组卷成功（按题数分桶）或服务端失败；参数错误等 4xx 不记
    if (response.status === 201) {
        const body = await response.clone().json().catch(() => null) as { questionCount?: number } | null;
        void recordEvent("exam_paper_generation", { ok: true, count: countBucket(body?.questionCount ?? 1) });
    } else if (response.status >= 500) {
        void recordEvent("exam_paper_generation", { ok: false, count: "1" });
    }
    return response;
});

/**
 * 组卷可用性判定（纯文本启发式，宁可少抽也不抽烂题）：
 *   ① 题干 < 25 字      → 残题
 *   ② > 600 字却没有小题编号 → 只抄了材料/整道大题合并
 *   ③ > 1200 字          → 一条里塞了太多小问
 */
function isExamReady(text: string): boolean {
    const t = (text ?? "").trim();
    if (t.length < 25) return false;
    if (t.length > 1200) return false;
    if (t.length > 600 && !/[（(]\s*1\s*[）)]|^\s*1\s*[.．、]/m.test(t)) return false;
    return true;
}

async function createExam(req: Request, { user }: AuthenticatedContext): Promise<Response> {
    try {
        const parsed = createSchema.safeParse(await req.json());
        if (!parsed.success) {
            return validationError("Invalid exam options", parsed.error.issues);
        }
        const { subjectIds, tagNames, paperLevelIds, questionTypes, scope, count, pickRule, difficulty, mode, language } = parsed.data;
        const parallel = parsed.data.parallel;
        const source = parsed.data.source ?? DEFAULT_EXAM_SOURCE;

        // ── 题库出卷（D1）：不走错题 provider，直接把题库题快照进试卷 ──
        if (source === "bank") {
            const filter = parsed.data.bankFilter ?? {};
            // 用户拍板（A）：不选维度不许出卷，避免"全库随机"导致牛头不对马嘴
            if (!parsed.data.bankQuestionIds?.length && !filter.subjectKey && !filter.unitCode && !filter.unitCodes?.length && !filter.examPointId) {
                return badRequest("NEED_DIMENSION");
            }
            let ids = parsed.data.bankQuestionIds ?? [];

            if (ids.length === 0) {
                const where: { userId: string; subjectKey?: string; status?: string; qualityStatus?: string } = { userId: user.id, status: "approved", ...studentVisibleWhere() };
                if (filter.subjectKey) where.subjectKey = filter.subjectKey;
                const rows = await prisma.bankQuestion.findMany({ where, select: { id: true, questionText: true } });
                // 组卷质量闸门：残题、只抄阅读材料没小题、超长合并题一律不进卷
                ids = rows
                    .filter((row) => isExamReady(row.questionText ?? ""))
                    .map((row) => row.id);

                const unitCodes = filter.unitCodes?.length
                    ? filter.unitCodes
                    : (filter.unitCode ? [filter.unitCode] : []);
                if (unitCodes.length > 0 && ids.length > 0) {
                    const unitTags = await prisma.knowledgeTag.findMany({
                        where: { OR: unitCodes.map((code) => ({ code: { startsWith: code } })) },
                        select: { id: true },
                    });
                    const links = await prisma.bankTagLink.findMany({
                        where: { tagId: { in: unitTags.map((tag) => tag.id) }, questionId: { in: ids } },
                        select: { questionId: true },
                    });
                    const allowed = new Set(links.map((link) => link.questionId));
                    ids = ids.filter((id) => allowed.has(id));
                }

                if (filter.examPointId && ids.length > 0) {
                    const taxons = await prisma.$queryRaw<{ ownerId: string }[]>`
                        SELECT ownerId FROM QuestionTaxon WHERE ownerType = 'bank' AND valueId = ${filter.examPointId}`;
                    const allowed = new Set(taxons.map((row) => row.ownerId));
                    ids = ids.filter((id) => allowed.has(id));
                }

                // 随机抽 count 道
                for (let i = ids.length - 1; i > 0; i -= 1) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [ids[i], ids[j]] = [ids[j], ids[i]];
                }
                ids = ids.slice(0, count);
            }

            if (ids.length === 0) return badRequest("NO_SOURCE_ITEMS");

            const questions = await prisma.bankQuestion.findMany({
                where: { id: { in: ids }, userId: user.id },
                select: {
                    id: true, questionText: true, groupStem: true, answerText: true, analysis: true,
                    questionType: true, difficulty: true, figureImageUrl: true, optionsJson: true,
                },
            });
            const paper = await createExamPaperFromBank({
                userId: user.id,
                title: parsed.data.title?.trim() || `题库试卷 ${new Date().toLocaleDateString("zh-CN")}`,
                subjectKey: filter.subjectKey ?? null,
                questions,
            });
            logger.info({ paperId: paper.id, count: questions.length }, "exam paper created from bank");
            return NextResponse.json({ id: paper.id, questionCount: questions.length }, { status: 201 });
        }

        const provider = getExamSourceProvider(source);
        if (!provider) {
            return validationError("Unknown exam source", [{ code: 'invalid_source', path: ['source'], message: `Unknown exam source: ${source}` }]);
        }

        // 只允许使用自己的错题本
        const notebooks = await prisma.subject.findMany({
            where: { id: { in: subjectIds }, userId: user.id },
            select: { id: true, name: true },
        });
        if (notebooks.length === 0) {
            return badRequest("NO_SOURCE_ITEMS");
        }

        // 校验卷别分组属于当前用户
        if (paperLevelIds && paperLevelIds.length > 0) {
            const validGroups = await prisma.paperGroup.count({
                where: { id: { in: paperLevelIds }, userId: user.id },
            });
            if (validGroups !== paperLevelIds.length) {
                return validationError("Invalid paperLevelIds", [{ code: 'invalid_paper_level', path: ['paperLevelIds'], message: 'Invalid paper level group' }]);
            }
        }

        // A/B 卷一次多取最多 2×count 道互不重复的源题
        const sources = await provider.select(user.id, {
            subjectIds: notebooks.map((notebook) => notebook.id),
            tagNames,
            paperLevelIds,
            questionTypes,
            scope,
            count: parallel ? count * 2 : count,
            pickRule,
            requireQuestionText: mode === 'original',
            source,
        });
        if (sources.length === 0) {
            return badRequest("NO_SOURCE_ITEMS");
        }

        const baseTitle = parsed.data.title
            || `${notebooks.map((notebook) => notebook.name).join('、')} ${formatDateTime(new Date(), 'yyyy-MM-dd HH:mm', getAppTimeZone())}`;

        const buildPaperArgs = (title: string, selectedSources: typeof sources): CreateExamPaperFromSourcesArgs => ({
            userId: user.id,
            mode,
            title,
            scope,
            difficulty: difficulty ?? 'medium',
            requestedCount: count,
            subjectIdsJson: JSON.stringify(notebooks.map((notebook) => notebook.id)),
            tagNamesJson: tagNames && tagNames.length > 0 ? JSON.stringify(tagNames) : null,
            sources: selectedSources,
            language,
        });

        if (parallel) {
            const suffixA = language === 'en' ? ' (Paper A)' : '（A 卷）';
            const suffixB = language === 'en' ? ' (Paper B)' : '（B 卷）';
            const { paperA, paperB, warning } = splitParallelSources(sources, count);
            const papers = [];
            const bodyWarning = warning;
            let bodyError: string | undefined;

            if (mode === 'generate') {
                if (!difficulty) {
                    return validationError("Difficulty is required for generate mode", [{ code: 'required', path: ['difficulty'], message: 'Difficulty is required' }]);
                }
                // 举一反三模式：建卷不扣 AI 额度（题库优先，只有真调 AI 的题才记 usage，见 exam.ts）
                const createdA = await createExamPaperFromSources({
                    ...buildPaperArgs(baseTitle + suffixA, paperA),
                    logLabel: 'Parallel exam paper A created',
                });
                papers.push({ id: createdA.id, title: createdA.title, questionCount: createdA._count.questions });
                if (paperB.length > 0) {
                    const createdB = await createExamPaperFromSources({
                        ...buildPaperArgs(baseTitle + suffixB, paperB),
                        logLabel: 'Parallel exam paper B created',
                    });
                    papers.push({ id: createdB.id, title: createdB.title, questionCount: createdB._count.questions });
                }
            } else {
                // 原题直出：一次查询拿到 A、B 两卷所需的完整题目快照（在 createExamPaperFromSources 内按卷查询）
                const createdA = await createExamPaperFromSources({
                    ...buildPaperArgs(baseTitle + suffixA, paperA),
                    logLabel: 'Parallel exam paper A created',
                });
                papers.push({ id: createdA.id, title: createdA.title, questionCount: createdA._count.questions });
                if (paperB.length > 0) {
                    const createdB = await createExamPaperFromSources({
                        ...buildPaperArgs(baseTitle + suffixB, paperB),
                        logLabel: 'Parallel exam paper B created',
                    });
                    papers.push({ id: createdB.id, title: createdB.title, questionCount: createdB._count.questions });
                }
            }

            const first = papers[0];
            const body: Record<string, unknown> = {
                id: first.id,
                title: first.title,
                requestedCount: count,
                questionCount: first.questionCount,
                papers,
            };
            if (bodyWarning) body.warning = bodyWarning;
            if (bodyError) body.error = bodyError;
            return NextResponse.json(body, { status: 201 });
        }

        if (mode === 'original') {
            const paper = await createExamPaperFromSources({
                ...buildPaperArgs(baseTitle, sources),
                logLabel: 'Original exam paper created',
            });
            return NextResponse.json({
                id: paper.id,
                title: paper.title,
                requestedCount: paper.requestedCount,
                questionCount: paper._count.questions,
            }, { status: 201 });
        }

        // 举一反三模式（默认）：题库优先生成，挑不到才 AI（额度只在实际调 AI 时记录，不在这里拦）
        if (!difficulty) {
            return validationError("Difficulty is required for generate mode", [{ code: 'required', path: ['difficulty'], message: 'Difficulty is required' }]);
        }

        const paper = await createExamPaperFromSources(buildPaperArgs(baseTitle, sources));
        return NextResponse.json({
            id: paper.id,
            title: paper.title,
            requestedCount: paper.requestedCount,
            questionCount: paper._count.questions,
        }, { status: 201 });
    } catch (error) {
        logger.error({ error }, 'Error creating exam paper');
        return internalError("Failed to create exam paper", { error, scope: "api:exams" });
    }
}
