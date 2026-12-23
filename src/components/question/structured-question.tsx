"use client";

/**
 * 题目正文渲染（P1 结构化）：
 *   有 optionsJson → 题干（已剥掉选项行）+ 每个选项一行（label + 内容）
 *   没有 optionsJson → 退回原来的 Markdown 渲染，行为完全不变
 *
 * 这样选项对齐由数据结构保证，不再依赖正则去猜「哪几个字母是选项」。
 */

import { MarkdownRenderer } from "@/components/markdown-renderer";
import { OptionGrid } from "@/components/question/option-grid";
import { hasMultipleOptionGroups as sharedHasMultipleOptionGroups, splitOptionGroups } from "@/lib/question/option-parser";
import { separateChoiceOptions } from "@/lib/markdown-math";
import { cleanStemText, normalizeBracketSlot, separateLongOptionParagraphs } from "@/lib/question/stem-text";
import { decideRenderPlan } from "@/lib/question/render-plan";
import { decideColumns } from "@/lib/question/column-decision";
import type { ColumnPlan } from "@/lib/question/multi-column";

export interface StructuredOption {
    label: string;
    text: string;
    /** 人工框选的选项裁图（有则优先于文字显示） */
    imageUrl?: string | null;
}

/** 从题干文本现场解析选项（无结构化字段时用）：至少 A、B 两项才认，避免把正文里的字母误当选项 */
export function parseOptionsFromText(text: string): StructuredOption[] {
    const out: StructuredOption[] = [];
    const seen = new Set<string>();
    // 选项与题干/彼此挤在同一行时（如「A. 600t   B. 6000t」），先拆成每行一个再解析；
    // 否则只认到 A、C 两个字母，凑不齐 A+B 就直接退回纯文本，选项被拆成竖排
    const normalized = cleanStemText(separateChoiceOptions(text ?? "", "\n", true));
    for (const line of normalized.split("\n")) {
        const m = line.match(/^\s*([A-D])\s*[.．、)）]\s*(.+)$/);
        if (!m || seen.has(m[1])) continue;
        seen.add(m[1]);
        out.push({ label: m[1], text: m[2].trim() });
    }
    const labels = new Set(out.map((o) => o.label));
    if (!(labels.has("A") && labels.has("B"))) return [];
    return out.sort((a, b) => a.label.localeCompare(b.label));
}

function parseOptions(raw: string | null | undefined): StructuredOption[] {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        if (!Array.isArray(value)) return [];
        return value
            .filter((entry): entry is StructuredOption => (
                typeof entry === "object" && entry !== null
                && typeof (entry as StructuredOption).label === "string"
                && typeof (entry as StructuredOption).text === "string"
            ))
            .map((entry) => ({ label: entry.label.trim(), text: entry.text.trim(), imageUrl: (entry as StructuredOption).imageUrl ?? null }))
            .filter((entry) => entry.label.length > 0 && entry.text.length > 0);
    } catch {
        return [];
    }
}

/** 从题干里剥掉选项行（避免和结构化选项重复显示） */
function stripOptionLines(text: string, options: StructuredOption[]): string {
    if (options.length === 0) return text;
    const labels = new Set(options.map((o) => o.label));
    const kept = (text ?? "")
        .split("\n")
        .filter((line) => {
            const m = line.match(/^\s*([A-D])\s*[.．、)）]\s*/);
            return !(m && labels.has(m[1]));
        });
    return kept.join("\n").trim();
}

/**
 * 题干里是否存在「多组选项」：同一个选项字母出现两次及以上。
 *
 * 典型场景：一道大题下挂 3 个小题，每个小题各有一组 A/B/C。
 * 这种结构绝不能当「一道选择题」重排 —— parseOptionsFromText 按字母去重只会留下第一组，
 * 再按字母删行会把第 2、3 组的选项整行删掉（踩过：英语「选出不同类的一项」3 个小题，
 * 只显示第一组的 A friend / B teacher / C farmer，另外两组凭空消失）。
 *
 * 2026-11-16：识别逻辑收口到 lib/question/option-parser.ts。
 */
export function hasMultipleOptionGroups(text: string | null | undefined): boolean {
    return sharedHasMultipleOptionGroups(text);
}

