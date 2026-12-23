import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notFound } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { readBatchPage } from "@/lib/import/batch-pdf";

/**
 * GET /api/import-batches/:id/pages/:page
 *
 * 多题录入页左侧预览用：返回该批次原始 PDF 的第 N 页（JPEG）。
 * 首次请求用 Ghostscript 渲染并缓存，之后直接读缓存。
 */
type RouteContext = { params: Promise<{ id: string; page: string }> };

export const dynamic = "force-dynamic";

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id, page } = await params;
    const pageNumber = Number(page);
    if (!Number.isInteger(pageNumber) || pageNumber < 1) return notFound("PAGE_NOT_FOUND");

    const batch = await prisma.importBatch.findFirst({
        where: { id, userId: user.id },
        select: { id: true },
    });
    if (!batch) return notFound("IMPORT_BATCH_NOT_FOUND");

    const image = await readBatchPage(id, pageNumber);
    if (!image) return notFound("PAGE_NOT_FOUND");

    return new NextResponse(new Uint8Array(image), {
        headers: {
            "Content-Type": "image/jpeg",
            // 页图内容固定，浏览器可长期缓存
            "Cache-Control": "private, max-age=86400",
        },
    });
});