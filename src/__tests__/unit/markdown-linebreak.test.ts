import { describe, expect, it } from "vitest";
import { hardenLineBreaks, prepareMarkdownMath } from "@/lib/markdown-math";

describe("hardenLineBreaks 行尾硬换行", () => {
    it("单换行的相邻两行都补两个空格（避免渲染时粘成一行）", () => {
        const out = hardenLineBreaks("C.腹部\n2.经常进行体育锻炼");
        expect(out).toBe("C.腹部  \n2.经常进行体育锻炼");
    });

    it("空行不倒腾（段落分隔保持不变）", () => {
        expect(hardenLineBreaks("第一段\n\n第二段")).toBe("第一段\n\n第二段");
    });

    it("表格行不补空格（补了会破坏表格解析）", () => {
        const table = "| 气体 | 氮气 |\n| --- | --- |\n| 吸入 | 78% |";
        expect(hardenLineBreaks(table)).toBe(table);
    });

    it("表格块前补空行（否则 GFM 会把题干吃进表格），表格行本身不变", () => {
        const text = "题干\n| a | b |\n| --- | --- |\n| 1 | 2 |\nA.选项";
        const out = hardenLineBreaks(text);
        expect(out.startsWith("题干  \n\n| a | b |")).toBe(true);
        expect(out.endsWith("| 1 | 2 |\n\nA.选项")).toBe(true);
    });

    it("表格结束后补空行（否则紧随的「(1)…」被吸进表格）", () => {
        const text = "| a | b |\n| --- | --- |\n| 1 | 2 |\n(1)买中国象棋一共需要多少元?";
        const out = hardenLineBreaks(text);
        expect(out).toContain("| 1 | 2 |\n\n(1)买中国象棋一共需要多少元?");
    });

    it("代码块内不补空格", () => {
        const text = "```\nline1\nline2\n```";
        expect(hardenLineBreaks(text)).toBe(text);
    });

    it("已有两个空格的不重复添加", () => {
        expect(hardenLineBreaks("A.头部  \nB.胸部")).toBe("A.头部  \nB.胸部");
    });
});

describe("prepareMarkdownMath 集成", () => {
    it("题干逐行书写时保留换行，表格结构保留", () => {
        const text = [
            "下面是气体成分表:",
            "| 气体 | 氮气 | 氧气 |",
            "| --- | --- | --- |",
            "| 吸入 | 78% | 21% |",
            "A.呼吸就是吸入氧气",
            "B.成分完全相同",
        ].join("\n");
        const out = prepareMarkdownMath(text);
        expect(out).toContain("下面是气体成分表:  \n\n");
        expect(out).toContain("| 气体 | 氮气 | 氧气 |\n| --- | --- | --- |");
        expect(out).toContain("A.呼吸就是吸入氧气  \nB.成分完全相同");
    });

    it("公式渲染不受影响（行内公式仍被规范成 $…$）", () => {
        expect(prepareMarkdownMath("\\(26\\times48\\)")).toBe("$26\\times48$");
    });
});