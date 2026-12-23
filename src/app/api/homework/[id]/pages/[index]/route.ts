import { NextResponse } from "next/server";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { parsePageDataUrls } from "@/lib/homework-crop";

const logger = createLogger("api:homework:page-image");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; index: string }> };

/**
 * GET /api/homework/:id/pages/:index?w=1200
 * 返回整页原图（作业帮式批改结果页要在原卷照片上叠题号框）。
 * 详情 JSON 不内联 data URL（平均 2MB），改由浏览器直接缓存这张图。
 * regionJson 的 top/bottom 是「相对纸面」的千分比，前端按 pageBoxes 里的纸面框换算。
 */
export const GET = withUser(async (req, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id, index } = await params;
        const pageIndex = Number(index);
        if (!Number.isInteger(pageIndex) || pageIndex < 0) return notFound("Page not found");

        const batch = await prisma.homeworkBatch.findUnique({
            where: { id },
            select: { userId: true, imagesJson: true },
        });
        if (!batch || batch.userId !== user.id) return notFound("Batch not found");

        const pages = parsePageDataUrls(batch.imagesJson);
        const dataUrl = pages[pageIndex];
        if (!dataUrl) return notFound("Page not found");

        const base64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
        let buf: Buffer = Buffer.from(base64, "base64");

        const targetWidth = Number(new URL(req.url).searchParams.get("w") ?? 0);
        if (Number.isFinite(targetWidth) && targetWidth >= 320) {
            const meta = await sharp(buf).metadata();
            if (meta.width && meta.width > targetWidth) {
                buf = await sharp(buf).resize({ width: Math.min(2000, targetWidth), withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
            }
        }

        return new NextResponse(new Uint8Array(buf), {
            headers: {
                "Content-Type": "image/jpeg",
                // 页图在批次生命周期内不变，浏览器可长期缓存（私密内容不进共享缓存）
                "Cache-Control": "private, max-age=86400, immutable",
            },
        });
    } catch (error) {
        logger.error({ error: String(error) }, "page image failed");
        return internalError("Page image failed");
    }
});