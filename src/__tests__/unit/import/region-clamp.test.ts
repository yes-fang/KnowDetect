import { describe, expect, it } from "vitest";
import { clampOverlappingRegions } from "@/lib/import/region-clamp";

/** 坐标是 0～1 的相对比例，与 DraftRegion 一致 */
const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe("clampOverlappingRegions 分题区域纠偏", () => {
    it("后一题的上边界收紧前一题的下边界（防止吞题）", () => {
        const items = [
            { label: "1", regions: [rect(0, 0.1, 1, 0.7)] },
            { label: "2", regions: [rect(0, 0.6, 1, 0.2)] },
        ];
        const out = clampOverlappingRegions(items);
        const first = out[0].regions[0];
        expect(first.y).toBeCloseTo(0.1, 5);
        expect(first.y + first.height).toBeLessThanOrEqual(0.602);
        expect(out[1].regions[0]).toEqual(rect(0, 0.6, 1, 0.2));
    });

    it("横向不重叠时不处理（左右并排两题）", () => {
        const out = clampOverlappingRegions([
            { label: "1", regions: [rect(0, 0.1, 0.5, 0.4)] },
            { label: "2", regions: [rect(0.5, 0.2, 0.5, 0.2)] },
        ]);
        expect(out[0].regions[0].height).toBeCloseTo(0.4, 5);
    });

    it("本来不重叠时保持原样", () => {
        const out = clampOverlappingRegions([
            { label: "1", regions: [rect(0, 0.1, 1, 0.2)] },
            { label: "2", regions: [rect(0, 0.4, 1, 0.2)] },
        ]);
        expect(out[0].regions[0].height).toBeCloseTo(0.2, 5);
        expect(out[1].regions[0].height).toBeCloseTo(0.2, 5);
    });

    it("多矩形时只收越界的那个", () => {
        const out = clampOverlappingRegions([
            { label: "1", regions: [rect(0, 0.1, 0.4, 0.15), rect(0.5, 0.3, 0.4, 0.5)] },
            { label: "2", regions: [rect(0, 0.7, 1, 0.2)] },
        ]);
        expect(out[0].regions).toHaveLength(2);
        expect(out[0].regions[0].height).toBeCloseTo(0.15, 5);
        const second = out[0].regions[1];
        expect(second.y + second.height).toBeLessThanOrEqual(0.702);
    });

    it("没有区域的题不参与纠偏且不报错", () => {
        expect(() => clampOverlappingRegions([
            { label: "1", regions: [] },
            { label: "2", regions: [rect(0, 0.1, 1, 0.2)] },
        ])).not.toThrow();
    });

    it("三题连环重叠时逐对收窄", () => {
        const out = clampOverlappingRegions([
            { label: "1", regions: [rect(0, 0.05, 1, 0.5)] },
            { label: "2", regions: [rect(0, 0.4, 1, 0.5)] },
            { label: "3", regions: [rect(0, 0.7, 1, 0.3)] },
        ]);
        expect(out[0].regions[0].y + out[0].regions[0].height).toBeLessThanOrEqual(0.402);
        expect(out[1].regions[0].y + out[1].regions[0].height).toBeLessThanOrEqual(0.702);
    });
});