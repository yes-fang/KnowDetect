/**
 * 双栏版面检测（纯 OCR 几何，不依赖模型坐标）。
 *
 * 依据（多模型收敛 2026-12-16，用户真实案例：右半页是空白画图框+透印杂字被误判双栏）：
 * 一页分左右两栏时，整页 OCR 行的横向区间会形成「左簇 + 右簇 + 中间中缝无行」的形态。
 * 但「右半有 OCR 行」≠「右栏有题目」：右侧空白图框边缘的透印/短杂字也会形成右簇，
 * 不能据此切栏。判定顺序：
 * 1. 通栏熔断：半数以上行横跨中线（x<0.46 且 x+w>0.54）→ 这页是通栏单栏，直接 single；
 * 2. 噪声过滤：w < 0.08 且 ≤3 字符、或纯符号短行（空白框/透印杂字）剔除；
 * 3. 双栏证据：候选分栏线左右两侧各 ≥4 个有效行，跨线行 ≤15%，且两侧各自存在
 *    「连贯文本」（相邻 y 差 ≤0.12 的行对）——证明是成块题目，不是零星杂字；
 * 4. 证据不足 → uncertain（调用方按旧行为单栏全宽，绝不切窄用户题框）。
 */

import type { OcrLine } from "@/lib/import/label-bands";

export type ColumnLayoutKind = "single" | "two_column" | "uncertain";

export interface ColumnLayout {
    kind: ColumnLayoutKind;
    /** 中缝 x（相对整图宽度 0-1），仅 two_column 有值 */
    splitX: number | null;
}

/** 跨栏宽行（标题/表格）不参与栏构判定 */
const MAX_BODY_LINE_WIDTH = 0.6;
/** 噪声行：宽度 < 8% 且 ≤3 字符（空白框/透印杂字） */
const MIN_LINE_WIDTH = 0.08;
const MIN_LINE_CHARS = 3;
/** 双栏每侧至少行数 */
const MIN_SIDE_ROWS = 4;
/** 跨线行占比上限 */
const MAX_CROSS_RATIO = 0.08;
/** 连贯文本：相邻行 y 差 ≤ 12% 页高（题目行间距级） */
const COHERENT_Y_GAP = 0.12;
/** 通栏熔断：跨中线行占比 ≥20% → 单栏（2026-12-17 实测：单栏英语页 wide 占比 0.32，真双栏 ≤0.06） */
const WIDE_RATIO_FUSE = 0.2;

/** 过滤噪声行：w 太小且短（透印/框角杂字）；或纯符号/页码碎片 */
const isNoise = (line: OcrLine): boolean => {
    const text = (line.text ?? "").trim();
    if (!text) return true;
    // 页码/图框角标："8.20"、"20"、"图/片/区" 这类碎片
    if (/^[\d.。、图片区框年月日号：:．]+$/.test(text) && text.length <= 5 && line.w < 0.12) return true;
    if (line.w < MIN_LINE_WIDTH && text.length <= MIN_LINE_CHARS) return true;
    return false;
};

/** 该侧行里是否存在至少一对相邻 y（间距 ≤ COHERENT_Y_GAP）——证明有成块文本而非孤点 */
function hasCoherent(lines: OcrLine[]): boolean {
    const sorted = [...lines].sort((a, b) => a.y - b.y);
    for (let i = 1; i < sorted.length; i += 1) {
        if (sorted[i].y - sorted[i - 1].y <= COHERENT_Y_GAP) return true;
    }
    return false;
}

