import "server-only";

import sharp from "sharp";

export interface BBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** 解析入库时记录的 bboxJson（归一化 0–1），非法值返回 null */
export function parseBBox(raw: string | null | undefined): BBox | null {
    if (!raw) return null;
    try {
        const box = JSON.parse(raw) as Partial<BBox>;
        const values = [box.x, box.y, box.width, box.height];
        if (values.some((value) => typeof value !== "number" || !Number.isFinite(value))) return null;
        const x = Math.min(Math.max(box.x as number, 0), 1);
        const y = Math.min(Math.max(box.y as number, 0), 1);
        const width = Math.min(Math.max(box.width as number, 0), 1 - x);
        const height = Math.min(Math.max(box.height as number, 0), 1 - y);
        if (width <= 0.01) return null;
        return { x, y, width, height };
    } catch {
        return null;
    }
}

/** 低于这个高度（页面占比）的定位框视为不可用，改取整行宽带 */
const MIN_USABLE_HEIGHT = 0.06;
/** 退化时取的宽带高度（页面占比） */
const FALLBACK_BAND_HEIGHT = 0.22;

export interface CropOptions {
    /** 输出最大宽度，默认 1100 */
    maxWidth?: number;
    /** 四周留白比例（相对页宽/页高），默认 1.5% —— 宁可多带一点也别切掉题干 */
    paddingRatio?: number;
}

/**
 * 从整页扫描图裁出「一道题」。
 *
 * bbox 缺失或过小时退回整页：宁可给整页让用户自己看，也不要返回一张空白图。
 */
export async function cropPageToQuestion(
    source: Buffer,
    bboxJson: string | null | undefined,
    options: CropOptions = {}
): Promise<{ buffer: Buffer; width: number; height: number; cropped: boolean }> {
    const maxWidth = options.maxWidth ?? 1100;
    const paddingRatio = options.paddingRatio ?? 0.015;
    const box = parseBBox(bboxJson);
    const meta = await sharp(source).metadata();
    const pageWidth = meta.width ?? 0;
    const pageHeight = meta.height ?? 0;

    let pipeline = sharp(source);
    let cropped = false;

    // 入库的定位框大量不可用：实测 2157 条里 20.7% 高度为 0、16.5% 只有页面的 2–6%。
    // 这种细缝裁出来什么都看不清，改成「从该题起点往下取一条整行宽带」。
    const effective = box && box.height < MIN_USABLE_HEIGHT
        ? {
              x: 0,
              y: Math.max(0, box.y - 0.015),
              width: 1,
              height: Math.min(FALLBACK_BAND_HEIGHT, 1 - Math.max(0, box.y - 0.015)),
          }
        : box;

    if (effective && pageWidth && pageHeight) {
        const padX = Math.round(pageWidth * paddingRatio);
        const padY = Math.round(pageHeight * paddingRatio);
        const left = Math.max(0, Math.round(effective.x * pageWidth) - padX);
        const top = Math.max(0, Math.round(effective.y * pageHeight) - padY);
        const width = Math.min(pageWidth - left, Math.round(effective.width * pageWidth) + padX * 2);
        const height = Math.min(pageHeight - top, Math.round(effective.height * pageHeight) + padY * 2);
        if (width >= 40 && height >= 40) {
            pipeline = pipeline.extract({ left, top, width, height });
            cropped = true;
        }
    }

    const buffer = await pipeline.resize({ width: maxWidth, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    const outMeta = await sharp(buffer).metadata();
    return { buffer, width: outMeta.width ?? 0, height: outMeta.height ?? 0, cropped };
}