import { NextResponse } from "next/server";
import { existsSync, readFileSync } from "node:fs";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/bank/questions/:id/page
 *
 * 返回这道题所在的「原页图」（教辅批量导入时渲染出来的 pNNN.jpg）。
 * 用途：题目详情页的「选项图 · 手工框选」需要一张可拖拽的原图。
 *
 * 注意：BankQuestion.sourceImageUrl 在批量导入里是空的（0/2334），
 * 原页图实际存在 bank-import/<importJobId>/p{pageIndex+1}.jpg。
 */
const logger = createLogger("api:bank:question:page");
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const PAGE_DIR = "/path/to/knowdetect-app/data/bank-import";

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const question = await prisma.bankQuestion.findFirst({
            where: { id, userId: user.id },
            select: { importJobId: true, pageIndex: true },
        });
        if (!question?.importJobId) return notFound("NO_PAGE_IMAGE");

        const pageNo = (question.pageIndex ?? 0) + 1;
        const file = `${PAGE_DIR}/${question.importJobId}/p${String(pageNo).padStart(3, "0")}.jpg`;
        if (!existsSync(file)) return notFound("NO_PAGE_IMAGE");

        const buf = readFileSync(file);
        return new NextResponse(new Uint8Array(buf), {
            headers: {
                "Content-Type": "image/jpeg",
                "Cache-Control": "private, max-age=86400",
            },
        });
    } catch (error) {
        logger.error({ error }, "serve question page image failed");
        return internalError("PAGE_IMAGE_FAILED");
    }
});
