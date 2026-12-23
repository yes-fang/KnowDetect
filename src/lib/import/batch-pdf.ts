import "server-only";

import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

/**
 * 批次原始 PDF 与页图缓存。
 *
 * 做「多题录入页」的左侧预览时，需要按页出图。做法不是把每页图片都从浏览器传上来，
 * 而是把原始 PDF 存一份在服务器，按需用 Ghostscript 渲染单页并缓存：
 *   wn-app/data/batch-pdfs/<batchId>.pdf        原始 PDF
 *   wn-app/data/batch-pages/<batchId>/page-N.jpg 渲染缓存（120dpi）
 *
 * 批次删除/丢弃时两个目录一起清理。
 */

const execFileAsync = promisify(execFile);

/** 页图渲染分辨率：120dpi 足够看清题干，单页约 150–250KB */
const RENDER_DPI = 120;

function pdfDir(): string {
    return process.env.BATCH_PDF_DIR || path.resolve(process.cwd(), "..", "data", "batch-pdfs");
}

function pageDir(batchId: string): string {
    return path.resolve(process.cwd(), "..", "data", "batch-pages", batchId);
}

/** 保存批次原始 PDF（base64 可带 data URL 前缀） */
export async function saveBatchPdf(batchId: string, base64: string): Promise<boolean> {
    const raw = base64.includes(",") ? base64.slice(base64.indexOf(",") + 1) : base64;
    if (!raw) return false;
    const buffer = Buffer.from(raw, "base64");
    if (buffer.byteLength === 0 || buffer.byteLength > 60 * 1024 * 1024) return false;
    await fs.mkdir(pdfDir(), { recursive: true });
    await fs.writeFile(path.join(pdfDir(), `${batchId}.pdf`), buffer);
    return true;
}

export async function deleteBatchPdf(batchId: string): Promise<void> {
    await fs.rm(path.join(pdfDir(), `${batchId}.pdf`), { force: true });
    await fs.rm(pageDir(batchId), { recursive: true, force: true });
}

export async function batchPdfExists(batchId: string): Promise<boolean> {
    try {
        await fs.access(path.join(pdfDir(), `${batchId}.pdf`));
        return true;
    } catch {
        return false;
    }
}

/**
 * 取某页图片（JPEG buffer）。首次调用用 gs 渲染并缓存，后续直接读缓存。
 * 页码越界或渲染失败返回 null。
 */
export async function readBatchPage(batchId: string, page: number): Promise<Buffer | null> {
    if (!Number.isInteger(page) || page < 1 || page > 2000) return null;
    const cachePath = path.join(pageDir(batchId), `page-${page}.jpg`);
    try {
        return await fs.readFile(cachePath);
    } catch {
        // 缓存未命中，走渲染
    }
    const pdfPath = path.join(pdfDir(), `${batchId}.pdf`);
    try {
        await fs.access(pdfPath);
    } catch {
        return null;
    }
    await fs.mkdir(pageDir(batchId), { recursive: true });
    try {
        await execFileAsync("gs", [
            "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=jpeg",
            `-r${RENDER_DPI}`, "-dJPEGQ=88",
            `-dFirstPage=${page}`, `-dLastPage=${page}`,
            `-sOutputFile=${cachePath}`,
            pdfPath,
        ], { timeout: 60_000 });
        return await fs.readFile(cachePath);
    } catch {
        return null;
    }
}

/** 已缓存的页图数量（用于前端判断是否需要渲染） */
export async function cachedPageCount(batchId: string): Promise<number> {
    try {
        const files = await fs.readdir(pageDir(batchId));
        return files.filter((name) => name.startsWith("page-") && name.endsWith(".jpg")).length;
    } catch {
        return 0;
    }
}