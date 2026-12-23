import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { notFound, badRequest, internalError, taskAlreadyRunning } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { describeQuestion, findRunningTask, reserveBackgroundTask, runReservedTask } from "@/lib/background-tasks";
import { serializeWrite } from "@/lib/db-write-queue";
import { consumeAiQuota } from "@/lib/ai-quota";
import { withRecoverableResponse } from "@/lib/recoverable-response";
import { figureColumnsFrom, replaceAiFigures, resolveFigures } from "@/lib/question/figures";

const logger = createLogger('api:error-items:figure');

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/error-items/:id/figure
 * 用原题图片让 AI 重新判断是否有配图，并重绘 SVG 配图后保存
 */
async function handlePost(
    _req: Request,
    { user, params }: RouteContext & AuthenticatedContext
) {
    const { id } = await params;

    try {
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: {
                userId: true,
                shortId: true,
                originalImageUrl: true,
                questionText: true,
                // 重绘只替换「AI 绘制的那张」，所以要把现有配图整组读出来
                figuresJson: true,
                figureImageUrl: true,
                figureSvg: true,
                figureScale: true,
                figureAlign: true,
            },
        });
        if (!item || item.userId !== user.id) {
            return notFound("Item not found");
        }

        // 原图以 data URL 保存；文字录入的题目没有原图，无法重绘
        const match = item.originalImageUrl?.match(/^data:([^;]+);base64,([\s\S]+)$/);
        if (!match) {
            return badRequest("NO_ORIGINAL_IMAGE");
        }

        // 按目标防重复：同一错题同一时刻只允许一个「重绘配图」任务（reserve 失败返回 409，不扣额度、不调用 AI）
        const target = `error-item:${id}:figure`;
        const handle = reserveBackgroundTask({
            userId: user.id,
            kind: 'figure',
            subject: describeQuestion(item),
            link: `/error-items/${id}`,
            target,
        });
        if (!handle) {
            return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: '', kind: 'figure', startedAt: '', target });
        }

        const limited = await serializeWrite(() => consumeAiQuota(user, 'figure'));
        if (limited) {
            handle.cancel();
            return limited;
        }

        const updated = await runReservedTask(handle, async () => {
            const ai = await getAIService({ userId: user.id, kind: 'figure' });
            const figure = await ai.generateFigureSvg(match[2], match[1], item.questionText);
            // 用户拍板（2026-11-20）：只替换原来 AI 绘制的那张，裁切图保留；
            // 原来没有 AI 图就追加。写库走唯一出口 figureColumnsFrom（多图 + 单图回写 + hasFigure）。
            const current = resolveFigures({
                figuresJson: item.figuresJson,
                figureImageUrl: item.figureImageUrl,
                figureSvg: item.figureSvg,
                figureScale: item.figureScale,
                figureAlign: item.figureAlign,
            });
            const next = replaceAiFigures(current, figure.hasFigure ? figure.figureSvg : null);
            return prisma.errorItem.update({
                where: { id },
                data: figureColumnsFrom(next),
                select: {
                    hasFigure: true,
                    figureSvg: true,
                    figuresJson: true,
                    figureImageUrl: true,
                    figureScale: true,
                    figureAlign: true,
                },
            });
        });

        logger.info({ errorItemId: id, hasFigure: updated.hasFigure, svgLength: updated.figureSvg?.length ?? 0 }, 'Figure regenerated');
        return NextResponse.json(updated);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, 'Error regenerating figure');
        // AI 错误码交给前端映射为提示文案
        return internalError(message.startsWith('AI_') ? message.split(':')[0] : "Failed to regenerate figure");
    }
}

/** 耗时 AI 请求：浏览器中断连接后，前端可通过 /api/requests/:id 取回响应 */
export const POST = withRecoverableResponse(withUser(handlePost));
