/**
 * PDF 文字层还原为纯文本的纯函数算法：
 * - 按文字项坐标还原行（同 y 按 x 拼接、间距大补空格）
 * - 双栏检测（页面左右两半各自有文字且中缝空白）
 * - 跨页页眉页脚检测与移除（出现在超过一半页面的顶部/底部相同文字）
 *
 * 输入为 { str, x, y, width, height, page } 数组（由 parse.ts 从 pdfjs TextItem 提取），
 * 不依赖 pdfjs 与 Node 专有模块，可在浏览器和服务端使用，也便于构造数据单测。
 */

/** pdfjs TextItem 提取出的最小文字项（坐标为 PDF 用户空间，y 自下而上） */
export interface PdfTextItem {
    str: string;
    x: number;
    y: number;
    width: number;
    height: number;
    page: number;
}

/** 还原后的一行（page 从 1 开始，yTop 为自上而下的行顶位置） */
export interface PdfLine {
    text: string;
    x: number;
    yTop: number;
    height: number;
    page: number;
}

/** 页眉页脚判定与行距相关的常量（字号比例） */
const LINE_Y_TOLERANCE_RATIO = 0.5;
const WORD_GAP_RATIO = 0.15;
/** 表格单元格间距：超过该比例（× 字高）一律插分隔符，中文也插，否则表格会被粘成一行 */
/** 可用环境变量 PDF_TABLE_GAP 临时调整（排查表格识别阈值时用） */
const TABLE_GAP_RATIO = Number(process.env.PDF_TABLE_GAP ?? 0.8);
/** 单元格分隔符（行内临时标记，随后由 linesToTextWithTables 组装成 Markdown 表格） */
const CELL_SEPARATOR = " | ";
const DOUBLE_COLUMN_GAP_RATIO = 0.06;
const MIN_COLUMN_TEXT_RATIO = 0.25;
const HEADER_FOOTER_MIN_PAGES_RATIO = 0.5;
const HEADER_FOOTER_TOP_LIMIT_RATIO = 0.15;
const HEADER_FOOTER_BOTTOM_LIMIT_RATIO = 0.92;
const PAGE_NUMBER_PATTERN = /^[\s\-–—·.．]*\d{1,4}[\s\-–—·.．]*$/;

/**
 * 「第 N 题」独占一行的题号（作业帮错题本导出常见）。
 * 这类 PDF 的题号与正文是同行宽度无关的独立文本块，纯文本串起来会变成「6 个题号堆在页首」，
 * 分题器只能认出 1 段；但每个题号都有 y 坐标，可以按 y 把正文归到各自题号下。
 */
const QUESTION_LABEL_PATTERN = /^第\s*\d+\s*题$/;

/** 页脚页码（「—第1页—」「第 1 页 / 共 14 页」）：不属于任何题目 */
const PAGE_FOOTER_PATTERN = /^[\s—–\-·.．]*(?:第\s*\d+\s*页(?:\s*[/／]\s*共\s*\d+\s*页)?)[\s—–\-·.．]*$/;

