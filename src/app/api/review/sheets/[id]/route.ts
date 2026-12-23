import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, notFound } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { compareAnswerParts } from "@/lib/answer-parts";
import { judgeAnswer, recountItems, type Verdict } from "@/lib/review/judge";

/**
 * GET    /api/review/sheets/:id   明细（原图走 /image 子路由）
 * PATCH /api/review/sheets/:id    补填某一题的作答，本地重新判对错
 * DELETE /api/review/sheets/:id   删除这条记录
 */

interface StoredQuestion {
    /** 判定依据（判错/存疑时展示） */
    reason?: string;
    /** 人工改判：correct / wrong / null（未改判） */
    verdict?: Verdict;
    /** 多页记录里的唯一定位键（pageIndex-index） */
    key?: string;
    /** 这题在第几页 */
    pageIndex?: number;
    /** 家长备注：卡壳点 / 其他情况说明 */
    note?: string;
    /** 错因归因（判错题）：12 类行为错因 + E1–E9 */
    attribution?: { behavior?: string | null; ecode?: string | null; evidence?: string; confidence?: number; source?: "ai" | "parent" };
    label: string;
    knowledgePoint: string;
    questionText: string;
    studentAnswer: string;
    answerText: string;
    correct: boolean;
    uncertain: boolean;
}

const patchSchema = z.object({
    /** 第几题（0 起，与 results 数组一致） */
    index: z.number().int().min(0).optional(),
    /** 明细唯一键（pageIndex-index），多页记录优先用它定位 */
    key: z.string().max(32).optional(),
    /** 补填/修改后的作答 */
    studentAnswer: z.string().max(200).optional(),
    /** 家长备注：卡壳点 / 当时怎么错的 / 其他情况说明 */
    note: z.string().max(500).optional(),
    /** 人工改判：correct 我判为对 / wrong 我判为错 / null 恢复自动判定 */
    verdict: z.union([z.literal("correct"), z.literal("wrong"), z.null()]).optional(),
    /** 家长修改错因归因 */
    attribution: z.object({
        behavior: z.string().max(20).nullable().optional(),
        ecode: z.string().max(4).nullable().optional(),
        evidence: z.string().max(200).optional(),
        confidence: z.number().min(0).max(1).optional(),
    }).optional(),
}).refine((data) => data.index !== undefined || typeof data.key === "string", { message: "NEED_INDEX_OR_KEY" })
  .refine((data) => data.studentAnswer !== undefined || data.note !== undefined || data.verdict !== undefined || data.attribution !== undefined, { message: "NEED_FIELD" });

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const sheet = await prisma.reviewSheet.findFirst({
        where: { id, userId: user.id },
        select: {
            id: true,
            imageMime: true,
            resultsJson: true,
            pointsCount: true,
            totalCount: true,
            correctCount: true,
            missingCount: true,
            status: true,
            createdAt: true,
            pages: { select: { pageIndex: true }, orderBy: { pageIndex: "asc" } },
        },
    });
    if (!sheet) return notFound("SHEET_NOT_FOUND");

    let results: StoredQuestion[] = [];
    try {
        results = JSON.parse(sheet.resultsJson) as StoredQuestion[];
    } catch {
        results = [];
    }
    return NextResponse.json({
        id: sheet.id,
        // 没有 page 记录的老数据按单页处理
        pageIndexes: sheet.pages.length > 0 ? sheet.pages.map((page) => page.pageIndex) : [0],
        createdAt: sheet.createdAt,
        status: sheet.status,
        pointsCount: sheet.pointsCount,
        totalCount: sheet.totalCount,
        correctCount: sheet.correctCount,
        missingCount: sheet.missingCount,
        results,
    });
});

