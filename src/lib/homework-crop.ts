import sharp from "sharp";
import { createLogger } from "@/lib/logger";
import type { OcrLine } from "@/lib/import/label-bands";
import { parseRegion } from "@/lib/homework/paper-overlay";

export { parseRegion };

const logger = createLogger("lib:homework-crop");

export interface PaperBox {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
}

export interface PageImage {
    buf: Buffer;
    width: number;
    height: number;
    paper: PaperBox | null;
}

export interface CropRegion {
    page?: number;
    top?: number;
    bottom?: number;
    column?: "left" | "right" | "full";
    /** 相对纸面宽度的千分比 0-1000；缺省 = 整幅宽（旧数据） */
    left?: number;
    right?: number;
}

/**
 * 识别纸面边界。照片里有桌面/阴影，模型给的是「相对纸面」的百分比，
 * 必须换算成整张图的像素坐标，否则会裁到桌面。
 */
export async function detectPaperBox(pageBuf: Buffer): Promise<PaperBox | null> {
    const { data, info } = await sharp(pageBuf).grayscale().raw().toBuffer({ resolveWithObject: true });
    const W = info.width;
    const H = info.height;
    if (!W || !H) return null;

    const rowMean = new Float64Array(H);
    for (let y = 0; y < H; y++) {
        let sum = 0;
        for (let x = 0; x < W; x++) sum += data[y * W + x];
        rowMean[y] = sum / W;
    }

    const sorted = Array.from(rowMean).sort((a, b) => a - b);
    const lo = sorted[Math.floor(H * 0.05)] ?? 0;
    const hi = sorted[Math.floor(H * 0.95)] ?? 255;
    const threshold = (lo + hi) / 2;

    let top = 0;
    while (top < H && rowMean[top] < threshold) top++;
    let bottom = H - 1;
    while (bottom > top && rowMean[bottom] < threshold) bottom--;
    if (bottom - top < H * 0.2) return null;

    // 列边界只在纸面行内统计（用行阈值判列会因纸面不足全高而失败）
    const colMean = new Float64Array(W);
    for (let x = 0; x < W; x++) {
        let sum = 0;
        for (let y = top; y <= bottom; y++) sum += data[y * W + x];
        colMean[x] = sum / Math.max(1, bottom - top + 1);
    }
    const colSorted = Array.from(colMean).sort((a, b) => a - b);
    const colThreshold = ((colSorted[Math.floor(W * 0.05)] ?? 0) + (colSorted[Math.floor(W * 0.95)] ?? 255)) / 2;
    let left = 0;
    while (left < W && colMean[left] < colThreshold) left++;
    let right = W - 1;
    while (right > left && colMean[right] < colThreshold) right--;
    if (right - left < W * 0.4) {
        left = 0;
        right = W - 1;
    }

    return { top, bottom, left, right, width: W, height: H };
}

/** 解码页图 data URL（按页缓存，同一批多题只解码一次） */
export async function loadPageImage(
    pageDataUrls: string[],
    pageIndex: number,
    cache: Map<number, PageImage>
): Promise<PageImage | null> {
    const cached = cache.get(pageIndex);
    if (cached) return cached;
    const dataUrl = pageDataUrls[pageIndex];
    if (!dataUrl) return null;
    const base64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
    const buf = Buffer.from(base64, "base64");
    const meta = await sharp(buf).metadata();
    if (!meta.width || !meta.height) return null;
    const page: PageImage = { buf, width: meta.width, height: meta.height, paper: await detectPaperBox(buf) };
    cache.set(pageIndex, page);
    return page;
}

/**
 * 用整页 OCR 行框校正纸面框（v2 多模型共识：路由层兜底，不改 detectPaperBox 内部）。
 *
 * 照片光照渐变时 detectPaperBox 的全局阈值会把纸面下半截/左缘判成背景
 * （实测 sdnTB3：paper.bottom=970 而 OCR 文字一直到 0.87*H；left=190 而文字从 x=52 开始）。
 * 规则：
 * - OCR 文字行框超出纸面框 → 把纸面框扩到覆盖所有文字行（带 1% 安全边距）；
 * - 文字行都在纸面框内 → 原样返回（17:05 那张黑桌面照片的纸面框保持不动）；
 * - OCR 不可用 / 无行 → 原样返回。
 */
