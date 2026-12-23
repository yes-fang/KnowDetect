/**
 * 文字多题的本地分题规则（确定性，不调用 AI），浏览器实时提示与服务端建批次共用。
 *
 * - 顶层题号：`1．` `1.` `1、` `1)` `第1题` `例1` `Q1` `Question 1`。同一份文字取「同一种写法、编号连续递增」的最长序列，
 *   不同写法（如 `1)` 小问）、选项 `A．`、小问 `（1）` `①` 都留在所属题内，避免把一道大题拆散。
 * - 只有汉字序号（`一、` `二、`）而没有阿拉伯题号时，汉字序号作为题号；否则作为大题分组标题。
 * - 首题之前：姓名/班级/日期栏、标题、「共 N 道」等说明列入忽略内容（可在预览中恢复）；阅读材料作为公共材料。
 * - 题与题之间的空行去掉，题内保留原文（分数、符号、公式原样），只去掉行首缩进。
 * - 找不到两道以上的编号题时不猜测，交给用户选择「作为一道题」或「用 AI 分题」。
 */

import { OPTION_LINE_RE } from "@/lib/question/option-parser";
import type { NumberFamily, NumberMatch, SplitTextQuestion, TextSplitResult, TextSplitOptions } from "./text-types";
import { matchQuestionNumber, stripQuestionNumber, normalizeLines, compactLines, joinLines } from "./text-lines";
import { extractMarkedFields } from "./text-marks";
import { fillAnswersFromTail, parseAnswerLine, parseAnswerEntryContent } from "./text-answers";

export type { SplitTextQuestion, TextSplitResult, TextSplitOptions } from "./text-types";
export { matchQuestionNumber, stripQuestionNumber, normalizeLines, compactLines, joinLines };


/** 单次分题最多处理的文字长度与题数（服务端建批次的默认上限） */
export const MAX_SPLIT_TEXT_LENGTH = 20000;
export const MAX_SPLIT_QUESTIONS = 60;

/**
 * 客户端（浏览器端）本地分题的绝对上限：只在浏览器端分批时使用，
 * 服务端 createImportBatch 不得传入超过服务端默认值的参数
 */
export const MAX_CLIENT_SPLIT_TEXT_LENGTH = 1_000_000;
export const MAX_CLIENT_SPLIT_QUESTIONS = 2000;

const NOISE_PATTERN = /(姓名|班级|学号|日期|得分|分数|评分|考号|座位号|家长签字|用时|Name\s*[:：_]|Class\s*[:：_]|Date\s*[:：_]|Score\s*[:：_])|_{3,}|共\s*\d+\s*(道|题|小题)|做完|答案(见|在)|最后一页|满分\s*\d+\s*分/i;
const MATERIAL_PATTERN = /(阅读|材料|短文|文章|选文|诗歌|古诗|文言文|下[面列]的?(表格|图表|统计|信息)|根据.{0,20}(回答|完成)|passage|read the|according to the)/i;
const ANSWER_HEADING = /^(参考答案|答案与解析|答案|Answers?|Answer Key)\s*[:：]?$/i;
const SECTION_PATTERN = /^(第[一二三四五六七八九十]+(部分|大题|节)|(Part|Section)\s+[A-Z0-9IVX]+\b)/i;
const SECTION_KEYWORD = /(选择|填空|判断|计算|解答|应用|解决问题|操作|作图|阅读|写作|作文|综合|口算|听力|单项|完形|题)/;
/** 「完成 1～3 题」「回答第 6-8 题」「Questions 1-3」 */
const RANGE_PATTERN = /(\d{1,3})\s*[~～\-—–至到]\s*(\d{1,3})\s*(?:小?题|questions?)/i;
/** 引出小问的题干，如「完成下列小题：」「回答下列问题：」 */
const SUB_QUESTION_STEM = /(小问|小题|下列问题|以下问题|下列各题|下面各题|完成下列|回答下列|回答以下|following questions|answer the following)/i;

