import "server-only";
import { NextResponse } from "next/server";
import { badRequest, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { getAIService } from "@/lib/ai";
import type { PageUnderlineQuestion } from "@/lib/ai/underline-detect-page";

/**
 * POST /api/import/underline-detect-page
 *
 * 整页一次：对照原图，把每道题里「被画了横线」的部分补成 <u>…</u>。
 *
 * 为什么需要：PDF 文字层没有下划线（线是图形层画的），拍照 OCR 也只出纯文本，
 * 英语发音题「判断画线部分发音是否相同」的关键信息因此丢失。
 *
 * 安全阀：只在返回文本「去掉标记后与原文一致」时才采纳（见 parsePageUnderlines），
 * 模型擅自改写题干的题一律丢弃。
 */
const logger = createLogger("api:import:underline-detect-page");
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_PAGE_IMAGE_LENGTH = 8 * 1024 * 1024;
const DATA_URL = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/]+=*)$/;
const MAX_ITEMS = 20;

interface Body {
    pageImage?: string;
    items?: Array<{ key?: string; label?: string; text?: string }>;
}

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let body: Body;
    try {
        body = await req.json() as Body;
    } catch {
        return badRequest("UNDERLINE_DETECT_INVALID_INPUT");
    }
    const pageImage = body.pageImage ?? "";
    const match = pageImage.match(DATA_URL);
    if (!match) return badRequest("UNDERLINE_DETECT_INVALID_INPUT");
    if (pageImage.length > MAX_PAGE_IMAGE_LENGTH) return badRequest("UNDERLINE_DETECT_PAGE_TOO_LARGE");

    const questions: PageUnderlineQuestion[] = (body.items ?? [])
        .filter((item): item is { key: string; label?: string; text?: string } => typeof item?.key === "string" && item.key.length > 0)
        .slice(0, MAX_ITEMS)
        .map((item) => ({ key: item.key, label: item.label ?? "", text: (item.text ?? "").slice(0, 400) }));
    if (questions.length === 0) return NextResponse.json({ items: [] });

    const mimeType = match[1];
    const base64 = match[2];
    const started = Date.now();
    try {
        const ai = await getAIService({ userId: user.id, kind: "figure" });
        const results = await ai.detectUnderlinesPage(base64, mimeType, questions);
        // 只回带标记的题，省流量；没标记的题前端保持原文
        const items = results.filter((item) => /<u>/i.test(item.text)).map((item) => ({ key: item.key, text: item.text }));
        logger.info({
            userId: user.id,
            questions: questions.length,
            underlined: items.length,
            ms: Date.now() - started,
        }, "Page underline detection done");
        return NextResponse.json({ items });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message, userId: user.id }, "Page underline detection failed");
        return internalError(message.startsWith("AI_") ? message.split(":")[0] : "UNDERLINE_DETECT_FAILED");
    }
});
