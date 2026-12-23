import { describe, expect, it } from "vitest";
import { snapTopsByAnchors } from "@/lib/import/snap-bands";

/** 真实样本：一张 9 题的拍照页（第3题题号是手写，OCR 认不出） */
const MODEL_HEIGHTS = [0.12, 0.155, 0.08, 0.044, 0.044, 0.099, 0.07, 0.098, 0.115];
const ANCHORS = [0.094, 0.259, null, 0.482, 0.571, 0.614, 0.653, 0.731, 0.885];

describe("snapTopsByAnchors", () => {
    it("有锚点的地方直接贴 OCR 行位置", () => {
        const { tops } = snapTopsByAnchors(MODEL_HEIGHTS, ANCHORS);
        [0, 1, 3, 4, 5, 6, 7, 8].forEach((index) => {
            expect(tops[index]).toBeCloseTo(ANCHORS[index] as number, 3);
        });
    });

    it("手写题号（OCR 认不出）按模型高度比例落在两锚点之间", () => {
        const { tops } = snapTopsByAnchors(MODEL_HEIGHTS, ANCHORS);
        // 第2题锚点 0.259，第4题锚点 0.482，中间的第3题（index 2）
        expect(tops[2]).toBeGreaterThan(0.259);
        expect(tops[2]).toBeLessThan(0.482);
        // 比例：第2题高 0.155、第3题高 0.08 → 第2题占 66%
        expect(tops[2]!).toBeCloseTo(0.259 + (0.482 - 0.259) * (0.155 / 0.235), 2);
    });

    it("首锚点之前的题从页顶分配", () => {
        const { tops } = snapTopsByAnchors([0.1, 0.1], [null, 0.4]);
        expect(tops[0]).toBeCloseTo(0.02, 2);
        expect(tops[1]).toBeCloseTo(0.4, 2);
    });

    it("末锚点之后的题按默认高度延伸，不越过页底", () => {
        const { tops } = snapTopsByAnchors([0.1, 0.1], [0.8, null]);
        expect(tops[0]).toBeCloseTo(0.8, 2);
        expect(tops[1]!).toBeGreaterThan(0.8);
        expect(tops[1]!).toBeLessThanOrEqual(0.99);
    });

    it("一个锚点都没有时全部返回 null（不猜）", () => {
        const { tops } = snapTopsByAnchors([0.1, 0.1], [null, null]);
        expect(tops.every((top) => top === null)).toBe(true);
    });
});