/** 首题之前或题组前的一段文字是否是公共材料 */
function isMaterial(paragraph: string): boolean {
    if (NOISE_PATTERN.test(paragraph) && paragraph.length < 80) return false;
    if (MATERIAL_PATTERN.test(paragraph)) return true;
    // 较长、成句的段落（如没有提示语的阅读短文）按材料保留，避免丢失
    return paragraph.length >= 80 && /[。！？.!?；;]/.test(paragraph);
}

/**
 * 首题之前的一段话到底是「公共材料」还是「被漏掉的题目」。
 * 作业帮等导出的 PDF 里，「第1题」常是图片/红框标题，文字层只剩 1. 2. 3. 小问和选项：
 * 这种情况前面那段其实是题目内容，不能当材料挂到下一题身上。
 */
function looksLikeQuestionContent(text: string): boolean {
    if (!text.trim()) return false;
    // 明确的材料提示语优先按材料处理
    if (/(阅读|短文|文章|选文|古诗|文言文|passage|read\s+the|according\s+to)/i.test(text)) return false;
    const numbered = (text.match(/(?:^|\n)\s*\d{1,2}\s*[.．、)）]/g) ?? []).length;
    const hasOptions = /(?:^|\n)\s*[A-DＡ-Ｄ]\s*[.．、)）]\s*\S/.test(text);
    const hasBlank = /_{3,}|（\s*）|\(\s*\)/.test(text);
    return hasOptions || (numbered >= 1 && hasBlank);
}

/**
 * 选项行：A. 头部 / B、胸部 / （C）消化 —— 识别收口到 lib/question/option-parser.ts（2026-11-16）。
 * 共享正则支持 A–F、全半角字母与 `A)` `A：` `(A)` 各形态，比旧实现更全。
 */
const OPTION_LINE = OPTION_LINE_RE;
/** 小问行：2. / （3） / ① */
const SUB_ITEM_LINE = /^(?:\d{1,2}\s*[.．、)）]|[①-⑳]|[（(]\d{1,2}[）)])/;

/**
 * 作业帮等导出的 PDF 会把每道题的「第N题」红框标题抽成连续几行排在页面开头，
 * 正文里再没有题号标记（真实文字层：第1题/第2题/第3题 三行，然后 1.… 鼻腔… 气体表…）。
 * 先认出这种「题号索引块」，才能按顺序把正文切成 N 段。
 */
function detectLabelIndex(lines: string[]): { labels: string[]; contentStart: number } | null {
    const labels: string[] = [];
    let index = 0;
    for (; index < lines.length; index += 1) {
        const line = lines[index];
        if (!line) continue;
        const match = line.replace(/\s+/g, '').match(/^第(\d{1,3})题$/);
        if (!match) break;
        labels.push(match[1]);
    }
    if (labels.length < 2) return null;
    if (labels.some((label, position) => Number(label) !== position + 1)) return null;
    // 正文里若还有「第N题」行，说明是正常排版，交给原逻辑
    if (/^\s*第\s*\d+\s*题\s*$/m.test(lines.slice(index).join('\n'))) return null;
    return { labels, contentStart: index };
}

/** 这一行是否像「新一道题的题干开头」（上一行已经结束前一道题） */
function isFreshStem(line: string, previous: string): boolean {
    if (!line || OPTION_LINE.test(line) || SUB_ITEM_LINE.test(line)) return false;
    if (/^第\s*\d+\s*题$/.test(line.replace(/\s+/g, ''))) return false;
    const previousEndsQuestion = OPTION_LINE.test(previous)
        || /_{2,}/.test(previous)
        || /[。！？]$/.test(previous)
        || /[①-⑳]/.test(previous);
    return previousEndsQuestion;
}

/** 按「题号索引块」把正文切成与题号数量相同的若干段 */
function splitByLabelIndex(lines: string[], labels: string[]): string[] | null {
    const chunks: string[][] = [[]];
    let previous = '';
    for (const line of lines) {
        if (!line) continue;
        if (chunks.length < labels.length && chunks[chunks.length - 1].length > 0 && isFreshStem(line, previous)) {
            chunks.push([]);
        }
        chunks[chunks.length - 1].push(line);
        previous = line;
    }
    // 段数与题号数不一致时不敢猜，交回原逻辑
    if (chunks.length !== labels.length || chunks.some((chunk) => chunk.length === 0)) return null;
    return chunks.map((chunk) => chunk.join('\n'));
}

