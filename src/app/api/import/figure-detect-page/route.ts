import "server-only";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { badRequest, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { getAIService } from "@/lib/ai";
import type { PageFigureQuestion } from "@/lib/ai/figure-detect-page";

/**
 * POST /api/import/figure-detect-page
 *
 * 整页一次调用：判断该页每道题有没有配图、图在整页的哪个位置，
 * 并直接裁好返回（data URL），前端只管贴到题目上。
 *
 * 为什么要整页一次：一页 6 题就是 6 次调用，而且模型看不到整页版面，
 * 「如图」指哪个图容易猜错；整页一次能看到相邻题与排版截断（图可能画在题号上方）。
 */
const logger = createLogger("api:import:figure-detect-page");
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_PAGE_IMAGE_LENGTH = 8 * 1024 * 1024;
const DATA_URL = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/]+=*)$/;
const MAX_ITEMS = 20;
/** 裁出来的配图最小高度（占页高比例），太小判定失败 */
const MIN_BOX_HEIGHT_RATIO = 0.02;
/** 框外扩比例：模型给的框常贴太紧，把图边缘（字母/标注）切掉 */
const BOX_PADDING_RATIO = 0.02;
/** 误检过滤：宽度占页宽比例下限（细条多为下划线/污渍） */
const MIN_BOX_WIDTH_RATIO = 0.05;

interface Body {
    pageImage?: string;
    items?: Array<{ key?: string; label?: string; text?: string }>;
}

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let body: Body;
    try {
        body = await req.json() as Body;
    } catch {
        return badRequest("FIGURE_DETECT_INVALID_INPUT");
    }
    const pageImage = body.pageImage ?? "";
    const match = pageImage.match(DATA_URL);
    if (!match) return badRequest("FIGURE_DETECT_INVALID_INPUT");
    if (pageImage.length > MAX_PAGE_IMAGE_LENGTH) return badRequest("FIGURE_DETECT_PAGE_TOO_LARGE");

    const questions: PageFigureQuestion[] = (body.items ?? [])
        .filter((item): item is { key: string; label?: string; text?: string } => typeof item?.key === "string" && item.key.length > 0)
        .slice(0, MAX_ITEMS)
        .map((item) => ({ key: item.key, label: item.label ?? "", text: (item.text ?? "").slice(0, 120) }));
    if (questions.length === 0) return NextResponse.json({ items: [] });

    const mimeType = match[1];
    const base64 = match[2];
    const started = Date.now();
    try {
        const ai = await getAIService({ userId: user.id, kind: "figure" });
        const results = await ai.detectFigureBoxesPage(base64, mimeType, questions);

        const buffer = Buffer.from(base64, "base64");
        const meta = await sharp(buffer).metadata();
        const pageWidth = meta.width ?? 0;
        const pageHeight = meta.height ?? 0;

        const items: Array<{ key: string; figureImage: string | null; box: unknown }> = [];
        for (const result of results) {
            if (!result.hasFigure || !result.box || pageWidth === 0 || pageHeight === 0) {
                items.push({ key: result.key, figureImage: null, box: null });
                continue;
            }
            // 外扩一小圈，避免把图边缘的字母/标注切掉（再夹回页内）
            const padX = Math.round(BOX_PADDING_RATIO * pageWidth);
            const padY = Math.round(BOX_PADDING_RATIO * pageHeight);
            const left = Math.max(0, Math.round(result.box.x * pageWidth) - padX);
            const top = Math.max(0, Math.round(result.box.y * pageHeight) - padY);
            const right = Math.min(pageWidth, Math.round((result.box.x + result.box.w) * pageWidth) + padX);
            const bottom = Math.min(pageHeight, Math.round((result.box.y + result.box.h) * pageHeight) + padY);
            const width = right - left;
            const height = bottom - top;
            if (width < pageWidth * MIN_BOX_WIDTH_RATIO || height < pageHeight * MIN_BOX_HEIGHT_RATIO) {
                items.push({ key: result.key, figureImage: null, box: result.box });
                continue;
            }
            try {
                // 不做自动去白边：实测 trim 会把「拼好的多图」当成白边裁掉（第3题四个小图只剩两个），
                // 也可能把图形边缘切掉。误检的图交给校对页「删除配图」一键处理。
                const crop = await sharp(buffer)
                    .extract({ left, top, width, height })
                    .jpeg({ quality: 90 })
                    .toBuffer();
                items.push({ key: result.key, figureImage: `data:image/jpeg;base64,${crop.toString("base64")}`, box: result.box });
            } catch (error) {
                logger.warn({ error, key: result.key }, "Figure crop failed");
                items.push({ key: result.key, figureImage: null, box: result.box });
            }
        }

        logger.info({
            userId: user.id,
            questions: questions.length,
            withFigure: items.filter((item) => item.figureImage).length,
            ms: Date.now() - started,
        }, "Page figure detection done");
        return NextResponse.json({ items });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message, userId: user.id }, "Page figure detection failed");
        return internalError(message.startsWith("AI_") ? message.split(":")[0] : "FIGURE_DETECT_FAILED");
    }
});