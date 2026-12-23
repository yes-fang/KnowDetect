/**
 * 题干渲染规则表（唯一判定入口）。
 *
 * 背景（2026-11-20 用户："改了这个另外的有变了，天天改来改去"）：
 *   之前 StructuredQuestion 里 6 个分支各写各的 if，靠**代码书写顺序**决定谁先命中，
 *   结果新加的规则可能永远进不去（英语“（　）1. A. friend”那条就被前面的"内联选项"分支抢走）。
 *
 * 现在改为：所有判定集中在本文件，按 PRIORITY 从上到下第一条命中者生效，
 * 组件只负责「按 kind 渲染」。加规则 = 改这一处，且能一眼看出谁优先。
 */

import { planColumnsFor } from "@/lib/question/multi-column";
import type { ColumnPlan } from "@/lib/question/multi-column";
import { countInlineOptions, PAREN_HEAD_WITH_OPTIONS, textHasInlineOptions } from "@/lib/question/option-count";

export type RenderPlanKind =
    | "english-category" // 英语「选出不同类的一项」→ 括号+题号+A+B+C 强制同一行
    | "english-paren"   // 英语「（　）1. A. x B. y」→ 每小问一行
    | "calc-sheet"      // 笔算/竖式 → 多列算式 + 竖式书写区
    | "mental-calc"     // 口算/直接写出得数/估算 → 多列算式均分（不留书写区，QozxGe）
    | "word-block"      // 「远眺——（　）」连续行 → 分列
    | "columns"         // ①②③ / (1)(2) / 空格对齐 → 网格
    | "inline-options"  // 同一行挤了 ≥2 个选项 → 纯文本逐行
    | "markdown";       // 兜底：正常 Markdown 渲染

export interface RenderPlan {
    kind: RenderPlanKind;
    /** 为什么命中，便于排查（写进注释/日志） */
    reason: string;
    /** kind === "columns" 时的具体网格方案（由 planColumnsFor 产出） */
    columnPlan?: ColumnPlan | null;
}

// 结构判断：一行以「括号作答位」开头（里面可有下划线/空格），后面可跟题号也可不跟；
// 真正的判据是"这一组里有 ≥2 个选项"，见 decideRenderPlan 里的 optionCount
// 括号里可能被「按答案撑开的空白」填满（甚至跨行），所以用 [^）)] 有界匹配
const PAREN_SLOT_HEAD = /^[（(][^）)]{0,40}[）)]\s*\d{1,2}\s*[.．、]/m;
/**
 * 「题号在前 + 括号 + 同行选项」形态：`1. (　) A. teacher B. doctor C. sweep`
 * 5n4KQi 就是这种；它跟 WyCpEw 的「括号在前」是同一类题，只是录入形态不同，必须同等处理。
 */
const NUMBER_FIRST_BLANK = /^\s*\d{1,2}\s*[.．、]\s*[（(][^）)]{0,40}[）)]/m;

/** 英语「选出不同类的一项」——这类题选项必须同排一行（用户 2026-11-20 明确） */
const CATEGORY_HINT = /选出不同类|不同类的一项|找出不同类|不同的一项|选出不同的一项/;
const CALC_KEYWORDS = /笔算|竖式|验算/;
const NUMBERED_ITEM = /^[（(]\s*\d{1,2}\s*[）)]/;
const BARE_EXPRESSION = /^\$?[\d*\s()\\a-z{}]+?(?:×|\\times|\*)\s*[\d*\s()\\a-z{}]+?\s*=\s*\$?$/i;
const WORD_BLANK_LINE = /^[^\n]{1,14}?\s*[—－-]{1,2}\s*[（(][_＿\s]{1,10}[）)]\s*$/;

/** 是否有连续的「词——（　）」块（≥2 行） */
function hasWordBlock(lines: string[]): boolean {
    let run = 0;
    for (const line of lines) {
        if (WORD_BLANK_LINE.test(line.trim())) {
            run += 1;
            if (run >= 2) return true;
        } else {
            run = 0;
        }
    }
    return false;
}

/**
 * 规则表：**顺序即优先级**，第一条命中的生效。
 * 加新规则请插在合适位置，并写明"不适用条件"（避免像英语那条被抢走）。
 */