/** 按空行把若干行分成段落 */
function paragraphs(lines: string[]): string[] {
    const result: string[] = [];
    let current: string[] = [];
    for (const line of lines) {
        if (line) current.push(line);
        else if (current.length) {
            result.push(current.join('\n'));
            current = [];
        }
    }
    if (current.length) result.push(current.join('\n'));
    return result;
}

interface Candidate extends NumberMatch {
    line: number;
}

/**
 * 判断一行是否是「短分组标题」：无题号、字数少、不像正文的一行（如「兴趣篇」「Part B」）。
 * 为避免把题干内的普通短句误判（如「练习」），要求以明确的结构词结尾（篇/章/节/部分/组）
 * 或为「Part X」「Section X」格式，且其后紧接新一段的 1 号题时才确认。
 */
function isShortSectionHeading(line: string, followingLines: string[] = []): boolean {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 12) return false;
    // 不以标点结尾（题号、句读、括号都不像标题）
    if (/[。！？!?,，、；;:：.．()（）【】\[\]{}]$/.test(trimmed)) return false;
    // 不含阿拉伯数字（题号）与编号标记
    if (/\d/.test(trimmed)) return false;
    // 不像正文：不含完整句子标点（题目正文通常有句读或较长）
    if (/[。！？!?；;，,]/.test(trimmed)) return false;
    // 必须以明确的结构词结尾或以「Part/Section X」格式出现，避免把普通短句（如「练习」）误判
    const isStructuralHeading = /(篇|章|节|部分|组)$/.test(trimmed) || /^(Part|Section)\s+[A-Z0-9]+$/i.test(trimmed);
    if (!isStructuralHeading) return false;
    // 其后必须紧接新一段从 1 开始的题号（跳过多行材料说明）
    if (followingLines.length) {
        return followingLines.some((next) => {
            const match = matchQuestionNumber(next);
            return match !== null && match.value === 1;
        });
    }
    return true;
}

/**
 * 从每个候选出发，取同一写法、编号逐个加一的最长序列；分组标题后允许重新从 1 开始。
 * 允许多段编号链：一条链结束后出现分组标题，之后同写法的题号重新从 1 开始递增时开启新段。
 */
function longestChain(candidates: Candidate[], sectionLines: Set<number>): Candidate[] {
    let best: Candidate[] = [];
    for (let start = 0; start < candidates.length; start++) {
        const first = candidates[start];
        const chain: Candidate[] = [first];
        for (let index = start + 1; index < candidates.length; index++) {
            const candidate = candidates[index];
            const last = chain[chain.length - 1];
            if (candidate.family !== first.family) continue;
            const restarted = candidate.value === 1 && [...sectionLines].some((line) => line > last.line && line < candidate.line);
            if (candidate.value === last.value + 1 || restarted) chain.push(candidate);
        }
        if (chain.length > best.length) best = chain;
    }
    return best;
}

function isSectionLine(line: string, match: NumberMatch | null, chainFamily: NumberFamily | null): boolean {
    if (SECTION_PATTERN.test(line)) return true;
    // 有阿拉伯题号时，「一、选择题」这样的汉字序号是大题标题
    return !!match && match.family === 'cn' && chainFamily !== 'cn' && chainFamily !== null
        && (line.length <= 40 || SECTION_KEYWORD.test(line.slice(0, 20)));
}

/**
 * 把一条链按分组标题切成多段：每当题号回到 1 且前面有分组标题行时开启新段。
 * 返回各段链与段首的分组标题；单段时 sectionHeading 可能为 null（标题由主循环 preamble 处理）。
 */
