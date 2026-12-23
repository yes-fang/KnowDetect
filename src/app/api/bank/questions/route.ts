import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { buildBankKeywordFilter } from "@/lib/bank/keyword-filter";

const logger = createLogger("api:bank:questions");

export const dynamic = "force-dynamic";

/**
 * GET /api/bank/questions?subject=&tagId=&type=&difficulty=&page=
 * 题库检索：题库与错题库相互独立，只读当前用户自己的数据。
 */
export const GET = withUser(async (req, { user }) => {
    try {
        const url = new URL(req.url);
        const subject = url.searchParams.get("subject");
        const tagId = url.searchParams.get("tagId");
        const keyword = (url.searchParams.get("q") ?? "").trim();
        const type = url.searchParams.get("type");
        const difficulty = Number(url.searchParams.get("difficulty") ?? "");
        const grade = (url.searchParams.get("grade") ?? "").trim();
        const unitCode = (url.searchParams.get("unitCode") ?? "").trim();
        const examPointId = (url.searchParams.get("examPointId") ?? "").trim();
        const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
        const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get("pageSize") ?? 20)));

        let ids: string[] | undefined;
        if (tagId) {
            const rows = await prisma.bankTagLink.findMany({ where: { tagId }, select: { questionId: true } });
            ids = rows.map((row) => row.questionId);
            if (ids.length === 0) {
                return NextResponse.json({ total: 0, page, pageSize, questions: [] });
            }
        }

        // 按「单元」筛：单元标签的 code 形如 KP-P-CHN-TCB-4A-U1，其下所有知识点标签 code 都以它开头
        if (unitCode) {
            const unitTags = await prisma.knowledgeTag.findMany({
                where: { code: { startsWith: unitCode } },
                select: { id: true },
            });
            const unitIds = unitTags.map((tag) => tag.id);
            if (unitIds.length === 0) {
                return NextResponse.json({ total: 0, page, pageSize, questions: [] });
            }
            const rows = await prisma.bankTagLink.findMany({
                where: { tagId: { in: unitIds } },
                select: { questionId: true },
            });
            const unitQuestionIds = new Set(rows.map((row) => row.questionId));
            ids = ids ? ids.filter((id) => unitQuestionIds.has(id)) : [...unitQuestionIds];
            if (ids.length === 0) {
                return NextResponse.json({ total: 0, page, pageSize, questions: [] });
            }
        }

        // 按「考点」筛：考点来自标签体系 v2 的 TaxonomyValue（exam_point），题↔考点在 QuestionTaxon
        if (examPointId) {
            const taxons = await prisma.$queryRaw<{ ownerId: string }[]>`
                SELECT ownerId FROM QuestionTaxon WHERE ownerType = 'bank' AND valueId = ${examPointId}`;
            const pointQuestionIds = new Set(taxons.map((row) => row.ownerId));
            ids = ids ? ids.filter((id) => pointQuestionIds.has(id)) : [...pointQuestionIds];
            if (ids.length === 0) {
                return NextResponse.json({ total: 0, page, pageSize, questions: [] });
            }
        }


        const where = {
            userId: user.id,
            ...buildBankKeywordFilter(keyword),
            ...(subject ? { subjectKey: subject } : {}),
            ...(type ? { questionType: type } : {}),
            ...(Number.isFinite(difficulty) && difficulty > 0 ? { difficulty } : {}),
            ...(grade ? { gradeSemester: { contains: grade } } : {}),
            ...(ids ? { id: { in: ids } } : {}),
        };

        // 操作：总览计数（首页左栏用）——只统计计数，不拉数据
        if (url.searchParams.get("counts") === "1") {
            const grouped = await prisma.bankQuestion.groupBy({
                by: ["subjectKey"],
                where: { userId: user.id },
                _count: { subjectKey: true },
            });
            const counts: Record<string, number> = {};
            let all = 0;
            for (const row of grouped) {
                const key = row.subjectKey ?? "";
                counts[key] = row._count.subjectKey;
                all += row._count.subjectKey;
            }
            return NextResponse.json({ counts, total: all });
        }

        const [total, questions] = await Promise.all([
            prisma.bankQuestion.count({ where }),
            prisma.bankQuestion.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * pageSize,
                take: pageSize,
                select: {
                    id: true,
                    subjectKey: true,
                    gradeSemester: true,
                    questionText: true,
                    answerText: true,
                    questionType: true,
                    difficulty: true,
                    createdAt: true,
                    importJobId: true,
                    sourceLabel: true,
                    pageIndex: true,
                    status: true,
                },
            }),
        ]);

        // 来源书名：批量导入时只记了 importJobId，书名在导入任务里
        const jobIds = [...new Set(questions.map((row) => row.importJobId).filter((id): id is string => Boolean(id)))];
        const jobNameMap = new Map<string, string>();
        if (jobIds.length > 0) {
            const jobs = await prisma.bankImportJob.findMany({ where: { id: { in: jobIds } }, select: { id: true, fileName: true } });
            for (const job of jobs) jobNameMap.set(job.id, job.fileName.replace(/\.pdf$/i, ""));
        }

        return NextResponse.json({
            total,
            page,
            pageSize,
            questions: questions.map((row) => ({
                ...row,
                sourceName: row.importJobId ? jobNameMap.get(row.importJobId) ?? null : null,
            })),
        });
    } catch (error) {
        logger.error({ error }, "Error listing bank questions");
        return internalError("Failed to list bank questions");
    }
});

