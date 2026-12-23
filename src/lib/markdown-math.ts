/**
 * Markdown 显示前的预处理：先把数学公式片段保护起来，只对公式以外的文字做换行整理，
 * 避免把 \neq、\nabla 中的 "\n" 当作换行，或在 $$…$$ 块内插入空行导致公式无法渲染。
 * 前后端共用，不要引入服务端模块。
 */

import { hasChoiceOptions as sharedHasChoiceOptions } from "@/lib/question/option-parser";

// 公式片段：$$…$$、\[…\]、\(…\)、$…$（行内公式不跨行，"\\$" 视为转义的美元符号）
const MATH_SEGMENT = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$\\\n])+?\$/g;

// AI 偶尔把命令的反斜杠转义成两个（如 \\frac），在公式内还原；只处理常见命令，避免误伤换行符 "\\"
const DOUBLE_ESCAPED_COMMAND = /(?<!\\)\\\\(?=(?:frac|dfrac|tfrac|sqrt|times|div|cdot|pm|mp|leq?|geq?|neq?|approx|equiv|sim|cong|propto|infty|pi|alpha|beta|gamma|delta|theta|lambda|mu|sigma|omega|angle|triangle|perp|parallel|because|therefore|circ|degree|left|right|sum|prod|int|lim|log|ln|sin|cos|tan|text|mathrm|mathbf|overline|underline|vec|overrightarrow|hat|bar|begin|end|quad|qquad|in|notin|subset|subseteq|cup|cap|emptyset|forall|exists|to|rightarrow|Rightarrow|leftrightarrow|Leftrightarrow|ldots|cdots|dots)(?![a-zA-Z]))/g;

const PLACEHOLDER = (index: number) => `@@MATH${index}@@`;
const PLACEHOLDER_PATTERN = /@@MATH(\d+)@@/g;

/** 判断文本中是否同时包含 A、B、C 三个选择题选项标记（2026-11-16 收口到 option-parser） */
/** @deprecated 兼容层：新代码直接用 `@/lib/question/option-parser` 的 hasChoiceOptions */
export function hasChoiceOptions(text: string): boolean {
    return sharedHasChoiceOptions(text);
}

/**
 * 将紧跟在题干同一行后面的选择题首选项（A. / (A) / A、等）拆到新行，
 * 并把选项行前的单个换行升级为指定的分隔符（Markdown 用 "\n\n"，纯文本用 "\n"）
 */
export function separateChoiceOptions(
    text: string,
    lineBreak: '\n' | '\n\n' = '\n\n',
    /**
     * 是否把同一行里的 B/C/D 选项拆到新行。
     * 打印拆栏（splitChoiceOptions）要关掉：它靠 splitOptionLine 逐行解析，
     * 若这里先把「A.1 B.2 C.3 D.4」单行拆成 4 行，就会把「全在一行」误判成多行，
     * 使 splitChoiceOptions 的 end-start<2 守卫失效（2026-11-16 单测回归）。
     */
    splitInlineOptions = true,
): string {
    if (!hasChoiceOptions(text)) return text;

    let result = text
        // 题干与 A. / A．/ (A) / （A）在同一行时，在 A 选项前插入换行
        .replace(
            /([^\n\s])[ \t]*((?:A\s*[.．:：]|[(（]A[)）]))(?=[\s\S]*(?:[\s)）:：]B\s*[.．、:：]|[(（]B[)）]))/g,
            `$1${lineBreak}$2`,
        )
        // 题干与 A、在同一行（前有双空格或右括号/冒号/问号）时，在 A、前插入换行
        .replace(
            /([^\n\s])(?:\s{2,}|(?<=[)）:：。？?])[ \t]*)(A\s*、)(?=[\s\S]*(?:\sB\s*、|[\s)）]B\s*[.．:：]))/g,
            `$1${lineBreak}$2`,
        );

    if (splitInlineOptions) {
        // 同行里的第 2 个及以后的选项（B/C/D，含全角空格分隔）一律拆到新行
        const mathBits: string[] = [];
        result = result.replace(MATH_SEGMENT, (m) => {
            mathBits.push(m);
            return `@@MATHKEEP${mathBits.length - 1}@@`;
        });
        result = result.replace(/[ \t\u3000]+(?=[B-D]\s*[.．、)）:：]\s*\S)/g, lineBreak);
        result = result.replace(/@@MATHKEEP(\d+)@@/g, (_m, i) => mathBits[Number(i)] ?? _m);
    }

    if (lineBreak === '\n\n') {
        // 选项行前的单换行转为段落换行，避免 ReactMarkdown 将单换行合并回题干同一行
        result = result.replace(
            /(?<!\n)\n[ \t]*(?=(?:[A-D]\s*[.．、:：]|[(（][A-D][)）]))/g,
            '\n\n',
        );
    }
    return result;
}

/** 统一公式定界符：\[…\] → $$…$$，\(…\) → $…$，并还原被二次转义的命令 */
function normalizeMathSegment(segment: string): string {
    let math = segment;
    if (math.startsWith('\\[')) {
        math = `$$${math.slice(2, -2)}$$`;
    } else if (math.startsWith('\\(')) {
        math = `$${math.slice(2, -2).trim()}$`;
    }
    return math.replace(DOUBLE_ESCAPED_COMMAND, '\\');
}