/** 选项行之后是否还有"正文/小问"（此时选项不在末尾，不能挪到最后）。图示、备注等注释行不算。 */
function hasContentAfterOptions(text: string, options: StructuredOption[]): boolean {
    const labels = new Set(options.map((o) => o.label));
    const lines = (text ?? "").split("\n");
    let lastOption = -1;
    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^\s*([A-D])\s*[.．、)）]\s*\S/);
        if (m && labels.has(m[1])) lastOption = i;
    }
    if (lastOption === -1) return false; // 选项不在正文里（结构化字段），照常结构化
    for (let i = lastOption + 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        // 纯注释行（配图说明 / 备注）不算正文，不打断结构化排版
        if (/^(图示[:：]|配图[:：]|注[:：]|备注[:：]|参考答案)/.test(line)) continue;
        return true;
    }
    return false;
}

/**
 * 把「文本 + 多组选项」混排的题干渲染出来：文本交给 Markdown，选项组交给 OptionGrid。
 * 选项裁图只在「只有一组选项」时套用（多组时同一字母会撞车）。
 */
function renderSegments(text: string, className?: string, optionImages?: Record<string, string> | null) {
    const segments = splitOptionGroups(text);
    const optionGroupCount = segments.filter((segment) => segment.type === "options").length;
    return (
        <div className={className}>
            {segments.map((segment, index) => segment.type === "text" ? (
                <MarkdownRenderer key={`text-${index}`} content={segment.text} className="text-sm [&_p]:whitespace-pre-wrap" />
            ) : (
                <OptionGrid
                    key={`options-${index}`}
                    options={segment.options}
                    optionImages={optionGroupCount === 1 ? optionImages : null}
                />
            ))}
        </div>
    );
}

/**
 * 「（　）1. + 紧跟 A/B/C」这种题型（WyCpEw 英语选出不同类的一项）：
 * 括号是作答位，选项应该在同一行跟在后面，而不是排成竖列/网格。
 * 只在这种「小问行只有括号+题号、没有题干文字」的形态下合并，避免误伤正常选择题。
 */
function inlineOptionsAfterBlank(text: string): { text: string; merged: boolean } {
    const lines = text.split("\n");
    const out: string[] = [];
    let merged = false;
    let i = 0;
    while (i < lines.length) {
        const line = lines[i].trim();
        const head = line.match(/^[（(][_＿\s]{2,}[）)]\s*(\d{1,2})\s*[.．、]?$/);
        if (head) {
            const options: string[] = [];
            let j = i + 1;
            while (j < lines.length) {
                const next = lines[j].trim();
                if (!next) { j += 1; continue; }
                if (/^[A-D][.．、)）]\s*\S/.test(next)) { options.push(next); j += 1; continue; }
                break;
            }
            if (options.length >= 2) {
                out.push(`（　）${head[1]}. ${options.join("　　")}`);
                merged = true;
                i = j;
                continue;
            }
        }
        out.push(lines[i]);
        i += 1;
    }
    return { text: out.join("\n"), merged };
}

/**
 * 「1. ( ) A. x B. y」这种题号写在括号前面的形态，统一重排成
 * 「（　）1. A. x　　B. y」——括号作答位在前、题号紧随其后（用户 2026-11-20 5n4KQi：
 * 要求和 WyCpEw 一样的排版）。
 *
 * 实现在 `lib/question/stem-text.ts`：打印路径要用同一套归一化，
 * 两处各写一套正则会再次出现「详情页好了、打印还是错的」。
 */

const CALC_KEYWORDS = /笔算|竖式|验算/;

