import { describe, expect, it } from "vitest";
import { removeInk } from "@/lib/image/ink-removal";

/**
 * 去水印/去手写的护栏测试（2026-11-17）。
 * 背景事故：整张图是蓝色印刷时，按色相一刀切会把内容全擦白 → 图没法看。
 */

type RGB = [number, number, number];

function makeImage(width: number, height: number, paint: (x: number, y: number, data: Uint8ClampedArray) => void) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const p = (y * width + x) * 4;
            data[p] = 250; data[p + 1] = 250; data[p + 2] = 248; data[p + 3] = 255;
            paint(x, y, data);
        }
    }
    return data;
}

function setPixel(data: Uint8ClampedArray, width: number, x: number, y: number, rgb: RGB) {
    const p = (y * width + x) * 4;
    data[p] = rgb[0]; data[p + 1] = rgb[1]; data[p + 2] = rgb[2]; data[p + 3] = 255;
}

const ALL = { red: true, blue: true, black: true, watermark: true };

describe("removeInk · 按颜色去笔迹", () => {
    it("白底细红线 → 被擦掉", () => {
        const w = 60, h = 60;
        const data = makeImage(w, h, (x, y, d) => {
            if (y === 30) setPixel(d, w, x, y, [210, 30, 40]);
        });
        const { data: out, report } = removeInk(data, w, h, ALL);
        expect(report.colorRemovalSkipped).toBe(false);
        expect(report.removedPixels).toBeGreaterThan(0);
        const p = (30 * w + 20) * 4;
        expect(out[p]).toBeGreaterThan(200);
    });

    it("印着的黑字不会被当成笔迹：黑字 + 红线共存时只擦红线，且不报过度擦除", () => {
        const w = 80, h = 60;
        const data = makeImage(w, h, (x, y, d) => {
            // 印体：5px 宽的纯黑竖画
            if (x >= 10 && x < 15 && y >= 10 && y < 30) setPixel(d, w, x, y, [15, 15, 15]);
            // 红线笔迹
            if (y === 45 && x >= 10) setPixel(d, w, x, y, [210, 30, 40]);
        });
        const { report } = removeInk(data, w, h, ALL);
        expect(report.overRemoved).toBe(false);
    });

    it("白底细蓝线 → 被擦掉（变成纸色）", () => {
        const w = 60, h = 60;
        const data = makeImage(w, h, (x, y, d) => {
            if (y === 30) setPixel(d, w, x, y, [40, 80, 210]);
        });
        const { data: out, report } = removeInk(data, w, h, ALL);
        const p = (30 * w + 20) * 4;
        expect(out[p]).toBeGreaterThan(200);
        expect(out[p + 1]).toBeGreaterThan(200);
        expect(out[p + 2]).toBeGreaterThan(200);
        expect(report.removedPixels).toBeGreaterThan(0);
    });

    it("整张图是蓝色印刷 → 跳过颜色去除，内容原样保留（关键护栏）", () => {
        const w = 80, h = 80;
        const data = makeImage(w, h, (x, y, d) => {
            // 大片蓝色底纹 + 蓝字
            const blue = x > 5 && x < 75 && y > 5 && y < 75;
            if (blue) setPixel(d, w, x, y, [70, 120, 200]);
        });
        const before = new Uint8ClampedArray(data);
        const { data: out, report } = removeInk(data, w, h, ALL);
        expect(report.colorRemovalSkipped).toBe(true);
        expect(report.coloredRatio).toBeGreaterThan(0.12);
        expect(report.message).toContain("跳过红/蓝笔去除");
        // 蓝色区域一点都不能动
        const p = (40 * w + 40) * 4;
        expect([out[p], out[p + 1], out[p + 2]]).toEqual([before[p], before[p + 1], before[p + 2]]);
    });

    it("粗色块（插图）受保护，只删细笔画", () => {
        const w = 80, h = 40;
        const data = makeImage(w, h, (x, y, d) => {
            // 左侧 20×20 红色实心块（插图），右侧一行细红线（笔迹）
            if (x >= 5 && x < 25 && y >= 10 && y < 30) setPixel(d, w, x, y, [200, 40, 40]);
            if (y === 5 && x >= 40) setPixel(d, w, x, y, [200, 40, 40]);
        });
        const { data: out, report } = removeInk(data, w, h, { ...ALL, coloredRatioLimit: 0.3 });
        expect(report.colorRemovalSkipped).toBe(false);
        const block = (20 * w + 15) * 4;
        expect(out[block]).toBe(200); // 实心块保留
        const stroke = (5 * w + 60) * 4;
        expect(out[stroke]).toBeGreaterThan(200); // 细线被擦
    });

    it("关闭红色时，红线不动", () => {
        const w = 40, h = 40;
        const data = makeImage(w, h, (x, y, d) => {
            if (y === 20) setPixel(d, w, x, y, [210, 30, 40]);
        });
        const { data: out } = removeInk(data, w, h, { ...ALL, red: false });
        const p = (20 * w + 20) * 4;
        expect(out[p]).toBe(210);
    });
});

