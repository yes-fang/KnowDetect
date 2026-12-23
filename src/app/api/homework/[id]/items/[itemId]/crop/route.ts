import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import {
    cropRegionToJpeg,
    loadPageImage,
    parsePageDataUrls,
    parseRegion,
    type PageImage,
} from "@/lib/homework-crop";

const logger = createLogger("api:homework:item-crop");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; itemId: string }> };

/**
 * GET /api/homework/:id/items/:itemId/crop
 * 返回该题的原图裁切（含学生笔迹与选项），供「原图」按钮查看。
 * 同一大题的相邻小题共用一块区域（与入库时的裁图一致）。
 */
export const GET = withUser(async (req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id, itemId } = await params;
        const fullPage = new URL(req.url).searchParams.get("full") === "1";
        const batch = await prisma.homeworkBatch.findUnique({
            where: { id },
            select: { userId: true, imagesJson: true },
        });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        const items = await prisma.homeworkItem.findMany({
            where: { batchId: id },
            select: { id: true, regionJson: true, order: true },
            orderBy: { order: "asc" },
        });
        const target = items.find((row) => row.id === itemId);
        if (!target) return notFound("Item not found");

        const pages = parsePageDataUrls(batch.imagesJson);
        if (pages.length === 0) return notFound("No page image");

        // 组装区间序列（同一页、按 top 排序），用于找「下一题顶部」和合并同大题
        const bands = items
            .map((item) => {
                const region = parseRegion(item.regionJson);
                return { id: item.id, page: region.page ?? 0, top: region.top ?? null, bottom: region.bottom ?? null };
            })
            .filter((band) => band.top !== null && band.bottom !== null)
            .sort((a, b) => (a.page - b.page) || ((a.top ?? 0) - (b.top ?? 0)));

        const targetRegion = parseRegion(target.regionJson);
        const targetPage = targetRegion.page ?? 0;

        // 合并成「大题块」：相邻区间间隔 < 2.5%（25/1000）视为同一块
        // 只合并「起点相同的同一大题小题」，不再链式合并——
        // 模型给出的区间常有重叠（如 5/6/7 同一大题共用 410-520），
        // 链式合并会把整页并成一块，导致「原图」显示全页。
        let blockTop = targetRegion.top ?? null;
        let blockBottom = targetRegion.bottom ?? null;
        const sameStart = bands.filter(
            (band) => band.page === targetPage && (band.top ?? 0) === (targetRegion.top ?? 0),
        );
        if (sameStart.length > 0) {
            blockTop = Math.min(...sameStart.map((band) => band.top ?? 0));
            blockBottom = Math.max(...sameStart.map((band) => band.bottom ?? 0));
        }

        const cache = new Map<number, PageImage>();
        const page = await loadPageImage(pages, targetPage, cache);
        if (!page) return notFound("Page image unreadable");

        const jpeg = await cropRegionToJpeg(
            page,
            fullPage
                ? { page: targetPage, top: 0, bottom: 1000 }
                : { page: targetPage, top: blockTop ?? undefined, bottom: blockBottom ?? undefined },
            fullPage ? { bottomPadRatio: 0, topPadRatio: 0 } : {},
        );
        if (!jpeg) return internalError("Crop failed");

        return new NextResponse(new Uint8Array(jpeg), {
            headers: {
                "Content-Type": "image/jpeg",
                "Cache-Control": "private, max-age=300",
            },
        });
    } catch (error) {
        logger.error({ error }, "Error cropping homework item");
        return internalError("Failed to crop homework item");
    }
});