/** 参考答案分节标记：命中后同页及后续页不再算题目（作业帮 PDF 常把答案附在后面） */
const ANSWER_SECTION_PATTERN = /^[\s#【]*(?:参考答案|答案与解析|答案解析)[\s】#:：]*$/;

/**
 * 按「第N题」题号行的 y 坐标把正文归拢到各自题号下。
 *
 * 场景：PDF 里题号是独立文本块、正文没有题号，`linesToText` 串出来的顺序是
 * 「第1题 第2题 第3题 … <全部正文>」，分题器只能切出 1~2 段（实测一份 25 题的卷子只出 9 题）。
 * 这里改成：同页内按 y 排序，每条正文归到它上面最近的题号；遇到「参考答案」直接截断。
 * 没有题号行时原样返回，不影响普通 PDF。
 */
export function groupLinesByQuestionLabels(lines: PdfLine[]): { lines: PdfLine[]; grouped: boolean } {
    const labelCount = lines.filter((line) => QUESTION_LABEL_PATTERN.test(line.text.trim())).length;
    if (labelCount < 2) return { lines, grouped: false };

    // 题目区截止页：出现「参考答案」的页起不再算题目
    let cutPage = Number.POSITIVE_INFINITY;
    for (const line of lines) {
        if (ANSWER_SECTION_PATTERN.test(line.text.trim())) {
            cutPage = Math.min(cutPage, line.page);
        }
    }

    const result: PdfLine[] = [];
    const pages = [...new Set(lines.map((line) => line.page))].sort((a, b) => a - b);
    for (const page of pages) {
        if (page >= cutPage) continue;
        const pageLines = lines.filter((line) => line.page === page).sort((a, b) => a.yTop - b.yTop);
        const labels = pageLines.filter((line) => QUESTION_LABEL_PATTERN.test(line.text.trim()));
        if (labels.length === 0) {
            result.push(...pageLines);
            continue;
        }
        // 首个题号之前的行（页眉/大标题）保持原位置
        result.push(...pageLines.filter((line) => line.yTop < labels[0].yTop));
        labels.forEach((label, index) => {
            const top = label.yTop;
            const bottom = index + 1 < labels.length ? labels[index + 1].yTop : Number.POSITIVE_INFINITY;
            result.push(label);
            for (const line of pageLines) {
                if (line === label) continue;
                if (line.yTop < top || line.yTop >= bottom) continue;
                if (PAGE_FOOTER_PATTERN.test(line.text.trim())) continue;
                if (!line.text.trim()) continue;
                result.push(line);
            }
        });
    }
    return { lines: result, grouped: true };
}

/** 上标/下标判定：字号小于行高 82% 且基线相对行基线偏移超过 8% 行高 */
const SCRIPT_HEIGHT_RATIO = 0.82;
const SCRIPT_BASELINE_RATIO = 0.08;
const SUPERSCRIPT_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const SUBSCRIPT_DIGITS = "₀₁₂₃₄₅₆₇₈₉";

/** 连字与全角空格归一：保留上下标的原始字符，不做公式识别 */
export function normalizePdfText(raw: string): string {
    return raw
        .replace(/\uFB00/g, "ff")
        .replace(/\uFB01/g, "fi")
        .replace(/\uFB02/g, "fl")
        .replace(/\uFB03/g, "ffi")
        .replace(/\uFB04/g, "ffl")
        .replace(/\u00A0/g, " ")
        .replace(/\u3000/g, " ");
}

interface PageInfo {
    width: number;
    height: number;
}

/** 页眉页脚签名：去掉全部数字后的文字；纯页码类（或去数字后为空）单独标记 */
interface HeaderSignature {
    key: string;
    isPageNumberOnly: boolean;
}

/** 页眉页脚签名分组：出现在足够多页面顶部/底部的相同签名即移除 */
interface HeaderGroup {
    key: string;
    pages: Set<number>;
    isPageNumberOnly: boolean;
    minYTop: number;
    maxYTopBottom: number;
}

function headerSignature(text: string): HeaderSignature | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (PAGE_NUMBER_PATTERN.test(trimmed)) return { key: "", isPageNumberOnly: true };
    const key = trimmed.replace(/\d+/g, "").trim();
    if (!key) return null;
    return { key, isPageNumberOnly: false };
}

/**
 * 从每页尺寸与文字项集合还原各行（纯函数核心）。
 *
 * 流程：
 * 1. 每页独立按 y 聚类成行、行内按 x 排序拼接；
 * 2. 双栏页面先输出左栏后输出右栏（栏内按 y 自上而下）；
 * 3. 跨页统计顶部/底部行签名，出现在 ≥一半页面且同位置的相同签名视为页眉页脚并移除
 *    （页码差异被签名归一吸收：「第 3 页」「- 3 -」去数字后签名相同）。
 *
 * @param items  全部文字项（坐标原样来自 PDF 用户空间，y 自下而上）
 * @param pages  每页尺寸（page 从 1 开始；缺失时按该项所在页的文字推断边界）
 */