export function decideRenderPlan(text: string, subject?: string | null): RenderPlan {
    const lines = text.split("\n").map((line) => line.trim()).filter((line) => line !== "");

    // ① 英语括号题：每个括号是一小题，各占一行。
    //    不适用：非英语学科（避免影响语文/数学的括号题）
    // ⓪ 英语「选出不同类的一项」：每个小问一行，括号+题号+全部选项同排（用户 2026-11-20 明确要求）
    if (subject === "英语" && CATEGORY_HINT.test(text) && (PAREN_SLOT_HEAD.test(text) || NUMBER_FIRST_BLANK.test(text))) {
        return { kind: "english-category", reason: "英语 + 选出不同类 + 括号作答位" };
    }
    // 同一题型、题干没写「不同类」但形态就是「题号+括号+同行多个选项」→ 同样按单行处理
    if (subject === "英语" && NUMBER_FIRST_BLANK.test(text) && lines.some((line) => countInlineOptions(line) >= 2)) {
        return { kind: "english-category", reason: "英语 + 题号在前 + 同行多个选项" };
    }

    if (subject === "英语" && PAREN_SLOT_HEAD.test(text)) {
        // 必须有选项跟随，否则只是普通括号题（Ca9SUw 的 T/F 题就属于这种）
        const optionCount = lines.filter((line) => /^[A-D][.．、)）]\s*\S/.test(line)).length;
        const inlineOptionSum = lines.reduce((sum, line) => sum + countInlineOptions(line), 0);
        if (optionCount >= 2 || inlineOptionSum >= 2) {
            return { kind: "english-paren", reason: "英语 + （　）N. + ≥2 个选项" };
        }
    }

    // ② 笔算 / 竖式：有关键词且能切出 ≥2 道算式；或整篇都是「a×b=」
    if (CALC_KEYWORDS.test(text)) {
        const calcItems = text.split(/(?=[（(]\s*\d{1,2}\s*[）)])/).filter((part) => NUMBERED_ITEM.test(part.trim()));
        if (calcItems.length >= 2) return { kind: "calc-sheet", reason: "笔算关键词 + ≥2 道算式" };
    }
    const bareExpressions = lines.filter((line) => BARE_EXPRESSION.test(line));
    if (bareExpressions.length >= 3) {
        return { kind: "calc-sheet", reason: "≥3 行纯算式（竖式无题号形态）" };
    }

    // ②b 口算 / 直接写出得数 / 估算：多行「a×b=____」均分排（QozxGe）
    //    与竖式不同（竖式要下方书写区），口算答案写在算式后面，不留书写区。
    //    判定：题干带「直接写出得数 / 口算 / 估算」+ 至少 2 个算式片断。
    if (/直接写出得数|口算|估算/.test(text)) {
        const expressionParts = lines
            .flatMap((line) => line.split(/[\u3000]+|\s{2,}/))
            .map((part) => part.trim())
            .filter((part) => /[=＝≈]|\\approx|\\times/.test(part));
        if (expressionParts.length >= 2) {
            return { kind: "mental-calc", reason: "口算/直接写出得数 + ≥2 个算式片断" };
        }
    }

    // ③ 词义块：连续的「词——（　）」
    //    不适用：整篇只有 1 行这种形态（那样没必要分列）
    if (hasWordBlock(lines)) {
        return { kind: "word-block", reason: "连续 ≥2 行「词——（　）」" };
    }

    // ④ 多列：①②③④ / (1)(2) / 空格对齐的词表
    //    不适用：条目里带 ≥2 个选项字母（那是选择题，见 multi-column 内部守卫）
    //    判定交给 planColumnsFor（内部已有长度与数量守卫）

    /* ⑤-a 多行「括号作答位 + 同行选项」= **每行一个独立小题**（CbXnF7）。
       典型：( ) A.cook B.cleaner C.hospital D.firefighter  × 4 行。
       不能落到 ⑤ 的 inline-options —— 那条只处理"一道题的一组选项"，
       会把 4 行当同组 A–D 合并，预览只剩第一行（用户 2026-11-28 实测）。 */
    const parenHeadInlineRows = lines.filter((line) => PAREN_HEAD_WITH_OPTIONS.test(line.trim())).length;
    if (parenHeadInlineRows >= 2) {
        return { kind: "english-paren", reason: "多行「括号头 + 同行选项」→ 每行一个小题" };
    }

    /* ④ 多列网格：①②③ / (1)(2) / 空格对齐词表 / 词义块。
       收口前这一步写在组件里（`planColumnsFor` 先于 plan 分支执行），
       导致"plan 说 markdown、实际渲染成网格"，看代码会判错（2026-11-28 自查 P1）。
       现在纳入规则表：english-paren / category / calc-sheet 已在前面 return，
       等价于原来 `handledByOwnBranch` 的排除名单。 */
    const columnPlan = planColumnsFor(text);
    if (columnPlan) {
        return { kind: "columns", reason: `多列网格：${columnPlan.kind}`, columnPlan };
    }

    // ⑤ 内联选项：某一行挤了 ≥2 个选项（Markdown 会拆散，只能纯文本逐行）
    const hasInlineOptions = textHasInlineOptions(lines);

    // ④ 与 ⑤ 谁优先：带选项字母的一律先按选择题处理
    if (hasInlineOptions) {
        return { kind: "inline-options", reason: "同一行 ≥2 个选项" };
    }

    return { kind: "markdown", reason: "常规 Markdown" };
}