function collectSegments(
    chain: Candidate[],
    allCandidates: Candidate[],
    lines: string[],
    matches: Array<NumberMatch | null>,
    sectionLines: Set<number>,
): Array<{ chain: Candidate[]; sectionHeading: string | null }> {
    if (chain.length < 2) return [];
    const family = chain[0].family;
    // 找出链中所有「题号从 1 开始」的位置（除第一个外）
    const segmentStarts: number[] = [0];
    for (let i = 1; i < chain.length; i++) {
        if (chain[i].value === 1) segmentStarts.push(i);
    }
    if (segmentStarts.length < 2) {
        // 单段：检测段首是否有短分组标题
        const heading = findHeadingBefore(chain[0].line, lines, matches, family, sectionLines);
        return heading !== null ? [{ chain, sectionHeading: heading }] : [];
    }
    // 验证每个分段点前面都有分组标题，否则不拆（保持原有单段行为）
    const segments: Array<{ chain: Candidate[]; sectionHeading: string | null }> = [];
    for (let s = 0; s < segmentStarts.length; s++) {
        const chainStart = segmentStarts[s];
        const chainEnd = s + 1 < segmentStarts.length ? segmentStarts[s + 1] : chain.length;
        const segmentChain = chain.slice(chainStart, chainEnd);
        const heading = s === 0
            ? findHeadingBefore(chain[0].line, lines, matches, family, sectionLines)
            : findHeadingBetween(chain[chainStart - 1].line, chain[chainStart].line, lines, matches, family, sectionLines);
        if (heading === null && s > 0) {
            // 分段点没有分组标题：不拆，把剩余部分并入前一段
            const lastSegment = segments[segments.length - 1];
            lastSegment.chain.push(...segmentChain);
            continue;
        }
        segments.push({ chain: segmentChain, sectionHeading: heading });
    }
    return segments.filter((segment) => segment.chain.length > 0);
}

/** 在一行之前找分组标题（向上扫描） */
function findHeadingBefore(
    lineIndex: number,
    lines: string[],
    matches: Array<NumberMatch | null>,
    family: NumberFamily,
    sectionLines: Set<number>,
): string | null {
    for (let i = lineIndex - 1; i >= 0; i--) {
        if (!lines[i]) continue;
        if (sectionLines.has(i) || isSectionLine(lines[i], matches[i], family) || isShortSectionHeading(lines[i])) {
            return lines[i];
        }
        // 遇到非空非标题行就停止（标题应紧挨题号）
        break;
    }
    return null;
}

/** 在两行之间找分组标题 */
function findHeadingBetween(
    afterLine: number,
    beforeLine: number,
    lines: string[],
    matches: Array<NumberMatch | null>,
    family: NumberFamily,
    sectionLines: Set<number>,
): string | null {
    for (let i = afterLine + 1; i < beforeLine; i++) {
        if (!lines[i]) continue;
        if (sectionLines.has(i) || isSectionLine(lines[i], matches[i], family) || isShortSectionHeading(lines[i])) {
            return lines[i];
        }
    }
    return null;
}

/**
 * 答案区也按段分组时，把答案区条目按段匹配到对应题目。
 * 返回未匹配的段落。
 */