export function reconstructLines(items: PdfTextItem[], pages: PageInfo[]): PdfLine[] {
    const normalized = items.map((item) => ({ ...item, str: normalizePdfText(item.str) })).filter((item) => item.str.trim().length > 0);
    const lines = groupIntoLines(normalized, pages);
    const columns = detectColumns(normalized, pages);
    const headerGroups = collectHeaderGroups(lines, pages);
    const headerLines = new Set<PdfLine>();
    for (const group of headerGroups) {
        for (const line of lines) {
            if (line.page < 1 || !group.pages.has(line.page)) continue;
            const sig = headerSignature(line.text);
            if (sig?.key !== group.key) continue;
            if (group.isPageNumberOnly && !sig.isPageNumberOnly) continue;
            if (line.yTop >= group.minYTop && line.yTop <= group.maxYTopBottom) headerLines.add(line);
        }
    }
    return lines
        .filter((line) => !headerLines.has(line))
        .sort((a, b) => (a.page - b.page) || (a.yTop - b.yTop) || (a.x - b.x))
        .map((line) => {
            const column = columns.get(line.page);
            if (!column) return line;
            const center = column.width / 2;
            // 双栏页面：右栏排在同页左栏之后
            return { ...line, yTop: line.x >= center ? line.yTop + column.height : line.yTop };
        })
        .sort((a, b) => (a.page - b.page) || (a.yTop - b.yTop) || (a.x - b.x));
}

