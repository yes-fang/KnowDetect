import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { cropPageToQuestion, parseBBox } from "@/lib/bank/page-crop";

async function whitePage(width = 600, height = 800): Promise<Buffer> {
    return sharp({ create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } } })
        .jpeg()
        .toBuffer();
}

describe("parseBBox", () => {
    it("正常解析并夹在 0–1 之间", () => {
        expect(parseBBox('{"x":0.1,"y":0.2,"width":0.5,"height":0.25}')).toEqual({
            x: 0.1, y: 0.2, width: 0.5, height: 0.25,
        });
    });

    it("越界值被裁到页面内", () => {
        const box = parseBBox('{"x":0.9,"y":0.9,"width":0.5,"height":0.5}');
        expect(box?.width).toBeCloseTo(0.1, 5);
        expect(box?.height).toBeCloseTo(0.1, 5);
    });

    it("非法/缺失返回 null", () => {
        expect(parseBBox(null)).toBeNull();
        expect(parseBBox("not json")).toBeNull();
        expect(parseBBox('{"x":0.1,"y":0.2}')).toBeNull();
        expect(parseBBox('{"x":0.1,"y":0.2,"width":0,"height":0.5}')).toBeNull();
    });
});

describe("cropPageToQuestion", () => {
    it("按 bbox 裁切并留 1.5% 余量", async () => {
        const page = await whitePage();
        const result = await cropPageToQuestion(page, '{"x":0.1,"y":0.2,"width":0.5,"height":0.25}');
        // padX = 9, padY = 12 → width 300+18=318、height 200+24=224
        expect(result.cropped).toBe(true);
        expect(result.width).toBe(318);
        expect(result.height).toBe(224);
    });

    it("没有 bbox 时退回整页（不裁，也不放大）", async () => {
        const page = await whitePage();
        const result = await cropPageToQuestion(page, null);
        expect(result.cropped).toBe(false);
        expect(result.width).toBe(600);
        expect(result.height).toBe(800);
    });

    it("bbox 宽度无效时退回整页", async () => {
        const page = await whitePage();
        const result = await cropPageToQuestion(page, '{"x":0.5,"y":0.5,"width":0.01,"height":0.01}');
        expect(result.cropped).toBe(false);
    });

    it("定位框高度为 0（实测占 20.7%）→ 改取 22% 整行宽带，而不是一条细缝", async () => {
        const page = await whitePage(600, 800);
        const result = await cropPageToQuestion(page, '{"x":0,"y":0.3,"width":1,"height":0}');
        expect(result.cropped).toBe(true);
        // 宽：整行 600；高：0.22*800 = 176（含上下 12px 余量 → 约 200）
        expect(result.width).toBe(600);
        expect(result.height).toBeGreaterThan(180);
        expect(result.height).toBeLessThan(260);
    });

    it("定位框只有 4% 高（实测占 16.5%）也按宽带处理", async () => {
        const page = await whitePage(600, 800);
        const result = await cropPageToQuestion(page, '{"x":0,"y":0.5,"width":1,"height":0.04}');
        expect(result.cropped).toBe(true);
        expect(result.height).toBeGreaterThan(180);
    });

    it("超宽页按 maxWidth 等比缩小", async () => {
        const page = await whitePage(2000, 1200);
        const result = await cropPageToQuestion(page, null, { maxWidth: 1000 });
        expect(result.width).toBe(1000);
        expect(result.height).toBe(600);
    });
});