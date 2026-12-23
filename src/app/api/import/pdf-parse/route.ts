import "server-only";
import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { badRequest, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { parsePdf } from "@/lib/import/file-parsers/pdf";
import type { PdfjsModule } from "@/lib/import/file-parsers/pdf/load-pdfjs";
import { MAX_CLIENT_SPLIT_QUESTIONS, MAX_CLIENT_SPLIT_TEXT_LENGTH } from "@/lib/question-split/text";

/**
 * POST /api/import/pdf-parse
 *
 * 服务端解析 PDF：浏览器只上传文件，不再自己跑解析。
 * 这样「解析规则」只存在于服务器，浏览器缓存再旧也不会产出旧结果
 * （历史上多次出现"表格又粘连了"，根因都是浏览器用了旧 JS）。
 */
const logger = createLogger("api:import:pdf-parse");
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_PDF_BYTES = 30 * 1024 * 1024;
const DATA_URL = /^data:application\/pdf;base64,[A-Za-z0-9+/]+=*$/;

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let body: { pdf?: string };
    try {
        body = await req.json() as { pdf?: string };
    } catch {
        return badRequest("PDF_PARSE_INVALID_INPUT");
    }
    const dataUrl = body.pdf ?? "";
    if (!DATA_URL.test(dataUrl)) return badRequest("PDF_PARSE_INVALID_INPUT");
    const buffer = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_PDF_BYTES) return badRequest("PDF_PARSE_TOO_LARGE");

    const started = Date.now();
    try {
        // 打包后动态 import 可能返回 { default: {...} }，两种形态都兼容
        const imported = await import("pdfjs-dist/legacy/build/pdf.mjs") as unknown as
            (PdfjsModule & { default?: PdfjsModule });
        const pdfjs = typeof imported.getDocument === "function"
            ? imported
            : (imported.default ?? imported) as PdfjsModule;
        if (typeof pdfjs.getDocument !== "function") {
            logger.error({ keys: Object.keys(imported as object).slice(0, 8) }, "pdfjs module shape unexpected");
            return internalError("PDF_PARSER_UNAVAILABLE");
        }
        // 标准字体目录：设备上 pdfjs-dist 在 node_modules 里，按运行目录找（不用 createRequire，
        // 打包成 CJS 后 import.meta.url 不可靠）
        const fontCandidates = [
            path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts"),
            path.join(process.cwd(), "..", "node_modules", "pdfjs-dist", "standard_fonts"),
        ];
        // pdfjs 在 Node 里会去找 pdf.worker.mjs；打包后它按相对产物路径推断，必然找不到
        // （报错：Setting up fake worker failed: Cannot find module .../.next/server/chunks/pdf.worker.mjs）
        // 显式把 worker 指到真实文件，绕开推断
        const workerPath = [
            path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs"),
            path.join(process.cwd(), "..", "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs"),
        ].find((candidate) => fs.existsSync(candidate));
        if (workerPath && pdfjs.GlobalWorkerOptions) {
            pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;
        } else {
            logger.warn({ workerPath }, "pdf.worker.mjs not found; parse may fail");
        }
        const fontDir = fontCandidates.find((dir) => fs.existsSync(dir));
        const standardFontDataUrl = fontDir ? `${pathToFileURL(fontDir).href}/` : undefined;
        // 复制成独立的 ArrayBuffer：pdfjs 会转移所有权，且 Buffer 的底层内存不一定是普通 ArrayBuffer
        const bytes = new Uint8Array(buffer.length);
        bytes.set(buffer);
        const result = await parsePdf(bytes.buffer, {
            pdfjs,
            standardFontDataUrl,
            splitOptions: { maxLength: MAX_CLIENT_SPLIT_TEXT_LENGTH, maxQuestions: MAX_CLIENT_SPLIT_QUESTIONS },
        });
        if ((result.errors ?? []).some((error) => error.reason === "INVALID_PDF")) {
            // 探针：把 pdfjs 的真实异常打出来（parsePdf 只回报 INVALID_PDF）
            try {
                const probeBytes = new Uint8Array(buffer.length);
                probeBytes.set(buffer);
                await pdfjs.getDocument({ data: probeBytes, ...(standardFontDataUrl ? { standardFontDataUrl } : {}), verbosity: 0 }).promise;
            } catch (probeError) {
                logger.error({ message: (probeError as Error)?.message, stack: (probeError as Error)?.stack?.slice(0, 400) }, 'pdfjs probe failed');
            }
        }
        logger.info({
            userId: user.id,
            bytes: buffer.byteLength,
            questions: result.questions.length,
            warnings: result.warnings,
            ms: Date.now() - started,
        }, "PDF parsed on server");
        return NextResponse.json(result);
    } catch (error) {
        logger.error({ error, userId: user.id }, "Server PDF parse failed");
        return internalError("PDF_PARSE_FAILED");
    }
});