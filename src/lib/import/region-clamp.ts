/**
 * 分题区域纠偏：相邻两题的框选区域不得纵向重叠。
 * 目的：模型给的区域常常越界，后一题被裁进前一题的图里，识别时表现为「吞题」。
 *
 * 坐标系与 DraftRegion 一致：x / y / width / height 均为相对整张图的 0～1 比例。
 */

export interface SplitRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** 收窄后允许保留的最小高度（占整图比例） */
const MIN_HEIGHT = 0.02;
/** 认为是「重叠」的最小容差 */
const EPSILON = 0.002;

/**
 * @param gap 相邻两题之间保留的纵向空隙（0～1 比例）。
 *   设为 0 时框边相接（历史行为，测试用例依赖）；录入链路用 0.004，
 *   避免后一题把前一题尾行的笔迹/选项蹭进自己的裁图里（实测接缝 gap 为 0 时最易发生）。
 */
export function clampOverlappingRegions<T extends { regions: SplitRect[] }>(items: T[], gap = 0): T[] {
    const info = items.map((item, index) => {
        const rects = item.regions.filter((r) => r.width > 0 && r.height > 0);
        if (rects.length === 0) {
            return { index, top: Number.NaN, bottom: Number.NaN, left: Number.NaN, right: Number.NaN };
        }
        return {
            index,
            top: Math.min(...rects.map((r) => r.y)),
            bottom: Math.max(...rects.map((r) => r.y + r.height)),
            left: Math.min(...rects.map((r) => r.x)),
            right: Math.max(...rects.map((r) => r.x + r.width)),
        };
    });

    const ordered = info.filter((row) => Number.isFinite(row.top)).sort((a, b) => a.top - b.top);

    const nextTopByIndex = new Map<number, number>();
    for (let i = 0; i < ordered.length - 1; i += 1) {
        const current = ordered[i];
        const next = ordered[i + 1];
        const horizontallyOverlaps = current.right > next.left + EPSILON && next.right > current.left + EPSILON;
        if (!horizontallyOverlaps) continue;
        const limit = next.top - gap;
        if (current.bottom <= limit + EPSILON) continue;
        nextTopByIndex.set(current.index, limit);
    }

    if (nextTopByIndex.size === 0) return items;

    return items.map((item, index) => {
        const nextTop = nextTopByIndex.get(index);
        if (nextTop === undefined) return item;
        const regions = item.regions.map((rect) => {
            const bottom = rect.y + rect.height;
            if (bottom <= nextTop + EPSILON) return rect;
            // 起点已经压到后一题上：保留最小高度，避免裁出空图
            if (rect.y >= nextTop - EPSILON) return { ...rect, height: MIN_HEIGHT };
            return { ...rect, height: Math.max(MIN_HEIGHT, nextTop - rect.y) };
        });
        return { ...item, regions };
    });
}