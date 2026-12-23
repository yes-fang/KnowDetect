import { describe, expect, it } from "vitest";
import { figureColumnsFrom, replaceAiFigures, MAX_FIGURES } from "@/lib/question/figures";
import type { FigureItem } from "@/lib/question/figures";

/**
 * 配图落库的唯一出口 + 「AI 重新生成配图」的替换规则。
 *
 * 背景（2026-11-20 实测）：同一张图同时存在于 figuresJson[0] 与 figureSvg/figureImageUrl，
 * 任何写路径只清一处就会"复活"；AI 重绘只写旧字段时又不在列表里，删掉裁切图后它才浮现。
 * 用户拍板：AI 重绘只替换原来 AI 绘制的那张，裁切图保留。
 */
const CROP = "data:image/png;base64,AAA";
const AI = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const AI2 = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>';

const crop = (extra: Partial<FigureItem> = {}): FigureItem => ({ imageUrl: CROP, svg: null, scale: 100, align: "center", layout: "below", ...extra });
const ai = (svg = AI, extra: Partial<FigureItem> = {}): FigureItem => ({ imageUrl: null, svg, scale: 100, align: "center", layout: "below", ...extra });

describe("figureColumnsFrom：配图落库唯一出口", () => {
    it("空数组 → 三字段全 null、hasFigure=false、比例回默认", () => {
        expect(figureColumnsFrom([])).toEqual({
            figuresJson: null,
            figureImageUrl: null,
            figureSvg: null,
            figureScale: 100,
            figureAlign: "center",
            hasFigure: false,
        });
    });

    it("只有裁切图 → 回写 figureImageUrl，figureSvg 必须是 null（不留旧 AI 图）", () => {
        const columns = figureColumnsFrom([crop()]);
        expect(columns.figureImageUrl).toBe(CROP);
        expect(columns.figureSvg).toBeNull();
        expect(columns.hasFigure).toBe(true);
        expect(JSON.parse(columns.figuresJson as string)).toHaveLength(1);
    });

    it("AI 图在前 → 回写 figureSvg，figureImageUrl 为 null", () => {
        const columns = figureColumnsFrom([ai(), crop()]);
        expect(columns.figureSvg).toBe(AI);
        expect(columns.figureImageUrl).toBeNull();
        expect(JSON.parse(columns.figuresJson as string)).toHaveLength(2);
    });

    it("无图源的条目被丢弃（不会写进库）", () => {
        const columns = figureColumnsFrom([{ imageUrl: null, svg: null, scale: 100, align: "center" }]);
        expect(columns.hasFigure).toBe(false);
        expect(columns.figuresJson).toBeNull();
    });
});

describe("replaceAiFigures：AI 重绘只替换 AI 图", () => {
    it("没有 AI 图时追加一张，裁切图不动", () => {
        const next = replaceAiFigures([crop()], AI);
        expect(next).toHaveLength(2);
        expect(next[0].imageUrl).toBe(CROP);
        expect(next[1].svg).toBe(AI);
    });

    it("已有 AI 图时就地替换，并沿用它的比例/方位/排布", () => {
        const next = replaceAiFigures([ai(AI, { scale: 70, align: "right", layout: "right" }), crop()], AI2);
        expect(next).toHaveLength(2);
        expect(next[0]).toMatchObject({ svg: AI2, scale: 70, align: "right", layout: "right" });
        expect(next[1].imageUrl).toBe(CROP);
    });

    it("AI 判定没有配图时只移除 AI 图，裁切图保留", () => {
        const next = replaceAiFigures([ai(), crop()], null);
        expect(next).toHaveLength(1);
        expect(next[0].imageUrl).toBe(CROP);
    });

    it("AI 判定没有配图且没有裁切图 → 空（hasFigure 落 false）", () => {
        expect(replaceAiFigures([ai()], null)).toEqual([]);
        expect(figureColumnsFrom(replaceAiFigures([ai()], null)).hasFigure).toBe(false);
    });

    it("多条 AI 图只留一张（旧数据异常时自愈）", () => {
        const next = replaceAiFigures([ai(), ai(AI2), crop()], AI);
        expect(next.filter((item) => item.svg)).toHaveLength(1);
        expect(next).toHaveLength(2);
    });

    it("不超过 MAX_FIGURES", () => {
        const many = Array.from({ length: MAX_FIGURES }, () => crop());
        expect(replaceAiFigures(many, AI)).toHaveLength(MAX_FIGURES);
    });
});
