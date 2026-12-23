/**
 * 文字分题的行/题号基础工具（纯函数，从 text.ts 拆出）。
 */
import type { NumberFamily, NumberMatch } from "./text-types";

const LEADING_SPACE = /^[\s　 ]+/;
const CHINESE_DIGITS = '一二三四五六七八九十';

function chineseToNumber(text: string): number {
    if (/^\d+$/.test(text)) return Number(text);
    if (text === '十') return 10;
    const tenIndex = text.indexOf('十');
    if (tenIndex === -1) return CHINESE_DIGITS.indexOf(text) + 1;
    const tens = tenIndex === 0 ? 1 : CHINESE_DIGITS.indexOf(text[0]) + 1;
    const ones = tenIndex === text.length - 1 ? 0 : CHINESE_DIGITS.indexOf(text[tenIndex + 1]) + 1;
    return tens * 10 + ones;
}

const NUMBER_PATTERNS: Array<{ family: NumberFamily; pattern: RegExp }> = [
    // 1. 1．（不把半角 1.5 这样的小数当题号；全角「．」是题号分隔符，后面紧跟数字（如 2．3×4=）也算题号）
    { family: 'dot', pattern: /^(\d{1,3})\s*(?:．|\.(?!\d))\s*/ },
    { family: 'comma', pattern: /^(\d{1,3})\s*[、，,](?!\d)\s*/ },
    { family: 'paren', pattern: /^(\d{1,3})\s*[)）]\s*/ },
    { family: 'colon', pattern: /^(\d{1,3})\s*[:：](?!\d)\s*/ },
    { family: 'ti', pattern: /^第\s*(\d{1,3}|[一二三四五六七八九十]{1,3})\s*题\s*[.．、:：]?\s*/ },
    { family: 'example', pattern: /^(?:例题?|练习|习题)\s*(\d{1,3})\s*[.．、:：]?\s*/ },
    { family: 'q', pattern: /^(?:Q|Question|Problem|Exercise)\s*(\d{1,3})\s*[.．:：)]?\s+/i },
    { family: 'cn', pattern: /^([一二三四五六七八九十]{1,3})\s*[、.．]\s*/ },
];

/** 识别行首的题号；行内容必须在题号后还有文字 */
export function matchQuestionNumber(line: string): NumberMatch | null {
    const trimmed = line.replace(LEADING_SPACE, '');
    for (const { family, pattern } of NUMBER_PATTERNS) {
        const match = trimmed.match(pattern);
        if (!match) continue;
        // 只有「第1题」这一行、题干在下一行的排版很常见，这种裸题号也要算候选
        if (trimmed.length <= match[0].length && family !== 'ti') continue;
        const value = chineseToNumber(match[1]);
        if (!Number.isFinite(value) || value <= 0) continue;
        return { value, family, prefixLength: match[0].length, label: match[1] };
    }
    return null;
}

/** 去掉题目开头的顶层题号（只去一次），如 "1．有两根绳子" → "有两根绳子" */
export function stripQuestionNumber(text: string): string {
    const lines = text.split('\n');
    const first = lines[0]?.replace(LEADING_SPACE, '') ?? '';
    const match = matchQuestionNumber(first);
    if (match && match.family !== 'cn') lines[0] = first.slice(match.prefixLength);
    return lines.join('\n');
}

/** 统一换行、去掉行首缩进与行尾空白 */
export function normalizeLines(text: string): string[] {
    return text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(LEADING_SPACE, '').replace(/[\s　]+$/, ''));
}

/** 送给 AI 分题的行：统一换行、去掉缩进，连续空行压成一个（行号按此编号） */
export function compactLines(text: string): string[] {
    const result: string[] = [];
    for (const line of normalizeLines(text)) {
        if (!line && (result.length === 0 || result[result.length - 1] === '')) continue;
        result.push(line);
    }
    while (result.length > 0 && result[result.length - 1] === '') result.pop();
    return result;
}

/** 把若干行拼为正文：去掉首尾空行，连续空行压成一个 */
export function joinLines(lines: string[]): string {
    const result: string[] = [];
    for (const line of lines) {
        if (!line && (result.length === 0 || result[result.length - 1] === '')) continue;
        result.push(line);
    }
    while (result.length > 0 && result[result.length - 1] === '') result.pop();
    return result.join('\n');
}