function fillAnswersFromSegmentedTail(
    ignoredTail: string[],
    segments: Array<{ chain: Candidate[]; sectionHeading: string | null }>,
    questions: SplitTextQuestion[],
): string[] {
    const remaining: string[] = [];
    // 按段首题号在 questions 中的位置切分 questions
    let questionOffset = 0;
    const segmentQuestions: SplitTextQuestion[][] = segments.map((segment) => {
        const segmentQuestionsSlice = questions.slice(questionOffset, questionOffset + segment.chain.length);
        questionOffset += segment.chain.length;
        return segmentQuestionsSlice;
    });
    // 扫描 tail，按分组标题切段
    let currentSegmentIndex = -1;
    for (const paragraph of ignoredTail) {
        const paragraphLines = paragraph.split('\n');
        const unmatchedLines: string[] = [];
        let paragraphMatched = false;
        for (const line of paragraphLines) {
            const trimmed = line.trim();
            if (!trimmed) {
                unmatchedLines.push(line);
                continue;
            }
            // 检查是否是分组标题行
            const headingIndex = segments.findIndex((segment) => segment.sectionHeading && trimmed.includes(segment.sectionHeading));
            if (headingIndex >= 0) {
                currentSegmentIndex = headingIndex;
                continue;
            }
            const entries = parseAnswerLine(trimmed);
            if (!entries) {
                unmatchedLines.push(line);
                continue;
            }
            // 单段或找不到对应段时，尝试所有题
            const targetQuestions = currentSegmentIndex >= 0 ? segmentQuestions[currentSegmentIndex] : questions;
            let lineMatched = false;
            for (const entry of entries) {
                const target = targetQuestions.find((question) => question.label === entry.label);
                if (!target) {
                    unmatchedLines.push(line);
                    break;
                }
                lineMatched = true;
                paragraphMatched = true;
                const parsed = parseAnswerEntryContent(entry.text);
                if (parsed.answer && !target.answer) target.answer = parsed.answer;
                if (parsed.analysis) {
                    target.analysis = target.analysis ? `${target.analysis}\n${parsed.analysis}` : parsed.analysis;
                }
            }
            if (!lineMatched && !unmatchedLines.includes(line)) {
                unmatchedLines.push(line);
            }
        }
        if (!paragraphMatched) remaining.push(paragraph);
        else if (unmatchedLines.length) remaining.push(unmatchedLines.join('\n'));
    }
    return remaining;
}

/** 把一段文字中的材料范围解析为题号集合；没有写范围时返回 null（作用到本组结束） */
function materialRange(material: string): { from: number; to: number } | null {
    const match = material.match(RANGE_PATTERN);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Number(match[2]);
    return from <= to ? { from, to } : null;
}

