import { describe, it, expect } from "vitest";
import { assignItemColumns, detectColumnLayout } from "@/lib/homework/column-detect";
import type { OcrLine } from "@/lib/import/label-bands";

const L = (y: number, text: string, x = 0.1, w = 0.35): OcrLine => ({ text, x, y, w, h: 0.02 });
const R = (y: number, text: string, x = 0.55, w = 0.35): OcrLine => ({ text, x, y, w, h: 0.02 });

describe("assignItemColumns 文本锚点（双栏页 + 模型大 band）", () => {
    const lines: OcrLine[] = [
        L(0.29, "1.（1）仿照示例给各数分级，再读数。"),
        L(0.35, "34┆8006 读作："),
        L(0.45, "（2）读一读，写一写。"),
        L(0.55, "（3）把下面各数按从大到小排列。"),
        L(0.75, "2.（1）由八千万、四百万、二十万和二十组成。写作："),
        L(0.85, "（2）表示7009个万和205个一。读作："),
        R(0.31, "（1）六千零六十万零六写作（C）。"),
        R(0.40, "（2）下面各数中，一个零也不读的是（ ）。"),
        R(0.50, "（3）用三个0和三个6组成六位数。"),
        R(0.63, "（1）按要求在□里填0。"),
        R(0.79, "（3）读下面各数时，哪些0不用读？用“”标出来。"),
        R(0.90, "4.（1）写出由下面各数组成的数。"),
    ];
    const layout = detectColumnLayout(lines);

    it("layout 是 two_column", () => {
        expect(layout.kind).toBe("two_column");
    });

    it("大 band 不再误判横跨题，按文本锚点定栏并重算 band", () => {
        const hints = assignItemColumns(
            [
                { top: 80, bottom: 960, text: "（1）仿照示例给各数分级，再读数。 34|8006 读作：______" },
                { top: 300, bottom: 710, text: "（1）六千零六十万零六写作（　　）。 A. 60660006" },
                { top: 720, bottom: 1000, text: "（1）由八千万、四百万、二十万和二十组成。写作：____" },
            ],
            lines,
            layout,
        );
        // item0 左栏（文本锚点 y=0.29），band 重算到下一个左栏锚点 0.75
        expect(hints[0]?.column).toBe("left");
        expect(hints[0]?.top).toBeGreaterThan(250);
        expect(hints[0]?.top).toBeLessThan(330);
        expect(hints[0]?.bottom).toBeGreaterThan(700);
        expect(hints[0]?.bottom).toBeLessThan(800);
        // 框宽度只有左栏（不横跨整页）
        expect(hints[0]!.left).toBeLessThan(200);
        expect(hints[0]!.right).toBeLessThan(550);

        // item1 右栏
        expect(hints[1]?.column).toBe("right");
        expect(hints[1]!.left).toBeGreaterThan(500);

        // item2 左栏，下边界到页尾
        expect(hints[2]?.column).toBe("left");
        expect(hints[2]?.bottom).toBeGreaterThan(900);
    });

    it("右栏小题（小 band、带内左侧也有题号行）→ 按锚点判右栏，不并成全宽", () => {
        const hints = assignItemColumns(
            [{ top: 300, bottom: 380, text: "（1）六千零六十万零六写作（　　）。 A. 60660006" }],
            lines,
            layout,
        );
        expect(hints[0]?.column).toBe("right");
        expect(hints[0]!.left).toBeGreaterThan(500);
    });

    it("小带左栏题 + 右栏只有别题非选项行 → 不判横跨全宽（右栏须是 A./B./C./D. 选项行）", () => {
        const hints = assignItemColumns(
            [{ top: 285, bottom: 350, text: "1.（1）仿照示例给各数分级，再读数。" }],
            lines,
            layout,
        );
        expect(hints[0]?.column).toBe("left");
        expect(hints[0]!.right).toBeLessThan(550);
    });
});