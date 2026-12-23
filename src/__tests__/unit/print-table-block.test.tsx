import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { groupTableBlocks } from "@/lib/print/print-question-lines";

/** GVE55F 真实数据（线上库导出）：题干 + 表格 + 3 个选项 */
const INTRO = [
    "下面是正常情况下人体吸入、呼出气体成分表,通过分析,可以发现( )。",
    "| 气体 | 氮气 | 氧气 | 二氧化碳 | 其他气体 |",
    "| --- | --- | --- | --- | --- |",
    "| 吸入人体的空气 | 78% | 21% | 0.03% | 0.97% |",
    "| 呼出体外的气体 | 78% | 16% | 4% | 2% |",
];

describe("复习打印：表格必须整块渲染", () => {
    it("连续的 | 行合并成一个块（4 行：表头+分隔+2 数据行）", () => {
        const blocks = groupTableBlocks(INTRO);
        expect(blocks).toHaveLength(1);
        expect(blocks[0].split("\n")).toHaveLength(4);
    });

    it("整块渲染出来是 1 个表格、3 行、5 列", () => {
        const [block] = groupTableBlocks(INTRO);
        const html = renderToStaticMarkup(<MarkdownRenderer content={block} />);
        expect((html.match(/<table/g) ?? []).length).toBe(1);
        const rows = (html.match(/<tr/g) ?? []).length;
        expect(rows).toBe(3); // 表头 + 2 数据行（分隔行不产生 <tr>）
        const firstRowCells = html.split("<tr")[1].split("</tr>")[0].match(/<t[hd]/g) ?? [];
        expect(firstRowCells).toHaveLength(5);
        // 第一列的行标题必须完整出现在同一格里
        expect(html).toContain("吸入人体的空气");
        expect(html).toContain("呼出体外的气体");
        // 单元格必须带 keep-all（中文不逐字断行）
        expect(html).toContain("word-break:keep-all");
    });

    it("按行拆开会连表格都不是（单行 markdown 无分隔行 → 段落）", () => {
        /* 记录一个被实测证伪的假设：曾以为打印页把表格按行拆成多个表格，
           实测 splitQuestion 本来就把表格当一个块，按行拆反而渲染不出 <table>，
           退化成带竖线的一堆文字。所以「整块」是底线，真正的变形元凶是宽度。 */
        const broken = INTRO.filter((line) => line.includes("|")).map((line) =>
            renderToStaticMarkup(<MarkdownRenderer content={line} />),
        );
        expect(broken.join("").match(/<table/g) ?? []).toHaveLength(0);
    });

    it("多个表格块之间用非 | 行隔开时不会被错误合并", () => {
        const blocks = groupTableBlocks(["| a | b |", "| --- | --- |", "| 1 | 2 |", "中间说明", "| c | d |", "| --- | --- |", "| 3 | 4 |"]);
        expect(blocks).toHaveLength(2);
    });

    it("没有表格时返回空数组", () => {
        expect(groupTableBlocks(["纯文字题干", "A. 选项一"])).toHaveLength(0);
    });
});