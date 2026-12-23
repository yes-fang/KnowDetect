import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { computeQualityIssues, QUALITY_RULE_VERSION } from "@/lib/bank/quality";

const logger = createLogger("api:bank:review");
export const dynamic = "force-dynamic";

/** GET /api/bank/review —— 待确认题目列表（批量导入后人工过一遍） */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const url = new URL(req.url);
        const take = Math.min(Number(url.searchParams.get("take") ?? 50), 100);
        const skip = Number(url.searchParams.get("skip") ?? 0);
        const subjectKey = url.searchParams.get("subject");
        // 逐页预览用：按导入任务 + 页码取该页抽出的题（导入进度页点页码就调这个）
        const jobId = url.searchParams.get("jobId");
        const pageIndexRaw = url.searchParams.get("pageIndex");
        const pageIndex = pageIndexRaw !== null && pageIndexRaw !== "" ? Number(pageIndexRaw) : null;

        const where = {
            userId: user.id,
            status: "pending",
            ...(subjectKey ? { subjectKey } : {}),
            ...(jobId ? { importJobId: jobId } : {}),
            ...(pageIndex !== null && Number.isFinite(pageIndex) ? { pageIndex } : {}),
        };
        const [items, total] = await Promise.all([
            prisma.bankQuestion.findMany({
                where,
                orderBy: [{ importJobId: "asc" }, { pageIndex: "asc" }, { createdAt: "asc" }],
                skip,
                take,
                select: {
                    id: true, questionText: true, answerText: true, analysis: true,
                    difficulty: true, figureImageUrl: true, pageIndex: true, importJobId: true,
                    sourceLabel: true, answerSource: true,
                    subjectKey: true, gradeSemester: true,
                },
            }),
            prisma.bankQuestion.count({ where }),
        ]);
        // 页面级校验：哪些页抽出的题数少于 OCR 数出的题号数（可能漏题）
        const jobIds = [...new Set(items.map((item) => item.importJobId).filter((id): id is string => Boolean(id)))];
        const degradedRows = jobIds.length === 0 ? [] : await prisma.bankImportPage.findMany({
            where: { jobId: { in: jobIds }, degraded: true },
            select: { jobId: true, pageIndex: true, ocrCount: true, extractedCount: true, verifyJson: true },
            orderBy: [{ jobId: "asc" }, { pageIndex: "asc" }],
        });
        const degradedPages = degradedRows.map((page) => {
            let missing: string[] = [];
            try {
                missing = (JSON.parse(page.verifyJson ?? "{}") as { missing?: string[] }).missing ?? [];
            } catch {
                missing = [];
            }
            return { ...page, missing };
        });
        return NextResponse.json({ items, total, skip, take, degradedPages });
    } catch (error) {
        logger.error({ error }, "Error listing pending bank questions");
        return internalError("Failed to list review items");
    }
});

const ACTION = z.object({
    ids: z.array(z.string()).min(1).max(500),
    action: z.enum(["approve", "delete"]),
});

/** POST /api/bank/review —— 批准入库 / 删除待确认题目 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = ACTION.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return badRequest("INVALID_BODY");
        const { ids, action } = parsed.data;

        if (action === "approve") {
            const candidates = await prisma.bankQuestion.findMany({
                where: { id: { in: ids }, userId: user.id },
                select: {
                    id: true, questionText: true, questionType: true, answerText: true,
                    optionsJson: true, figuresJson: true, figureSvg: true, figureImageUrl: true,
                },
            });
            const approved: string[] = [];
            const quarantined: string[] = [];
            for (const row of candidates) {
                const quality = computeQualityIssues(row);
                if (quality.status === "PUBLISHED" || quality.status === "NEEDS_REVIEW") {
                    approved.push(row.id);
                } else {
                    quarantined.push(row.id);
                }
                await prisma.bankQuestion.update({
                    where: { id: row.id },
                    data: {
                        status: "approved",
                        qualityStatus: quality.status,
                        qualityIssues: JSON.stringify(quality.issues),
                        qualityCheckedAt: new Date(),
                        qualityRuleVersion: QUALITY_RULE_VERSION,
                    },
                });
            }
            logger.info({ approved: approved.length, quarantined: quarantined.length }, "bank questions approved with quality gate");
            return NextResponse.json({ updated: candidates.length, approved: approved.length, quarantined: quarantined.length });
        }

        await prisma.bankTagLink.deleteMany({ where: { questionId: { in: ids } } });
        const result = await prisma.bankQuestion.deleteMany({ where: { id: { in: ids }, userId: user.id } });
        logger.info({ count: result.count }, "bank questions deleted");
        return NextResponse.json({ deleted: result.count });
    } catch (error) {
        logger.error({ error }, "Error updating bank questions");
        return internalError("Failed to update review items");
    }
});