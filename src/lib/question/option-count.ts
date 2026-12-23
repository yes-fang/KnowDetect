/**
 * 选项计数的**唯一事实源**。
 *
 * 为什么单独一个文件（2026-11-28 规则收口）：
 *   「一行里有 ≥2 个选项字母」这个判断原本散在 5 处——
 *   decideRenderPlan（3 条规则）、multi-column（2 处守卫）、
 *   print-question-text（打印）、choice-options（打印拆栏）。
 *   任何一处改判据，其它四处不同步，就是"修 A 坏 B"的来源。
 *
 * 现在统一走这里：改判据只改这一处，且能被单测覆盖。
 *
 * 注意：选项字母只认 A–D（与题库录入约定一致，E 及以后不识别）。
 */

/** 一行里有几个选项（`A. xxx` / `B、xxx` / `C)xxx` 都算） */
export function countInlineOptions(line: string): number {
    return (line.match(/[A-D][.．、)）]\s*\S/g) ?? []).length;
}

/** 这一行是否"挤了 ≥2 个选项"（选择题被压成一行） */
export function hasInlineOptions(line: string): boolean {
    return countInlineOptions(line) >= 2;
}

/** 整篇里是否有任何一行挤了 ≥2 个选项 */
export function textHasInlineOptions(lines: readonly string[]): boolean {
    return lines.some(hasInlineOptions);
}

/** 以选项字母开头的行（`A. xxx`），用于逐行选项解析 */
export const LEADING_OPTION = /^[A-D][.．、)）]\s*\S/;

/** 括号作答位 + 同行选项（`( ) A.cook B.cleaner`）——每行一个独立小题的形态 */
export const PAREN_HEAD_WITH_OPTIONS = /^[（(][^）)]{0,40}[）)]\s*[A-D][.．、)）]\s*\S/;
