/**
 * 作业帮式批改结果页：把 regionJson（相对纸面的千分比）换算成原图上的 0-1 位置。
 *
 * 约定（与后端 cropRegionToJpeg 完全一致，改一处必须同时改另一处）：
 * - region.top / region.bottom：相对「纸面」高度的千分比（0-1000）
 * - region.left / region.right：相对「纸面」宽度的千分比（0-1000，可选；缺省 = 整幅宽）
 * - region.column：left | right | full（双栏页的栏归属；仅标记，不参与换算）
 * - pageBox.paperTop / paperBottom / paperLeft / paperRight：纸面在整张照片里的 0-1 位置
 * 前端画框、后端裁图都走这一套，否则框和图对不上。
 */

export interface CropRegion {
    page?: number;
    top?: number;
    bottom?: number;
    column?: "left" | "right" | "full";
    left?: number;
    right?: number;
}

export interface CropBand {
    /** 相对整张照片高度的 0-1 */
    top: number;
    bottom: number;
}

export interface RectBand extends CropBand {
    /** 相对整张照片宽度的 0-1 */
    left: number;
    right: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function parseRegion(raw: string | null | undefined): CropRegion {
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return {};
        return {
            page: Number.isFinite(parsed.page) ? Number(parsed.page) : undefined,
            top: Number.isFinite(parsed.top) ? Number(parsed.top) : undefined,
            bottom: Number.isFinite(parsed.bottom) ? Number(parsed.bottom) : undefined,
            column: parsed.column === "left" || parsed.column === "right" || parsed.column === "full" ? parsed.column : undefined,
            left: Number.isFinite(parsed.left) ? Number(parsed.left) : undefined,
            right: Number.isFinite(parsed.right) ? Number(parsed.right) : undefined,
        };
    } catch {
        return {};
    }
}

/**
 * region（纸面千分比）→ 整图 0-1 区间（纵向）。
 * 没有 top/bottom 时返回 null（该题没有坐标，画不出框；不能猜一个）。
 */
export function regionToBand(
    region: CropRegion,
    paperTop: number,
    paperBottom: number,
): CropBand | null {
    if (!Number.isFinite(region.top) || !Number.isFinite(region.bottom)) return null;
    const top = region.top as number;
    const bottom = region.bottom as number;
    if (bottom <= top) return null;

    const paperSpan = clamp01(paperBottom) - clamp01(paperTop);
    const span = paperSpan > 0.05 ? paperSpan : 1; // 纸面框异常小时按整图算
    const base = paperSpan > 0.05 ? clamp01(paperTop) : 0;

    const bandTop = clamp01(base + (clamp01(top / 1000)) * span);
    const bandBottom = clamp01(base + (clamp01(bottom / 1000)) * span);
    if (bandBottom - bandTop < 0.004) return null; // 太薄画出来是条线，没意义
    return { top: bandTop, bottom: bandBottom };
}

/**
 * region（纸面千分比）→ 整图 0-1 矩形（纵向 + 横向）。
 * 没有 left/right 时横向取整幅纸面（旧数据 = 单栏行为，完全兼容）。
 */
export function regionToRect(
    region: CropRegion,
    paperTop: number,
    paperBottom: number,
    paperLeft = 0,
    paperRight = 1,
): RectBand | null {
    const band = regionToBand(region, paperTop, paperBottom);
    if (!band) return null;

    const leftRatio = clamp01(paperLeft);
    const rightRatio = clamp01(paperRight);
    const paperW = rightRatio - leftRatio;
    if (paperW <= 0.05) {
        return { ...band, left: 0, right: 1 };
    }
    const hasHorizontal =
        typeof region.left === "number" &&
        typeof region.right === "number" &&
        region.right > region.left;
    if (!hasHorizontal) {
        // 旧数据（无 left/right）：保持原来的整幅宽画框，不改渲染
        return { ...band, left: 0, right: 1 };
    }
    const left = clamp01(leftRatio + clamp01((region.left as number) / 1000) * paperW);
    const right = clamp01(leftRatio + clamp01((region.right as number) / 1000) * paperW);
    if (right - left < 0.02) return { ...band, left: leftRatio, right: rightRatio };
    return { ...band, left, right };
}
