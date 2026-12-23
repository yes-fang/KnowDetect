/**
 * 批改入库前「按题裁原图」的共享上下文（confirm 入库 与 入库预览接口共用）。
 *
 * 为什么需要：入库预览要让用户看到「入库后错题本里长什么样的原题图 + cropStatus」，
 * 必须和 confirm 入库走**同一份**裁切逻辑（OCR 题号带 / 纸面框 OCR 兜底 / 贴邻回退），
 * 否则预览显示按题裁好、入库却回退整页，用户没法提前发现 sdnTB3 那种「切图残缺」。
 *
 * 这里只做「上下文准备」：
 * - 每页一次 OCR（ocrLoader，带 memo）
 * - 同一大题块合并（blockOf：相邻区间间隔 < 25 视为同块，与 confirm 原逻辑一致）
 * - 每题 OCR 题号带（labelBand：labels[item.order % 10000]）
 * 真正的裁切在 import-crop.ts 的 cropQuestionImageForImport。
 */
import type { OcrLine } from "@/lib/import/label-bands";
import { pageQuestionLabels } from "@/lib/import/page-labels";
import { ocrImage } from "@/lib/import/ocr-client";
import { parseRegion, type PageImage } from "@/lib/homework-crop";
import { cropQuestionImageForImport } from "@/lib/homework/import-crop";

export interface ImportCropCandidate {
    id: string;
    order: number;
    regionJson: string | null;
}

export interface ImportCropContext {
    /** 按题裁原图（与 confirm 入库完全一致） */
    cropFor: (item: ImportCropCandidate) => Promise<{ url: string; cropStatus: string | null }>;
}

export function buildImportCropContext(
    candidates: ImportCropCandidate[],
    pageDataUrls: string[]
): ImportCropContext {
    const pageCache = new Map<number, PageImage>();
    const cropCache = new Map<string, string>();
    const ocrLinesCache = new Map<number, OcrLine[] | null>();
    const ocrLoader = async (pageIndex: number): Promise<OcrLine[] | null> => {
        if (ocrLinesCache.has(pageIndex)) return ocrLinesCache.get(pageIndex) ?? null;
        const pageUrl = pageDataUrls[pageIndex];
        const lines = pageUrl
            ? (await ocrImage(pageUrl).catch(() => null))?.lines ?? null
            : null;
        ocrLinesCache.set(pageIndex, lines);
        return lines;
    };

    // 同一大题的多个小题（如 (1)(2)(3)(4)）纵向几乎相连，单独裁会重复且切掉选项；
    // 按「相邻区间间隔 < 2.5% 页高（25/1000）+ 同栏」合并成块，一块裁一张图，块内小题共用。
    // 双栏页：left/right/column 必须保留并作为分块键，否则左右栏并排题被并成一块（评审 Critical 2）。
    const bands = candidates
        .map((item) => {
            const parsed = parseRegion(item.regionJson);
            return {
                itemId: item.id,
                page: parsed.page ?? 0,
                top: parsed.top ?? null,
                bottom: parsed.bottom ?? null,
                column: parsed.column ?? null,
                left: parsed.left ?? null,
                right: parsed.right ?? null,
            };
        })
        .filter((band) => band.top !== null && band.bottom !== null)
        .sort((a, b) => (a.page - b.page) || ((a.column ?? "") < (b.column ?? "") ? -1 : (a.column ?? "") > (b.column ?? "") ? 1 : ((a.top ?? 0) - (b.top ?? 0))));

    const blockOf = new Map<string, { page: number; top: number; bottom: number; column?: string | null; left?: number | null; right?: number | null }>();
    {
        let current: { page: number; top: number; bottom: number; column: string | null; left: number | null; right: number | null; ids: string[] } | null = null;
        const flush = () => {
            if (!current) return;
            for (const id of current.ids) {
                blockOf.set(id, {
                    page: current.page,
                    top: current.top,
                    bottom: current.bottom,
                    column: current.column ?? undefined,
                    left: current.left ?? undefined,
                    right: current.right ?? undefined,
                });
            }
        };
        for (const band of bands) {
            const top = band.top ?? 0;
            const bottom = band.bottom ?? 0;
            const sameColumn = band.column === current?.column;
            if (!current || current.page !== band.page || !sameColumn || top - current.bottom > 25) {
                flush();
                current = { page: band.page, top, bottom, column: band.column ?? null, left: band.left ?? null, right: band.right ?? null, ids: [band.itemId] };
            } else {
                current.bottom = Math.max(current.bottom, bottom);
                if (band.left !== null) current.left = current.left === null ? band.left : Math.min(current.left, band.left);
                if (band.right !== null) current.right = current.right === null ? band.right : Math.max(current.right, band.right);
                current.ids.push(band.itemId);
            }
        }
        flush();
    }

    const cropFor = async (item: ImportCropCandidate): Promise<{ url: string; cropStatus: string | null }> => {
        const itemRegion = parseRegion(item.regionJson);
        const pageIndex = itemRegion.page ?? 0;
        const itemBottom = itemRegion.bottom ?? 1000;

        // OCR 题号定位：第 offset 个题号行（labels[offset]）就是本题的区间。
        // 双栏页：按整页题号带会串栏（左右栏题号纵向上交错），只在单栏时启用；双栏交给模型 BAND + 横向柱界。
        let labelBand: { y: number; height: number; nextY: number | null } | null = null;
        if (!itemRegion.column) {
            try {
                const pageLines = await ocrLoader(pageIndex).catch(() => null);
                if (pageLines && pageLines.length > 0) {
                    const labels = pageQuestionLabels(pageLines);
                    const offset = item.order % 10000;
                    const lb = labels[offset];
                    if (lb) {
                        labelBand = { y: lb.y, height: lb.height, nextY: labels[offset + 1]?.y ?? null };
                    }
                }
            } catch {
                labelBand = null;
            }
        }

        const block = blockOf.get(item.id);
        return cropQuestionImageForImport({
            pageDataUrls,
            // 块合并后的 region：保留双栏横向字段（评审 Critical 2）——没有 block 时用原 region
            regionJson: JSON.stringify(
                block ?? { page: pageIndex, top: itemRegion.top ?? 0, bottom: itemBottom, ...(itemRegion.column ? { column: itemRegion.column, left: itemRegion.left, right: itemRegion.right } : {}) },
            ),
            cache: pageCache,
            cropCache,
            ocrForPage: ocrLoader,
            labelBand,
        });
    };

    return { cropFor };
}