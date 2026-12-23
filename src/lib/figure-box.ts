"use client";

/**
 * 配图框收紧：AI 给的框只用来限定搜索范围，
 * 真正的边界以「大结构连通块」为准（排除题干小字与彩色笔迹），
 * 这样既不会切掉图形边缘，也不会把题干文字带进来。
 */

import type { FigureBox } from "@/lib/ai/figure-detect";

const ANALYSIS_WIDTH = 900;

interface Component {
    x: number;
    y: number;
    w: number;
    h: number;
    area: number;
}

/** 画到缩略画布上并按像素判定墨迹 */
function drawToCanvas(image: HTMLImageElement): { canvas: HTMLCanvasElement; scale: number } {
    const scale = Math.min(1, ANALYSIS_WIDTH / image.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not supported");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, scale };
}

/** 四连通标记，返回面积达标的块（含外接矩形） */
function componentsOf(mask: Uint8Array, width: number, height: number, minArea: number): Component[] {
    const visited = new Uint8Array(width * height);
    const result: Component[] = [];
    const stack: number[] = [];

    for (let start = 0; start < mask.length; start++) {
        if (!mask[start] || visited[start]) continue;
        let minX = width;
        let maxX = -1;
        let minY = height;
        let maxY = -1;
        let area = 0;
        stack.length = 0;
        stack.push(start);
        visited[start] = 1;

        while (stack.length) {
            const index = stack.pop() as number;
            const x = index % width;
            const y = (index - x) / width;
            area++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;

            if (x > 0 && mask[index - 1] && !visited[index - 1]) {
                visited[index - 1] = 1;
                stack.push(index - 1);
            }
            if (x + 1 < width && mask[index + 1] && !visited[index + 1]) {
                visited[index + 1] = 1;
                stack.push(index + 1);
            }
            if (y > 0 && mask[index - width] && !visited[index - width]) {
                visited[index - width] = 1;
                stack.push(index - width);
            }
            if (y + 1 < height && mask[index + width] && !visited[index + width]) {
                visited[index + width] = 1;
                stack.push(index + width);
            }
        }

        if (area >= minArea) {
            result.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area });
        }
    }
    return result;
}

/**
 * 把模型给的框收紧到实际图形边界。
 * @param expand 搜索外扩比例（相对整图宽高），默认 8%
 * @param pad 结果留白比例，默认 1.5%
 */
export function refineFigureBox(image: HTMLImageElement, box: FigureBox, expand = 0.08, pad = 0.015): FigureBox {
    const { canvas } = drawToCanvas(image);
    const ctx = canvas.getContext("2d");
    if (!ctx) return box;
    const width = canvas.width;
    const height = canvas.height;

    const wx0 = Math.max(0, Math.floor((box.x - expand) * width));
    const wy0 = Math.max(0, Math.floor((box.y - expand) * height));
    const wx1 = Math.min(width, Math.ceil((box.x + box.w + expand) * width));
    const wy1 = Math.min(height, Math.ceil((box.y + box.h + expand) * height));
    if (wx1 - wx0 < 8 || wy1 - wy0 < 8) return box;

    const imageData = ctx.getImageData(wx0, wy0, wx1 - wx0, wy1 - wy0);
    const pixels = imageData.data;
    const w = wx1 - wx0;
    const h = wy1 - wy0;
    const mask = new Uint8Array(w * h);

    for (let i = 0, p = 0; i < pixels.length; i += 4, p++) {
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        // 彩色（红/蓝笔）不算图形边界
        if (max - min > 45) continue;
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        if (luminance < 160) mask[p] = 1;
    }

    const comps = componentsOf(mask, w, h, 30);
    if (comps.length === 0) return box;

    const heights = comps.map((c) => c.h).sort((a, b) => a - b);
    const charHeight = heights[Math.floor(heights.length / 2)] || 1;
    const big = comps.filter((c) => c.h > charHeight * 1.8 || c.w > charHeight * 1.8);
    if (big.length === 0) return box;

    const minX = Math.min(...big.map((c) => c.x));
    const maxX = Math.max(...big.map((c) => c.x + c.w));
    const minY = Math.min(...big.map((c) => c.y));
    const maxY = Math.max(...big.map((c) => c.y + c.h));

    let nx0 = (wx0 + minX) / width;
    let ny0 = (wy0 + minY) / height;
    let nx1 = (wx0 + maxX) / width;
    let ny1 = (wy0 + maxY) / height;

    nx0 = Math.max(0, nx0 - pad);
    ny0 = Math.max(0, ny0 - pad);
    nx1 = Math.min(1, nx1 + pad);
    ny1 = Math.min(1, ny1 + pad);

    if (nx1 - nx0 < 0.02 || ny1 - ny0 < 0.02) return box;
    return { x: nx0, y: ny0, w: nx1 - nx0, h: ny1 - ny0 };
}