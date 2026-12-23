/**
 * 从 OCR 行里数出「这一页有几道题」以及每道题的纵向区间与矩形。
 *
 * 用途（题库导入）：
 * 1. 数量校验：模型抽出的题数 < OCR 数出的题号数 → 判为可能漏题，重试一次并标 degraded
 * 2. 分批抽取：题多时按题号分批，避免单次输出超长被截断
 * 3. 原图坐标：把每题的 {x,y,width,height} 存下来，日后可重新裁图而不必再调模型
 *
 * 题号写法：第3题 / 3. / 3、 / （3） / 一、3；只取「递增」的那一串，避免页眉、答案区重复题号。
 */
import type { OcrLine } from "./label-bands";

export interface PageQuestionLabel {
    /** 规范化题号，如 "3" */
    label: string;
    /** 题号所在行在页面上的位置（比例 0~1） */
    y: number;
    /** 该题纵向区间（到下一题题号前） */
    height: number;
    /** 题号行原文，便于核对 */
    text: string;
}

const BARE_LABEL = /^\s*第\s*(\d{1,3})\s*题\s*$/;
const INLINE_LABEL = /^\s*第\s*(\d{1,3})\s*题\s*[.．、:：]?\s*\S/;
const NUMBER_DOT = /^\s*(\d{1,3})\s*(?:[.．](?!\d)|[、)）])\s*\S/;
const PAREN_LABEL = /^\s*[（(]\s*(\d{1,3})\s*[）)]\s*\S/;
/** 单独一行只有「3.」「3、」（题干在下一行，题库排版常见） */
const BARE_NUMBER = /^\s*(\d{1,3})\s*[.．、]\s*$/;
/** 行首题号允许后面跟长题干（如「1.某经济开发区…」整行 40+ 字），上限放宽到 100 */
const MAX_LABEL_LINE_LENGTH = 100;
/** 上下边界的留白/回收（比例） */
const TOP_PAD = 0.004;
const BOTTOM_PAD = 0.006;
/** 区间最小高度，太小的视为噪声 */
const MIN_BAND_HEIGHT = 0.02;

/** 从一行里取题号：优先「第N题」，其次「N.」；返回 null 表示不是题号行 */
export function labelFromLine(text: string): string | null {
    const trimmed = text.replace(/\s+/g, " ").trim();
    if (!trimmed || trimmed.length > MAX_LABEL_LINE_LENGTH) return null;
    // 行首必须是题号或「第N题」，避免正文中段的数字被当题号
    const bare = BARE_LABEL.exec(trimmed);
    if (bare) return bare[1];
    const inline = INLINE_LABEL.exec(trimmed);
    if (inline) return inline[1];
    const bareNumber = BARE_NUMBER.exec(trimmed);
    if (bareNumber) return bareNumber[1];
    const paren = PAREN_LABEL.exec(trimmed);
    if (paren) return paren[1];
    const dot = NUMBER_DOT.exec(trimmed);
    if (dot) {
        const value = Number(dot[1]);
        if (Number.isFinite(value) && value > 0 && value <= 200) {
            // 「3.1与38°的角…」这种手写行题号后紧跟数字，但整行是题干（长）→ 仍算题号；
            // 「1.5 × 8 = 12」这种纯算式/小数 → 不算。用长度 + 是否含运算符区分。
            const afterSeparator = trimmed.slice(dot[0].length - 1);
            const decimalLike = /^\d/.test(afterSeparator.replace(/^[.．、)）]/, ""));
            const looksArithmetic = /[×x*÷=\-]/.test(trimmed);
            if (!decimalLike || (!looksArithmetic && trimmed.length >= 10)) return String(value);
        }
    }
    return null;
}

/**
 * 数出这一页的题号序列（只保留从 1 开始、严格递增的那一串）。
 * 找不到 1 号题时，取最长的递增串。
 */
/**
 * 取最长的一串递增题号。
 * 优先「连续 +1」（第7、8、9…），跳号只作为不得已的补充；
 * 这样页内混着的小问编号（(1)(2)）不会把真正的题号序列打断。
 */
function longestIncreasing<T extends { label: number; y: number }>(candidates: T[]): T[] {
    let best: T[] = [];
    let bestScore = 0;
    for (let start = 0; start < candidates.length; start += 1) {
        const chain: T[] = [candidates[start]];
        let score = 2;
        for (let index = start + 1; index < candidates.length; index += 1) {
            const candidate = candidates[index];
            const previous = chain[chain.length - 1];
            if (candidate.label === previous.label + 1) {
                chain.push(candidate);
                score += 2; // 连续更值钱
            } else if (candidate.label > previous.label) {
                chain.push(candidate);
                score += 1;
            }
        }
        if (score > bestScore) {
            best = chain;
            bestScore = score;
        }
    }
    return best;
}

/** 强题号：明确写成「第N题」的行；还返回弱题号（(2)、3.）供兜底 */
function strongLabel(line: string): { label: string; strong: boolean } | null {
    const label = labelFromLine(line);
    if (label === null) return null;
    return { label, strong: /第\s*\d{1,3}\s*题/.test(line) };
}

/** 直接从 PDF 文字层数题号（有文字层时比 OCR 可靠） */
export function labelsFromText(text: string | null | undefined): string[] {
    if (!text) return [];
    const all: Array<{ label: number; y: number; strong: boolean }> = [];
    let index = 0;
    for (const raw of text.split("\n")) {
        const found = strongLabel(raw);
        if (found) all.push({ label: Number(found.label), y: index, strong: found.strong });
        index += 1;
    }
    const strongOnes = all.filter((entry) => entry.strong);
    const source = strongOnes.length >= 2 ? strongOnes : all;
    return longestIncreasing(source).map((entry) => String(entry.label));
}

export function pageQuestionLabels(lines: OcrLine[]): PageQuestionLabel[] {
    const sorted = [...lines].sort((a, b) => a.y - b.y);
    const candidates: Array<{ label: number; y: number; text: string; strong: boolean }> = [];
    for (const line of sorted) {
        const found = strongLabel(line.text);
        if (!found) continue;
        candidates.push({ label: Number(found.label), y: line.y, text: line.text.trim(), strong: found.strong });
    }
    if (candidates.length === 0) return [];

    const strongOnes = candidates.filter((entry) => entry.strong);
    const best = longestIncreasing(strongOnes.length >= 2 ? strongOnes : candidates);
    if (best.length === 0) return [];

    return best.map((item, index) => {
        const next = best[index + 1];
        const start = Math.max(0, item.y - TOP_PAD);
        const end = Math.min(1, (next ? next.y : 1) - BOTTOM_PAD);
        const height = Math.max(MIN_BAND_HEIGHT, end - start);
        return { label: String(item.label), y: Number(start.toFixed(4)), height: Number(height.toFixed(4)), text: item.text };
    });
}

/** 把题号列表切成每批 n 个，供分批抽取 */
export function chunkLabels<T>(labels: T[], size: number): T[][] {
    if (size <= 0) return [labels];
    const chunks: T[][] = [];
    for (let index = 0; index < labels.length; index += size) chunks.push(labels.slice(index, index + size));
    return chunks;
}