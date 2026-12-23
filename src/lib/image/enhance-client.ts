"use client";

/**
 * 浏览器端图像增强（去水印 / 去红蓝黑笔迹）。
 *
 * 只有这一条链路接触 canvas；算法本身在 lib/image/ink-removal.ts（纯数组、可单测）。
 * 所有处理都只作用于传进来的这张图 —— 也就是「题目所在的框」，不会碰框外的手写。
 */

import { removeInk } from "./ink-removal";
import type { InkRemovalOptions, InkRemovalReport } from "./ink-removal";

export interface EnhanceImageResult {
    dataUrl: string;
    report: InkRemovalReport;
}

/** 画布最大边，超过就缩（NAS 端浏览器处理 4000px 会卡） */
const MAX_EDGE = 2400;

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("图片加载失败"));
        image.src = src;
    });
}

/**
 * 对一张图执行「一键增强」。
 * @param src data URL、blob: 或同源接口 URL
 */
export async function enhanceImage(
    src: string,
    options: Partial<InkRemovalOptions> = {},
): Promise<EnhanceImageResult> {
    const image = await loadImage(src);
    const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not supported");

    // 轻微提对比（翻拍照片常见灰底），过度会吃掉浅色辅助线，所以只给 1.08
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.filter = "contrast(1.08) brightness(1.03)";
    ctx.drawImage(image, 0, 0, width, height);
    ctx.filter = "none";

    const imageData = ctx.getImageData(0, 0, width, height);
    const { data, report } = removeInk(imageData.data, width, height, {
        red: true,
        blue: true,
        // 黑笔默认关（见 ink-removal.ts 顶部说明）：实测开 black 会让印刷体少 38%
        black: false,
        watermark: true,
        ...options,
    });
    imageData.data.set(data);
    ctx.putImageData(imageData, 0, 0);

    return { dataUrl: canvas.toDataURL("image/jpeg", 0.92), report };
}