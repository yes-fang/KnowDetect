import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

/** GET /api/review/sheets/:id/image — 原图（超期清理后返回 404） */
type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const pageParam = new URL(_req.url).searchParams.get("page");
    const pageIndex = pageParam === null ? 0 : Number(pageParam);

    // 优先取多页表；老数据回落到 ReviewSheet.imageData（单页）
    const page = await prisma.reviewSheetPage.findFirst({
        where: { sheetId: id, pageIndex, sheet: { userId: user.id } },
        select: { imageData: true, imageMime: true },
    });
    const sheet = page ?? await prisma.reviewSheet.findFirst({
        where: { id, userId: user.id },
        select: { imageData: true, imageMime: true },
    });
    if (!sheet || !sheet.imageData) return notFound("SHEET_IMAGE_NOT_FOUND");

    const comma = sheet.imageData.indexOf(",");
    const base64 = comma >= 0 ? sheet.imageData.slice(comma + 1) : sheet.imageData;
    return new Response(Buffer.from(base64, "base64"), {
        headers: { "Content-Type": sheet.imageMime || "image/jpeg", "Cache-Control": "private, max-age=86400" },
    });
});