export function expandPaperBoxToOcr(page: PageImage, lines: OcrLine[] | null | undefined): PageImage {
    if (!page.paper || !lines || lines.length === 0) return page;
    const W = page.width;
    const H = page.height;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const line of lines) {
        const x0 = line.x * W;
        const y0 = line.y * H;
        const x1 = (line.x + line.w) * W;
        const y1 = (line.y + line.h) * H;
        if (x0 < minX) minX = x0;
        if (y0 < minY) minY = y0;
        if (x1 > maxX) maxX = x1;
        if (y1 > maxY) maxY = y1;
    }
    const p = page.paper;
    const outside = minX < p.left || minY < p.top || maxX > p.right || maxY > p.bottom;
    if (!outside) return page;
    const padX = Math.round(W * 0.01);
    const padY = Math.round(H * 0.01);
    const paper: PaperBox = {
        top: Math.max(0, Math.floor(minY - padY)),
        bottom: Math.min(H - 1, Math.ceil(maxY + padY)),
        left: Math.max(0, Math.floor(minX - padX)),
        right: Math.min(W - 1, Math.ceil(maxX + padX)),
        width: W,
        height: H,
    };
    logger.info({ before: p, after: paper }, "paper box expanded to cover OCR text");
    return { ...page, paper };
}

/**
 * 用 OCR 行的外包框修正「纸面边界」。手机照片底部常有阴影/桌面，detectPaperBox 可能把
 * 下方内容截掉（实测：1600px 高的图只认到 1260px，竖式题全落在框外，region 变成 1000+/负高度）。
 * 规则：以 OCR 内容外框为准，并把 detectPaperBox 已识别的一侧保留（取更宽松的并集）。
 */
export function paperBoxFromOcr(
    lines: { text: string; x: number; y: number; w?: number; h?: number }[],
    width: number,
    height: number,
    fallback: PaperBox | null,
): PaperBox | null {
    const valid = (lines ?? []).filter((l) => l && (l.text ?? "").trim().length > 0);
    if (valid.length < 3) return fallback;
    const top = Math.max(0, Math.min(...valid.map((l) => l.y)) - 0.012);
    const bottom = Math.min(1, Math.max(...valid.map((l) => l.y + (l.h ?? 0.02))) + 0.012);
    const left = Math.max(0, Math.min(...valid.map((l) => l.x)) - 0.01);
    const right = Math.min(1, Math.max(...valid.map((l) => l.x + (l.w ?? 0.3))) + 0.01);
    const box: PaperBox = {
        top: Math.round(top * height),
        bottom: Math.round(bottom * height),
        left: Math.round(left * width),
        right: Math.round(right * width),
        width,
        height,
    };
    if (!fallback) return box;
    return {
        top: Math.min(fallback.top, box.top),
        bottom: Math.max(fallback.bottom, box.bottom),
        left: Math.min(fallback.left, box.left),
        right: Math.max(fallback.right, box.right),
        width,
        height,
    };
}

/**
 * 把 region（0-1000，相对纸面）+ 留白换算成整图像素纵向区间 [y1, y2]（与 cropRegionToJpeg 一致）。
 * 供裁后可见性校验使用：OCR 行框（0~1 整图比例）乘 page.height 后与此区间求交。
 */
export function regionToPixelBounds(
    page: PageImage,
    region: CropRegion,
    options: { bottomPadRatio?: number; topPadRatio?: number } = {}
): { y1: number; y2: number } {
    const { bottomPadRatio = 0.12, topPadRatio = 0.025 } = options;
    const H = page.height;
    const paperTop = page.paper?.top ?? 0;
    const paperBottom = page.paper?.bottom ?? H - 1;
    const paperH = Math.max(1, paperBottom - paperTop);
    const toPixel = (percent: number) => paperTop + Math.round((percent / 1000) * paperH);

    const topPercent = typeof region.top === "number" ? region.top : 0;
    const bottomPercent = typeof region.bottom === "number" ? region.bottom : 1000;

    let y1 = Math.max(paperTop, toPixel(topPercent) - Math.round(paperH * topPadRatio));
    let y2 = Math.min(paperBottom, toPixel(bottomPercent) + Math.round(paperH * bottomPadRatio));
    if (y2 - y1 < paperH * 0.04) {
        y1 = paperTop;
        y2 = paperBottom;
    }
    return { y1, y2 };
}

