/**
 * 题干「同一性」判定：判重归一化的**唯一出口**。
 *
 * 背景（2026-11-16 重构）：判重相关函数原来散落在 question-similarity.ts，被 5 个入口
 * （作业确认 confirm、合并 merge、相似度 similarity、重复扫描 scan-duplicates、导入判重
 * question-deduplication）各自 import。口径稍有差异就会导致「同一道题在不同入口判重结果不同」。
 * 收口到这里后，所有入口共用同一份归一化与打分，改一处即全局生效。
 *
 * 本文件只做纯字符串处理，不依赖数据库/请求上下文，前后端与单测均可直接调用。
 */

export const DEFAULT_QUESTION_DUPLICATE_THRESHOLD = 90;

// AI 识别时会在题干后另起一段描述图形（「图示：」「图示信息：」「图示说明：」等），每次措辞都不同
const FIGURE_DESCRIPTION = /^[【[(（]?图示/u;

/** 去掉题干后面的图形描述段落；第一行始终保留，避免误删以「图示」开头的题干本身。 */
export function stripFigureDescriptions(text: string): string {
    const kept: string[] = [];
    let seenContent = false;
    let skipping = false;
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) {
            skipping = false;
        } else if (seenContent && FIGURE_DESCRIPTION.test(trimmed)) {
            skipping = true;
        }
        if (!skipping) kept.push(line);
        if (trimmed) seenContent = true;
    }
    return kept.join('\n');
}

/**
 * 剥离 LaTeX 命令，把公式还原成纯文本。
 *
 * 实测教训（2026-11-16）：同一道题一次按 LaTeX 存（`\(\bigcirc\)`、`\text{万}`、`\times`），
 * 一次按 OCR 纯文本存（`◯`、`万`、`×`），题干相似度只有 0.3721，判重漏判，
 * 错题本出现 FizCVY / qQLy8y 两条同题。剥离后相似度 1.0000。
 *
 * 注意顺序：必须放在「填空符统一」之后，否则 `\underline{…}` 会被命令剥离吃掉，丢掉填空占位。
 */
export function stripLatexCommands(text: string): string {
    return text
        // 数学定界符整体去掉，避免残留成普通括号（\( \) \[ \] $$）
        .replace(/\\\(|\\\)|\\\[|\\\]|\$\$/g, '')
        .replace(/\\(?:text|mathrm|mathbf|textit|textbf)\{([^{}]*)\}/g, '$1')
        .replace(/\\(?:bigcirc|circ|bigodot|odot|bigoplus)/g, '◯')
        .replace(/\\times/g, '×')
        .replace(/\\div/g, '÷')
        .replace(/\\cdot/g, '·')
        .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
        .replace(/\\left|\\right/g, '')
        // 其余命令（\quad、\pm、\sqrt 等）直接去掉，只留文字内容
        .replace(/\\[a-zA-Z]+/g, '')
        .replace(/[{}$]/g, '')
        .replace(/\\/g, '');
}

/**
 * 规范化排版差异，保留大小写、数字、运算符和上下标等题意信息：
 * 忽略 AI 附加的图形描述，统一不同长度的填空横线和空括号，剥离 LaTeX 命令。
 */
export function normalizeQuestionText(text: string): string {
    const normalized = stripFigureDescriptions(text.normalize('NFC'))
        .replace(/[\uFF01-\uFF5E]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xFEE0))
        // 填空符统一成一个占位符：`___` / `（ ）` / `()` / `____` 都算同一个空。
        // 实测教训（2026-11-15）：同一道题三次录入分别写成「___ °」和「（）°」，
        // 因为填空符写法不同被判成三道题，错题本里出现三条重复。
        .replace(/\\underline\{[^}]*\}|_{2,}/g, '\u25A1')
        .replace(/\(\s*\)/g, '\u25A1');
    // LaTeX 必须在填空符统一之后剥离，避免 \underline{…} 被命令剥离吃掉。
    return stripLatexCommands(normalized).replace(/\s+/gu, ' ').trim();
}

/** 数字串指纹：用于避免「只差一个数字」的数学题被判成重复 */
export function digitSignatureOf(text: string): string {
    return ((text ?? "").match(/\d+(?:\.\d+)?/g) ?? []).join(",");
}