function median(values: number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 行内小字号且基线明显上移/下移的文字项视为上标/下标。
 * PDF 文字层里 m² 常常是「m」+ 独立的小字号「2」，不做判定会丢成 m2。
 */
function scriptKind(item: PdfTextItem, rowHeight: number, rowBaseline: number): "sup" | "sub" | null {
    if (rowHeight <= 0) return null;
    if (item.height >= rowHeight * SCRIPT_HEIGHT_RATIO) return null;
    if (!/^\s*\d{1,3}\s*$/.test(item.str)) return null;
    if (item.y > rowBaseline + rowHeight * SCRIPT_BASELINE_RATIO) return "sup";
    if (item.y < rowBaseline - rowHeight * SCRIPT_BASELINE_RATIO) return "sub";
    return null;
}

function toScriptDigits(text: string, kind: "sup" | "sub"): string {
    const table = kind === "sup" ? SUPERSCRIPT_DIGITS : SUBSCRIPT_DIGITS;
    return text.trim().replace(/\d/g, (digit) => table[Number(digit)]);
}

/** 单位护栏：m2 / cm2 / km2 这类把平方写成普通数字的，补成 ² */
function restoreUnitSuperscript(text: string): string {
    return text.replace(/(\d)\s?(km|cm|dm|mm|m)2(?![0-9])/gi, (_match, digit: string, unit: string) => `${digit}${unit}²`);
}

/** 同 y（容差按字号比例）的文字项聚为一行，行内按 x 排序拼接，间距较大时补空格 */
function groupIntoLines(items: PdfTextItem[], pages: PageInfo[]): PdfLine[] {
    const byPage = new Map<number, PdfTextItem[]>();
    for (const item of items) {
        const list = byPage.get(item.page) ?? [];
        list.push(item);
        byPage.set(item.page, list);
    }
    const lines: PdfLine[] = [];
    for (const [page, pageItems] of byPage) {
        const info = pages.find((entry, index) => index + 1 === page);
        const pageHeight = info?.height ?? 0;
        const sorted = [...pageItems].sort((a, b) => (a.y - b.y) || (a.x - b.x));
        const rows: PdfTextItem[][] = [];
        for (const item of sorted) {
            const row = rows[rows.length - 1];
            const last = row?.[row.length - 1];
            const tolerance = Math.max(item.height, last?.height ?? 0) * LINE_Y_TOLERANCE_RATIO;
            if (row && last && Math.abs(item.y - last.y) <= tolerance) {
                row.push(item);
            } else {
                rows.push([item]);
            }
        }
        for (const row of rows) {
            row.sort((a, b) => a.x - b.x);
            const rowHeight = median(row.map((item) => item.height));
            const rowBaseline = median(row.map((item) => item.y));

            // 先把这一行的「间距」算出来，再判断整行是不是表格行。
            // 只看单个大间距会把「A.   选项文字」这种普通排版误判成表格。
            interface RowPart { item: PdfTextItem; gap: number; size: number; script: ReturnType<typeof scriptKind> }
            const parts: RowPart[] = [];
            let prevItem: PdfTextItem | null = null;
            for (const item of row) {
                const script = scriptKind(item, rowHeight, rowBaseline);
                const gap = prevItem && !script ? item.x - (prevItem.x + prevItem.width) : 0;
                parts.push({ item, gap, size: Math.max(item.height, prevItem?.height ?? item.height, 1), script });
                prevItem = item;
            }
            const largeGaps = parts.filter((part) => part.script === null && part.gap > part.size * TABLE_GAP_RATIO);
            const isTableRow = largeGaps.length >= 2 || (largeGaps.length === 1 && looksLikeTwoColumnTable(parts));
            const tableGapIndexes = new Set(isTableRow ? largeGaps.map((part) => parts.indexOf(part)) : []);

            let text = "";
            let first = true;
            for (let index = 0; index < parts.length; index += 1) {
                const { item, gap, size, script } = parts[index];
                if (!first) {
                    const needsSeparator = !text.endsWith(" ") && !item.str.startsWith(" ");
                    if (needsSeparator && tableGapIndexes.has(index)) {
                        // 表格单元格：中文也要分隔，否则「气体氮气氧气」会粘成一行
                        text += CELL_SEPARATOR;
                    } else if (needsSeparator && gap > size * WORD_GAP_RATIO && !isCjk(text[text.length - 1]) && !isCjk(item.str[0])) {
                        text += " ";
                    }
                }
                text += script ? toScriptDigits(item.str, script) : item.str;
                first = false;
            }
            const height = row.reduce((sum, item) => Math.max(sum, item.height), 0);
            const y = row.reduce((sum, item) => sum + item.y, 0) / row.length;
            // yTop 为自上而下的行顶位置：y 是自下而上的基线，行顶在基线之上一个字高处
            lines.push({ text: restoreUnitSuperscript(text.trimEnd()), x: row[0].x, yTop: pageHeight - y - height, height, page });
        }
    }
    return lines;
}

/**
 * 只有一个大间距时，是否像两列表格：
 * 左侧是短标签（不以句读结尾），右侧是短值（不含空格，如 128 / 45 / 中国象棋）。
 * 「A.   选项文字」右侧带空格，因此不会被判成表格。
 */
function looksLikeTwoColumnTable(parts: Array<{ item: PdfTextItem; gap: number; size: number; script: unknown }>): boolean {
    const gapIndex = parts.findIndex((part) => part.script === null && part.gap > part.size * TABLE_GAP_RATIO);
    if (gapIndex <= 0 || gapIndex >= parts.length) return false;
    const left = parts.slice(0, gapIndex).map((part) => part.item.str).join("").trim();
    const right = parts.slice(gapIndex).map((part) => part.item.str).join("").trim();
    if (!left || !right) return false;
    if (left.length > 16 || right.length > 16) return false;
    if (/[。！？；，,]/.test(left.slice(-1))) return false;
    if (/\s/.test(right)) return false;
    return true;
}

function isCjk(char: string | undefined): boolean {
    if (!char) return false;
    const code = char.charCodeAt(0);
    return (code >= 0x2e80 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0x3000 && code <= 0x303f) || (code >= 0xff00 && code <= 0xffef);
}

/** 双栏检测：页面左右两半各自文字量 ≥25%，且中缝 ±3% 宽度内没有文字 */
function detectColumns(items: PdfTextItem[], pages: PageInfo[]): Map<number, { width: number; height: number }> {
    const result = new Map<number, { width: number; height: number }>();
    const byPage = new Map<number, PdfTextItem[]>();
    for (const item of items) {
        const list = byPage.get(item.page) ?? [];
        list.push(item);
        byPage.set(item.page, list);
    }
    for (const [page, pageItems] of byPage) {
        const info = pages.find((entry, index) => index + 1 === page);
        if (!info || info.width <= 0) continue;
        const center = info.width / 2;
        const gapHalf = info.width * DOUBLE_COLUMN_GAP_RATIO;
        const leftText = pageItems
            .filter((item) => item.x + item.width <= center + gapHalf)
            .reduce((sum, item) => sum + item.str.trim().length, 0);
        const rightText = pageItems
            .filter((item) => item.x >= center - gapHalf)
            .reduce((sum, item) => sum + item.str.trim().length, 0);
        const total = leftText + rightText;
        if (total < 1) continue;
        const gutter = pageItems.some((item) => item.x < center + gapHalf && item.x + item.width > center - gapHalf);
        if (!gutter && leftText >= total * MIN_COLUMN_TEXT_RATIO && rightText >= total * MIN_COLUMN_TEXT_RATIO) {
            result.set(page, { width: info.width, height: info.height });
        }
    }
    return result;
}

/**
 * 跨页收集页眉页脚签名：只统计出现在页面顶部（yTop < 15% 页高）或底部（> 92%）的行；
 * 相同签名（忽略页码数字）出现在超过一半的页面时，按该组的 yTop 范围移除对应行。
 */
function collectHeaderGroups(lines: PdfLine[], pages: PageInfo[]): HeaderGroup[] {
    const pageNumbers = [...new Set(lines.map((line) => line.page))].filter((page) => page >= 1);
    if (pageNumbers.length === 0) return [];
    const pageCount = pages.length || pageNumbers.length;
    const minPages = Math.max(2, Math.ceil(pageCount * HEADER_FOOTER_MIN_PAGES_RATIO));
    const groups = new Map<string, HeaderGroup>();
    for (const line of lines) {
        const info = pages.find((entry, index) => index + 1 === line.page);
        const height = info?.height ?? 0;
        if (height <= 0) continue;
        const inHeaderZone = line.yTop <= height * HEADER_FOOTER_TOP_LIMIT_RATIO;
        const inFooterZone = line.yTop >= height * HEADER_FOOTER_BOTTOM_LIMIT_RATIO;
        if (!inHeaderZone && !inFooterZone) continue;
        if (line.text.length > 100) continue;
        // 题号行豁免：headerSignature 会把数字抹掉，「第1题/第2题…」签名全是「第题」，
        // 凑够一半页面就被当页眉整组删除 —— 作业帮错题本里每页首个题号正好在顶部 15% 内，
        // 结果 25 题的卷子丢掉 4 个题号、后续分题直接缺题。
        if (QUESTION_LABEL_PATTERN.test(line.text.trim())) continue;
        const sig = headerSignature(line.text);
        if (!sig) continue;
        const key = `${inHeaderZone ? "H" : "F"}:${sig.key}:${sig.isPageNumberOnly ? "#" : "*"}`;
        const existing = groups.get(key);
        if (existing) {
            existing.pages.add(line.page);
            existing.minYTop = Math.min(existing.minYTop, line.yTop);
            existing.maxYTopBottom = Math.max(existing.maxYTopBottom, line.yTop);
        } else {
            groups.set(key, { key: sig.key, pages: new Set([line.page]), isPageNumberOnly: sig.isPageNumberOnly, minYTop: line.yTop, maxYTopBottom: line.yTop });
        }
    }
    return [...groups.values()].filter((group) => group.pages.size >= minPages);
}

/** 把还原后的行拼为全文（逐页衔接，行间用换行） */
export function linesToText(lines: PdfLine[]): string {
    return lines.map((line) => line.text).join("\n");
}

/** 一行里的单元格（已按分隔符切开）；不足 2 个单元格时返回 null */
function cellsOfText(text: string): string[] | null {
    if (!text.includes(CELL_SEPARATOR)) return null;
    const cells = text.split(CELL_SEPARATOR).map((cell) => cell.trim());
    if (cells.length < 2 || cells.some((cell) => cell.length === 0)) return null;
    return cells;
}

/**
 * 把连续的「多单元格行」组装成 Markdown 表格（纯文本处理，不改变行数对应关系）。
 *
 * 注意：必须在分题之后对题目文字调用，不能在做分题前展开成多行——
 * lineRange 依赖行号，展开会让每题的原图区域错位。
 */
export function renderMarkdownTables(text: string): string {
    const rows = text.split("\n");
    const out: string[] = [];
    let index = 0;
    while (index < rows.length) {
        // 幂等：已经是 Markdown 表格行（| … |）就原样保留。
        // parsePdf 已经渲染过一遍，import-batches 建草稿时又调一次，
        // 不拦会二次包裹成 `| | 车型 | … | |`，表格在界面上就散成竖线了。
        if (/^\s*\|.*\|\s*$/.test(rows[index])) {
            out.push(rows[index]);
            index += 1;
            continue;
        }
        const cells = cellsOfText(rows[index]);
        if (!cells) {
            out.push(rows[index]);
            index += 1;
            continue;
        }
        const group: string[][] = [cells];
        let cursor = index + 1;
        while (cursor < rows.length) {
            const next = cellsOfText(rows[cursor]);
            if (!next || next.length !== cells.length) break;
            group.push(next);
            cursor += 1;
        }
        if (group.length >= 2) {
            out.push(`| ${group[0].join(" | ")} |`);
            out.push(`| ${group[0].map(() => "---").join(" | ")} |`);
            for (const row of group.slice(1)) out.push(`| ${row.join(" | ")} |`);
        } else {
            out.push(group[0].join(" | "));
        }
        index = cursor;
    }
    return out.join("\n");
}