export function detectColumnLayout(lines: OcrLine[]): ColumnLayout {
    const all = (lines ?? []).filter((line) => line && typeof line.text === "string" && line.text.trim().length > 0);
    if (all.length < 4) return { kind: "uncertain", splitX: null };

    // 通栏熔断：半数以上行横跨中线 → 这页是通栏单栏（假双栏案例：左宽行+右杂字）
    const wide = all.filter((line) => line.x < 0.46 && line.x + line.w > 0.54);
    if (wide.length / all.length >= WIDE_RATIO_FUSE) return { kind: "single", splitX: null };

    // 跨栏宽行（整行标题、跨栏表格）不参与栏构判定，否则会把中缝盖掉
    const body = all.filter((line) => line.w < MAX_BODY_LINE_WIDTH);
    // 噪声过滤：去除空白框/透印杂字
    const clean = body.filter((line) => !isNoise(line));
    if (clean.length < 6) {
        // 行太少：有跨中线行 → 单栏；否则不确定（不切栏）
        const crossingAll = all.filter((line) => line.x < 0.5 && line.x + line.w > 0.5).length;
        return crossingAll / all.length >= 0.3 ? { kind: "single", splitX: null } : { kind: "uncertain", splitX: null };
    }

    // 找候选分栏线：左右各 ≥MIN_SIDE_ROWS 行、跨线 ≤15%、两侧各有连贯文本
    let minSplit: number | null = null;
    let maxSplit: number | null = null;
    for (let s = 0.35; s <= 0.6501; s += 0.01) {
        const left = clean.filter((line) => line.x + line.w <= s);
        const right = clean.filter((line) => line.x >= s);
        const cross = clean.filter((line) => line.x < s && line.x + line.w > s);
        if (
            left.length >= MIN_SIDE_ROWS &&
            right.length >= MIN_SIDE_ROWS &&
            cross.length <= clean.length * MAX_CROSS_RATIO &&
            hasCoherent(left) &&
            hasCoherent(right)
        ) {
            if (minSplit === null || s < minSplit) minSplit = s;
            if (maxSplit === null || s > maxSplit) maxSplit = s;
        }
    }

    if (minSplit !== null && maxSplit !== null) {
        const splitX = Number(((minSplit + maxSplit) / 2).toFixed(3));
        return { kind: "two_column", splitX };
    }

    // 没有中缝：多数行横跨中线 → 单栏；否则不确定（不猜，调用方按旧行为兜底）
    const crossing = all.filter((line) => line.x < 0.5 && line.x + line.w > 0.5).length;
    if (crossing / all.length >= 0.15) return { kind: "single", splitX: null };
    return { kind: "uncertain", splitX: null };
}

export interface ItemColumnHint {
    column: "left" | "right";
    /** 相对纸面宽度的千分比 0-1000 */
    left: number;
    right: number;
    /** 按题目文本锚点重算的纵向区间（0-1000 相对纸面）；模型给的大带不准时用它覆盖 */
    top?: number;
    bottom?: number;
}

const clampPercent = (value: number) => Math.max(0, Math.min(1000, Math.round(value)));

/** 跨栏题（题干左栏+选项右栏）只在单题小带内判定；模型给出跨整页的大带时绝不套这条规则 */
const CROSS_MAX_BAND = 0.08;