/**
 * 收集文本中所有「选项标记」的位置与字母（A–F）。
 *
 * 支持的写法（normalizeQuestionText 已把全角．：（）转成半角，但顿号、保留）：
 *   A.  A、  A．  A)  A）  A：  A:  （A）  (A)
 *
 * 前缀边界必须是「行首 / 空白 / 左括号」，否则英文单词中间的 `A.`（如 `A.B.C` 之类）
 * 会被误判成选项、把题干前段整块切掉。normalizeQuestionText 已把换行压成空格，
 * 所以多行题的行首也会落在 `\s` 上。
 *
 * 实测教训（2026-11-16）：旧实现只认 `A. / A、 / A．` 三种，遇到 `A)`、`A：`、`（A）`
 * 就找不到选项块起点 → 选项整块留在题干里 → 选项里的数字进入数字指纹 →
 * 同一道题一次写 `A.`、一次写 `A)`，判重 100% 漏判（错题本出现重复）。
 */
const OPTION_MARK_RE = /(?:^|[\s(（])([A-F])\s*[.、．)）:：]/g;

/** 扫描出文本里所有选项标记（字母 + 起始下标） */
function collectOptionMarks(text: string): { index: number; letter: string }[] {
    const marks: { index: number; letter: string }[] = [];
    const re = new RegExp(OPTION_MARK_RE.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
        marks.push({ index: match.index, letter: match[1] });
        // 防御零宽匹配导致死循环
        if (re.lastIndex === match.index) re.lastIndex += 1;
    }
    return marks;
}

/**
 * 去掉题尾的选项块（`A. … B. … C. …`）。
 *
 * 实测教训：同一道拍照题，一次 OCR 带了选项、一次没带，字面差异就把相似度压到 90% 以下，
 * 结果同题两录（D6jkFm 与 6xpgyo，2026-11-15）。判重必须先把选项剥掉再比。
 *
 * 认定规则：存在 A 选项标记，且其后还有 B–F 中任一字母的选项标记，才把 A 起视为选项块。
 * 这样可兼容「选项只有 A/B」「选项跨 A–F」以及四种分隔符写法。
 */
export function stripOptionBlock(text: string): string {
    const normalized = normalizeQuestionText(text);
    const marks = collectOptionMarks(normalized);
    const firstA = marks.findIndex((mark) => mark.letter === 'A');
    if (firstA < 0) return normalized;
    // 必须还能在后面找到 B–F 中的选项标记，才认定这是选项块（否则「A.」可能只是正文）
    const hasFollowing = marks.slice(firstA + 1).some((mark) => mark.letter !== 'A');
    if (!hasFollowing) return normalized;
    return normalized.slice(0, marks[firstA].index).trim();
}

/**
 * 去掉题号前缀：`第3题` / `3.` / `（3）`。
 *
 * 实测教训（2026-11-15）：同一道题被抽两次时，题号会变成「第1题」「第3题」，
 * 题号里的数字进了数字指纹 → 指纹不一致 → 判重放行，错题本里出现两条同题。
 */
export function stripQuestionNumber(text: string): string {
    return normalizeQuestionText(text)
        .replace(/^\s*第\s*\d{1,3}\s*题\s*/, "")
        .replace(/^\s*\d{1,3}\s*[.、．]\s*/, "")
        .replace(/^\s*[\(（]\s*\d{1,3}\s*[\)）]\s*/, "")
        .trim();
}

/**
 * 去掉题号后面的「来源标注」：`（名校期末真题）`、`（××模拟卷）` 这类。
 * 同一道题被不同来源重复录入时常带不同标注，标注不该影响判重。
 */
export function stripSourceTag(text: string): string {
    return normalizeQuestionText(text)
        .replace(/[（(][^）)]{0,12}(真题|名校|期末|期中|单元|模拟|月考|试卷|卷)[^）)]{0,8}[）)]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * 判重打分：先剥题号、来源标注与选项，再要求数字串一致，最后才比相似度。
 * 返回 1（或相似度分数）表示判定为同一题，null 表示不是。
 */