/** 本地规则分题 */
export function splitQuestionText(raw: string, options: TextSplitOptions = {}): TextSplitResult {
    const maxLength = options.maxLength === undefined
        ? MAX_SPLIT_TEXT_LENGTH
        : Math.min(Math.max(options.maxLength, 1000), MAX_CLIENT_SPLIT_TEXT_LENGTH);
    const maxQuestions = options.maxQuestions === undefined
        ? MAX_SPLIT_QUESTIONS
        : Math.min(Math.max(options.maxQuestions, 2), MAX_CLIENT_SPLIT_QUESTIONS);
    const tooLong = raw.length > maxLength;
    const lines = normalizeLines(raw.slice(0, maxLength));
    const matches = lines.map((line) => (line ? matchQuestionNumber(line) : null));

    // 答案页之后的内容不参与分题
    let end = lines.length;
    for (let index = 0; index < lines.length; index++) {
        if (ANSWER_HEADING.test(lines[index])) {
            end = index;
            break;
        }
    }

    // 题号索引块（作业帮 PDF 特征）：题号集中在开头，正文里没有题号标记
    const indexBlock = detectLabelIndex(lines.slice(0, end));
    if (indexBlock) {
        const chunks = splitByLabelIndex(lines.slice(indexBlock.contentStart, end), indexBlock.labels);
        if (chunks) {
            const tail = end < lines.length ? paragraphs(lines.slice(end)) : [];
            const questions: SplitTextQuestion[] = chunks.map((chunk, position) => {
                const marked = extractMarkedFields(stripQuestionNumber(chunk).split('\n'));
                return {
                    label: indexBlock.labels[position],
                    text: marked.text,
                    material: null,
                    section: null,
                    lineRange: { from: indexBlock.contentStart, to: end },
                    ...marked.fields,
                };
            });
            return {
                questions,
                ignored: tail,
                detected: questions.length >= 2,
                ambiguous: false,
                candidateCount: questions.length,
                overflow: 0,
                tooLong,
            };
        }
    }

    const arabic: Candidate[] = [];
    const chinese: Candidate[] = [];
    for (let index = 0; index < end; index++) {
        const match = matches[index];
        if (!match) continue;
        (match.family === 'cn' ? chinese : arabic).push({ ...match, line: index });
    }
    const sectionCandidates = new Set<number>();
    for (let index = 0; index < end; index++) {
        if (SECTION_PATTERN.test(lines[index]) || matches[index]?.family === 'cn' || isShortSectionHeading(lines[index], lines.slice(index + 1, index + 5))) sectionCandidates.add(index);
    }
    // 「第N题」优先：作业帮等导出的 PDF/文字常见「第1题」下面再排 1. 2. 3. 小问，
    // 若先按「1. 2. 3.」成链，就会把一道大题拆成三道、后面的「第2题」整段丢失。
    // 只要「第N题」形成 ≥2 题的递增链，就以它作为顶层题号，内部编号一律当小问。
    const tiCandidates = arabic.filter((candidate) => candidate.family === 'ti');
    const tiChain = tiCandidates.length >= 2 ? longestChain(tiCandidates, sectionCandidates) : [];
    // 多段编号链：段内同写法连续递增，段间由分组标题分隔且题号重新从 1 开始
    let segments: Array<{ chain: Candidate[]; sectionHeading: string | null }> = [];
    const initialChain = tiChain.length >= 2 ? tiChain : longestChain(arabic, sectionCandidates);
    if (initialChain.length < 2) {
        const cnChain = longestChain(chinese, new Set());
        if (cnChain.length >= 2) {
            segments = [{ chain: cnChain, sectionHeading: null }];
        }
    } else {
        segments = collectSegments(initialChain, arabic, lines, matches, sectionCandidates);
    }
    const chain = segments.length ? segments.flatMap((segment) => segment.chain) : initialChain;

    const whole = joinLines(lines.slice(0, end));
    const ignoredTail = end < lines.length ? paragraphs(lines.slice(end)) : [];
    /** 单题时取题干首行的题号作为 label，便于答案区条目按题号回填 */
    const singleLabel = (() => {
        const match = matchQuestionNumber(lines[chain[0]?.line ?? 0] ?? '');
        return match ? match.label : null;
    })();
    const single = (ambiguous: boolean): TextSplitResult => ({
        questions: whole ? [{ label: singleLabel, text: whole, material: null, section: null, lineRange: { from: 0, to: end } }] : [],
        ignored: ignoredTail, detected: false, ambiguous, candidateCount: ambiguous ? chain.length : whole ? 1 : 0, overflow: 0, tooLong,
    });
    if (chain.length < 2) {
        if (!whole) return single(false);
        // 单题时也识别行首标记（如整份答案粘进来作为一道题）
        const marked = extractMarkedFields(whole.split('\n'));
        const result = single(false);
        if (result.questions.length > 0 && Object.keys(marked.fields).length > 0) {
            result.questions[0] = { ...result.questions[0], text: stripQuestionNumber(marked.text), ...marked.fields };
        }
        // 单题时也尝试把答案区按题号回填（如「1. 2.5」「1-5：BCA」）
        if (result.questions.length > 0 && ignoredTail.length) {
            const [remaining, matchedAny] = fillAnswersFromTail(ignoredTail, result.questions);
            result.ignored = remaining;
            if (!matchedAny) result.ignored = ignoredTail;
        }
        return result;
    }

    const chainFamily = chain[0].family;
    if (!options.forceNumbered && looksLikeSubQuestions(lines, chain[0].line, chainFamily, matches)) {
        const ambiguousResult = single(true);
        if (ambiguousResult.questions.length > 0 && whole) {
            const marked = extractMarkedFields(whole.split('\n'));
            if (Object.keys(marked.fields).length > 0) {
                ambiguousResult.questions[0] = { ...ambiguousResult.questions[0], text: stripQuestionNumber(marked.text), ...marked.fields };
            }
        }
        return ambiguousResult;
    }
    const chainLines = new Set(chain.map((candidate) => candidate.line));
    const ignored: string[] = [];
    const questions: SplitTextQuestion[] = [];
    /** 当前分组的标题与尚待分配的材料 */
    let section: string | null = null;
    let pendingMaterials: Array<{ text: string; range: { from: number; to: number } | null }> = [];
    let materialsForSection: Array<{ text: string; range: { from: number; to: number } | null }> = [];

    /** 处理题目之间（或首题之前）的非题目内容 */
    const takeInterlude = (block: string[], beforeFirst: boolean) => {
        for (const paragraph of paragraphs(block)) {
            if (isMaterial(paragraph)) pendingMaterials.push({ text: paragraph, range: materialRange(paragraph) });
            else if (beforeFirst) ignored.push(paragraph);
            else if (section && !questions.some((question) => question.section === section)) section = `${section}\n${paragraph}`;
            else ignored.push(paragraph);
        }
    };

    const firstLine = chain[0].line;
    // 首题之前：分组标题、材料、标题/姓名栏
    const preamble: string[] = [];
    for (let index = 0; index < firstLine; index++) {
        if (lines[index] && (isSectionLine(lines[index], matches[index], chainFamily) || isShortSectionHeading(lines[index], lines.slice(index + 1, index + 5)))) {
            takeInterlude(preamble.splice(0), true);
            section = lines[index];
            materialsForSection = [];
        } else {
            preamble.push(lines[index]);
        }
    }
    // 首题之前的段落若是题目内容（有选项/填空），单独成一道题，不当公共材料
    const preFirstText = joinLines(lines.slice(0, firstLine));
    const preambleQuestion: SplitTextQuestion | null = chain.length >= 2 && looksLikeQuestionContent(preFirstText)
        ? {
            label: chain[0].value > 1 ? String(chain[0].value - 1) : null,
            text: stripQuestionNumber(preFirstText),
            material: null,
            section: null,
            lineRange: { from: 0, to: firstLine },
        }
        : null;
    if (preambleQuestion) preamble.length = 0;
    else takeInterlude(preamble, true);

    // 多段时各段的题号会重复，按题号回填会混淆；若答案区也按段分组则按段匹配，否则不回填
    const isMultiSegment = segments.length > 1;
    const segmentForPosition = (position: number): number => {
        if (!isMultiSegment) return -1;
        let count = 0;
        for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
            count += segments[segmentIndex].chain.length;
            if (position < count) return segmentIndex;
        }
        return segments.length - 1;
    };

    for (let position = 0; position < chain.length; position++) {
        const start = chain[position].line;
        const stop = position + 1 < chain.length ? chain[position + 1].line : end;
        // 新的一段开始时重置分组与材料
        const segmentIndex = segmentForPosition(position);
        if (isMultiSegment && segmentIndex >= 0) {
            const segmentHeading = segments[segmentIndex].sectionHeading;
            if (segmentHeading !== null) {
                section = segmentHeading;
                materialsForSection = [];
            }
        }
        // 新的材料从这一题起生效
        if (pendingMaterials.length) {
            materialsForSection = [...materialsForSection.filter((material) => material.range), ...pendingMaterials];
            pendingMaterials = [];
        }
        // 题目内部若出现分组标题，标题及其后的说明属于下一组
        let bodyEnd = stop;
        let nextSection: string | null = null;
        for (let index = start + 1; index < stop; index++) {
            if (lines[index] && !chainLines.has(index) && isSectionLine(lines[index], matches[index], chainFamily)) {
                bodyEnd = index;
                nextSection = lines[index];
                break;
            }
        }
        const body = lines.slice(start, bodyEnd);
        // 题目末尾、与正文隔着空行、以材料提示语开头的段落属于后面的题组
        const bodyParagraphs = paragraphs(body);
        const trailing: string[] = [];
        while (bodyParagraphs.length > 1 && MATERIAL_PATTERN.test(bodyParagraphs[bodyParagraphs.length - 1].slice(0, 30))) {
            trailing.unshift(bodyParagraphs.pop()!);
        }
        const text = trailing.length ? bodyParagraphs.join('\n') : joinLines(body);
        const value = chain[position].value;
        const applicable = materialsForSection.filter((material) => !material.range || (value >= material.range.from && value <= material.range.to));
        const marked = extractMarkedFields(stripQuestionNumber(text).split('\n'));
        questions.push({
            label: chain[position].label,
            text: marked.text,
            material: applicable.length ? applicable.map((material) => material.text).join('\n\n') : null,
            section,
            lineRange: { from: start, to: stop },
            ...marked.fields,
        });
        for (const paragraph of trailing) pendingMaterials.push({ text: paragraph, range: materialRange(paragraph) });
        if (nextSection !== null) {
            section = nextSection;
            materialsForSection = [];
            takeInterlude(lines.slice(bodyEnd + 1, stop), false);
        }
    }
    if (preambleQuestion) questions.unshift(preambleQuestion);
    // 答案区回填：单段时按题号匹配；多段时若答案区也按段分组（同样的分组标题后跟题号）则按段匹配，否则不回填并保留在 ignored
    let remainingIgnoredTail: string[];
    if (isMultiSegment && ignoredTail.length) {
        const sectionHeadings = segments.map((segment) => segment.sectionHeading).filter((heading): heading is string => heading !== null);
        const tailText = ignoredTail.join('\n');
        const tailHasGrouping = sectionHeadings.some((heading) => tailText.includes(heading));
        if (tailHasGrouping) {
            // 答案区也按段分组：把 tail 按分组标题切段，每段内按题号匹配到对应 segment 的题
            remainingIgnoredTail = fillAnswersFromSegmentedTail(ignoredTail, segments, questions);
        } else {
            // 答案区未按段分组：为避免题号重复混淆，不回填，全部保留在 ignored
            remainingIgnoredTail = ignoredTail;
        }
    } else {
        remainingIgnoredTail = fillAnswersFromTail(ignoredTail, questions)[0];
    }

    // 超出上限的题不静默丢弃：原文列入未计入内容，并给出数量
    const overflow = questions.slice(maxQuestions);
    return {
        questions: questions.slice(0, maxQuestions),
        ignored: [...ignored, ...remainingIgnoredTail, ...overflow.map((question) => composeQuestionInput(question))],
        detected: true,
        ambiguous: false,
        candidateCount: questions.length,
        overflow: overflow.length,
        tooLong,
    };
}

