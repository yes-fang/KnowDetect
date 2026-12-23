import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { notFound, badRequest, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:error-items:figure-detect");

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/error-items/:id/figure-detect
 * 只让 AI 判断「配图在图的哪个区域」，返回归一化坐标；
 * 裁切由前端按原图分辨率完成，保证几何关系与原题一致。
 */
export const POST = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: { userId: true, originalImageUrl: true },
        });
        if (!item || item.userId !== user.id) return notFound("Item not found");

        const match = item.originalImageUrl?.match(/^data:([^;]+);base64,([\s\S]+)$/);
        if (!match) return badRequest("NO_ORIGINAL_IMAGE");

        const ai = await getAIService({ userId: user.id, kind: "figure" });
        const result = await ai.detectFigureBox(match[2], match[1]);

        logger.info({ errorItemId: id, hasFigure: result.hasFigure, box: result.box }, "Figure box detected");
        return NextResponse.json(result);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, "Error detecting figure box");
        return internalError(message.startsWith("AI_") ? message.split(":")[0] : "Failed to detect figure box");
    }
});