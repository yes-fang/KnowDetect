"use client";

/**
 * 配图裁切后的本地增强：
 * - 温和提升对比度与亮度（翻拍阴影、灰底）
 * - 去除红/蓝/黑笔迹与浅灰水印（走 lib/image/ink-removal 的安全版：彩色图自动跳过颜色去除）
 * - 可选放大（打印更清晰）
 *
 * 全部在浏览器 Canvas 里完成，不依赖服务端图像库。
 */

import { removeInk } from "@/lib/image/ink-removal";

export interface FigureEnhanceOptions {
    /** 去掉红笔/蓝笔批注 */
    removeInk: boolean;
    /** 放大倍数，1 表示不放大 */
    upscale: number;
}

const MAX_CANVAS_EDGE = 4096;

/** 把裁切出的 Blob 增强为 data URL（JPEG） */
export async function enhanceFigure(blob: Blob, options: FigureEnhanceOptions): Promise<string> {
    const bitmap = await createImageBitmap(blob);
    let scale = Math.max(1, Math.min(2, options.upscale));
    if (Math.max(bitmap.width, bitmap.height) * scale > MAX_CANVAS_EDGE) scale = 1;

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not supported");

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    // 翻拍照片常见「灰底 + 低对比」，轻拉一下即可，过度会吃掉浅色辅助线
    ctx.filter = "contrast(1.12) brightness(1.05)";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    ctx.filter = "none";

    if (options.removeInk) {
        // 安全版：彩色图会跳过颜色去除（旧版按色相一刀切，会把蓝底图擦白）
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const { data } = removeInk(image.data, canvas.width, canvas.height, {
            // 黑笔默认关：2026-11-21 实测照片里印刷体正是「中灰细笔画」，
            // 开 black 会把印刷体擦掉 38%，收益小风险大。要黑笔请显式传 black: true 并人工核对。
            red: true, blue: true, black: false, watermark: true,
        });
        image.data.set(data);
        ctx.putImageData(image, 0, 0);
    }

    return canvas.toDataURL("image/jpeg", 0.92);
}