/** 旁路渲染不经过 Markdown，居中标记会原样露出（3RHejH 出现 `[浪淘沙](#center)`） */
function stripCenterMarkup(text: string): string {
    return text.replace(/\[([^\]]+)\]\(#center\)/g, "$1");
}

/**
 * 抽出正文里连续的「词——（　）」块（语文词义题常见），返回块前/块后文字与这些行。
 * 只在连续 ≥2 行时生效，避免误伤普通段落。
 */
function extractWordBlankBlock(text: string): { before: string; words: string[]; after: string; columns: number } | null {
    const lines = text.split("\n");
    const pattern = /^[^\n]{1,14}?\s*[—－-]{1,2}\s*[（(][_＿\s]{1,10}[）)]\s*$/;
    const indexes = lines.map((line, index) => (pattern.test(line.trim()) ? index : -1)).filter((index) => index >= 0);
    if (indexes.length < 2) return null;
    // 必须是连续的一段
    const start = indexes[0];
    const end = indexes[indexes.length - 1];
    if (end - start + 1 !== indexes.length) return null;
    const words = lines.slice(start, end + 1).map((line) => line.trim());
    const columns = words.every((word) => word.length <= 12) ? 3 : 2;
    return {
        before: lines.slice(0, start).join("\n").trim(),
        words,
        after: lines.slice(end + 1).join("\n").trim(),
        columns,
    };
}

/** 英语小题的短选项：从题干题号（如「（　）4. 」）的右侧开始，不顶格（5tSQVs 用户 2026-12-15） */
function HeadIndentedOptions({ head, options }: { head: string; options: string[] }) {
    const prefix = cleanStemText(head).match(/^\s*(?:[（(][^）)]{0,6}[）)]\s*)?\d{1,2}\s*[.．、]\s*/)?.[0] ?? "";
    return (
        <div className="mt-0.5 flex items-start">
            {prefix ? (
                <span aria-hidden="true" className="invisible shrink-0 whitespace-pre text-sm leading-relaxed">{prefix}</span>
            ) : null}
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-5 gap-y-1">
                {options.map((option) => (
                    // 不能用 span 包 MarkdownRenderer（div）——非法嵌套会被浏览器拆开
                    <div key={option} className="shrink-0">
                        <MarkdownRenderer content={cleanStemText(option)} className="text-sm [&_p]:mb-0" />
                    </div>
                ))}
            </div>
        </div>
    );
}

/** 多列排布（词义题 / 序号题 / 靠空格对齐的词表） */
function ColumnBlock({ plan, className }: { plan: ColumnPlan; className?: string }) {
    const gridStyle = { display: "grid", gridTemplateColumns: `repeat(${plan.columns}, minmax(0, 1fr))`, gap: "8px 18px" } as const;
    if (plan.kind === "space-columns") {
        // 词条块在小问（1）之前时，从「（1）」的右缘开始、不顶格（an4R1w，同 kRS7VR）
        const indented = !!plan.after && /^[（(]\s*\d{1,2}\s*[）)]/.test(plan.after.trim());
        return (
            <div className={`${className ?? ""} text-sm leading-relaxed`}>
                {plan.before ? <MarkdownRenderer content={plan.before} className="text-sm" /> : null}
                <div style={indented ? { ...gridStyle, marginLeft: "2.75em" } : gridStyle}>
                    {plan.rows.flatMap((cells, rowIndex) =>
                        cells.length === 0
                            ? [<span key={`e-${rowIndex}`} />]
                            :                    cells.map((cell, cellIndex) => (
                                      <div key={`${rowIndex}-${cellIndex}`} className="min-w-0">
                                          <MarkdownRenderer content={cleanStemText(cell)} className="text-sm [&_p]:mb-0" />
                                      </div>
                                  )),
                    )}
                </div>
                {plan.after ? <MarkdownRenderer content={plan.after} className="text-sm" /> : null}
            </div>
        );
    }
    return (
        <div className={`${className ?? ""} text-sm leading-relaxed`}>
            {/* 网格前的正文（题干）：绝不能丢（ymjFjA 题干消失就是丢了这一行） */}
            {plan.before ? <MarkdownRenderer content={plan.before} className="text-sm" /> : null}
            <div style={gridStyle}>
                {plan.cells.map((cell, index) => (
                    <div key={index} className="min-w-0">
                        {/* 单元格必须走 Markdown：否则 $...\times...$ 会原样显示成 LaTeX（ymjFjA） */}
                        <MarkdownRenderer content={cleanStemText(cell)} className="text-sm [&_p]:mb-0" />
                    </div>
                ))}
            </div>
            {plan.after ? <MarkdownRenderer content={plan.after} className="text-sm" /> : null}
        </div>
    );
}

/** 从「(1)…(2)…(3)…」里切出各道算式（同一行挤多道也能切） */
function splitCalcItems(text: string): string[] {
    return text
        .split(/(?=[（(]\s*\d{1,2}\s*[）)])/)
        .map((part) => part.trim())
        .filter((part) => /^[（(]\s*\d{1,2}\s*[）)]/.test(part));
}

