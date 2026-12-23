import { describe, expect, it } from "vitest";
import { figureSvgToDataUri } from "@/lib/figure-svg";

/**
 * 2026-11-20 用户反馈：错题 A6sWUf 的 AI 配图点「裁剪」是全黑的。
 * 根因：SVG 只有 viewBox、没有 width/height，<img> 的 naturalWidth=0，canvas 裁出 1×1 黑图。
 */
describe("figureSvgToDataUri · 补内联尺寸", () => {
    it("只有 viewBox 时按 viewBox 补 width/height", () => {
        const uri = figureSvgToDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 400"><rect/></svg>');
        const decoded = decodeURIComponent(uri.replace("data:image/svg+xml;charset=utf-8,", ""));
        expect(decoded).toContain('width="560"');
        expect(decoded).toContain('height="400"');
    });

    it("已有 width/height 时原样保留", () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50"><rect/></svg>';
        const decoded = decodeURIComponent(figureSvgToDataUri(svg).replace("data:image/svg+xml;charset=utf-8,", ""));
        expect(decoded).toBe(svg);
    });
});
