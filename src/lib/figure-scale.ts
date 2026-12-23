/** 配图比例按题目保存，100% 保持原有显示尺寸。 */
export const DEFAULT_FIGURE_SCALE = 100;
export const MIN_FIGURE_SCALE = 10;
export const MAX_FIGURE_SCALE = 200;

export const FIGURE_ALIGNS = ['left', 'center', 'right'] as const;
export type FigureAlign = typeof FIGURE_ALIGNS[number];
export const DEFAULT_FIGURE_ALIGN: FigureAlign = 'center';

/**
 * 配图相对题干的方位（2026-11-17 用户要求「配图可以自由调整位置」）：
 *   below 题干下方（默认，老题外观不变）
 *   right 题干右侧（并排，省纵向空间）
 *   left  题干左侧
 * 宽度仍用 scale（%）：并排时是这一栏占容器宽的百分比。
 */
export const FIGURE_LAYOUTS = ['below', 'right', 'left'] as const;
export type FigureLayout = typeof FIGURE_LAYOUTS[number];
export const DEFAULT_FIGURE_LAYOUT: FigureLayout = 'below';

export function isValidFigureLayout(value: unknown): value is FigureLayout {
    return typeof value === 'string' && (FIGURE_LAYOUTS as readonly string[]).includes(value);
}

/** 兼容旧数据（没有 layout 字段 → 下方） */
export function normalizeFigureLayout(value: unknown): FigureLayout {
    return isValidFigureLayout(value) ? value : DEFAULT_FIGURE_LAYOUT;
}

export function isValidFigureScale(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value)
        && value >= MIN_FIGURE_SCALE && value <= MAX_FIGURE_SCALE;
}

/** 兼容旧数据和缺少比例字段的备份。 */
export function normalizeFigureScale(value: unknown): number {
    return isValidFigureScale(value) ? value : DEFAULT_FIGURE_SCALE;
}

export function isValidFigureAlign(value: unknown): value is FigureAlign {
    return typeof value === 'string' && (FIGURE_ALIGNS as readonly string[]).includes(value);
}

/** 兼容旧数据和缺少位置字段的备份。 */
export function normalizeFigureAlign(value: unknown): FigureAlign {
    return isValidFigureAlign(value) ? value : DEFAULT_FIGURE_ALIGN;
}
