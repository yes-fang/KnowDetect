/**
 * 调试用：把 PDF 解析出的每道题（含表格）输出成 JSON，便于修数据。
 * 用法：npx tsx scripts/pdf-questions.ts <pdf路径> [起始页] [结束页]
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type { PdfjsModule } from "@/lib/import/file-parsers/pdf/load-pdfjs";
import { reconstructLines, renderMarkdownTables, normalizePdfText } from "@/lib/import/file-parsers/pdf/layout";
import type { PdfTextItem } from "@/lib/import/file-parsers/pdf/layout";
import { splitQuestionText } from "@/lib/question-split/text";

async function main() {
    const file = process.argv[2];
    if (!file || !fs.existsSync(file)) {
        console.error("用法：npx tsx scripts/pdf-questions.ts <pdf路径>");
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
                x: item.transform[4], y: item.transform[5],
                width: item.width ?? 0, height: item.height ?? 0,
                page: pageNumber,
            });
        }
    }
    const lines = reconstructLines(items, pages);
    const split = splitQuestionText(lines.map((line) => line.text).join("\n"));
    const questions = split.questions.map((question) => ({
        label: question.label,
        text: renderMarkdownTables(question.text),
    }));
    console.log(JSON.stringify({ pageCount: doc.numPages, questions }, null, 2));
}

main().catch((error) => {
    console.error("解析失败:", error?.message ?? error);
    process.exit(1);
});