describe("removeInk · 黑色手写与水印", () => {
    it("纯黑印刷体保留，中灰细笔（手写）去掉", () => {
        const w = 80, h = 60;
        const data = makeImage(w, h, (x, y, d) => {
            // 印刷体：纯黑 12px 高的粗笔画（5px 宽 → 腐蚀后仍有存活，判定为有印刷体）
            if (x >= 10 && x < 15 && y >= 10 && y < 22) setPixel(d, w, x, y, [20, 20, 20]);
            // 手写：中灰 (95) 1px 细线
            if (y === 40 && x >= 10) setPixel(d, w, x, y, [95, 95, 95]);
        });
        const { data: out } = removeInk(data, w, h, ALL);
        const printed = (16 * w + 11) * 4;
        expect(out[printed]).toBe(20); // 印刷体没动
        const handwritten = (40 * w + 30) * 4;
        expect(out[handwritten]).toBeGreaterThan(200); // 手写被擦
    });

    it("整张是手绘线稿（全是细笔画）→ 跳过黑笔去除，图不能被擦掉", () => {
        const w = 60, h = 60;
        const data = makeImage(w, h, (x, y, d) => {
            // 手绘线条：1px 宽的黑/灰折线（没有任何粗笔画）
            if (y === 20 || (x === 20 && y > 20 && y < 40)) setPixel(d, w, x, y, [70, 70, 70]);
        });
        const before = new Uint8ClampedArray(data);
        const { data: out, report } = removeInk(data, w, h, ALL);
        expect(report.blackRemovalSkipped).toBe(true);
        expect(report.message).toContain("线稿/手绘");
        const p = (20 * w + 30) * 4;
        expect([out[p], out[p + 1], out[p + 2]]).toEqual([before[p], before[p + 1], before[p + 2]]);
    });

    it("浅灰细线（水印）去掉；关掉水印开关则保留", () => {
        const w = 60, h = 40;
        const build = () => makeImage(w, h, (x, y, d) => {
            if (y === 20 && x > 5 && x < 55) setPixel(d, w, x, y, [190, 190, 190]);
        });
        const on = removeInk(build(), w, h, ALL);
        expect(on.data[(20 * w + 30) * 4]).toBeGreaterThan(230);
        const off = removeInk(build(), w, h, { ...ALL, watermark: false });
        expect(off.data[(20 * w + 30) * 4]).toBe(190);
    });

    it("擦除过多时报告 overRemoved（交用户对比决定，不自动应用）", () => {
        const w = 60, h = 60;
        const data = makeImage(w, h, (x, y, d) => {
            // 有印刷体（5px 纯黑块）→ 允许黑笔去除
            if (x >= 2 && x < 7 && y >= 2 && y < 14) setPixel(d, w, x, y, [20, 20, 20]);
            // 大面积中灰细笔：暗像素几乎全是笔迹
            if ((x + y) % 3 === 0) setPixel(d, w, x, y, [90, 90, 90]);
        });
        const { report } = removeInk(data, w, h, ALL);
        expect(report.blackRemovalSkipped).toBe(false);
        expect(report.overRemoved).toBe(true);
        expect(report.message).toContain("可能伤到文字");
    });
});