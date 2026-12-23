import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

/**
 * POST /api/review/knowledge/print/snapshot
 * body: { quota: number, questions: [{ id: string, knowledgePoint: string }] }
 *
 * 在用户**点击打印**的那一刻把题清单固化成快照（含标准答案，只存服务端）。
 * 批改时按这份快照问 AI，不再用「上传那天重算的今日知识点」——
 * 复习单常「今天打印、隔天做完上传」，重算会漏掉纸上的题（2026-12-12：5 题只认 2 题）。
 *
 * 为什么不在打印页加载时生成：用户可能只是打开看一眼不打印，
 * 那样会生成一张没用过的快照，下次上传旧纸时反而被错误匹配。
 */
const logger = createLogger("api:review:knowledge:print-snapshot");

const bodySchema = z.object({
    quota: z.number().int().min(1).max(10).default(5),
    questions: z
        .array(
            z.object({
                id: z.string().min(1),
                knowledgePoint: z.string().min(1),
            }),
        )
        .max(400),
});

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let payload: unknown;
    try {
        payload = await req.json();
    } catch {
        return badRequest("INVALID_JSON");
    }
    const parsed = bodySchema.safeParse(payload);
    if (!parsed.success) return badRequest("INVALID_BODY");

    const { quota, questions } = parsed.data;
    if (questions.length === 0) {
        return NextResponse.json({ ok: true, printSheetId: null, count: 0 });
    }

    try {
        // 按 id 取标准答案：答案只进快照，绝不进打印接口的返回体
        const rows = await prisma.errorItem.findMany({
            where: { id: { in: questions.map((question) => question.id) }, userId: user.id },
            select: { id: true, questionText: true, answerText: true },
        });
        const byId = new Map<string, { id: string; questionText: string | null; answerText: string | null }>(
            rows.map((row) => [row.id, row]),
        );
        // 按场复习（session）的题 id 是 ReviewItem id：从快照里取题干/答案兜底
        const missing = questions.map((q) => q.id).filter((id) => !byId.has(id));
        if (missing.length > 0) {
            const reviewItems = await prisma.reviewItem.findMany({
                where: { id: { in: missing }, session: { userId: user.id } },
                select: { id: true, snapshotJson: true },
            });
            for (const it of reviewItems) {
                try {
                    const snap = JSON.parse(it.snapshotJson) as { questionText?: string; answerText?: string };
                    byId.set(it.id, { id: it.id, questionText: snap.questionText ?? "", answerText: snap.answerText ?? "" });
                } catch {
                    /* ignore */
                }
            }
        }

        const items: { label: string; knowledgePoint: string; questionText: string; answerText: string }[] = [];
        const seenStems = new Set<string>();
        for (const question of questions) {
            const row = byId.get(question.id);
            if (!row) continue;
            const key = (row.questionText ?? "").replace(/\s+/g, "").slice(0, 120);
            if (key && seenStems.has(key)) continue; // 同一题挂两个知识点时只批一次
            if (key) seenStems.add(key);
            items.push({
                label: `${items.length + 1}`,
                knowledgePoint: question.knowledgePoint,
                questionText: row.questionText ?? "",
                answerText: row.answerText ?? "",
            });
        }

        if (items.length === 0) {
            return NextResponse.json({ ok: true, printSheetId: null, count: 0 });
        }

        const itemsJson = JSON.stringify(items);
        // 幂等：24h 内同一份清单（打开页面时自动建 + 点打印又建）复用同一条快照
        const same = await prisma.reviewPrintSheet.findFirst({
            where: { userId: user.id, itemsJson, createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } },
            select: { id: true },
            orderBy: { createdAt: "desc" },
        });
        if (same) {
            return NextResponse.json({ ok: true, printSheetId: same.id, count: items.length, reused: true });
        }
        const created = await prisma.reviewPrintSheet.create({
            data: { userId: user.id, quota, itemsJson },
            select: { id: true },
        });

        logger.info({ userId: user.id, printSheetId: created.id, count: items.length }, "打印单快照已生成");
        return NextResponse.json({ ok: true, printSheetId: created.id, count: items.length });
    } catch (error) {
        logger.error({ error }, "打印单快照生成失败");
        return internalError("PRINT_SNAPSHOT_FAILED");
    }
});