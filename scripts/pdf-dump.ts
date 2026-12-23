/**
 * 调试用：把 PDF 的文字层按应用的真实算法还原出来，打印
 *   ① 每页文字项数量
 *   ② 还原后的行（含表格分隔符）
 *   ③ 分题结果（每题 label + 前几行）
 *   ④ 单元格粘连情况（是否存在"气体氮气氧气"这种）
 *
 * 用法：npx tsx scripts/pdf-dump.ts <pdf 路径>
 * 仅在排查导入问题时使用，不参与应用运行。
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type { PdfjsModule } from "@/lib/import/file-parsers/pdf/load-pdfjs";
import { reconstructLines, renderMarkdownTables } from "@/lib/import/file-parsers/pdf/layout";
import type { PdfLine, PdfTextItem } from "@/lib/import/file-parsers/pdf/layout";
import { splitQuestionText } from "@/lib/question-split/text";
import { normalizePdfText } from "@/lib/import/file-parsers/pdf/layout";

async function main() {
    const file = process.argv[2];
    if (!file || !fs.existsSync(file)) {
        console.error("用法：npx tsx scripts/pdf-dump.ts <pdf 路径>");
        process.exit(1);
    }
    const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfjsModule;
    const require_ = createRequire(import.meta.url);
    const standardFontDataUrl = pathToFileURL(require_.resolve("pdfjs-dist/package.json")).href
        .replace(/package\.json$/, "standard_fonts/");

    const data = new Uint8Array(fs.readFileSync(file));
    const doc = await pdfjs.getDocument({ data, standardFontDataUrl, useSystemFonts: true }).promise;
    const pages = [];
    const items: PdfTextItem[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
        const page = await doc.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1 });
        pages.push({ width: viewport.width, height: viewport.height });
        const content = await page.getTextContent();
        for (const item of content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>) {
            if (!item.str || !item.transform) continue;
            items.push({
                str: normalizePdfText(item.str),
                x: item.transform[4],
                y: item.transform[5],
                width: item.width ?? 0,
                height: item.height ?? 0,
                page: pageNumber,
            });
        }
    }
    console.log(`页数: ${doc.numPages} | 文字项: ${items.length}`);
    const lines: PdfLine[] = reconstructLines(items, pages);
    console.log(`还原行数: ${lines.length}`);

    const withSeparators = lines.filter((line) => line.text.includes(" | "));
    console.log(`\n=== 含单元格分隔符的行（${withSeparators.length} 条）===`);
    for (const line of withSeparators.slice(0, 15)) console.log(`  [p${line.page}] ${line.text}`);

    const glued = lines.filter((line) => /气体氮气|氮气氧气|[\u4e00-\u9fff]{6,}\d+%/.test(line.text));
    console.log(`\n=== 疑似粘连行（${glued.length} 条）===`);
    for (const line of glued.slice(0, 10)) console.log(`  [p${line.page}] ${line.text}`);

    const split = splitQuestionText(lines.map((line) => line.text).join("\n"));
    console.log(`\n=== 分题: ${split.questions.length} 条 (ambiguous=${split.ambiguous}) ===`);
    for (const question of split.questions.slice(0, 10)) {
        const rendered = renderMarkdownTables(question.text).split("\n").slice(0, 5).join("\n     ");
        console.log(`  第${question.label ?? "?"}题:\n     ${rendered}`);
    }
}

main().catch((error) => {
    console.error("解析失败:", error?.message ?? error);
    process.exit(1);
});