export const PATCH = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    let payload: unknown;
    try {
        payload = await req.json();
    } catch {
        return badRequest("INVALID_JSON");
    }
    const parsed = patchSchema.safeParse(payload);
    if (!parsed.success) return badRequest("INVALID_BODY");

    const sheet = await prisma.reviewSheet.findFirst({
        where: { id, userId: user.id },
        select: { id: true, resultsJson: true },
    });
    if (!sheet) return notFound("SHEET_NOT_FOUND");

    let results: StoredQuestion[] = [];
    try {
        results = JSON.parse(sheet.resultsJson) as StoredQuestion[];
    } catch {
        return badRequest("SHEET_CORRUPT");
    }
    const position = typeof parsed.data.key === "string"
        ? results.findIndex((item) => (item as { key?: string }).key === parsed.data.key)
        : (parsed.data.index ?? -1);
    const target = results[position];
    if (!target) return badRequest("SHEET_INDEX_OUT_OF_RANGE");

    // 只改人工判定：不动作答，直接覆盖并重算统计
    if (parsed.data.studentAnswer === undefined && parsed.data.note === undefined && parsed.data.verdict !== undefined) {
        results[position] = { ...results[position], verdict: parsed.data.verdict as Verdict };
        const counts = recountItems(results as Array<{ correct: boolean; verdict?: Verdict; studentAnswer: string }>);
        const updated = await prisma.reviewSheet.update({
            where: { id: sheet.id },
            data: { resultsJson: JSON.stringify(results), correctCount: counts.correctCount, missingCount: counts.missingCount },
            select: { id: true, missingCount: true, correctCount: true },
        });
        return NextResponse.json({ ok: true, item: results[position], ...updated });
    }

    // 只改归因：不动判分（判错题补/改错因）
    if (parsed.data.studentAnswer === undefined && parsed.data.note === undefined && parsed.data.verdict === undefined && parsed.data.attribution !== undefined) {
        results[position] = {
            ...target,
            attribution: { ...(target.attribution ?? {}), ...parsed.data.attribution, source: "parent" },
        };
        await prisma.reviewSheet.update({
            where: { id: sheet.id },
            data: { resultsJson: JSON.stringify(results) },
        });
        return NextResponse.json({ ok: true, item: results[position] });
    }

    // 只写备注：不动判分
    if (parsed.data.studentAnswer === undefined && parsed.data.note !== undefined) {
        results[position] = { ...target, note: parsed.data.note };
        const updated = await prisma.reviewSheet.update({
            where: { id: sheet.id },
            data: { resultsJson: JSON.stringify(results) },
            select: { id: true, missingCount: true, correctCount: true },
        });
        return NextResponse.json({ ok: true, item: results[position], ...updated });
    }

    // 与批改时同一套规则重判（含归一化）：补填后立刻反映对错，缺失数同步减少
    const studentAnswer = (parsed.data.studentAnswer ?? "").trim();
    const judged = judgeAnswer(target.answerText, studentAnswer, compareAnswerParts(target.answerText, studentAnswer));
    results[position] = {
        ...target,
        studentAnswer,
        correct: judged.correct,
        uncertain: judged.uncertain,
        reason: judged.reason,
        // 改了作答就作废之前的人工改判，交给规则重新判
        verdict: null,
    };

    if (parsed.data.note !== undefined) {
        results[position] = { ...results[position], note: parsed.data.note };
    }
    const counts = recountItems(results as Array<{ correct: boolean; verdict?: Verdict; studentAnswer: string }>);
    const updated = await prisma.reviewSheet.update({
        where: { id: sheet.id },
        data: { resultsJson: JSON.stringify(results), missingCount: counts.missingCount, correctCount: counts.correctCount },
        select: { id: true, missingCount: true, correctCount: true },
    });

    return NextResponse.json({ ok: true, item: results[position], ...updated });
});

export const DELETE = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const deleted = await prisma.reviewSheet.deleteMany({ where: { id, userId: user.id } });
    if (deleted.count === 0) return notFound("SHEET_NOT_FOUND");
    return NextResponse.json({ ok: true });
});