/**
 * 按 region（0-1000，相对纸面）裁出题目区域：整幅宽 + 上下留白。
 * nextTopPercent 用于把下边界延到下一题顶部；bottomPadRatio 控制下方留白（选项图在题目下方）。
 */
export async function cropRegionToJpeg(
    page: PageImage,
    region: CropRegion,
    options: { nextTopPercent?: number | null; bottomPadRatio?: number; topPadRatio?: number } = {}
): Promise<Buffer | null> {
    const { nextTopPercent = null, bottomPadRatio = 0.12, topPadRatio = 0.025 } = options;
    const H = page.height;
    const paperTop = page.paper?.top ?? 0;
    const paperBottom = page.paper?.bottom ?? H - 1;
    const paperH = Math.max(1, paperBottom - paperTop);
    const toPixel = (percent: number) => paperTop + Math.round((percent / 1000) * paperH);

    const topPercent = typeof region.top === "number" ? region.top : 0;
    const bottomPercent = typeof region.bottom === "number" ? region.bottom : 1000;

    let y1 = Math.max(paperTop, toPixel(topPercent) - Math.round(paperH * topPadRatio));
    let y2 = Math.min(paperBottom, toPixel(bottomPercent) + Math.round(paperH * bottomPadRatio));
    if (nextTopPercent !== null && nextTopPercent > bottomPercent) {
        const limit = Math.min(paperBottom, toPixel(nextTopPercent) - Math.round(paperH * 0.005));
        if (limit > y2) y2 = limit;
    }
    if (y2 - y1 < paperH * 0.04) {
        y1 = paperTop;
        y2 = paperBottom;
    }

    const paperLeft = page.paper?.left ?? 0;
    const paperRight = page.paper?.right ?? page.width - 1;
    const paperW = Math.max(1, paperRight - paperLeft);
    const toPixelX = (percent: number) => paperLeft + Math.round((percent / 1000) * paperW);
    const hasHorizontal =
        typeof region.left === "number" && typeof region.right === "number" && region.right > region.left;
    const left = hasHorizontal ? Math.max(paperLeft, toPixelX(region.left as number)) : paperLeft;
    const right = hasHorizontal ? Math.min(paperRight, toPixelX(region.right as number)) : paperRight;

    try {
        return await sharp(page.buf)
            .extract({
                left,
                top: y1,
                width: Math.max(1, right - left),
                height: Math.max(1, y2 - y1),
            })
            .jpeg({ quality: 82 })
            .toBuffer();
    } catch (error) {
        logger.warn({ error, y1, y2 }, "Crop region failed");
        return null;
    }
}

/** 解析批次里的页图数组 */
export function parsePageDataUrls(imagesJson: string | null | undefined): string[] {
    try {
        const parsed = JSON.parse(imagesJson ?? "[]");
        return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
        return [];
    }
}

/**
 * 整页导出为 JPEG（D 方案：错题原图存整页而不是按上下边界裁的窄条）。
 *
 * 背景（2026-11-15 用户拍板）：模型给的 top/bottom 常估偏，裁出来缺题干；
 * 整页代价是体积大 2~4 倍，用 1200 宽 + q78 控制。
 * 2026-11-17：从 homework confirm 路由内联实现搬到这里，两边共用同一份。
 */
export async function cropPageToJpeg(
    page: PageImage,
    options: { maxWidth?: number; quality?: number } = {}
): Promise<Buffer | null> {
    const { maxWidth = 1200, quality = 78 } = options;
    const top = page.paper?.top ?? 0;
    const bottom = page.paper?.bottom ?? page.height - 1;
    const left = page.paper?.left ?? 0;
    const right = page.paper?.right ?? page.width - 1;
    try {
        return await sharp(page.buf)
            .extract({
                left,
                top,
                width: Math.max(1, right - left),
                height: Math.max(1, bottom - top + 1),
            })
            .resize({ width: maxWidth, withoutEnlargement: true })
            .jpeg({ quality })
            .toBuffer();
    } catch (error) {
        logger.warn({ error }, "Full page extract failed");
        return null;
    }
}