/**
 * 笔算 / 竖式计算题（用户 2026-11-20 sWfWPt / hTrhuT / aXKGxi）：
 * 算式按 4 列并排（放不下自动降列），下方留竖式书写空白。
 *
 * 2026-11-21 用户（sWfWPt）：竖式计算**不要算式后面的横线**，只要算式下面留白；
 * 这类题型只有数学有，所以按 subject 门禁，别的学科保持原样。
 */
function CalcSheet({
    title,
    items,
    subject,
    className,
    writingSpace = true,
}: {
    title: string;
    items: string[];
    subject?: string | null;
    className?: string;
    /** 口算/估算答案写在算式后面，不留竖式书写区（QozxGe） */
    writingSpace?: boolean;
}) {
    // 只有数学按「竖式」处理；subject 未知时（题库等入口不传学科）也按数学处理
    const isMath = !subject || subject === "数学";
    const cleanItem = (item: string) =>
        isMath ? item.replace(/([=＝])[\s\u3000]*(?:[＿_]{2,}|_{2,})/g, "$1") : item.replace(/_{2,}/g, "＝");
    // 列数：装不下才降级（gCdby8 三个竖式要一行 3 个，放不下再按 2/1）。
    // 运算式长度估算（半角数字窄），桌面详情区约 960px。决策与选项共用 decideColumns 唯一实现。
    const estimateCalcWidth = (item: string) => {
        const plain = cleanItem(item);
        let px = 0;
        for (const ch of plain) px += /[\u4e00-\u9fff\uff00-\uffef]/.test(ch) ? 15 : 8;
        return px + 28; // 选项标签 (1)/序号 留宽
    };
    const calcWidths = items.map(estimateCalcWidth);
    const columns = items.length >= 4
        ? Math.max(1, Math.min(4, decideColumns({ cellWidthsPx: calcWidths, containerPx: 960, maxColumns: 4, allowRaggedThree: false })))
        : Math.max(1, Math.min(items.length, decideColumns({ cellWidthsPx: calcWidths, containerPx: 960, maxColumns: items.length, allowRaggedThree: false })));
    return (
        <div className={`${className ?? ""} text-sm leading-relaxed`}>
            {title ? <div className="mb-2 whitespace-pre-wrap font-medium">{title}</div> : null}
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: "10px 18px" }}>
                {items.map((item, index) => (
                    // 必须走 Markdown：竖式题有时用 LaTeX 写算式（$26\times48=$），
                    // 纯文本会把 \times 原样露出来（aXKGxi）
                    <div key={index} className="min-w-0">
                        <MarkdownRenderer content={cleanItem(item)} className="text-sm [&_p]:mb-0" />
                    </div>
                ))}
            </div>
            {/* 竖式书写区：数学留纯空白（不画刻线），其它学科沿用 3 条浅刻线；口算不留 */}
            {writingSpace ? (
                isMath ? (
                    <div className="mt-3 h-24 w-full" aria-hidden />
                ) : (
                    <div className="mt-3 space-y-3">
                        {Array.from({ length: 3 }).map((_, index) => (
                            <div key={index} className="h-7 w-full border-b border-slate-400" />
                        ))}
                    </div>
                )
            ) : null}
        </div>
    );
}

