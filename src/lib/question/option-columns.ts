import { COLUMN_GAP_PX, decideColumns } from '@/lib/question/column-decision';

/**
 * 选择题选项排版：**按实际宽度**在有限档位里选最省行的一种。
 *
 * 规则（用户 2026-11-17 明确）：
 *   3 个选项：① 三个一行 → ② A、B 能并排（A+B ≤ 容器）→ `A B` / `C`（C 靠左）
 *            → ③ 连 A+B 都放不下 → 各占一行
 *   4 个选项：① 四个一行 → ② A+B 并排 → `A B` / `C D` → ③ 各占一行
 *   含图片 / 表格的选项：强制独占整行，不参与并排
 *
 * 2026-11-21 第 26 条：列数判定统一到 `lib/question/column-decision.ts`，
 * 这里只负责「手机最多 2 列」「选项是否必须独占一行」这些选择题专属规则。
 */

/** 列间距（px），与渲染时的 grid gap 共用同一常量（OptionGrid 从这里取，别再硬编码） */
export const OPTION_COLUMN_GAP_PX = COLUMN_GAP_PX;

/** 手机最大列数：窄屏排 4 列会把字挤成竖条 */
export const MOBILE_MAX_COLUMNS = 2;
/** 桌面最大列数 */
export const DESKTOP_MAX_COLUMNS = 4;
/** 手机断点（px），与 Tailwind 的 sm 一致 */
export const MOBILE_BREAKPOINT_PX = 640;

export type OptionColumns = 1 | 2 | 3 | 4;

/**
 * 选择列数（选择题专属入口）：候选列数、逐行判定、3 个选项 2+1 全部交给
 * `decideColumns()`，这里只把「手机最多 2 列」的限制传下去。
 *
 * @param optionWidthsPx 每个选项「单行」需要多宽（含选项标记 A.，浏览器实测值）
 * @param containerPx    可用容器宽度
 * @param maxColumns     当前设备允许的最大列数（手机 2 / 桌面 4）
 */
export function chooseOptionColumns(
    optionWidthsPx: readonly number[],
    containerPx: number,
    maxColumns: number,
): OptionColumns {
    const columns = decideColumns({
        cellWidthsPx: optionWidthsPx,
        containerPx,
        maxColumns: Math.max(1, Math.min(maxColumns, DESKTOP_MAX_COLUMNS)),
        allowRaggedThree: true,
        threeColumnFitRatio: 0.8,
    });
    return Math.max(1, Math.min(4, columns)) as OptionColumns;
}

/** 当前视口允许的最大列数 */
export function maxColumnsForViewport(viewportWidth: number): number {
    return viewportWidth <= MOBILE_BREAKPOINT_PX ? MOBILE_MAX_COLUMNS : DESKTOP_MAX_COLUMNS;
}

/**
 * 这个选项是否必须独占整行：含图片、表格，或本身是选项裁图。
 * 这类内容没法用等宽列并排。
 */
export function optionRequiresOwnRow(text: string, hasImage: boolean): boolean {
    if (hasImage) return true;
    return /!\[|\|/.test(text ?? "");
}