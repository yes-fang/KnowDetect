/**
 * 英语题「画线部分」补标记（浏览器端）。
 *
 * 背景：PDF 文字层没有下划线（它是图形层画的线），拍照 OCR 也只吐纯文本，
 * 「判断画线部分发音是否相同」这类题会丢掉最关键的信息。
 *
 * 做法与配图一致：按页把整页渲成图，一次请求让模型把画线部分补成 <u>…</u>；
 * 只有「看起来是英语」的题才参与，页内没有英语题就不发请求。
 * 服务端会校验「去掉标记后原文不变」，模型改写题干会被直接丢弃。
 */

import type { QuestionParseResult, StructuredQuestion } from "@/lib/question-format/types";
import type { PdfDocumentProxyLike } from "@/lib/import/file-parsers/pdf/render-pages";
import { frontendLogger } from "@/lib/frontend-logger";
import { getErrorMessage } from "@/lib/error-message";

interface PageProxy {
    getViewport(params: { scale: number }): { width: number; height: number };
    render(params: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }): { promise: Promise<unknown> };
}

const PAGE_RENDER_SCALE = 2.2;
const PAGE_JPEG_QUALITY = 0.82;
const MAX_PAGE_DATA_URL = 3.5 * 1024 * 1024;
/** 题干发给模型的最大字符数（只要够定位，不用整段） */
const MAX_ITEM_TEXT = 400;
/** 一次请求最多带多少题（与路由端一致） */
const MAX_ITEMS_PER_CALL = 20;

/**
 * 判断一段文字是否是英语（拉丁字母占绝对多数）。
 * 语文/数学题里偶尔夹英文单词，但字母密度远达不到这个阈值。
 */
export function looksEnglish(text: string): boolean {
    const trimmed = (text ?? "").trim();
    if (trimmed.length < 12) return false;
    let latin = 0;
    let cjk = 0;
    for (const char of trimmed) {
        const code = char.codePointAt(0) ?? 0;
        if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
        else if (/[A-Za-z]/.test(char)) latin += 1;
    }
    if (latin < 12) return false;
    return latin / (latin + cjk) >= 0.7;
}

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

/** 把 ArrayBuffer 转 data URL（图片批次用整张原图） */
async function bufferToDataUrl(buffer: ArrayBuffer, mimeType: string): Promise<string> {
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("FILE_READ_FAILED"));
        reader.readAsDataURL(new Blob([buffer], { type: mimeType }));
    });
}

interface UnderlineItemResult {
    key: string;
    text: string;
}

/** 一次请求：把这一页/这张图里的画线部分补成 <u>…</u> */
async function detectUnderlines(image: string, questions: Array<{ key: string; label: string; text: string }>): Promise<Map<string, string>> {
    const applied = new Map<string, string>();
    if (questions.length === 0) return applied;
    const response = await fetch("/api/import/underline-detect-page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            pageImage: image,
            items: questions.slice(0, MAX_ITEMS_PER_CALL).map((question) => ({
                key: question.key,
                label: question.label,
                text: question.text.slice(0, MAX_ITEM_TEXT),
            })),
        }),
    });
    if (!response.ok) throw new Error(`UNDERLINE_DETECT_${response.status}`);
    const payload = await response.json() as { items?: UnderlineItemResult[] };
    for (const entry of payload.items ?? []) {
        if (typeof entry?.key === "string" && typeof entry?.text === "string") applied.set(entry.key, entry.text);
    }
    return applied;
}

function mergeTexts(questions: StructuredQuestion[], applied: Map<string, string>): StructuredQuestion[] {
    if (applied.size === 0) return questions;
    return questions.map((question, index) => {
        const text = applied.get(String(index));
        if (!text || text === question.text) return question;
        return { ...question, text };
    });
}

/**
 * 图片批次（拍照/相册）：整张原图 + 里面所有英语题，一次请求。
 * 图片批次没有分页信息，整图就是这一「页」。
 */
export async function attachUnderlinesFromImage(
    buffer: ArrayBuffer,
    mimeType: string,
    questions: StructuredQuestion[],
    warnings?: string[],
): Promise<StructuredQuestion[]> {
    const englishIndexes = questions
        .map((question, index) => ({ question, index }))
        .filter((entry) => looksEnglish(entry.question.text ?? ""));
    if (englishIndexes.length === 0) return questions;

    try {
        const image = await bufferToDataUrl(buffer, mimeType);
        const applied = await detectUnderlines(
            image,
            englishIndexes.map((entry) => ({
                key: String(entry.index),
                label: entry.question.label ?? "",
                text: entry.question.text ?? "",
            })),
        );
        return mergeTexts(questions, applied);
    } catch (error) {
        frontendLogger.warn("[FileImport]", "Underline detect failed (image)", { error: getErrorMessage(error) });
        warnings?.push(`画线识别失败：${getErrorMessage(error)}`);
        return questions;
    }
}

/**
 * PDF 批次：按页渲染，逐页请求（页内含英语题才请求），3 路并发。
 * 与配图提取一样按「题目在该页有区域」归属，跨页题也能覆盖。
 */
export async function attachPdfUnderlines(
    buffer: ArrayBuffer,
    result: QuestionParseResult,
    questions: StructuredQuestion[],
    loadDocument: (buffer: ArrayBuffer) => Promise<PdfDocumentProxyLike>,
    onProgress?: (done: number, total: number) => void,
    warnings?: string[],
): Promise<StructuredQuestion[]> {
    const regions = result.pdfRegions ?? [];
    if (regions.length === 0) return questions;

    const englishByPage = new Map<number, number[]>();
    regions.forEach((segments, index) => {
        if (index >= questions.length) return;
        if (!looksEnglish(questions[index]?.text ?? "")) return;
        for (const segment of segments ?? []) {
            const list = englishByPage.get(segment.page) ?? [];
            if (!list.includes(index)) list.push(index);
            englishByPage.set(segment.page, list);
        }
    });
    const pages = [...englishByPage.keys()].sort((a, b) => a - b);
    if (pages.length === 0) return questions;

    const applied = new Map<string, string>();
    const doc = await loadDocument(buffer);
    try {
        let done = 0;
        const CONCURRENCY = 3;
        const runPage = async (pageNumber: number): Promise<void> => {
            const indexes = englishByPage.get(pageNumber) ?? [];
            if (indexes.length === 0) return;
            try {
                const page = (await doc.getPage(pageNumber)) as unknown as PageProxy;
                const pageImage = await renderPageToDataUrl(page);
                const pageApplied = await detectUnderlines(
                    pageImage,
                    indexes.map((index) => ({
                        key: String(index),
                        label: questions[index]?.label ?? "",
                        text: questions[index]?.text ?? "",
                    })),
                );
                for (const [key, text] of pageApplied) applied.set(key, text);
            } catch (error) {
                frontendLogger.warn("[FileImport]", "Underline detect failed", { pageNumber, error: getErrorMessage(error) });
                warnings?.push(`第 ${pageNumber} 页画线识别失败：${getErrorMessage(error)}`);
            }
            done += 1;
            onProgress?.(done, pages.length);
        };
        const queue = [...pages];
        await Promise.all(
            Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
                for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
                    await runPage(next);
                }
            }),
        );
        return mergeTexts(questions, applied);
    } finally {
        try {
            await doc.cleanup?.();
        } catch {
            // 忽略清理失败
        }
    }
}