export function StructuredQuestion({
    text,
    optionsJson,
    optionImages,
    className,
    subject,
}: {
    text: string;
    optionsJson?: string | null;
    /** 外部传入的选项裁图（如多题录入页手工框选的结果） */
    optionImages?: Record<string, string> | null;
    className?: string;
    /** 学科：英语的「（　）1. A. x B. y」要按每小问一行排（用户 2026-11-20） */
    subject?: string | null;
}) {
    // 先把「题干+同行选项」规范成逐行选项：后面所有解析与渲染都基于这份文本，
    // 否则同行选项只认到 A、C，凑不齐 A+B 就整段退回纯文本、选项被拆成竖排
    // 题号写在括号前面的形态：只重排文字，**不再提前返回**
    // （提前返回会绕过 cleanStemText 的图示过滤/<u> 转换和 OptionGrid 的 2+1 分栏：
    //   Ca9SUw 冒出 <u> 符号、bxjkqz 图示回归、KPCcCd 选项不分栏，都是这个原因）
    const reordered = normalizeBracketSlot(text ?? "");
    const source = reordered.text;
    // 所有分支的判定集中在 render-plan.ts（顺序即优先级），避免"谁写在前面谁生效"
    const plan = decideRenderPlan(source, subject);

    // 词义题局部块：阅读短文里夹着的「词——（　）」连续行单独排成 1~2 列（kRS7VR）
    const wordBlock = extractWordBlankBlock(source);
    if (wordBlock) {
        return (
            <div className={`${className ?? ""} text-sm leading-relaxed`}>
                {wordBlock.before ? <MarkdownRenderer content={separateLongOptionParagraphs(wordBlock.before)} className="text-sm" /> : null}
                {/* auto-fit：列宽不足时自动减少列数，避免词条越过题干右边界（kRS7VR）。
                    2026-12-15：minmax(150px, 1fr) 会把 150px 当最小列宽 → 容器窄时导致水平溢出；
                    改用 minmax(0, 1fr) 让列可收缩，词条在网格内永不撑出容器。
                    词条块左缩进：从小题号「（1）」的右缘开始，不顶格（kRS7VR 用户 2026-12-15） */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(0, 1fr))", gap: "8px 18px", marginLeft: "2.75em" }}>
                    {wordBlock.words.map((word, index) => (
                        <div key={index} className="min-w-0"><MarkdownRenderer content={word} className="text-sm [&_p]:mb-0" /></div>
                    ))}
                </div>
                {wordBlock.after ? <MarkdownRenderer content={separateLongOptionParagraphs(wordBlock.after)} className="text-sm" /> : null}
            </div>
        );
    }

    // 竖式题第二形态：没有 (1)(2) 序号，但整篇都是「a×b=」这样的算式行（aXKGxi）
    const bareExpressions = source
        .split("\n")
        .map((line) => line.trim())
        // 注意 LaTeX 写法是 \times，不是 ×（aXKGxi 就是 `$26\times48=$`）
        .filter((line) => /^\$?[\d*\s()\\a-z{}]+?(?:×|\\times|\*)\s*[\d*\s()\\a-z{}]+?\s*=\s*\$?$/i.test(line));
    if (plan.kind === "calc-sheet" && bareExpressions.length >= 3) {
        const title = source
            .split("\n")
            .filter((line) => line.trim() !== "" && !bareExpressions.includes(line.trim()))
            .join(" ")
            .trim();
        return (
            <CalcSheet
                title={title}
                items={bareExpressions.map((line, index) =>
                    // 条目自带的编号不能再补一次：sWfWPt 的 `(1)407 × 25 =` 本身就以序号开头，
                    // 补了会渲染成「(1) (1)407 × 25 =」（2026-11-21 实测）
                    /^[（(]?\s*\d/.test(line.trim()) ? line : `(${index + 1}) ${line}`,
                )}
                subject={subject}
                className={className}
            />
        );
    }

    // 多列排布：词义题、序号题、靠空格对齐的词表（kRS7VR / ymjFjA / FizCVY / 6P1WU8）
    // 英语选择题（english-category / english-paren）与竖式（calc-sheet）由各自分支负责：
    // 5n4KQi 经 normalizeBracketSlot 重排后选项之间是全角双空格，
    // planColumnsFor 会误判成「空格对齐成列」，把括号切成 `（` 和 `）1. A. teacher` 两格
    // （实测：data-plan 丢失、4 列网格）。守卫必须把 english-category 一起排除。
    /* 多列网格已并入 decideRenderPlan（kind === "columns"）——
       以前这里单独调 planColumnsFor 再判一次，与 plan 不同步（2026-11-28 自查 P1）。
       现在组件只负责"按 kind 渲染"，不再自己判定形态。 */
    if (plan.kind === "columns" && plan.columnPlan) {
        return <ColumnBlock plan={plan.columnPlan} className={className} />;
    }

    // 英语「选出不同类的一项」：括号 + 题号 + 全部选项**必须在同一行**（用户 2026-11-20）
    // 单独成规则，不与其他题的换行逻辑混用
    if (plan.kind === "english-category") {
        // 先把「被答案撑开的空白括号」统一压回「（　）」——否则括号跨行、后续按行解析全乱
        const collapsed = source.replace(/[（(][^）)]{0,60}[）)]/g, (whole) =>
            /[A-Za-z0-9\u4e00-\u9fa5]/.test(whole.replace(/[（()）_＿\s]/g, "")) ? whole : "（　）",
        );
        const lines = collapsed.split("\n").map((l) => l.trim()).filter((l) => l !== "");
        const rows: { head: string; options: string[] }[] = [];
        for (const line of lines) {
            // 形态 A：`（____）1.` + 选项各自一行（WyCpEw）
            const parenFirst = /^[（(][^）)]{0,40}[）)]\s*(\d{1,2})\s*[.．、]\s*(.*)$/.exec(line);
            // 形态 B：`1. ( ) A. teacher B. doctor C. sweep`（5n4KQi，选项同行内联）
            const numberFirst = /^(\d{1,2})\s*[.．、]\s*[（(][^）)]{0,40}[）)]\s*(.*)$/.exec(line);
            if (numberFirst) {
                const rest = (numberFirst[2] ?? "").trim();
                const options = rest ? rest.split(/(?=[A-D][.．、)）]\s*\S)/).map((t) => t.trim()).filter(Boolean) : [];
                rows.push({ head: `（　）${numberFirst[1]}.`, options });
                continue;
            }
            if (parenFirst) {
                const rest = (parenFirst[2] ?? "").trim();
                const options = rest ? rest.split(/(?=[A-D][.．、)）]\s*\S)/).map((t) => t.trim()).filter(Boolean) : [];
                rows.push({ head: `（　）${parenFirst[1]}.`, options });
                continue;
            }
            const isOption = /^[A-D][.．、)）]\s*\S/.test(line);
            if (isOption && rows.length > 0) rows[rows.length - 1].options.push(line);
            else rows.push({ head: line, options: [] });
        }
        const optionSlots = Math.max(1, ...rows.map((row) => row.options.length));
        // 每一列都按内容宽度排（head 列不能用 auto：auto 会吃掉全部剩余空间，
        // 1680px 下把 A/B/C 推到屏幕最右，实测括号列被撑到 776px）
        const gridCols = `repeat(${optionSlots + 1}, minmax(0,max-content))`;
        return (
            <div className={`${className ?? ""} text-sm leading-relaxed`} data-plan="english-category">
                {/* 用 CSS Grid 固定列：括号+题号一列、A/B/C 各一列，跨行自动上下对齐。
                    间距必须收窄：390px 窄屏下 gap-x-5(20px)×3 会把 max-content 列压窄，
                    「A. teacher」被裁掉结尾字母（2026-11-20 实测 scrollWidth 72 > clientWidth 65）。 */}
                <div
                    className="grid items-baseline gap-x-3 gap-y-1 overflow-x-auto sm:gap-x-5"
                    style={{ gridTemplateColumns: gridCols }}
                >
                    {rows.map((row, index) =>
                        row.options.length === 0 ? (
                            <div key={index} className="col-span-full min-w-0">
                                <MarkdownRenderer content={cleanStemText(row.head)} className="text-sm [&_p]:mb-0" />
                            </div>
                        ) : (
                            <div key={index} className="contents">
                                <span className="whitespace-nowrap">
                                    <MarkdownRenderer content={cleanStemText(row.head)} className="text-sm [&_p]:mb-0" />
                                </span>
                                {row.options.map((option, optionIndex) => (
                                    <span key={optionIndex} className="whitespace-nowrap">
                                        <MarkdownRenderer content={cleanStemText(option)} className="text-sm [&_p]:mb-0" />
                                    </span>
                                ))}
                                {Array.from({ length: optionSlots - row.options.length }).map((_, pad) => (
                                    <span key={`pad-${pad}`} />
                                ))}
                            </div>
                        ),
                    )}
                </div>
            </div>
        );
    }

    // 英语「（　）1. A. friend B. teacher C. farmer」：每个括号是一小题，各占一行。
    // 只对英语启用，避免影响其它学科（用户 2026-11-20 明确要求限定范围）
    if (plan.kind === "english-paren") {
        const lines = source
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line !== "");
        type Row = { head: string; options: string[] };
        const rows: Row[] = [];
        for (const line of lines) {
            /* 括号头两种形态：括号 + 数字（"（ ）1."）、括号 + 选项字母（"( ) A.cook …"，CbXnF7）。
               后者整行当一行渲染（选项本就在同一行），不再往下拆。 */
            const isHead = /^[（(]\s*[_＿\s]{0,8}[）)]\s*(?:\d{1,2}\s*[.．、]|[A-D][.．、)）]\s*\S)/.test(line);
            const isOption = /^[A-D][.．、)）]\s*\S/.test(line);
            if (isHead) rows.push({ head: line, options: [] });
            else if (isOption && rows.length > 0) rows[rows.length - 1].options.push(line);
            else rows.push({ head: line, options: [] });
        }
        // 长选项判定（每行单独判）：去掉 A. 前缀后超过 12 个字的选项，一行放不下两个，
        // 交给 OptionGrid（实测宽度定 2+1 / 单列，KPCcCd / 5tSQVs）。
        return (
            <div className={`${className ?? ""} text-sm leading-relaxed`}>
                {rows.map((row, index) => {
                    /* 「( ) A.cook B.cleaner C.hospital D.firefighter」这类：括号 + 同行选项本身就是一行，
                       走 Markdown 会被拆成 5 个 <p> 竖排（CbXnF7 实测），必须整行纯文本渲染保持一行。 */
                    const inlineOptionsHead = /^[（(][^）)]{0,40}[）)]\s*[A-D][.．、)）]\s*\S/.test(row.head);
                    if (row.options.length === 0 && inlineOptionsHead) {
                        return (
                            <div key={index} className="mb-1 min-w-0 whitespace-pre-wrap break-words">
                                {row.head}
                            </div>
                        );
                    }
                    return row.options.length === 0 ? (
                        <div key={index} className="mb-1 min-w-0">
                            <MarkdownRenderer content={cleanStemText(row.head)} className="text-sm [&_p]:mb-0" />
                        </div>
                    ) : (
                        // 一个小题 = 一块。
                        // 短选项（放得下）→ 与括号同行（用户 2026-11-20：英语这类直接一行排列）；
                        // 长选项（整句）→ 括号行独占一行，选项退回到 auto-fit 分栏，2 个放得下就 2+1，
                        // 否则一列一个（用户 2026-11-21 KPCcCd / 5tSQVs：选项不该跟题干挤成一段）。
                        <div key={index} className="mb-2">
                            <div className="min-w-0">
                                <MarkdownRenderer content={cleanStemText(row.head)} className="text-sm [&_p]:mb-0" />
                            </div>
                            {row.options.length > 0 ? (
                                row.options.some((option) => option.replace(/^[A-D][.．、)）]\s*/, "").length > 12) ? (
                                    <OptionGrid
                                        options={row.options.flatMap((option) => {
                                            const m = option.trim().match(/^([A-D])[.．、)）]\s*(.+)$/);
                                            return m ? [{ label: m[1], text: cleanStemText(m[2]).trim() }] : [];
                                        })}
                                    />
                                ) : (
                                    <HeadIndentedOptions head={row.head} options={row.options} />
                                )
                            ) : null}
                        </div>
                    );
                })}
            </div>
        );
    }

    // 笔算 / 竖式：多列算式 + 下方竖式书写区
    if (plan.kind === "calc-sheet" && CALC_KEYWORDS.test(source)) {
        const calcItems = splitCalcItems(source);
        if (calcItems.length >= 2) {
            const title = source
                .split("\n")
                .filter((line) => !/^[（(]\s*\d{1,2}\s*[）)]/.test(line.trim()) && line.trim() !== "")
                .join(" ")
                .trim();
            return <CalcSheet title={title} items={calcItems} subject={subject} className={className} />;
        }
    }
    // 口算 / 直接写出得数 / 估算：一行挤多个算式（全角空格/多空格分隔）→ 均分网格，不留书写区（QozxGe）
    if (plan.kind === "mental-calc") {
        const expressionParts: string[] = [];
        const titleLines: string[] = [];
        for (const line of source.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const segments = trimmed.split(/[\u3000]+|\s{2,}/).map((s) => s.trim()).filter(Boolean);
            const expressions = segments.filter((s) => /[=＝≈]|\\approx|\\times/.test(s));
            if (expressions.length > 0) expressionParts.push(...expressions);
            else titleLines.push(trimmed);
        }
        if (expressionParts.length >= 2) {
            return (
                <CalcSheet
                    title={titleLines.join(" ")}
                    items={expressionParts}
                    subject={subject}
                    className={className}
                    writingSpace={false}
                />
            );
        }
    }
    // 唯一必须纯文本直出的情况：同一行里挤了 ≥2 个选项（Markdown 会把它们拆散）
    const inlineOptionCount = (line: string) => (line.match(/[A-D][.．、)）]\s*\S/g) ?? []).length;
    if (plan.kind === "inline-options" && source.split("\n").some((line) => inlineOptionCount(line) >= 2)) {
        // 先试结构化：能解析出 A/B/C/D 就交给 OptionGrid（4 个选项会排 2×2、
        // 每项内部绝不折行，也不会横向滑动 —— 用户 2026-11-21 Dkdgr8）。
        const inlineParsed = parseOptionsFromText(source);
        if (inlineParsed.length >= 2) {
            const inlineStem = stripOptionLines(
                cleanStemText(separateChoiceOptions(source, "\n", true)),
                inlineParsed,
            );
            return (
                <div className={`${className ?? ""} text-sm leading-relaxed`}>
                    {inlineStem ? <MarkdownRenderer content={inlineStem} className="text-sm" /> : null}
                    <OptionGrid options={inlineParsed} optionImages={optionImages} />
                </div>
            );
        }
        // 解析不出（例如靠空格分列的词表被误判成选项）才原样直出
        return (
            <div className={`${className ?? ""} text-sm leading-relaxed`}>
                {stripCenterMarkup(source).split("\n").map((line, index) => (
                    <div key={index} className="whitespace-pre-wrap">{line}</div>
                ))}
            </div>
        );
    }
    // 「（____）1. + A/B/C」形态必须用原始文本判断：下游的 cleanStemText / separateChoiceOptions
    // 会改写括号与换行，导致识别不到（WyCpEw）
    const rawInlined = inlineOptionsAfterBlank(source);
    if (rawInlined.merged) {
        return (
            <div className={`${className ?? ""} text-sm leading-relaxed`}>
                {rawInlined.text.split("\n").map((line, index) => (
                    <div key={index} className="whitespace-pre-wrap">{line}</div>
                ))}
            </div>
        );
    }
    const normalized = cleanStemText(separateChoiceOptions(source, "\n", true));
    // 「（　）1. + A/B/C」形态：括号与选项同一行，走纯文本渲染（保留空格对齐）
    const inlined = inlineOptionsAfterBlank(normalized);
    if (inlined.merged) {
        // 不走 Markdown：markdown-math 里的 separateChoiceOptions 会把同一行的 A/B/C
        // 重新拆成多段，正是「括号和选项分家」的来源。这里按行原样输出。
        return (
            <div className={`${className ?? ""} text-sm leading-relaxed`}>
                {inlined.text.split("\n").map((line, index) => (
                    <div key={index} className="whitespace-pre-wrap">{line}</div>
                ))}
            </div>
        );
    }
    // 优先用结构化字段；没有就现场解析（题库里 1446 条已有字段，其余走这里）
    const structured = parseOptions(optionsJson);
    const options = structured.length > 0 ? structured : parseOptionsFromText(normalized);
    if (options.length === 0) {
        // 保留原文的空格与换行：拼音/词语分类题靠空格对齐成多列，
        // Markdown 会把连续空格压成一个（6P1WU8「代码看着有空 预览挤成一团」）
        return <MarkdownRenderer content={normalized} className={`${className ?? ""} text-sm [&_p]:whitespace-pre-wrap`} />;
    }
    // 多组选项（每小题各一组）→ 原样渲染，绝不重排/删行
    if (!structured.length && hasMultipleOptionGroups(normalized)) {
        // 多组选项（每小题各一组）：保留原文顺序，每组按「一行 / 2+1 / 各一行」排版
        return renderSegments(normalized, className, optionImages);
    }
    // 选项（如 A/B/C）夹在小问中间时，原文顺序是「小题1 → 选项 → 小题2…」。
    // 这时不能把选项剥出来挪到末尾（会打乱题目结构），保持原样交给 Markdown 渲染。
    if (hasContentAfterOptions(normalized, options)) {
        // 选项夹在小问中间：结构与顺序不变，每组仍按三档规则排版
        return renderSegments(normalized, className, optionImages);
    }
    const stem = stripOptionLines(normalized, options);
    return (
        <div className={className}>
            {stem ? <MarkdownRenderer content={stem} className="text-sm [&_p]:whitespace-pre-wrap" /> : null}
            <OptionGrid options={options} optionImages={optionImages} />
        </div>
    );
}