/** 公式以外文字的整理：字面 "\n" 转为换行，选择题选项与题干分行，句末换行转为分段 */
function normalizeText(text: string): string {
    const withNewlines = text.replace(/\\n/g, '\n');
    return separateChoiceOptions(withNewlines, '\n\n')
        // 保留已有的空行
        .replace(/\n\n/g, '\n\n###PRESERVE_BREAK###\n\n')
        // 句末标点后的单个换行转为分段
        .replace(/([。！？；])\n(?!\n)/g, '$1\n\n')
        .replace(/([.!?;])\s*\n(?!\n)/g, '$1\n\n')
        // 编号 (1)、①② 后的换行转为分段
        .replace(/(\d+\))\s*\n(?!\n)/g, '$1\n\n')
        .replace(/([①-⑳])\s*\n(?!\n)/g, '$1\n\n')
        // 去掉编号行前的缩进，避免被当作代码块
        .replace(/\n\s+([①-⑳])/g, '\n$1')
        .replace(/\n\s+(\d+\))/g, '\n$1')
        // 只吞 ASCII 空白：\s 包含 \u3000（全角空格），会把段首缩进「　　」一并清掉（boP9Mr 阅读正文）
        .replace(/[ \t\r\n]*###PRESERVE_BREAK###[ \t\r\n]*/g, '\n\n');
}

/** 一个公式片段：source 为统一定界符后的源码（$…$ 或 $$…$$） */
export interface MathSegment {
    source: string;
    tex: string;
    displayMode: boolean;
}

/**
 * 取出内容中的公式片段，masked 为把公式换成占位符后的其余文字
 */
export function extractMathSegments(content: string | null | undefined): { masked: string; segments: MathSegment[] } {
    const segments: MathSegment[] = [];
    const masked = (content ?? '').replace(MATH_SEGMENT, (raw) => {
        const source = normalizeMathSegment(raw);
        const displayMode = source.startsWith('$$');
        segments.push({ source, tex: source.slice(displayMode ? 2 : 1, displayMode ? -2 : -1), displayMode });
        return PLACEHOLDER(segments.length - 1);
    });
    return { masked, segments };
}

/** 把 extractMathSegments 留下的占位符还原为公式源码 */
export function restoreMathSegments(masked: string, segments: MathSegment[]): string {
    return masked.replace(PLACEHOLDER_PATTERN, (_match, index: string) => segments[Number(index)].source);
}

/**
 * 预处理要交给 react-markdown + remark-math 渲染的内容
 */
/**
 * 还原被二次转义的反斜杠（历史数据里是 \\(26\\times48\\) 这种双反斜杠）。
 * 但 LaTeX 的换行命令 `\\` 后面跟换行/空格，必须原样保留，否则 cases/aligned 环境会被拆坏。
 */
function collapseDoubleBackslashes(content: string): string {
    // 已经用 $…$ / $$…$$ 书写的内容是标准 Markdown 数学，里面的 \\ 是 LaTeX 换行，不能动
    if (content.includes("$")) return content;
    return content.replace(/\\\\/g, "\\");
}

/**
 * 把单个换行变成 Markdown 硬换行（行尾两个空格）。
 *
 * Markdown 规范里单个换行等于一个空格，题干、选项逐行书写的题目会被折成一行
 * （「C.腹部」和下一题「2.经常…」粘在一起）。表格行与代码块必须跳过，
 * 否则会破坏表格解析与代码块缩进。
 */
export function hardenLineBreaks(markdown: string): string {
    const lines = markdown.split("\n");
    const output: string[] = [];
    let inFence = false;
    /** 多行 $$ 公式块内不能加行尾空格，否则公式会被拆坏 */
    let inMathBlock = false;
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        const next = lines[index + 1] ?? "";
        if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
        const mathMarkers = (line.match(/\$\$/g) ?? []).length;
        const wasInMath = inMathBlock;
        if (mathMarkers % 2 === 1) inMathBlock = !inMathBlock;
        const isTableRow = /^\s*\|/.test(line);
        const nextIsTableRow = /^\s*\|/.test(next);
        const previousIsTableRow = index > 0 && /^\s*\|/.test(lines[index - 1]);
        // 表格结束后也要空一行，否则紧随其后的「(1)…」会被当成表格的续行
        if (previousIsTableRow && !isTableRow && line.trim() !== "") output.push("");
        const keepAsIs = inFence
            || wasInMath
            || mathMarkers > 0
            || (inMathBlock && mathMarkers === 0)
            || isTableRow
            || line.trim() === ""
            || next.trim() === ""
            || / {2}$/.test(line)
            || /\\$/.test(line);
        output.push(keepAsIs ? line : `${line}  `);
        // 表格块前必须有空行，否则 GFM 可能把表格当段落正文（题干"吃"进表格）
        if (nextIsTableRow && !isTableRow && line.trim() !== "") output.push("");
    }
    return output.join("\n");
}

export function prepareMarkdownMath(content: string | null | undefined): string {
    const source = collapseDoubleBackslashes(content ?? "");
    const { masked, segments } = extractMathSegments(source);
    return hardenLineBreaks(restoreMathSegments(normalizeText(masked), segments));
}
