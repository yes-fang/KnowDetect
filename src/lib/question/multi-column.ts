/**
 * 题目正文的「多列排布」——把原本靠空格/换行堆出来的内容，改成真正的网格。
 *
 * 用户 2026-11-20 连续反馈（kRS7VR / 6P1WU8 / ymjFjA / FizCVY / 5tSQVs）：
 *   · 「远眺——（　）」这类词义题，三个词应排 1~2 列，不要各占一行；
 *   · 拼音表靠空格列对齐，比例字体永远不会对齐 → 必须按「2+ 空格」切单元格；
 *   · 「① ② ③ ④」序号项应一行 4 个或 2×2，而不是竖排。
 *
 * 判定全部基于**字符宽度估算**（服务端渲染时拿不到真实像素），
 * 字号按 15px 估算：一个汉字 ≈ 15px，ASCII ≈ 8px。
 */

import { decideColumns } from "@/lib/question/column-decision";
import { countInlineOptions } from "@/lib/question/option-count";

const CHINESE_PX = 15;
const ASCII_PX = 8;

/** 粗略估算一段文字的像素宽度 */
export function estimateWidthPx(text: string): number {
    let px = 0;
    for (const ch of text) {
        px += /[\u4e00-\u9fff\uff00-\uffef]/.test(ch) ? CHINESE_PX : ASCII_PX;
    }
    return px;
}

export type ColumnPlan =
    | { kind: "word-blanks"; cells: string[]; columns: number; before?: string; after?: string }
    | { kind: "numbered"; cells: string[]; columns: number; before?: string; after?: string }
    | { kind: "space-columns"; rows: string[][]; columns: number; before?: string; after?: string };

/** 人名/词条 + 冒号 + 横线（`孙悟空：_____` / `哪 吒：_____`）——单元可含 1 个空格 */
const NAME_BLANK_CELL = /[^\s：:]+(?:\s[^\s：:]+)?[：:]_{2,}/g;

/**
 * 从所有行里取出「连续的一段」可网格化条目，并捎上它前后的正文。
 *
 * 2026-11-21 实测事故（ymjFjA）：只把 ①②③④ 当 cells 交给网格，**没进网格的题干那一行被静默丢弃**，
 * 页面上只剩「3.」+ 四个序号项，题干整段消失。所以这里必须把前后的行一起带出去，
 * 由 ColumnBlock 原样渲染在网格上方/下方；条目在中间断开的（前后夹着正文）则放弃网格化，整篇按原文渲染。
 */
function splitContiguous(
    lines: string[],
    match: (line: string) => boolean,
): { cells: string[]; before: string; after: string } | null {
    const indexes = lines.map((line, index) => (match(line) ? index : -1)).filter((index) => index >= 0);
    if (indexes.length === 0) return null;
    const first = indexes[0];
    const last = indexes[indexes.length - 1];
    // 必须连续：中间夹着正文时网格化会把这些正文挪走或丢掉
    if (last - first + 1 !== indexes.length) return null;
    return {
        cells: lines.slice(first, last + 1),
        before: lines.slice(0, first).join("\n").trim(),
        after: lines.slice(last + 1).join("\n").trim(),
    };
}

const WORD_BLANK = /^(?<word>[^\n]{1,12}?)\s*[—－-]{1,2}\s*[（(][_＿\s]{1,10}[）)]\s*$/;
const NUMBERED = /^(?<mark>[①-⑳]|[（(]\s*\d{1,2}\s*[）)]|\d{1,2}\s*[.、．])\s*(?<body>.+)$/;

/**
 * 一行里挤了几个选项字母（`A. x` / `B、y` 各算一个）。
 * 「≥2 个」= 这一行是选择题的题干+同行选项，任何网格化都会把它揉碎。
 */


/**
 * 词表 / 序号表的列数：宽度用「字符估算」（服务端拿不到真实像素），
 * 决策交给唯一实现 `decideColumns()`（第 26 条）。
 * 容器按 960px 估算（详情页内容区常见宽度），最多 4 列，不支持参差列。
 */
function planColumns(widths: number[], containerPx = 960): number {
    return decideColumns({
        cellWidthsPx: widths,
        containerPx,
        maxColumns: 4,
        allowRaggedThree: false,
    });
}

/**
 * 识别可以多列排布的正文；识别不到返回 null（调用方保持原样渲染）。
 */
