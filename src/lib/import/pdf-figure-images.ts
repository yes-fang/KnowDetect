/**
 * 文字版 PDF 的配图提取（浏览器端，整页一次 AI）
 *
 * 为什么不用矢量坐标：实测作业帮 PDF 的矢量元素是「整题边框/整段路径」，
 * 一个元素就覆盖整题（w≈528 h≈387），拿它定位图会框到整题文字。
 *
 * 做法：把「这一页」整页渲成图，一次请求让模型判「这页每道题有没有图、图在哪」，
 * 服务端按框裁好返回，前端贴到对应题目上。一页一次调用，没图的页由模型返回空。
 *
 * 关键点：一道题可能跨页（题干在第 N 页、图在第 N+1 页），所以按「题目在该页有区域」
 * 归属，而不是按题目起始页。
 */

import type { QuestionParseResult } from "@/lib/question-format/types";
import type { StructuredQuestion } from "@/lib/question-format/types";
import type { PdfDocumentProxyLike } from "@/lib/import/file-parsers/pdf/render-pages";
import { frontendLogger } from "@/lib/frontend-logger";
import { getErrorMessage } from "@/lib/error-message";

interface PageProxy {
    getViewport(params: { scale: number }): { width: number; height: number };
    render(params: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }): { promise: Promise<unknown> };
}

/** 整页渲染缩放：够模型看清题干与图形，又不至于请求体过大 */
const PAGE_RENDER_SCALE = 2.2;
const PAGE_JPEG_QUALITY = 0.82;
/** 单页 data URL 上限：超了降质量重试一次 */
const MAX_PAGE_DATA_URL = 3.5 * 1024 * 1024;

async function renderPageToDataUrl(page: PageProxy): Promise<string> {
    const viewport = page.getViewport({ scale: PAGE_RENDER_SCALE });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("CANVAS_UNSUPPORTED");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    let dataUrl = canvas.toDataURL("image/jpeg", PAGE_JPEG_QUALITY);
    if (dataUrl.length > MAX_PAGE_DATA_URL) dataUrl = canvas.toDataURL("image/jpeg", 0.6);
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
}

/** 多页配图纵向拼接：一题跨页时（如 (1) 在第1页、(2)(3)(4) 在第2页）合成一张 */
async function stitchImages(dataUrls: string[]): Promise<string> {
    if (dataUrls.length === 1) return dataUrls[0];
    const images = await Promise.all(dataUrls.map((dataUrl) => new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("FIGURE_IMAGE_LOAD_FAILED"));
        image.src = dataUrl;
    })));
    const gap = 8;
    const width = Math.max(...images.map((image) => image.width));
    const height = Math.min(2400, images.reduce((sum, image) => sum + image.height, 0) + gap * (images.length - 1));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("CANVAS_UNSUPPORTED");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    let offset = 0;
    for (const image of images) {
        if (offset + image.height > height) break;
        context.drawImage(image, 0, offset);
        offset += image.height + gap;
    }
    const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
}

/**
 * 为每道题补上「配图本体」（只挑真的配图，不框文字）。
 * 失败不阻断导入：记录 warning，题目照常进入草稿。
 */
export async function attachPdfFigureImages(
    buffer: ArrayBuffer,
    result: QuestionParseResult,
    questions: StructuredQuestion[],
    loadDocument: (buffer: ArrayBuffer) => Promise<PdfDocumentProxyLike>,
    onProgress?: (done: number, total: number) => void,
    warnings?: string[],
): Promise<StructuredQuestion[]> {
    const regions = result.pdfRegions ?? [];
    if (!result.pdfHasGraphics || regions.length === 0) return questions;

    // 题目 → 它涉及的页（跨页题在两个页面上都有区域）
    const questionsByPage = new Map<number, number[]>();
    regions.forEach((segments, index) => {
        if (index >= questions.length) return;
        for (const segment of segments ?? []) {
            const list = questionsByPage.get(segment.page) ?? [];
            if (!list.includes(index)) list.push(index);
            questionsByPage.set(segment.page, list);
        }
    });
    const pages = [...questionsByPage.keys()].sort((a, b) => a - b);
    if (pages.length === 0) return questions;

    const updated = [...questions];
    // 跨页题：每页各问一次，结果按题目累积，最后纵向拼接
    const cropsByIndex = new Map<number, string[]>();
    const doc = await loadDocument(buffer);
    try {
        let done = 0;
        // 逐页问 AI 判配图，每页一次网络往返（约 3~6s）。串行跑 14 页要 70s+，
        // 界面又一直停在「正在创建批次」，看起来像卡死。这里改成 3 路并发。
        const CONCURRENCY = 3;
        const detectPage = async (pageNumber: number): Promise<void> => {
            const indexes = questionsByPage.get(pageNumber) ?? [];
            if (indexes.length === 0) return;
            try {
                const page = (await doc.getPage(pageNumber)) as unknown as PageProxy;
                const pageImage = await renderPageToDataUrl(page);
                const response = await fetch("/api/import/figure-detect-page", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        pageImage,
                        items: indexes.map((index) => ({
                            key: String(index),
                            label: questions[index]?.label ?? "",
                            text: questions[index]?.text ?? "",
                        })),
                    }),
                });
                if (!response.ok) throw new Error(`FIGURE_DETECT_${response.status}`);
                const payload = await response.json() as { items?: Array<{ key: string; figureImage: string | null }> };
                for (const entry of payload.items ?? []) {
                    const index = Number(entry.key);
                    if (!Number.isInteger(index) || !entry.figureImage) continue;
                    const list = cropsByIndex.get(index) ?? [];
                    list.push(entry.figureImage);
                    cropsByIndex.set(index, list);
                }
            } catch (error) {
                frontendLogger.warn("[FileImport]", "Figure detect failed", { pageNumber, error: getErrorMessage(error) });
                warnings?.push(`第 ${pageNumber} 页配图识别失败：${getErrorMessage(error)}`);
            }
            done += 1;
            onProgress?.(done, pages.length);
        };
        const queue = [...pages];
        await Promise.all(
            Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
                for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
                    await detectPage(next);
                }
            }),
        );
        for (const [index, crops] of cropsByIndex) {
            try {
                updated[index] = { ...updated[index], figureImage: await stitchImages(crops) };
            } catch (error) {
                frontendLogger.warn("[FileImport]", "Stitch figure images failed", { index, error: getErrorMessage(error) });
                updated[index] = { ...updated[index], figureImage: crops[0] };
            }
        }
        return updated;
    } finally {
        try {
            await doc.cleanup?.();
        } catch {
            // 忽略清理失败
        }
    }
}