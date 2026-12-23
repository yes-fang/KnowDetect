import { describe, expect, it } from "vitest";
import { reconstructLines, renderMarkdownTables } from "@/lib/import/file-parsers/pdf/layout";
import type { PdfTextItem } from "@/lib/import/file-parsers/pdf/layout";

/** 造一行表格：每个单元格一个字高 12、间距 30（远超 0.8 字高），中文也不该被粘成一串 */
function tableRow(texts: string[], y: number, xs: number[]): PdfTextItem[] {
    return texts.map((str, index) => ({
        str,
        x: xs[index],
        y,
        width: str.length * 12,
        height: 12,
        page: 1,
    }));
}

describe("PDF 中文表格还原", () => {
    it("大间距的中文单元格之间插入分隔符（不再粘成一行）", () => {
        const xs = [50, 200, 320, 440, 600];
        const items = tableRow(["气体", "氮气", "氧气", "二氧化碳", "其他气体"], 700, xs);
        const lines = reconstructLines(items, [{ width: 800, height: 800 }]);
        expect(lines).toHaveLength(1);
        expect(lines[0].text).toBe("气体 | 氮气 | 氧气 | 二氧化碳 | 其他气体");
        expect(lines[0].text).not.toContain("气体氮气");
    });

    it("普通中文句子仍然不插空格（不受影响）", () => {
        const items = tableRow(["下面是", "气体成分表"], 700, [50, 90]);
        const lines = reconstructLines(items, [{ width: 800, height: 800 }]);
        expect(lines[0].text).toBe("下面是气体成分表");
    });

    it("连续同列数的行组装成 Markdown 表格", () => {
        const text = [
            "下面是正常情况下人体吸入、呼出气体成分表,通过分析,可以发现( )。",
            "气体 | 氮气 | 氧气 | 二氧化碳 | 其他气体",
            "吸入人体的空气 | 78% | 21% | 0.03% | 0.97%",
            "呼出体外的气体 | 78% | 16% | 4% | 2%",
            "A.呼吸就是吸入氧气、呼出二氧化碳的过程",
        ].join("\n");
        const rendered = renderMarkdownTables(text);
        expect(rendered).toContain("| 气体 | 氮气 | 氧气 | 二氧化碳 | 其他气体 |");
        expect(rendered).toContain("| --- | --- | --- | --- | --- |");
        expect(rendered).toContain("| 吸入人体的空气 | 78% | 21% | 0.03% | 0.97% |");
        expect(rendered).toContain("| 呼出体外的气体 | 78% | 16% | 4% | 2% |");
        // 题干与选项原样保留
        expect(rendered).toContain("通过分析,可以发现( )。");
        expect(rendered).toContain("A.呼吸就是吸入氧气、呼出二氧化碳的过程");
    });

    it("只有一行单元格时保留分隔符但不成表（至少能读懂）", () => {
        const rendered = renderMarkdownTables("气体 | 氮气 | 氧气");
        expect(rendered).toBe("气体 | 氮气 | 氧气");
    });

    it("列数不一致的相邻行不硬凑成表", () => {
        const text = ["气体 | 氮气 | 氧气", "78% | 21%"].join("\n");
        const rendered = renderMarkdownTables(text);
        expect(rendered).not.toContain("| --- |");
    });
    it("重复渲染是幂等的（避免二次包裹成 | | 车型 | … | |）", () => {
        const text = "车型 | 高铁 | 动车\n运行时间/小时 | 4 | 6";
        const once = renderMarkdownTables(text);
        expect(renderMarkdownTables(once)).toBe(once);
        expect(once).toContain("| 车型 | 高铁 | 动车 |");
        expect(renderMarkdownTables(once)).not.toContain("| |");
    });

});