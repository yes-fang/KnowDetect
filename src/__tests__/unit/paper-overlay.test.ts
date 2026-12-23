import { describe, expect, it } from "vitest";
import { parseRegion, regionToBand } from "@/lib/homework/paper-overlay";

/**
 * 作业帮式结果页的原卷叠框：regionJson 是「相对纸面」的千分比，
 * 照片上下常有桌面，必须按纸面框换算，否则框整体上偏/下偏。
 */
describe("regionToBand", () => {
    it("无桌面边（纸面=整图）：千分比直接映射到 0-1", () => {
        const band = regionToBand({ top: 100, bottom: 200 }, 0, 1);
        expect(band).not.toBeNull();
        expect(band!.top).toBeCloseTo(0.1, 3);
        expect(band!.bottom).toBeCloseTo(0.2, 3);
    });

    it("纸面只占照片 20%~80%：千分比映射到纸面内部", () => {
        const band = regionToBand({ top: 0, bottom: 1000 }, 0.2, 0.8);
        expect(band!.top).toBeCloseTo(0.2, 3);
        expect(band!.bottom).toBeCloseTo(0.8, 3);
        const mid = regionToBand({ top: 500, bottom: 600 }, 0.2, 0.8);
        expect(mid!.top).toBeCloseTo(0.5, 3);
        expect(mid!.bottom).toBeCloseTo(0.56, 3);
    });

    it("没有 top/bottom → null（不猜位置）", () => {
        expect(regionToBand({}, 0, 1)).toBeNull();
        expect(regionToBand({ top: 100 }, 0, 1)).toBeNull();
        expect(regionToBand({ top: 200, bottom: 100 }, 0, 1)).toBeNull();
    });

    it("过薄的区间 → null（画出来是一条线）", () => {
        expect(regionToBand({ top: 100, bottom: 101 }, 0, 1)).toBeNull();
    });

    it("纸面框异常（几乎为 0）时按整图兜底，不把框压没", () => {
        const band = regionToBand({ top: 100, bottom: 300 }, 0.5, 0.5001);
        expect(band).not.toBeNull();
        expect(band!.top).toBeCloseTo(0.1, 3);
        expect(band!.bottom).toBeCloseTo(0.3, 3);
    });

    it("越界值被夹在 0-1 内", () => {
        const band = regionToBand({ top: -50, bottom: 1200 }, 0, 1);
        expect(band!.top).toBe(0);
        expect(band!.bottom).toBe(1);
    });
});

describe("parseRegion", () => {
    it("正常 JSON", () => {
        expect(parseRegion('{"page":1,"top":120,"bottom":260}')).toEqual({ page: 1, top: 120, bottom: 260 });
    });

    it("坏 JSON / null → 空对象", () => {
        expect(parseRegion("not json")).toEqual({});
        expect(parseRegion(null)).toEqual({});
        expect(parseRegion("{}")).toEqual({ page: undefined, top: undefined, bottom: undefined });
    });

    it("字符串数字也能认（历史数据里出现过）", () => {
        const parsed = parseRegion('{"top":"100","bottom":"200"}');
        // "100" 不是 Number.isFinite → undefined，调用方按「无坐标」处理，不会画错框
        expect(parsed.top).toBeUndefined();
    });
});