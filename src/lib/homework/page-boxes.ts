import { createLogger } from "@/lib/logger";
import { detectPaperBox, parsePageDataUrls } from "@/lib/homework-crop";
import type { PageBoxRatio } from "@/lib/homework/types";

const logger = createLogger("lib:homework:page-boxes");

/**
 * 每页「像素尺寸 + 纸面框比例」缓存。
 * 详情页每次打开都要用，而 detectPaperBox 要解一遍灰度原图（2~3MP，约 100~200ms/页），
 * 所以按 batchId 缓存在进程内；页图在批次生命周期内不变。
 */
const cache = new Map<string, PageBoxRatio[]>();
const inflight = new Map<string, Promise<PageBoxRatio[]>>();

export async function loadPageBoxes(batchId: string, imagesJson: string): Promise<PageBoxRatio[]> {
    const hit = cache.get(batchId);
    if (hit) return hit;
    const running = inflight.get(batchId);
    if (running) return running;

    const task = (async () => {
        // 延迟 import，避免 sharp 进入不需要它的运行时路径
        const sharp = (await import("sharp")).default;
        const pages = parsePageDataUrls(imagesJson);
        const out: PageBoxRatio[] = [];
        for (let index = 0; index < pages.length; index++) {
            const dataUrl = pages[index];
            try {
                const base64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
                const buf = Buffer.from(base64, "base64");
                const meta = await sharp(buf).metadata();
                const width = meta.width ?? 0;
                const height = meta.height ?? 0;
                if (!width || !height) continue;
                const paper = await detectPaperBox(buf);
                out.push({
                    index,
                    width,
                    height,
                    // 识别不到桌面边（整张就是纸）时按整图算，叠加框才不会整体缩进
                    paperTop: paper ? paper.top / height : 0,
                    paperBottom: paper ? paper.bottom / height : 1,
                    paperLeft: paper ? paper.left / width : 0,
                    paperRight: paper ? paper.right / width : 1,
                });
            } catch (error) {
                logger.warn({ batchId, index, error: String(error) }, "page box failed");
            }
        }
        cache.set(batchId, out);
        return out;
    })();

    inflight.set(batchId, task);
    try {
        return await task;
    } finally {
        inflight.delete(batchId);
    }
}