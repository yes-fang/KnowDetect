import { describe, expect, it } from "vitest";
import { removeInk } from "@/lib/image/ink-removal";

/**
 * 2026-11-28 实测回归：彩色线稿印刷 vs 局部笔迹
 *
 * 起因：7FF6Mp（蓝色印刷线稿练习册）被当蓝笔擦掉 1.2%，整张图只剩残影。
 * 判据：颜色像素包围盒铺满画面（>55%）但命中率不高（<6%）→ 彩印线稿，整类跳过；
 *       局部笔迹（包围盒小）照常删除。
 */

const W = 400;
const H = 300;

function blank(): Uint8ClampedArray {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i += 1) {
        data[i * 4] = 250;
        data[i * 4 + 1] = 250;
        data[i * 4 + 2] = 250;
        data[i * 4 + 3] = 255;
    }
    return data;
}

function paint(data: Uint8ClampedArray, x: number, y: number, r: number, g: number, b: number) {
    const p = (y * W + x) * 4;
    data[p] = r;
    data[p + 1] = g;
    data[p + 2] = b;
    data[p + 3] = 255;
}

/** 蓝色线稿：每隔 24px 一条竖线 + 横线，铺满整幅（模拟练习册彩色印刷） */
function blueLineArt(): Uint8ClampedArray {
    const data = blank();
    for (let y = 0; y < H; y += 1) {
        for (let x = 0; x < W; x += 1) {
            if (x % 28 === 0 || y % 28 === 0) paint(data, x, y, 80, 90, 200);
        }
    }
    return data;
}

/** 局部蓝色笔迹：左上角一个 2px 细圆环（模拟学生用蓝笔圈画，细线才不会被"粗块保护"留下） */
function localBlueInk(): Uint8ClampedArray {
    const data = blank();
    const cx = 80, cy = 80, r = 28;
    for (let deg = 0; deg < 360; deg += 1) {
        const rad = (deg * Math.PI) / 180;
        for (let t = 0; t < 2; t += 1) {
            const x = Math.round(cx + (r + t) * Math.cos(rad));
            const y = Math.round(cy + (r + t) * Math.sin(rad));
            if (x > 0 && x < W && y > 0 && y < H) paint(data, x, y, 70, 80, 195);
        }
    }
    return data;
}

describe("removeInk：彩色线稿保护（G1 空间分布判据）", () => {
    it("铺满画面的蓝色线稿 → 跳过颜色去除，不动印刷线条", () => {
        const data = blueLineArt();
        const result = removeInk(data, W, H, { red: true, blue: true, black: false, watermark: false });
        expect(result.report.colorRemovalSkipped).toBe(true);
        expect(result.report.removedPixels).toBe(0);
        expect(result.report.message).toContain("彩色线稿");

        // 像素必须原样保留（抽一条竖线上的点）
        const p = (0 * W + 48) * 4;
        expect(result.data[p]).toBe(80);
        expect(result.data[p + 1]).toBe(90);
        expect(result.data[p + 2]).toBe(200);
    });

    it("局部蓝色笔迹 → 照常删除，不因护栏误跳过", () => {
        const data = localBlueInk();
        const result = removeInk(data, W, H, { red: true, blue: true, black: false, watermark: false });
        expect(result.report.colorRemovalSkipped).toBe(false);
        expect(result.report.removedPixels).toBeGreaterThan(0);
        expect(result.report.removedBlue).toBeGreaterThan(0);

        // 笔迹位置被填成纸面（接近 250），不再是蓝色
        const p = (48 * W + 48) * 4;
        expect(result.data[p + 2]).toBeGreaterThan(150);
        expect(result.data[p]).toBeGreaterThan(150);
    });

    it("整图彩色（饱和度高的彩色插图）→ 同样跳过颜色去除", () => {
        const data = blank();
        for (let y = 0; y < H; y += 1) {
            for (let x = 0; x < W; x += 1) paint(data, x, y, 200, 120, 60);
        }
        const result = removeInk(data, W, H, { red: true, blue: true, black: false, watermark: false });
        expect(result.report.colorRemovalSkipped).toBe(true);
    });
});