/**
 * 编号前紧挨着一段题干时，编号很可能是这道题的小问：
 * - 题干后跟 1) 2) 这类括号编号（常见的小问写法）；
 * - 题干以冒号结尾并写明「完成下列小题」「回答下列问题」等。
 * 标题、姓名栏等说明不算题干；写明「完成 1～3 题」的阅读材料属于多道独立的题。
 */
function looksLikeSubQuestions(lines: string[], firstLine: number, family: NumberFamily, matches: Array<NumberMatch | null>): boolean {
    let stem: string | null = null;
    for (let index = firstLine - 1; index >= 0; index--) {
        if (!lines[index]) continue;
        stem = isSectionLine(lines[index], matches[index], family) ? null : lines[index];
        break;
    }
    if (!stem || NOISE_PATTERN.test(stem) || RANGE_PATTERN.test(stem)) return false;
    // 短标题（如「练习」）不算题干
    if (family === 'paren') return stem.length >= 15 || /[。？！?!：:，,；;]$/.test(stem);
    return /[：:]$/.test(stem) && SUB_QUESTION_STEM.test(stem);
}

/**
 * 题目送去解析的完整文字：公共材料在前，题干在后；自带答案/解析/错答时附在末尾供 AI 参考。
 * 小节标题固定为中文（「参考答案：」「参考解析：」「学生作答：」），AI 能理解，不做翻译。
 */
export function composeQuestionInput(question: Pick<SplitTextQuestion, 'text' | 'material' | 'answer' | 'analysis' | 'wrongAnswer'>): string {
    const text = question.text.trim();
    const material = question.material?.trim();
    const base = material ? `${material}\n\n${text}` : text;
    const sections: string[] = [];
    if (question.answer?.trim()) sections.push(`参考答案：${question.answer.trim()}`);
    if (question.analysis?.trim()) sections.push(`参考解析：${question.analysis.trim()}`);
    if (question.wrongAnswer?.trim()) sections.push(`学生作答：${question.wrongAnswer.trim()}`);
    if (!sections.length) return base;
    return `${base}\n\n${sections.join('\n\n')}`;
}
