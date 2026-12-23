import { describe, expect, it } from "vitest";
import { MAX_FIGURES, parseFiguresJson, resolveFigures, serializeFigures } from "@/lib/question/figures";

describe("多配图 figures", () => {
    it("旧单图数据没有 figuresJson 时视为第 1 张", () => {
        const figures = resolveFigures({ figureImageUrl: "data:image/jpeg;base64,AAA", figureScale: 80, figureAlign: "left" });
        expect(figures).toHaveLength(1);
        expect(figures[0]).toMatchObject({ imageUrl: "data:image/jpeg;base64,AAA", scale: 80, align: "left" });
    });

    it("旧单图 SVG 也能被当成一张", () => {
        const figures = resolveFigures({ figureSvg: "<svg/>" });
        expect(figures).toHaveLength(1);
        expect(figures[0].svg).toBe("<svg/>");
    });

    it("完全没有配图返回空数组", () => {
        expect(resolveFigures({})).toEqual([]);
        expect(resolveFigures({ figuresJson: null, figureSvg: null, figureImageUrl: null })).toEqual([]);
    });

    it("figuresJson 有值时按数组顺序返回并覆盖单图", () => {
        const json = JSON.stringify([
            { imageUrl: "data:a", scale: 120, align: "right" },
            { imageUrl: "data:b", scale: 60, align: "left" },
        ]);
        const figures = resolveFigures({ figuresJson: json, figureImageUrl: "data:ignored" });
        expect(figures.map((f) => f.imageUrl)).toEqual(["data:a", "data:b"]);
        expect(figures[0].scale).toBe(120);
        expect(figures[1].align).toBe("left");
    });

    it("坏 JSON / 非数组 / 无图源项被丢弃，回退到单图", () => {
        expect(parseFiguresJson("{oops")).toEqual([]);
        expect(parseFiguresJson(JSON.stringify({ a: 1 }))).toEqual([]);
        expect(parseFiguresJson(JSON.stringify([{ scale: 100 }, {}]))).toEqual([]);
        expect(resolveFigures({ figuresJson: "not-json", figureImageUrl: "data:x" })).toHaveLength(1);
    });

    it("最多保留 MAX_FIGURES 张", () => {
        const many = Array.from({ length: MAX_FIGURES + 3 }, (_, index) => ({ imageUrl: `data:${index}`, scale: 100, align: "center" }));
        expect(parseFiguresJson(JSON.stringify(many))).toHaveLength(MAX_FIGURES);
    });

    it("序列化后能原样解析回来；空数组返回 null", () => {
        const items = [{ imageUrl: "data:a", scale: 100, align: "center" as const }];
        const json = serializeFigures(items);
        expect(typeof json).toBe("string");
        expect(parseFiguresJson(json!)).toEqual([{ imageUrl: "data:a", svg: null, scale: 100, align: "center", layout: "below" }]);
        expect(serializeFigures([])).toBeNull();
    });

    it("比例/对齐越界值被规范化", () => {
        const figures = parseFiguresJson(JSON.stringify([{ imageUrl: "data:a", scale: 9999, align: "weird" }]));
        expect(figures[0].scale).toBeLessThanOrEqual(200);
        expect(["left", "center", "right"]).toContain(figures[0].align);
    });
});
