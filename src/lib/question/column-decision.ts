/**
 * 列数决策的**唯一实现**（第 26 条：列宽算法三处合一）。
 *
 * 背景（用户 2026-11-21 追问「改了这个另外的有变了」）：同一件事「一行放几个」
 * 原来被写了三遍，三套判据各不相同：
 *   1. `lib/question/option-columns.ts`  选择题选项 —— 浏览器实测每个选项宽度 ✅ 最准
 *   2. `lib/question/multi-column.ts`    词义/序号/空格表 —— 按字符估算宽度
 *   3. `lib/print/choice-options.ts`     打印分栏 —— 按「半角字符数」套两个固定阈值
 * 于是同一道题在详情页 2×2、打印却 4 个挤一行；改一处另两处不动。
 *
 * 现在三处都调 `decideColumns()`，只有「每个格子要多宽」这份数据的来源不同
 * （实测 px / 字符估算 px / 打印半角单位换算 px），决策规则只有一套。
 */

/** 列间距（px）。渲染时必须用同一个值（OptionGrid 从 option-columns 取同一常量） */
export const COLUMN_GAP_PX = 10;

/** 全角（汉字/标点）估算宽度 */
export const CJK_CHAR_PX = 15;
/** 半角（ASCII）估算宽度 */
export const ASCII_CHAR_PX = 8;

/**
 * 字符估算宽度（拿不到真实测量时的兜底，如服务端渲染、纯文本旁路）。
 * 与 multi-column 原有的 estimateWidthPx 同一口径。
 */
export function estimateTextWidthPx(text: string): number {
    let px = 0;
    for (const ch of text) {
        px += /[\u4e00-\u9fff\uff00-\uffef]/.test(ch) ? CJK_CHAR_PX : ASCII_CHAR_PX;
    }
    return px;
}

/** 打印用：把文字换算成「半角字符单位」（中文/全角 = 2，其余 = 1） */
export function halfWidthUnits(text: string): number {
    const plain = text.replace(/\$+/g, '').replace(/\\[a-zA-Z]+/g, '').replace(/[{}^_\\]/g, '');
    let units = 0;
    for (const char of plain) units += (char.codePointAt(0) ?? 0) >= 0x2e80 ? 2 : 1;
    return units;
}

/** 打印页的可用正文宽度（A4 竖版 96dpi 下扣掉页边距约 640px） */
export const PRINT_CONTENT_PX = 640;
/** 打印时一个「半角字符单位」的估算像素 */
export const PRINT_UNIT_PX = 8;

export interface ColumnDecisionInput {
    /** 每个格子「单行」需要多宽（px） */
    cellWidthsPx: readonly number[];
    /** 可用容器宽度（px） */
    containerPx: number;
    /** 本设备允许的最大列数 */
    maxColumns: number;
    /** 列间距，默认 COLUMN_GAP_PX */
    gapPx?: number;
    /**
     * 3 个格子时允许「2+1」形态（尾行只剩一个，用户明确允许）。
     * 只有选择题选项这一路允许；词表/序号表不支持参差。
     */
    allowRaggedThree?: boolean;
    /**
     * 容量折扣：3 个选项并排时按 80% 容器宽判定（刚好塞满会显得挤，且长选项易溢出）。
     */
    threeColumnFitRatio?: number;
}

/**
 * 候选列数（从多到少），只保留不会排出「尾行比首行更宽」的形态：
 *   - 1 列恒可用
 *   - 能整除格子数的列数（4 → 4/2/1；6 → 2/1）
 *   - 格子数本身（3 → 3）
 *   - 3 个格子且允许参差 → 额外插入 2（2+1）
 *
 * 注意：**不能用 maxColumns 截断候选列表**，否则 3 个格子 + 手机 2 列上限时会得到 [1,2]，
 * 先命中 1 列（2026-11-21 实测 ZZX8Mz 从 2 列退化成 1 列）。maxColumns 只在循环里跳过。
 */
function candidateColumns(count: number, allowRaggedThree: boolean): number[] {
    const candidates: number[] = [];
    for (let columns = Math.min(count, 4); columns >= 1; columns -= 1) {
        if (columns === 1 || columns === count || count % columns === 0) candidates.push(columns);
    }
    if (allowRaggedThree && count === 3 && !candidates.includes(2)) candidates.splice(1, 0, 2);
    return candidates;
}

/**
 * 决策：返回能用且最省行的列数。
 * 逐行累加判定（不是「最宽 × 列数」）—— 后者偏保守，会把本来排得下的 A+B 误判成放不下。
 */
export function decideColumns({
    cellWidthsPx,
    containerPx,
    maxColumns,
    gapPx = COLUMN_GAP_PX,
    allowRaggedThree = false,
    threeColumnFitRatio = 0.8,
}: ColumnDecisionInput): number {
    const widths = cellWidthsPx.filter((width) => Number.isFinite(width) && width > 0);
    if (widths.length === 0) return 1;
    if (!Number.isFinite(containerPx) || containerPx <= 0) return 1;
    if (maxColumns < 1) return 1;

    const fitContainer = widths.length === 3 ? containerPx * threeColumnFitRatio : containerPx;

    for (const columns of candidateColumns(widths.length, allowRaggedThree)) {
        // maxColumns 只在这里过滤：候选列表必须保持「从多到少」的完整顺序
        if (columns < 1 || columns > maxColumns) continue;
        let fits = true;
        for (let start = 0; start < widths.length; start += columns) {
            const row = widths.slice(start, start + columns);
            const needed = row.reduce((sum, width) => sum + width, 0) + gapPx * (row.length - 1);
            if (needed > fitContainer) {
                fits = false;
                break;
            }
        }
        if (fits) return columns;
    }
    return 1;
}
