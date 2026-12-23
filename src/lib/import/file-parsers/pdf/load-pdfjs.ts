/**
 * 加载 pdfjs-dist 的封装，与解析逻辑解耦，便于测试注入与环境适配。
 *
 * 应用内只在浏览器（客户端组件动态 import）中解析 PDF：使用 'pdfjs-dist'，设置 GlobalWorkerOptions.workerSrc
 * 指向 pdf.worker.min.mjs，解析在 worker 线程进行。
 * 本模块不得引用 Node 内置模块，否则客户端打包失败；测试用的 Node legacy 构建由
 * src/__tests__/helpers/pdf-node.ts 通过 parsePdf 的 pdfjs 选项注入。
 */
import type { getDocument, PDFDocumentProxy, PDFWorker } from "pdfjs-dist";
import { installModernJsPolyfills } from "@/lib/polyfills/modern-js";

/** pdfjs 模块的最小类型（只用到的部分），避免直接依赖具体版本的导出形状 */
export interface PdfjsModule {
    getDocument: typeof getDocument;
    GlobalWorkerOptions: { workerSrc: string };
    PDFWorker: typeof PDFWorker;
}

/** getDocument 参数：pdfjs 官方 DocumentParameters 只用到这三个外加 verbosity */
export interface PdfGetDocumentParams {
    data: Uint8Array;
    cMapUrl?: string;
    cMapPacked?: boolean;
    standardFontDataUrl?: string;
    verbosity?: number;
}

/**
 * 浏览器端 getDocument 默认参数：CMap 与标准字体数据放在 public/pdfjs/ 下（构建前由
 * scripts/copy-pdfjs-assets.mjs 从 pdfjs-dist 包内复制），供 pdfjs worker 按需加载。
 * 使用预定义中文 CMap（如 UniGB-UCS2-H）且未内嵌 ToUnicode 的 PDF 需要 cMapUrl 才能正确解码；
 * 非内嵌标准字体的渲染需要 standardFontDataUrl 提供字形数据。
 */
export function getPdfjsDefaultParams(): Pick<PdfGetDocumentParams, "cMapUrl" | "cMapPacked" | "standardFontDataUrl"> {
    return {
        cMapUrl: "/pdfjs/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/pdfjs/standard_fonts/",
    };
}

/** 惰性创建浏览器端缓存，避免模块顶层副作用（如被服务端组件误引） */
let browserCache: Promise<PdfjsModule> | null = null;

/** 浏览器端加载 pdfjs：动态 import 并设置 workerSrc（new URL 让打包器生成 chunk 引用） */
export function loadPdfjsBrowser(): Promise<PdfjsModule> {
    if (!browserCache) {
        browserCache = (async () => {
            // 先补 Uint8Array.toHex/toBase64/fromBase64：pdfjs 会直接调用，
            // Chrome < 130 没有这些方法，缺了就是「a.toHex is not a function」，预览与导入一起崩
            installModernJsPolyfills();
            const pdfjs = (await import("pdfjs-dist")) as unknown as PdfjsModule;
            // worker 有自己的全局，主线程的 polyfill 管不到；指向自带兜底的 worker 入口，
            // 否则 Chrome 128 上预览仍会「预览失败」（pdfjs 6 的 toHex 调用就发生在 worker 里）
            pdfjs.GlobalWorkerOptions.workerSrc = "/pdf-worker/polyfilled-worker.mjs";
            return pdfjs;
        })();
    }
    return browserCache;
}

export type { PDFDocumentProxy };
