import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, badRequest, internalError } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/review/sheets/:id/boxes?page=n
 * 给复习单「原卷预览」画题框：对当前页做本地 OCR（8805），按每道题的题干锚点行定位，
 * 返回每个 result key 对应的归一化框 {x,y,w,h}（0~1，相对整页图片）。
 * 不落库：OCR 一次 ~1 秒，前端按页缓存即可。
 */
const logger = createLogger("api:review:sheets:boxes");
const OCR_URL = process.env.OCR_URL ?? "http://127.0.0.1:8805/ocr";
/** 页级缓存：OCR 一页要 7~9 秒，同一页只算一次（重启清空；result 变了由 key 里的版本兜底） */
const boxCache = new Map<string, { boxes: Record<string, { x: number; y: number; w: number; h: number }>; at: number }>();
const CACHE_TTL = 30 * 60 * 1000;

interface OcrLine { text: string; x: number; y: number; w: number; h: number }

function norm(text: string): string {
    return (text ?? "").replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, "");
}

/** 题干开头（去掉题号/前缀后的前 8 个字）用于在 OCR 行里找锚点 */
function stemProbe(questionText: string): string {
    const plain = (questionText ?? "").replace(/\[([^\]\n]+)\]\(#center\)/g, "$1").replace(/\*\*/g, "");
    const stripped = plain.replace(/^\s*(第\s*\d+\s*题|\d+\s*[.、．)）]|[（(]\s*\d+\s*[）)]|[一二三四五六七八九十]+\s*[、.．])\s*/g, "");
    return norm(stripped).slice(0, 8);
}

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const url = new URL(req.url);
    const page = Number(url.searchParams.get("page") ?? "0");
    if (!Number.isFinite(page) || page < 0) return badRequest("BAD_PAGE");

    const sheet = await prisma.reviewSheet.findFirst({ where: { id, userId: user.id }, select: { resultsJson: true } });
    if (!sheet) return notFound("SHEET_NOT_FOUND");
    const pageRow = await prisma.reviewSheetPage.findFirst({
        where: { sheetId: id, pageIndex: page },
        select: { imageData: true },
    });
    if (!pageRow) return notFound("PAGE_NOT_FOUND");

    let results: Array<{ key?: string; pageIndex?: number; questionText?: string }> = [];
    try {
        results = JSON.parse(sheet.resultsJson) as typeof results;
    } catch {
        results = [];
    }
    const pageItems = results
        .map((item, index) => ({ item, key: item.key ?? `${item.pageIndex ?? 0}-${index}` }))
        .filter(({ item }) => (item.pageIndex ?? 0) === page);
    if (pageItems.length === 0) return NextResponse.json({ boxes: {} });

    const cacheKey = `${id}:${page}:${pageItems.length}:${pageItems[0].key}`;
    const cached = boxCache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL) {
        return NextResponse.json({ boxes: cached.boxes, cached: true });
    }

    try {
        const base64 = (pageRow.imageData ?? "").replace(/^data:[^;]+;base64,/, "");
        const res = await fetch(OCR_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: base64 }),
            signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) return internalError("OCR_FAILED");
        const data = (await res.json()) as { lines?: OcrLine[] };
        const lines = (data.lines ?? []).filter((line) => line.text && Number.isFinite(line.y));
        lines.sort((a, b) => a.y - b.y);
        const gramsOf = (text: string) => {
            const set = new Set<string>();
            for (let i = 0; i + 1 < text.length; i += 1) set.add(text.slice(i, i + 2));
            return set;
        };
        const lineNorms = lines.map((line) => {
            const n = norm(line.text);
            return { line, n, grams: gramsOf(n) };
        });

        // 逐题找题干锚点行（从上一题的锚点之后开始找，保证顺序）
        // 精确包含优先；对不上就比字二元组覆盖率（OCR 常把 Daming 认成 DaHing、漏字）
        const anchors: Array<{ y: number; h: number } | null> = [];
        let cursorY = -1;
        for (const { item } of pageItems) {
            const probe = stemProbe(item.questionText ?? "");
            let hit: { y: number; h: number } | null = null;
            if (probe.length >= 4) {
                const prefix6 = probe.slice(0, 6);
                const prefix4 = probe.slice(0, 4);
                const probeGrams = gramsOf(probe);
                let bestScore = 0;
                for (const { line, n, grams } of lineNorms) {
                    if (line.y <= cursorY + 0.002) continue;
                    if (n.length < 4) continue;
                    if (n.includes(prefix6) || n.includes(prefix4)) {
                        hit = { y: line.y, h: line.h };
                        break;
                    }
                    let inter = 0;
                    for (const g of probeGrams) if (grams.has(g)) inter += 1;
                    const score = inter / Math.max(1, Math.min(probeGrams.size, grams.size));
                    if (score > bestScore && score >= 0.5) {
                        bestScore = score;
                        hit = { y: line.y, h: line.h };
                    }
                }
            }
            anchors.push(hit);
            if (hit) cursorY = hit.y;
        }

        const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {};
        const topBound = 0.02;
        const bottomBound = 0.985;
        for (let i = 0; i < pageItems.length; i += 1) {
            const start = anchors[i]?.y;
            if (start === undefined) continue;
            let end: number | null = null;
            for (let j = i + 1; j < pageItems.length; j += 1) {
                if (anchors[j]) { end = anchors[j]!.y - 0.006; break; }
            }
            const top = Math.max(topBound, start - 0.008);
            const bottom = Math.min(bottomBound, end ?? bottomBound);
            if (bottom <= top) continue;
            boxes[pageItems[i].key] = { x: 0.02, y: Number(top.toFixed(4)), w: 0.96, h: Number((bottom - top).toFixed(4)) };
        }
        boxCache.set(cacheKey, { boxes, at: Date.now() });
        logger.info({ sheetId: id, page, items: pageItems.length, boxes: Object.keys(boxes).length }, "复习单题框已生成");
        return NextResponse.json({ boxes });
    } catch (error) {
        logger.warn({ error, sheetId: id, page }, "复习单题框生成失败");
        return internalError("BOXES_FAILED");
    }
});