/** 归一化用于文本匹配：去掉空白、标点与 OCR 分隔符（含数位分级符 ┆ │ 等） */
const normalizeForMatch = (s: string | null | undefined) =>
    (s ?? "")
        .normalize("NFKC")
        .replace(/[\s　，。；：、（）()【】\[\]“”"'‘’｜|·—\-–_┆┇┃│┊┋▭□]/g, "");

/** 去掉答句型行（读作：/写作：/答：/=）——这些行不是题干起始行，不能当锚点 */
const isAnswerLine = (normalized: string) =>
    /^(?:读作|写作|答|解|改作|写作|读一读)/.test(normalized) || normalized.includes("读作");

/** 最长公共子串长度（LCS substring）——按行长度归一化后比 bigram 更能区分短数字噪声 */
function longestCommonSubstringLength(a: string, b: string): number {
    if (!a || !b) return 0;
    let best = 0;
    let prev = new Array<number>(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i += 1) {
        const cur = new Array<number>(b.length + 1).fill(0);
        for (let j = 1; j <= b.length; j += 1) {
            if (a[i - 1] === b[j - 1]) {
                cur[j] = prev[j - 1] + 1;
                if (cur[j] > best) best = cur[j];
            }
        }
        prev = cur;
    }
    return best;
}

/**
 * 用题目文本在 OCR 行里找锚点行（该题真正开始的那一行）。
 *
 * 2026-12-16 实测：双栏页模型给的 BAND 常横跨两栏/整页（top80→bottom960），
 * 不能再靠 band 多数边定栏，要靠文本命中行定栏 & 重算 band。
 * 2026-12-17 升级（多模型收敛）：
 *   ① 相似度 = 最长公共子串 / 行长度（≥0.75），比 bigram 更能挡短数字噪声（"348600" 只中 3/6）
 *   ② 排除「读作：/写作：」答句行，避免锚到答句而不是题干
 *   ③ 一行 OCR 只能被一个 item 消耗（item1 占了左栏「（2）写出下面各数。」后，item8 只能去右栏找）
 *   ④ 在 ≥0.75 的候选里取最早一行（题目从最早出现的那行开始）
 */
function findAnchor(text: string | null | undefined, lines: OcrLine[], used?: Set<OcrLine>): OcrLine | null {
    const nt = normalizeForMatch(text);
    if (nt.length < 3) return null;
    let best: OcrLine | null = null;
    for (const line of lines) {
        if (used?.has(line)) continue;
        const nl = normalizeForMatch(line.text);
        // 短行（≤3 字，如「八位数。」「千百十」）不能单独当锚点：3 字噪声也能拿 1.0（多模型共识）
        if (nl.length < 4) continue;
        if (isAnswerLine(nl)) continue;
        const lcsLen = longestCommonSubstringLength(nl, nt);
        if (lcsLen < 4) continue;
        const score = lcsLen / nl.length;
        if (score < 0.75) continue;
        if (!best || line.y < best.y - 0.004) best = line;
    }
    // 题号行锚点（6.(1) 这类短行去标点只剩 2 字，会被上面的 ≥4 字规则漏掉）：
    // 单独按「行首是 主号.(子号) + 题目文本含 (子号) + 该行下方 15% 内有与题干相合的行」认。
    const raw = text ?? "";
    const subNumberRe = /^\s*\d{1,2}\s*[.．、]?\s*[（(]\s*(\d{1,2})\s*[）)]/;
    for (const line of lines) {
        if (used?.has(line)) continue;
        const m = line.text.match(subNumberRe);
        if (!m) continue;
        const sub = m[1];
        if (!raw.includes(`(${sub})`) && !raw.includes(`（${sub}）`)) continue;
        // 题号行后面还带正文（如 "1.（1）仿照示例给各数分级"）→ 交给文本锚点，不走这条
        const rest = line.text.replace(subNumberRe, "").trim();
        if (rest.length >= 4) continue;
        const hasEvidence = lines.some((other) => {
            if (other.y <= line.y - 0.01 || other.y > line.y + 0.15) return false;
            const nl2 = normalizeForMatch(other.text);
            if (nl2.length < 6 || isAnswerLine(nl2)) return false;
            return longestCommonSubstringLength(nl2, nt) >= 6;
        });
        if (!hasEvidence) continue;
        if (!best || line.y < best.y - 0.004) best = line;
    }
    // 兜底（2026-12-17）：OCR 错字让 LCS 过不了 0.75（如「10个一亿」被读成「10个亿」）时，
    // 用「主号.(子号) 行首 + 子号等于题目文本开头的 (N) + 残余文字 LCS≥3」再找一次（只在前两种都失败时用）
    if (!best) {
        const subMatch = raw.match(/^\s*[（(]\s*(\d{1,2})\s*[）)]/);
        const sub = subMatch?.[1];
        if (sub) {
            for (const line of lines) {
                if (used?.has(line)) continue;
                const m = line.text.match(subNumberRe);
                if (!m || m[1] !== sub) continue;
                const rest2 = normalizeForMatch(line.text.replace(subNumberRe, ""));
                if (rest2.length < 3) continue;
                if (longestCommonSubstringLength(rest2, nt) < 3) continue;
                if (!best || line.y < best.y - 0.004) best = line;
            }
        }
    }
    return best;
}

/**
 * 双栏页：给每道题算出它所在栏 + 该题文字行的横向范围（相对纸面宽 0-1000）。
 *
 * 三条路径（依次）：
 * 1. 小带横跨题（英语选择题：题干左栏+选项右栏，band 单行）→ 整题全宽（原逻辑，加 band 面积守卫）；
 * 2. 有题目文本锚点 → 用锚点行定栏；band 是大带（>8% 页高，模型把整页当带）时，
 *    按同栏内下一个锚点的 y 重算 top/bottom（否则框选横跨两栏/整页）；
 * 3. 无锚点 → 旧逻辑：题带内行按多數边定栏。
 */
export function assignItemColumns(
    items: { top: number | null; bottom: number | null; text?: string | null }[],
    lines: OcrLine[],
    layout: ColumnLayout,
    paperTopRatio = 0,
    paperSpanRatio = 1,
    paperLeftRatio = 0,
    paperWidthRatio = 1,
): (ItemColumnHint | null)[] {
    if (layout.kind !== "two_column" || layout.splitX === null) return items.map(() => null);
    const splitX = layout.splitX;
    const body = (lines ?? []).filter(
        (line) => line && typeof line.text === "string" && line.text.trim().length > 0 && line.w < MAX_BODY_LINE_WIDTH,
    );
    const span = paperSpanRatio > 0.05 ? paperSpanRatio : 1;
    const topBase = paperSpanRatio > 0.05 ? paperTopRatio : 0;
    const width = paperWidthRatio > 0.05 ? paperWidthRatio : 1;
    const leftBase = paperWidthRatio > 0.05 ? paperLeftRatio : 0;
    const isLeft = (line: OcrLine) => line.x + line.w / 2 < splitX;
    // 一行 OCR 只能被一个 item 当锚点（防止同前缀跨栏抢同一行：item1 占了左栏「（2）写出下面各数。」后 item8 只能去右栏找）
    const usedAnchors = new Set<OcrLine>();
    const anchors: (OcrLine | null)[] = items.map((item) => {
        const anchor = findAnchor(item.text, body, usedAnchors);
        if (anchor) usedAnchors.add(anchor);
        return anchor;
    });

    return items.map((item, index) => {
        const anchor = anchors[index];

        // ---- 路径 1：小带横跨题（英语选择题：题干左栏 + 选项右栏在同一行）----
        if (item.top !== null && item.bottom !== null) {
            const y1 = topBase + (item.top / 1000) * span;
            const y2 = topBase + (item.bottom / 1000) * span;
            if (y2 - y1 <= CROSS_MAX_BAND) {
                const inBand = body.filter((line) => line.y + line.h > y1 && line.y < y2);
                if (inBand.length > 0) {
                    const leftRows = inBand.filter(isLeft);
                    const rightRows = inBand.filter((line) => !isLeft(line));
                    const leftNumbered = leftRows.some((line) =>
                        /^\s*(?:[（(]\s*[A-Ha-h]\s*[）)])?[（(]?[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳\d一二三四五六七八九十]/.test(line.text),
                    );
                    // 多模型共识（2026-12-16 Ekko 群聊）：横跨必须有同题结构证据——
                    // 右侧必须是选项行（A./B./C./D. 开头），否则只是「另一栏恰好有行」不能扩全宽
                    const rightHasOptions = rightRows.some((line) => /^\s*[A-DＡ-Ｄa-d][.．、)）]/.test(line.text));
                    // 追加守卫（2026-12-17 实测）：题目自身也要带选项，才可能是「题干+选项」横跨题；
                    // 否则右栏的 C./D. 是别的题的选项（本页 item1 写出下面各数被误并全宽就是这个原因）
                    const itemHasOptions = !item.text ? true : /[A-DＡ-Ｄa-d]\s*[.．、)）]/.test(item.text);
                    if (leftNumbered && rightHasOptions && itemHasOptions && (!anchor || isLeft(anchor))) {
                        // 题干锚点在右栏时不是横跨题（而是右栏的正常小题），不能并成全宽
                        const minX = Math.min(...inBand.map((line) => line.x));
                        const maxX = Math.max(...inBand.map((line) => line.x + line.w));
                        const left = clampPercent(((minX - leftBase) / width) * 1000);
                        const right = clampPercent(((maxX - leftBase) / width) * 1000);
                        if (right <= left) return null;
                        return { column: "left", left, right };
                    }
                }
            }
        }

        // ---- 路径 2：文本锚点定栏（+ 大带时重算纵向区间）----
        if (anchor) {
            const column: "left" | "right" = isLeft(anchor) ? "left" : "right";
            let yBottom = 1;
            for (const other of anchors) {
                if (!other || other === anchor) continue;
                if (isLeft(other) !== isLeft(anchor)) continue;
                if (other.y > anchor.y + 0.005) yBottom = Math.min(yBottom, other.y);
            }
            let yTop = anchor.y;
            // OCR 常把小题号单独成行（"(1)"）而把题干那行字认丢 → 锚点会落到题干后半行。
            // 若锚点上方紧邻一行是裸题号（同栏、y 在锚点前 4.5% 内），把 top 上移到该行。
            for (const line of body) {
                if (isLeft(line) !== isLeft(anchor)) continue;
                if (line.y >= anchor.y || line.y < anchor.y - 0.045) continue;
                const t = normalizeForMatch(line.text);
                if (/^(?:[（(]\d{1,2}[）)]|\d{1,2}[.、．]?)$/.test(t) && line.y < yTop) yTop = line.y;
            }
            const sideLines = body.filter((line) => {
                if (isLeft(line) !== isLeft(anchor)) return false;
                if (line.y < yTop - 0.01) return false;
                if (line.y > yBottom) return false;
                return true;
            });
            if (sideLines.length > 0) {
                const minX = Math.min(...sideLines.map((line) => line.x));
                const maxX = Math.max(...sideLines.map((line) => line.x + line.w));
                const left = clampPercent(((minX - leftBase) / width) * 1000);
                const right = clampPercent(((maxX - leftBase) / width) * 1000);
                if (right <= left) return null;
                const hint: ItemColumnHint = { column, left, right };
                // 有锚点就以锚点为准（多模型共识）：top = 题干行（或紧邻的裸题号行），
                // bottom = 同栏下一锚点（留 0.008 余量，避免蹭到下一行）
                hint.top = clampPercent(((yTop - topBase) / span) * 1000);
                hint.bottom = clampPercent(((yBottom - 0.008 - topBase) / span) * 1000);
                return hint;
            }
        }

        // ---- 路径 2.5：题干被 OCR 读成乱码、但题目文本含运算符（+ = × ÷）时，
        // 用「同栏含运算符的 OCR 行」兜底定位（如 9000000+70000+500+3 被读成 `[+00s+000+0o06()`）----
        if (item.top !== null && item.bottom !== null && /[+＋=＝×÷]/.test(item.text ?? "")) {
            const center = topBase + ((item.top + item.bottom) / 2000) * span;
            const opLines = body.filter((line) => /[+＋=＝×÷]/.test(line.text));
            if (opLines.length > 0) {
                opLines.sort((a, b) => Math.abs(a.y - center) - Math.abs(b.y - center));
                const opLine = opLines[0];
                const side = isLeft(opLine);
                let bottomY = topBase + (item.bottom / 1000) * span;
                for (const other of anchors) {
                    if (!other || isLeft(other) !== side) continue;
                    if (other.y > opLine.y + 0.005) bottomY = Math.min(bottomY, other.y);
                }
                const sideLines = body.filter((line) => isLeft(line) === side && line.y >= opLine.y - 0.01 && line.y <= bottomY);
                if (sideLines.length > 0) {
                    const minX = Math.min(...sideLines.map((line) => line.x));
                    const maxX = Math.max(...sideLines.map((line) => line.x + line.w));
                    const left = clampPercent(((minX - leftBase) / width) * 1000);
                    const right = clampPercent(((maxX - leftBase) / width) * 1000);
                    if (right > left) {
                        return {
                            column: side ? "left" : "right",
                            left,
                            right,
                            top: clampPercent(((opLine.y - topBase) / span) * 1000),
                            bottom: clampPercent(((bottomY - 0.008 - topBase) / span) * 1000),
                        };
                    }
                }
            }
        }

        // ---- 路径 3：旧逻辑 ----

        if (item.top === null || item.bottom === null) return null;
        const y1 = topBase + (item.top / 1000) * span;
        const y2 = topBase + (item.bottom / 1000) * span;
        const inBand = body.filter((line) => line.y + line.h > y1 && line.y < y2);
        if (inBand.length === 0) return null;

        const leftCount = inBand.filter(isLeft).length;
        const rightCount = inBand.length - leftCount;
        const column: "left" | "right" = leftCount >= rightCount ? "left" : "right";
        const sideLines = inBand.filter((line) => isLeft(line) === (column === "left"));
        if (sideLines.length === 0) return null;
        const minX = Math.min(...sideLines.map((line) => line.x));
        const maxX = Math.max(...sideLines.map((line) => line.x + line.w));
        const left = clampPercent(((minX - leftBase) / width) * 1000);
        const right = clampPercent(((maxX - leftBase) / width) * 1000);
        if (right <= left) return null;
        return { column, left, right };
    });
}
