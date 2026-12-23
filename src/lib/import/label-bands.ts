/**
 * 题号反查定位：模型只给「题号标签」，真实位置从 OCR 行里找。
 *
 * 为什么不信模型的百分比：实测同一张图，模型给第 3 题起点 0.62，
 * OCR 里「第3题」那行实际在 0.688 —— 偏 6.8%，裁图就会把上一题的尾巴带进来。
 */

export interface OcrLine {
    text: string;
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface Band {
    /** 上边界（相对整图 0～1） */
    y: number;
    /** 高度（相对整图 0～1） */
    height: number;
}

/** 上边界向上留的白，下边界向上收回一点，避免带进下一题的题号行 */
const TOP_PAD = 0.004;
const BOTTOM_PAD = 0.006;
/** 题号行允许的最大长度：行首题号后面常跟整行题干（如「1.某经济开发区…」） */
const MAX_LABEL_LENGTH = 100;

/** 从标签里取出数字：「第3题」→3，「3」→3，「(3)」→3 */
export function labelNumber(label: string | null | undefined): number | null {
    if (!label) return null;
    const match = /(\d+)/.exec(label);
    if (!match) return null;
    const value = Number(match[1]);
    return Number.isFinite(value) && value > 0 ? value : null;
}

/** 这一行像不像「第 N 题」的题号行 */
export function lineMatchesLabel(text: string, number: number): boolean {
    const raw = text.replace(/\s+/g, "");
    if (raw.length === 0 || raw.length > MAX_LABEL_LENGTH) return false;
    const patterns = [
        `^第${number}题`,
        `^第${number}道题`,
        `^${number}[.、．]`,
        `^${number}[)）]`,
        `^[（(]${number}[）)]`,
    ];
    return patterns.some((pattern) => new RegExp(pattern).test(raw));
}

/**
 * 按题号顺序定位每道题在页面上的纵向区间。
 * - 顺序必须递增（同一页从上到下），避免命中页眉/答案册里的重复题号
 * - 下边界 = 下一题的题号行；最后一题到页尾
 * - 找不到返回 null，调用方回退到模型给的区域
 */
export function locateBandsByLabel(
    labels: (string | null | undefined)[],
    lines: OcrLine[],
): (Band | null)[] {
    const sorted = [...lines].sort((a, b) => a.y - b.y);
    const starts: (number | null)[] = [];
    let cursor = 0;

    for (const label of labels) {
        const number = labelNumber(label);
        if (number === null) {
            starts.push(null);
            continue;
        }
        let found: number | null = null;
        for (let i = cursor; i < sorted.length; i += 1) {
            if (lineMatchesLabel(sorted[i].text, number)) {
                found = sorted[i].y;
                cursor = i + 1;
                break;
            }
        }
        starts.push(found);
    }

    return starts.map((start, index) => {
        if (start === null) return null;
        // 向后找第一个有起点的题作为下边界
        let end = 1;
        for (let i = index + 1; i < starts.length; i += 1) {
            const next = starts[i];
            if (next !== null && next > start) {
                end = next;
                break;
            }
        }
        const top = Math.max(0, start - TOP_PAD);
        const bottom = Math.min(1, end - BOTTOM_PAD);
        if (bottom - top < 0.02) return null;
        return { y: Number(top.toFixed(4)), height: Number((bottom - top).toFixed(4)) };
    });
}