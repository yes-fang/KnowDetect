import { describe, expect, it } from "vitest";
import { labelNumber, lineMatchesLabel, locateBandsByLabel } from "@/lib/import/label-bands";

const line = (text: string, y: number) => ({ text, x: 0, y, w: 1, h: 0.02 });

describe("题号反查定位", () => {
    it("从标签里取数字", () => {
        expect(labelNumber("第3题")).toBe(3);
        expect(labelNumber("3")).toBe(3);
        expect(labelNumber("(3)")).toBe(3);
        expect(labelNumber("三、")).toBeNull();
        expect(labelNumber(null)).toBeNull();
    });

    it("识别各种题号写法", () => {
        expect(lineMatchesLabel("第2题", 2)).toBe(true);
        expect(lineMatchesLabel("2.", 2)).toBe(true);
        expect(lineMatchesLabel("2、", 2)).toBe(true);
        expect(lineMatchesLabel("（2）", 2)).toBe(true);
        expect(lineMatchesLabel("2.经常进行体育锻炼", 2)).toBe(true);
        // 不是题号行
        expect(lineMatchesLabel("A.头部", 2)).toBe(false);
        expect(lineMatchesLabel("第21题", 2)).toBe(false);
    });

    it("按题号切出三段不重叠区间（用真实页面的行位置）", () => {
        const lines = [
            line("第1题", 0.036), line("1.肺是人体重要的器官", 0.071), line("A.头部", 0.097),
            line("第2题", 0.446), line("鼻腔被称为空气的加工厂", 0.470),
            line("第3题", 0.688), line("下面是气体成分表", 0.712),
        ];
        const bands = locateBandsByLabel(["第1题", "第2题", "第3题"], lines);
        expect(bands).toHaveLength(3);
        expect(bands[0]!.y).toBeCloseTo(0.032, 3);
        expect(bands[0]!.y + bands[0]!.height).toBeLessThanOrEqual(0.446);
        expect(bands[1]!.y).toBeCloseTo(0.442, 3);
        expect(bands[2]!.y + bands[2]!.height).toBeCloseTo(0.994, 3);
    });

    it("题号重复出现在页眉时取第一个递增的", () => {
        const lines = [line("第1题", 0.01), line("第2题", 0.5), line("第1题", 0.9)];
        const bands = locateBandsByLabel(["第1题", "第2题"], lines);
        expect(bands[0]!.y).toBeCloseTo(0.006, 3);
        expect(bands[1]!.y).toBeCloseTo(0.496, 3);
    });

    it("找不到题号时返回 null（交给调用方回退）", () => {
        const bands = locateBandsByLabel(["第4题"], [line("第1题", 0.1)]);
        expect(bands[0]).toBeNull();
    });

    it("标签不是数字时整条为 null", () => {
        expect(locateBandsByLabel(["一、"], [line("第1题", 0.1)])[0]).toBeNull();
    });
});