export function duplicateMatchScore(
    left: string,
    right: string,
    threshold = DEFAULT_QUESTION_DUPLICATE_THRESHOLD,
): number | null {
    // 比较前把空格全部去掉：中文题干里的空格纯属排版，「是 135」和「是135」是同一个意思，
    // 留着空格会让相似度刚好掉到阈值以下（踩过：同一道题差 5 个空格就没判出来）。
    // 判重前的专项清理（2026-12-22 实测 hTrhuT 与 aXKGxi 同题未判出）：
    //   ① 评分标注「（12 分）」② 小题编号 (1)(2) ③ ∗ 与 * 写法 ④ 竖式题「=」后有无□占位
    const prepare = (text: string) => text
        .replace(/[∗]/g, "*")
        .replace(/[（(]\s*\d+(?:\.\d+)?\s*分\s*[）)]/g, " ")
        .replace(/[（(]\s*\d{1,2}\s*[）)]/g, " ");
    const squash = (text: string) =>
        stripQuestionNumber(stripSourceTag(stripOptionBlock(prepare(text))))
            .replace(/\s+/g, "")
            .replace(/=□?/g, "=")
            .replace(/□/g, "");
    const leftStem = squash(left);
    const rightStem = squash(right);
    if (!leftStem || !rightStem) return null;
    // 数字指纹按「剥掉选项后的题干」算：选项里的数字不该影响判重
    if (digitSignatureOf(leftStem) !== digitSignatureOf(rightStem)) return null;
    if (leftStem === rightStem) return 1;
    const [shorter, longer] = leftStem.length <= rightStem.length ? [leftStem, rightStem] : [rightStem, leftStem];
    if (shorter.length >= 15 && longer.includes(shorter)) return 1;
    return duplicateQuestionSimilarity(leftStem, rightStem, threshold);
}

/**
 * 完整题干的字符编辑相似度：1 - 编辑距离 / 较长题干长度。
 * 仅返回严格大于所设百分比阈值的分数；其余返回 null。带状计算避免对长题干做平方级比较。
 */
export function duplicateQuestionSimilarity(left: string, right: string, threshold = DEFAULT_QUESTION_DUPLICATE_THRESHOLD): number | null {
    const leftText = normalizeQuestionText(left);
    const rightText = normalizeQuestionText(right);
    if (!leftText || !rightText || threshold >= 100) return null;
    if (leftText === rightText) return 1;

    let a = Array.from(leftText);
    let b = Array.from(rightText);
    if (a.length > b.length) [a, b] = [b, a];

    const length = b.length;
    // 阈值精确到百分之 0.01，使用整数边界避免浮点误差把相等阈值判成重复。
    const maxDistance = Math.ceil(length * (10000 - Math.round(threshold * 100)) / 10000) - 1;
    if (b.length - a.length > maxDistance || maxDistance === 0) return null;

    const infinity = maxDistance + 1;
    let previous = new Int32Array(a.length + 1).fill(infinity);
    let current = new Int32Array(a.length + 1).fill(infinity);
    for (let column = 0; column <= Math.min(a.length, maxDistance); column++) previous[column] = column;

    for (let row = 1; row <= b.length; row++) {
        const start = Math.max(1, row - maxDistance);
        const end = Math.min(a.length, row + maxDistance);
        current[0] = row <= maxDistance ? row : infinity;
        if (start > 1) current[start - 1] = infinity;
        let minimum = current[0];
        for (let column = start; column <= end; column++) {
            current[column] = Math.min(
                previous[column] + 1,
                current[column - 1] + 1,
                previous[column - 1] + (a[column - 1] === b[row - 1] ? 0 : 1),
            );
            minimum = Math.min(minimum, current[column]);
        }
        if (minimum > maxDistance) return null;
        if (end < a.length) current[end + 1] = infinity;
        [previous, current] = [current, previous];
    }

    const distance = previous[a.length];
    return distance <= maxDistance ? 1 - distance / length : null;
}

/** 手动对比时返回完整分数；与导入判重使用相同的规范化方式和字符编辑距离。 */
export function calculateQuestionSimilarity(left: string, right: string): number | null {
    const leftText = normalizeQuestionText(left);
    const rightText = normalizeQuestionText(right);
    if (!leftText || !rightText) return null;
    if (leftText === rightText) return 1;

    let a = Array.from(leftText);
    let b = Array.from(rightText);
    const length = Math.max(a.length, b.length);
    // 相同前后缀不影响编辑距离，先去除以加快近似题目的完整比较。
    let prefix = 0;
    while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix++;
    let aEnd = a.length;
    let bEnd = b.length;
    while (aEnd > prefix && bEnd > prefix && a[aEnd - 1] === b[bEnd - 1]) { aEnd--; bEnd--; }
    a = a.slice(prefix, aEnd);
    b = b.slice(prefix, bEnd);
    if (a.length > b.length) [a, b] = [b, a];

    const row = Int32Array.from({ length: a.length + 1 }, (_, index) => index);
    for (let i = 1; i <= b.length; i++) {
        let diagonal = row[0];
        row[0] = i;
        for (let j = 1; j <= a.length; j++) {
            const above = row[j];
            row[j] = Math.min(above + 1, row[j - 1] + 1, diagonal + (a[j - 1] === b[i - 1] ? 0 : 1));
            diagonal = above;
        }
    }
    return 1 - row[a.length] / length;
}