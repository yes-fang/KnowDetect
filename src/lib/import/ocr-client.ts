/** 本地 OCR 服务客户端（127.0.0.1:8805，复用 Hermes venv 里的 RapidOCR） */
import type { OcrLine } from "./label-bands";

const DEFAULT_URL = "http://127.0.0.1:8805";
const TIMEOUT_MS = 45_000;

export interface OcrResult {
    lines: OcrLine[];
    width: number;
    height: number;
}

/**
 * 识别一张图里的文字行。服务不可用或超时时返回 null，
 * 调用方必须回退到模型给的区域（不能让整条链路失败）。
 */
export async function ocrImage(imageBase64: string): Promise<OcrResult | null> {
    const base = (process.env.OCR_SERVICE_URL ?? DEFAULT_URL).replace(/\/$/, "");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(`${base}/ocr`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image: imageBase64 }),
            signal: controller.signal,
        });
        if (!response.ok) return null;
        const data = await response.json() as Partial<OcrResult> & { error?: string };
        if (data.error || !Array.isArray(data.lines)) return null;
        return { lines: data.lines, width: data.width ?? 0, height: data.height ?? 0 };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}