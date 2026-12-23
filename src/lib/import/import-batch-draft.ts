/**
 * 模型分题结果 → 图片批次草稿（区域 OCR 纠偏 + 重叠收窄；从 import-batches.ts 拆出）。
 */
import { clampOverlappingRegions } from "./region-clamp";
import { locateBandsByLabel } from "./label-bands";
import { ocrImage } from "./ocr-client";
import { snapTopsByAnchors } from "./snap-bands";
import { splitQuestionsForUser } from "@/lib/question/question-analysis";
import { newItemKey } from "@/lib/question-split/draft";
import type { BatchDraft, DraftItem } from "@/lib/question-split/draft";
import type { ImportBatchSource } from "@/lib/import/import-batch-types";

/** 模型分题结果转为草稿：没有区域的图片题默认不选，等用户框选 */
export async function draftFromSplit(
    result: Awaited<ReturnType<typeof splitQuestionsForUser>>,
    source: ImportBatchSource,
    imageBase64?: string | null,
    /** 新管线（批改作业同款）已经用锚点算好区域，不要再跑旧的 OCR 纠偏覆盖 */
    refineWithOcr = true,
): Promise<BatchDraft> {
    const keys: string[] = [];
    let questions = result.questions;
    if (source === 'image' && refineWithOcr) {
        // 用本地 OCR 的题号行纠正模型给的百分比区域：模型估的框经常偏半行/吞下一题，
        // 文字行位置是像素级准确的（实测模型第3题偏 6.8%）。
        const ocr = imageBase64 ? await ocrImage(imageBase64) : null;
        const rawBands = ocr ? locateBandsByLabel(questions.map((question) => question.label), ocr.lines) : [];
        // 锚点 = OCR 认出的题号行；锚点之间的题（手写题号、OCR 认不出）按模型高度比例分配空间
        const modelHeights = questions.map((question) => Math.max(0.02, question.regions[0]?.height ?? 0.1));
        const { tops } = snapTopsByAnchors(modelHeights, rawBands.map((band) => (band ? band.y : null)));
        if (tops.some((top) => top !== null)) {
            questions = questions.map((question, index) => {
                const top = tops[index];
                if (top === null) return question;
                const nextTop = tops[index + 1];
                const bottom = typeof nextTop === "number" ? nextTop : Math.min(0.99, top + 0.12);
                return { ...question, regions: [{ x: 0, y: top, width: 1, height: Number(Math.max(0.02, bottom - top).toFixed(4)) }] };
            });
        }
        // 兜底：相邻题的重叠区域收窄，避免后一题被裁进前一题
        // 接缝留 4‰ 空隙：实测相接时后一题裁图会带上前一题尾行
        questions = clampOverlappingRegions(questions, 0.004);
    }
    return {
        items: questions.map((question): DraftItem => {
            const key = newItemKey(keys);
            keys.push(key);
            return {
                key,
                label: question.label,
                text: question.text,
                material: question.material,
                section: question.section,
                selected: source === 'image' ? question.regions.length > 0 : question.text.trim().length > 0,
                regions: question.regions,
                hasFigure: question.hasFigure,
                flags: question.flags,
            };
        }),
        ignored: result.ignored.slice(0, 200),
        warnings: result.warnings,
    };
}
