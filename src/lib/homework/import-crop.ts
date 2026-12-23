/**
 * 批改错题入库前的「原图裁切」公共逻辑（confirm 路由与入库预览接口共用）。
 *
 * 为什么抽出来：confirm 入库用的 cropQuestionImage 曾是 confirm/route.ts 的私有函数，
 * 「入库预览」要看到**和入库后一模一样**的裁切结果（含 cropStatus），
 * 两边必须走同一份代码，否则预览说按题裁好、入库却回退整页，用户没法提前发现
 * sdnTB3 那种「切图残缺 / 配图丢失」的问题。
 *
 * 裁切策略（v2 多模型共识，2026-12-16）：
 * - 纸面框 OCR 兜底（expandPaperBoxToOcr）：光照渐变照片 detectPaperBox 会切掉纸面下半截
 * - OCR 题号定位（labelBand）：用题号行的真实位置覆盖模型 BAND（模型 BAND 常偏短）
 * - 裁后完整性校验：区间内须有 OCR 文字行、不得越过下一题题号行 → 否则 FALLBACK 回退整页
 * - 无题号定位时回退到模型 BAND（自带 2.5% 上留白 / 12% 下留白）
 * - 贴邻检测：本题 band 底与下一题题号 gap < 1.2% 页高 → 无法可靠定界 → FALLBACK 整页
 */
import sharp from "sharp";
import { createLogger } from "@/lib/logger";
import type { OcrLine } from "@/lib/import/label-bands";
import {
    cropPageToJpeg,
    cropRegionToJpeg,
    expandPaperBoxToOcr,
    loadPageImage,
    parseRegion,
    regionToPixelBounds,
    type PageImage,
} from "@/lib/homework-crop";

const logger = createLogger("homework:import-crop");

export interface ImportCropOptions {
    pageDataUrls: string[];
    /** 区间 JSON；通常传「大题块合并后的 region」 */
    regionJson: string | null;
    /** 页图缓存（同批多条共享） */
    cache: Map<number, PageImage>;
    /** 裁图结果缓存（同批多条共享，key=page:top:bottom） */
    cropCache?: Map<string, string>;
    /** 每页一次 OCR（返回 null 表示 OCR 不可用，跳过可见性校验） */
    ocrForPage?: (pageIndex: number) => Promise<OcrLine[] | null>;
    /** OCR 题号带（y/height/nextY 相对整页 0~1）；null = 无题号定位，走模型 BAND */
    labelBand?: { y: number; height: number; nextY: number | null } | null;
}

export interface ImportCropResult {
    url: string;
    cropStatus: string | null;
}

/**
 * 导出该题入库后的原图（与 confirm/route.ts 完全一致）：
 * 同一个字段 originalImageUrl / cropStatus，预览看到什么，入库就是什么。
 */
export async function cropQuestionImageForImport({
    pageDataUrls,
    regionJson,
    cache,
    cropCache,
    ocrForPage,
    labelBand,
}: ImportCropOptions): Promise<ImportCropResult> {
    const region = parseRegion(regionJson);
    const pageIndex = typeof region.page === "number" ? region.page : 0;

    const cacheKey = `${pageIndex}:${region.top ?? 0}:${region.bottom ?? 1000}:${region.left ?? ""}:${region.right ?? ""}:${labelBand ? `${labelBand.y}:${labelBand.height}` : ""}`;
    const memo = cropCache?.get(cacheKey);
    if (memo) return JSON.parse(memo) as ImportCropResult;

    const rawPage = await loadPageImage(pageDataUrls, pageIndex, cache);
    if (!rawPage) return { url: pageDataUrls[pageIndex] ?? "", cropStatus: "FALLBACK" };
    const lines = ocrForPage ? await ocrForPage(pageIndex).catch(() => null) : null;
    // 纸面框 OCR 兜底：OCR 文字行超出纸面框 → 扩框（17:05 那张黑桌面照片框不变）
    const page = expandPaperBoxToOcr(rawPage, lines);

    let effectiveRegion = region;
    let padOptions: { topPadRatio?: number; bottomPadRatio?: number } = {};
    let hasRegion = typeof region.top === "number" && typeof region.bottom === "number";
    if (labelBand && page.paper) {
        // OCR 题号行坐标是整图 0~1 → 换算成相对纸面的 0-1000（band 已自带 TOP_PAD/BOTTOM_PAD，不再加留白）
        const paperTop = page.paper.top;
        const paperH = Math.max(1, page.paper.bottom - paperTop);
        const topPx = labelBand.y * page.height;
        const bottomPx = (labelBand.y + labelBand.height) * page.height;
        effectiveRegion = {
            page: pageIndex,
            top: ((topPx - paperTop) / paperH) * 1000,
            bottom: ((bottomPx - paperTop) / paperH) * 1000,
            // 双栏页的横向栏界来自 region（题号带只给纵向），必须原样保留
            ...(region.left !== undefined && region.right !== undefined
                ? { left: region.left, right: region.right, column: region.column }
                : {}),
        };
        padOptions = { topPadRatio: 0, bottomPadRatio: 0 };
        hasRegion = true;

        // 贴邻检测（sdnTB3 实测）：本题内容底（图底 392px）与下一题题号（390px）几乎重叠，
        // 裁到图完整必带进下一题、裁到题号前必切图 → 无法可靠定界 → 回退整页。
        // 阈值 1.2% 页高 ≈ 19px@1600：小于它表示内容被压在本题 band 与下一题之间，无安全空间。
        if (labelBand.nextY != null) {
            const gapPx = (labelBand.nextY - (labelBand.y + labelBand.height)) * page.height;
            if (gapPx >= 0 && gapPx < page.height * 0.012) {
                logger.warn({ ...labelBand, gapPx, pageIndex }, "import-crop: label band abuts next question, FALLBACK to full page");
                const fallbackFull = await cropPageToJpeg(page);
                if (fallbackFull) {
                    const fullUrl = `data:image/jpeg;base64,${fallbackFull.toString("base64")}`;
                    cropCache?.set(cacheKey, JSON.stringify({ url: fullUrl, cropStatus: "FALLBACK" }));
                    return { url: fullUrl, cropStatus: "FALLBACK" };
                }
            }
        }
    }

    let buf = hasRegion ? await cropRegionToJpeg(page, effectiveRegion, padOptions) : null;
    let cropStatus: string | null = hasRegion ? "SUCCESS" : "FALLBACK";

    // 裁后完整性校验：区间内须有 OCR 文字行（纯图形题无 OCR 行时不误判）；裁切下沿不得越过下一题题号行
    if (buf && hasRegion && lines && lines.length > 0) {
        const { y1, y2 } = regionToPixelBounds(page, effectiveRegion, padOptions);
        const visible = lines.some((line) => {
            const ypx = line.y * page.height;
            return ypx >= y1 && ypx <= y2;
        });
        const crossedNext = labelBand?.nextY != null && y2 > labelBand.nextY * page.height;
        if (!visible || crossedNext) {
            const fallback = await cropPageToJpeg(page);
            if (fallback) {
                buf = fallback;
                cropStatus = "FALLBACK";
            }
        }
    }

    if (!buf) return { url: pageDataUrls[pageIndex] ?? "", cropStatus: "FALLBACK" };
    const dataUrl = `data:image/jpeg;base64,${buf.toString("base64")}`;
    cropCache?.set(cacheKey, JSON.stringify({ url: dataUrl, cropStatus }));
    return { url: dataUrl, cropStatus };
}