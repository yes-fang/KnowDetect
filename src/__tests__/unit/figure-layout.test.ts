import { describe, expect, it } from "vitest";
import { splitFiguresByLayout } from "@/components/question/figure-layout";
import { parseFiguresJson, serializeFigures } from "@/lib/question/figures";
import type { FigureItem } from "@/lib/question/figures";

const fig = (layout?: FigureItem["layout"], scale = 100): FigureItem => ({
    imageUrl: "data:image/png;base64,xx",
    svg: null,
    scale,
    align: "center",
    layout,
});

/**
 * 配图方位（2026-11-17 用户要求「配图可以自由调整位置」）：
 * 下方 / 右侧 / 左侧；并排时宽度用比例，窄屏由 flex-wrap 自动回落。
 */
describe("splitFiguresByLayout", () => {
    it("全部默认 → 都在下方，没有并排", () => {
        const split = splitFiguresByLayout([fig(), fig()]);
        expect(split.below).toHaveLength(2);
        expect(split.aside).toHaveLength(0);
        expect(split.side).toBeNull();
    });

    it("右侧：进 aside，侧别 right，宽度取比例", () => {
        const split = splitFiguresByLayout([fig("below"), fig("right", 40)]);
        expect(split.below).toHaveLength(1);
        expect(split.aside).toHaveLength(1);
        expect(split.side).toBe("right");
        expect(split.asideWidth).toBe(40);
    });

    it("左侧：侧别 left", () => {
        expect(splitFiguresByLayout([fig("left", 30)]).side).toBe("left");
    });

    it("多张并排时取最大比例，并夹在 20~40 之间（超过 40% 题干会被挤没）", () => {
        expect(splitFiguresByLayout([fig("right", 30), fig("right", 35)]).asideWidth).toBe(35);
        expect(splitFiguresByLayout([fig("right", 10)]).asideWidth).toBe(20);
        expect(splitFiguresByLayout([fig("right", 200)]).asideWidth).toBe(40);
    });
});

describe("figuresJson 持久化 layout", () => {
    it("写入再读出保持 右侧/左侧；老数据没有该字段时按下方", () => {
        const json = serializeFigures([fig("right", 40), fig("left", 30)]);
        expect(parseFiguresJson(json).map((item) => item.layout)).toEqual(["right", "left"]);
        const legacy = JSON.stringify([{ imageUrl: "data:x", scale: 100, align: "center" }]);
        expect(parseFiguresJson(legacy)[0].layout).toBe("below");
    });
});