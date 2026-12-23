import { describe, expect, it } from "vitest";
import {
    chooseOptionColumns,
    maxColumnsForViewport,
    MOBILE_BREAKPOINT_PX,
    optionRequiresOwnRow,
} from "@/lib/question/option-columns";

/**
 * 选项排版规则（用户 2026-11-17 拍板，按实际宽度逐行判定）：
 *   3 个：三连 → A+B 一行 / C 一行 → 各一行
 *   4 个：四连 → A+B、C+D → 各一行
 * 选项内部不折行；4 个选项不排 3+1。
 */
describe("chooseOptionColumns", () => {
    it("4 个短选项放得下 → 1 行 4 个", () => {
        expect(chooseOptionColumns([57, 57, 57, 57], 700, 4)).toBe(4);
    });

    it("4 个中等选项：4 个放不下、2 个放得下 → 2 行各 2 个", () => {
        expect(chooseOptionColumns([146, 146, 146, 146], 541, 4)).toBe(2);
    });

    it("4 个长选项：2 个也放不下 → 各占一行", () => {
        expect(chooseOptionColumns([275, 275, 275, 275], 541, 4)).toBe(1);
        expect(chooseOptionColumns([502, 502, 502, 502], 541, 4)).toBe(1);
    });

    it("4 个选项永不排 3 列（避免 3+1 参差）", () => {
        const results = new Set<number>();
        for (let width = 10; width <= 600; width += 5) {
            results.add(chooseOptionColumns([width, width, width, width], 541, 4));
        }
        expect([...results].sort()).toEqual([1, 2, 4]);
    });

    it("3 个选项：放得下就一行", () => {
        expect(chooseOptionColumns([100, 100, 100], 541, 4)).toBe(3);
    });

    it("3 个选项：三个放不下但 A+B 放得下 → 2 列（A B / C，C 靠左）", () => {
        expect(chooseOptionColumns([200, 200, 200], 541, 4)).toBe(2);
        // A+B 放得下、C 再长也只影响第二行
        expect(chooseOptionColumns([150, 150, 300], 400, 4)).toBe(2);
    });

    it("3 个选项：连 A+B 都放不下 → 各占一行", () => {
        expect(chooseOptionColumns([400, 400, 400], 541, 4)).toBe(1);
    });

    it("按实际宽度判定：A+B 放得下就排 2 列，即使「最宽×2」会误判放不下", () => {
        // 最宽 400 ×2 = 800 > 500，但实际 A+B = 50+400+间距 = 466 ≤ 500
        expect(chooseOptionColumns([50, 400, 50, 50], 500, 4)).toBe(2);
    });

    it("2 个选项：放得下 1 行 2 个，否则各一行", () => {
        expect(chooseOptionColumns([100, 100], 541, 4)).toBe(2);
        expect(chooseOptionColumns([400, 400], 541, 4)).toBe(1);
    });

    it("手机最多 2 列", () => {
        expect(chooseOptionColumns([57, 57, 57, 57], 340, 2)).toBe(2);
    });

    it("容器太窄一律 1 列", () => {
        expect(chooseOptionColumns([502, 502, 502, 502], 300, 4)).toBe(1);
    });

    it("宽度非法（空数组 / 0 / NaN / 负容器）退回 1 列，不炸", () => {
        expect(chooseOptionColumns([], 700, 4)).toBe(1);
        expect(chooseOptionColumns([0, 0], 700, 4)).toBe(1);
        expect(chooseOptionColumns([Number.NaN, Number.NaN], 700, 4)).toBe(1);
        expect(chooseOptionColumns([100, 100], 0, 4)).toBe(1);
    });
});

describe("maxColumnsForViewport", () => {
    it("≤640px 视为手机，最多 2 列", () => {
        expect(maxColumnsForViewport(MOBILE_BREAKPOINT_PX)).toBe(2);
        expect(maxColumnsForViewport(375)).toBe(2);
    });

    it(">640px 允许 4 列", () => {
        expect(maxColumnsForViewport(MOBILE_BREAKPOINT_PX + 1)).toBe(4);
        expect(maxColumnsForViewport(1440)).toBe(4);
    });
});

describe("optionRequiresOwnRow", () => {
    it("选项里有图片或表格 → 必须独占整行", () => {
        expect(optionRequiresOwnRow("![图](a.png)", false)).toBe(true);
        expect(optionRequiresOwnRow("| a | b |", false)).toBe(true);
    });

    it("选项本身是裁图 → 独占整行", () => {
        expect(optionRequiresOwnRow("文字", true)).toBe(true);
    });

    it("普通文字 → 可并排", () => {
        expect(optionRequiresOwnRow("3个", false)).toBe(false);
    });
});