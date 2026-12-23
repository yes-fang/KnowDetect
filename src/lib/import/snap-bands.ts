/**
 * 把「模型给的框」与「OCR 认出的题号行」融合成每道题的纵向区间。
 *
 * 为什么不能只信 OCR：手写题号、OCR 漏识别的题，行位置根本不存在。
 * 为什么不能只信模型：模型给的是百分比估算，实测会偏半行、吞下一题。
 *
 * 做法：OCR 认出的题号行作为「锚点」；锚点之间的题按模型给的高度比例分配空间。
 */

export interface SnapResult {
    /** 每道题的上边界（比例 0~1）；完全无法确定时为 null */
    tops: Array<number | null>;
}

/** 首锚点之前、末锚点之后的留白 */
const PAGE_TOP = 0.02;
const PAGE_BOTTOM = 0.99;
/** 末锚点之后没有下一题时，默认给的高度 */
const TAIL_HEIGHT = 0.14;

export function snapTopsByAnchors(
    modelHeights: number[],
    anchorTops: Array<number | null>,
): SnapResult {
    const count = modelHeights.length;
    const tops: Array<number | null> = new Array(count).fill(null);
    const anchors: Array<{ index: number; y: number }> = [];
    anchorTops.forEach((y, index) => {
        if (typeof y === "number" && Number.isFinite(y)) anchors.push({ index, y });
    });
    if (anchors.length === 0) return { tops };

    anchors.forEach((anchor) => {
        tops[anchor.index] = anchor.y;
    });

    const distribute = (from: number, to: number, startY: number, endY: number) => {
        if (to <= from || endY <= startY) return;
        const weights = modelHeights.slice(from, to);
        const total = weights.reduce((sum, weight) => sum + weight, 0) || (to - from);
        let cursor = startY;
        for (let index = from; index < to; index += 1) {
            tops[index] = Number(cursor.toFixed(4));
            cursor += ((endY - startY) * weights[index - from]) / total;
        }
    };

    const first = anchors[0];
    const last = anchors[anchors.length - 1];
    distribute(0, first.index, PAGE_TOP, first.y);
    for (let i = 0; i < anchors.length - 1; i += 1) {
        distribute(anchors[i].index, anchors[i + 1].index, anchors[i].y, anchors[i + 1].y);
    }
    distribute(last.index, count, last.y, Math.min(PAGE_BOTTOM, last.y + TAIL_HEIGHT));

    return { tops };
}