const ITEM = z.object({
    questionText: z.string().min(1).max(6000),
    /** 大题前提：所属大题的共享题干要求（可选） */
    groupStem: z.string().max(200).optional().nullable(),
    answerText: z.string().max(4000).optional().default(""),
    analysis: z.string().max(8000).optional().default(""),
    subjectKey: z.string().max(20).optional().nullable(),
    gradeSemester: z.string().max(60).optional().nullable(),
    questionType: z.string().max(40).optional().nullable(),
    difficulty: z.coerce.number().int().min(1).max(5).optional().nullable(),
    tagIds: z.array(z.string()).max(8).optional().default([]),
});

const POST_BODY = z.object({
    items: z.array(ITEM).min(1).max(20),
    sourceName: z.string().max(80).optional(),
    sourceType: z.enum(["textbook", "web", "other"]).optional(),
});

/** 题目指纹：同学科 + 归一化题干 → 重复录入直接跳过 */
function fingerprintOf(subjectKey: string | null, questionText: string): string {
    const normalized = questionText.replace(/\s+/g, "").replace(/[（）()]/g, "").slice(0, 500);
    return createHash("sha1").update(`${subjectKey ?? "-"}|${normalized}`).digest("hex");
}

/**
 * POST /api/bank/questions
 * 保存题库题目（题库与错题库相互独立）。同 fingerprint 的题跳过，避免重复录入。
 */
export const POST = withUser(async (req, { user }: AuthenticatedContext) => {
    try {
        const parsed = POST_BODY.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return badRequest("INVALID_BODY");

        let sourceId: string | null = null;
        if (parsed.data.sourceName) {
            const source = await prisma.bankSource.create({
                data: {
                    userId: user.id,
                    name: parsed.data.sourceName.slice(0, 80),
                    type: parsed.data.sourceType ?? "textbook",
                },
                select: { id: true },
            });
            sourceId = source.id;
        }

        let created = 0;
        let skipped = 0;
        for (const item of parsed.data.items) {
            const fingerprint = fingerprintOf(item.subjectKey ?? null, item.questionText);
            const exists = await prisma.bankQuestion.findFirst({
                where: { userId: user.id, fingerprint },
                select: { id: true },
            });
            if (exists) {
                skipped++;
                continue;
            }

            const question = await prisma.bankQuestion.create({
                data: {
                    userId: user.id,
                    subjectKey: item.subjectKey ?? null,
                    gradeSemester: item.gradeSemester ?? null,
                    questionText: item.questionText,
                    groupStem: item.groupStem ?? null,
                    answerText: item.answerText || null,
                    analysis: item.analysis || null,
                    questionType: item.questionType ?? null,
                    difficulty: item.difficulty ?? null,
                    fingerprint,
                    sourceId,
                },
                select: { id: true },
            });

            // SQLite 不支持 createMany 的 skipDuplicates：逐条插入，重复的直接忽略
            for (const tagId of item.tagIds) {
                try {
                    await prisma.bankTagLink.create({ data: { questionId: question.id, tagId } });
                } catch {
                    // 已存在同一 (questionId, tagId) 组合，忽略
                }
            }
            created++;
        }

        logger.info({ created, skipped }, "Bank questions saved");
        return NextResponse.json({ created, skipped });
    } catch (error) {
        logger.error({ error }, "Error saving bank questions");
        return internalError("Failed to save bank questions");
    }
});
