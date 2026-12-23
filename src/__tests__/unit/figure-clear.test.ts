import { describe, expect, it } from "vitest";
import { updateErrorItemSchema } from "@/lib/schemas/error-items";
import { resolveFigures } from "@/lib/question/figures";

/**
 * 2026-11-16 用户报 RkgQhM：删掉配图并保存后，系统又把配图恢复了。
 *
 * 根因：PUT /api/error-items/:id 的 schema 不收 figureSvg，前端删空时提交的
 * figureSvg:null 被 zod 丢弃 → 库里旧 SVG 残留 → resolveFigures 在 figuresJson
 * 为空时回落到它，配图“复活”。
 */
describe("删空配图能真正清库", () => {
    it("schema 必须接收 figureSvg:null（否则旧 SVG 永远删不掉）", () => {
        const parsed = updateErrorItemSchema.safeParse({
            figuresJson: null,
            figureImageUrl: null,
            figureSvg: null,
            figureScale: 100,
            figureAlign: "center",
        });
        expect(parsed.success).toBe(true);
        expect(parsed.success && "figureSvg" in parsed.data).toBe(true);
        expect(parsed.success && parsed.data.figureSvg).toBeNull();
    });

    it("多图、单图全清空时 resolveFigures 返回空（不会再回填旧图）", () => {
        expect(resolveFigures({
            figuresJson: null,
            figureImageUrl: null,
            figureSvg: null,
            figureScale: 100,
            figureAlign: "center",
        })).toEqual([]);
    });

    it("仍有 SVG 时会渲染出一张（回归保护）", () => {
        const figures = resolveFigures({
            figuresJson: null,
            figureImageUrl: null,
            figureSvg: "<svg></svg>",
            figureScale: 100,
            figureAlign: "center",
        });
        expect(figures).toHaveLength(1);
        expect(figures[0].svg).toBe("<svg></svg>");
    });
});