export function planColumnsFor(text: string): ColumnPlan | null {
    const lines = text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
    if (lines.length < 2) return null;

    // ① 「词语——（　）」式词义题
    const wordBlock = splitContiguous(lines, (line) => WORD_BLANK.test(line));
    if (
        wordBlock &&
        wordBlock.cells.length >= 2 &&
        wordBlock.cells.length + 1 >= lines.length &&
        wordBlock.cells.every((line) => line.length <= 24)
    ) {
        const columns = planColumns(wordBlock.cells.map(estimateWidthPx));
        return {
            kind: "word-blanks",
            cells: wordBlock.cells,
            columns: Math.max(1, Math.min(columns, 3)),
            before: wordBlock.before,
            after: wordBlock.after,
        };
    }

    // ② ①②③ / (1)(2)(3) / 1. 2. 序号项
    // 只把「短条目」当网格单元：题干本身也常写成「3. 小越计算…（60 字）」，
    // 若把它算进 cells，整段就被网格吞掉（ymjFjA 题干消失的根因之一）。
    const numberedBlock = splitContiguous(lines, (line) => NUMBERED.test(line) && line.length <= 40);
    const numbered = numberedBlock?.cells ?? [];
    // 英语「（　）1. A. friend  B. teacher」这类：每个小题本该独占一行，
    // 一旦并成网格就变成"全部挤一行"（2026-11-20 用户：WyCpEw / 5n4KQi 被并成一行）。
    // 只要条目里带 2 个以上选项字母，就完全不做网格化。
    const looksLikeChoiceItems = numbered.some(
        (line) => (line.match(/[A-D][.．、)）]\s*\S/g) ?? []).length >= 2,
    );
    if (looksLikeChoiceItems) return null;
    // 只认「短条目」：整段叙述 + 末尾一个 ① 不算序号题
    const numberedAllShort = numbered.every((line) => line.length <= 40);
    if (numberedBlock && numberedAllShort && numbered.length >= 3 && numbered.length >= lines.length - 1) {
        // 4 个（或其它偶数个）条目按 2 列排，形成 2×2 上下对齐（用户 2026-11-20 F1Br73）
        const even = numbered.length % 2 === 0;
        const planned = planColumns(numbered.map(estimateWidthPx));
        const columns = even ? Math.min(2, numbered.length) : planned;
        return {
            kind: "numbered",
            cells: numbered,
            columns,
            before: numberedBlock.before,
            after: numberedBlock.after,
        };
    }

    // ②b 含 LaTeX 的 (1)(2)(3) 条目（FizCVY：`(1) 18万 ○ 180500`）：整篇都是这种条目时排 3 列
    // 同一行里可能挤着多个条目（FizCVY：(1)… (2)…），先按序号切开
    const latexItems = lines
        .flatMap((line) => line.split(/(?=[（(]\s*\d{1,2}\s*[）)])/))
        .map((part) => part.trim())
        .filter((part) => /^[（(]\s*\d{1,2}\s*[）)]\s*\S/.test(part));
    // LaTeX 公式天然偏长（`(2) \(30 \times 190 \bigcirc 19 \times 300\)` 约 40 字符），放宽到 60
    const latexShort = latexItems.every((line) => line.length <= 60);
    if (latexShort && latexItems.length >= 3 && latexItems.length >= Math.ceil(lines.length * 0.7)) {
        // 偶数条（如 F1Br73 四个拼音小题）按 2 列排，形成 2×2 上下对齐；奇数条（FizCVY 3 条）按 3 列
        const latexColumns = latexItems.length % 2 === 0 ? Math.min(2, latexItems.length) : Math.min(3, latexItems.length);
        return { kind: "numbered", cells: latexItems, columns: latexColumns };
    }

    // ③ 靠「两个以上空格」对齐的列（拼音表 / 词表）或「人名：____」词条行
    // 严格约束：只认「整块都是短单元格的多行表格」，正文里用全角空格缩进的长段落一律不碰
    // （否则会把阅读短文并成表格 —— 5tSQVs 踩过：708 字正文被压成一个字符）
    // 行内带 ≥2 个选项字母的一律不网格化：那是选择题，切格会把「（　）1. A. teacher」拆成
    // `（` / `）1. A. teacher` 两格（5n4KQi 实测），与 ② 的守卫同理。
    // 2026-12-15：允许「连续多格行块」夹在正文中间（an4R1w / Pq4R7x），上下行保留 before/after。
    if (lines.length <= 8 && !lines.some((line) => countInlineOptions(line) >= 2)) {
        const cellRows = lines.map((line) => {
            const bySpace = line.split(/\s{2,}|[\u3000]{1,}/).map((cell) => cell.trim()).filter(Boolean);
            if (bySpace.length >= 2) return bySpace;
            const byName = line.match(NAME_BLANK_CELL);
            if (byName && byName.length >= 2 && line.replace(NAME_BLANK_CELL, "").trim() === "") {
                return byName.map((cell) => cell.trim());
            }
            return [line.trim()];
        });
        // 找最长连续「多格行」段（≥2 行）；题干/小问等单格行留进 before/after
        let best = { start: -1, len: 0 };
        let cur = { start: -1, len: 0 };
        cellRows.forEach((cells, index) => {
            if (cells.length >= 2) {
                if (cur.start < 0) cur = { start: index, len: 0 };
                cur.len += 1;
                if (cur.len > best.len) best = { ...cur };
            } else {
                cur = { start: -1, len: 0 };
            }
        });
        const rows = best.len >= 2 ? cellRows.slice(best.start, best.start + best.len) : [];
        const allCells = rows.flat();
        const allShort = allCells.every((cell) => cell.length <= 18);
        if (best.len >= 2 && allShort && allCells.length <= 30) {
            const columns = Math.max(...rows.map((cells) => cells.length));
            return {
                kind: "space-columns",
                rows,
                columns: Math.min(columns, 4),
                before: lines.slice(0, best.start).join("\n").trim(),
                after: lines.slice(best.start + best.len).join("\n").trim(),
            };
        }
    }

    return null;
}
