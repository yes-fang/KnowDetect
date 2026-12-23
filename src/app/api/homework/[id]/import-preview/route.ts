/**
 * GET /api/homework/:id/import-preview
 *
 * 批改结果页「确认并入库」前的【错题入库核对】数据源：
 * - 对每道待入库题（未确认的 wrong / unknown）返回：
 *   - originalImageUrl + cropStatus：与 confirm 入库**完全同一条**裁切链路（buildImportCropContext）
 *   - figureStatus + figureImageUrl：整页一次 detectFigureBoxesPage 的检测结果（同步预检，不写库）
 *
 * 只读：不写 ErrorItem / 不写 OutboxEvent；用户点「确认导入」才走 POST /confirm。
 */
import { NextResponse } from "next/server";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { parsePageDataUrls } from "@/lib/homework-crop";
import { buildImportCropContext } from "@/lib/homework/import-preview";
import { getAIService } from "@/lib/ai";

const logger = createLogger("api:homework:import-preview");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

interface PreviewFigure {
    status: "ready" | "none" | "failed" | "drawing_area";
    figureImageUrl: string | null;
}

export const GET = withUser(async (_req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const batch = await prisma.homeworkBatch.findUnique({
            where: { id },
            select: { userId: true, imagesJson: true },
        });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        const candidates = await prisma.homeworkItem.findMany({
            where: { batchId: id, confirmed: false, verdict: { in: ["wrong", "unknown"] } },
            orderBy: { order: "asc" },
            select: { id: true, order: true, regionJson: true, questionText: true, groupStem: true, verdict: true, subjectKey: true },
        });
        if (candidates.length === 0) return NextResponse.json({ items: [] });

        const pageDataUrls = parsePageDataUrls(batch.imagesJson);
        const cropContext = buildImportCropContext(
            candidates.map((item) => ({ id: item.id, order: item.order, regionJson: item.regionJson })),
            pageDataUrls
        );

        // ---- 配图检测：按页分组，每页一次 detectFigureBoxesPage（与 outbox 消费者同一套模型调用 + 裁图规则） ----
        const byPage = new Map<number, typeof candidates>();
        const pageByItem = new Map<string, number>();
        for (const item of candidates) {
            let page = 0;
            try {
                page = Number((JSON.parse(item.regionJson ?? "{}") as { page?: number })?.page ?? 0) || 0;
            } catch {
                page = 0;
            }
            pageByItem.set(item.id, page);
            const list = byPage.get(page) ?? [];
            list.push(item);
            byPage.set(page, list);
        }

        const figureByItem = new Map<string, PreviewFigure>();
        for (const [pageIndex, items] of byPage) {
            const pageUrl = pageDataUrls[pageIndex];
            const failAll = () => {
                for (const item of items) figureByItem.set(item.id, { status: "failed", figureImageUrl: null });
            };
            if (!pageUrl) {
                failAll();
                continue;
            }
            try {
                const match = pageUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
                if (!match) throw new Error("page url is not a data url");
                const mimeType = match[1];
                const base64 = match[2];

                const ai = await getAIService({ userId: user.id, kind: "figure" });
                const results = await ai.detectFigureBoxesPage(
                    base64,
                    mimeType,
                    items.map((item) => ({ key: item.id, label: "", text: (item.questionText ?? "").slice(0, 120) }))
                );

                const buffer = Buffer.from(base64, "base64");
                const meta = await sharp(buffer).metadata();
                for (const item of items) {
                    const result = results.find((entry) => entry.key === item.id);
                    if (!result) {
                        figureByItem.set(item.id, { status: "failed", figureImageUrl: null });
                        continue;
                    }
                    if (!result.hasFigure || !result.box) {
                        // 空画图框/学生画的图（drawing_area / student_drawing）是作答区，不是「没检出配图」的警告
                        const hasDrawingArea = (result.visualRegions ?? []).some(
                            (region) => region.kind === "drawing_area" || region.kind === "student_drawing",
                        );
                        figureByItem.set(item.id, { status: hasDrawingArea ? "drawing_area" : "none", figureImageUrl: null });
                        continue;
                    }
                    if (!meta.width || !meta.height) {
                        figureByItem.set(item.id, { status: "failed", figureImageUrl: null });
                        continue;
                    }
                    // 与 outbox-consumer.processFigureEvents 相同的裁图规则：2% 边距 + 太小判误检
                    const padX = Math.round(meta.width * 0.02);
                    const padY = Math.round(meta.height * 0.02);
                    const left = Math.max(0, Math.round(result.box.x * meta.width) - padX);
                    const top = Math.max(0, Math.round(result.box.y * meta.height) - padY);
                    const right = Math.min(meta.width, Math.round((result.box.x + result.box.w) * meta.width) + padX);
                    const bottom = Math.min(meta.height, Math.round((result.box.y + result.box.h) * meta.height) + padY);
                    if (right - left < meta.width * 0.05 || bottom - top < meta.height * 0.02) {
                        figureByItem.set(item.id, { status: "none", figureImageUrl: null });
                        continue;
                    }
                    const figure = await sharp(buffer)
                        .extract({ left, top, width: right - left, height: bottom - top })
                        .jpeg({ quality: 90 })
                        .toBuffer();
                    figureByItem.set(item.id, {
                        status: "ready",
                        figureImageUrl: `data:image/jpeg;base64,${figure.toString("base64")}`,
                    });
                }
            } catch (error) {
                logger.warn({ error, pageIndex }, "import-preview: figure detection failed");
                failAll();
            }
        }

        // ---- 原题图裁切（与 confirm 同一份逻辑） ----
        const items = [];
        for (const item of candidates) {
            const { url: originalImageUrl, cropStatus } = await cropContext.cropFor({
                id: item.id,
                order: item.order,
                regionJson: item.regionJson,
            });
            const fig = figureByItem.get(item.id) ?? { status: "failed" as const, figureImageUrl: null };
            items.push({
                itemId: item.id,
                order: item.order,
                questionText: item.questionText,
                groupStem: item.groupStem,
                verdict: item.verdict,
                subjectKey: item.subjectKey,
                cropStatus,
                originalImageUrl,
                figureStatus: fig.status,
                figureImageUrl: fig.figureImageUrl,
                pageIndex: pageByItem.get(item.id) ?? 0,
                regionJson: item.regionJson,
            });
        }

        return NextResponse.json({ items });
    } catch (error) {
        logger.error({ error }, "Error building import preview");
        return internalError("Failed to build import preview");
    }
});