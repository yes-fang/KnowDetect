"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { QuestionStemWithFigures } from "@/components/question/figure-layout";
import { StructuredQuestion } from "@/components/question/structured-question";
import type { FigureItem } from "@/lib/question/figures";
import { PrintHeader, PrintToolbar } from "@/components/print/print-shell";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";
import { readReviewQuota } from "@/lib/review/quota";
import { groupTableBlocks, splitQuestion } from "@/lib/print/print-question-lines";

/**
 * 知识点复习单（打印用）：只出题目 + 作答留白，不出讲解、不出答案。
 * 孩子做完拍照上传，由 AI 批改并回写掌握度。
 */

interface PrintFigure {
    kind: "svg" | "image";
    value: string;
    fallback?: boolean;
    /** 显示比例（%），缺省 100 */
    scale?: number;
    /** 对齐 */
    align?: "left" | "center" | "right";
    /** 相对题干方位：below / right / left（2026-11-17） */
    layout?: "below" | "right" | "left";
}

interface PrintQuestion {
    id: string;
    shortId: string | null;
    questionText: string;
    /** 服务端按答案定宽后的题干（与错题详情页同一套 sizeBlanksByAnswer） */
    sizedQuestionText?: string | null;
    knowledgePoints?: string | null;
    questionType: string | null;
    answerLength?: number;
    answerSegmentLengths?: number[];
    figure: PrintFigure | null;
    /** 多配图：按顺序纵向打印 */
    figures?: PrintFigure[] | null;
}

interface PrintItem {
    knowledgePoint: string;
    subjectKey: string | null;
    errorCount: number;
    questions: PrintQuestion[];
}

interface PrintData {
    quota: number;
    /** all = 全部错题复习单（自检/周末测），不受每日配额限制 */
    scope?: string | null;
    /** 打印单快照 id：上传批改时带上它，按「打印那天的清单」批改 */
    printSheetId?: string | null;
    stats: { total: number; mastered: number; pending: number };
    items: PrintItem[];
}

/** subjectKey → 中文名（标题旁的小标签与 StructuredQuestion 的英语判定都要用中文名） */
const SUBJECT_NAME: Record<string, string> = {
    math: "数学",
    chinese: "语文",
    english: "英语",
    science: "科学",
    physics: "物理",
    chemistry: "化学",
    biology: "生物",
    history: "历史",
    geography: "地理",
    politics: "政治",
};

/**
 * 作答留白高度：竖式/笔算要写竖排，给足空间；应用题给过程空间；选择判断留少点。
 * 用 cm 单位 —— 屏幕上偏大无妨，打印到 A4 才准。
 */
function spaceClass(question: PrintQuestion): string {
    const text = `${question.questionType ?? ""} ${question.questionText ?? ""}`;
    if (/竖式|笔算|脱式|递等式|验算/.test(text)) return "h-[3.4cm]";
    if (/解决问题|应用题|一共|平均|每箱|买了|多少元|多少米|多少千米|多少分米|多少厘米|多少千克|多少克/.test(text)) return "h-[2.4cm]";
    if (/选择|判断|连线|画一画/.test(text)) return "h-[1.6cm]";
    if (/填空|填一填|____/.test(text)) return "h-[1.6cm]";
    return "h-[1.6cm]";
}

/**
 * 把题干拆成「大题说明行」+「小题」。
 * 像「列竖式计算…」下一行起 (1) 26×48= (2) 307×23= 这种，要横排、每题下面各自留白；
 * 否则整段纵排、下面一个大空框，既浪费纸也不像真实卷子。
 */
/**
 * 一行里塞了多个算式（常见：「$72\times40=$ ____　$400\times20=$ ____　…」，全角空格分隔）时拆开。
 * 不拆的话整行会被当成一段正文，等号后面直接粘着下一个算式（用户反馈的问题）。
 */
/**
 * 这道题要不要留作答区？
 * 用户要求：填空、选择、口算/估算/直接写出得数 —— 答案写在横线上或选项里，不要留白；
 * 竖式、脱式、作图、应用题/解答题 —— 需要写过程，必须留白。
 */
function needsAnswerSpace(question: PrintQuestion): boolean {
    const text = `${question.questionType ?? ""} ${question.questionText ?? ""}`;
    // 先判「明确不需要」：填空/选择/判断/口算/估算
    if (/fill_blank|single_choice|multiple_choice|judgment/.test(text)) return false;
    if (/直接写出得数|口算|估算|≈/.test(text)) return false;
    // 通用规则（2026-12-19 一次性收口）：**题干本身已有作答位就不再加空白框**。
    // 已实测的重复框案例：sWfWPt/hTrhuT（竖式，每小问带横线）、So6fP2（语文把字句，带横线）、
    // aXKGxi（列竖式，多行算式、没有横线但每行算式本身就是要写的位置）。
    const qt = question.questionText ?? "";
    const blanks = (qt.match(/[＿_]{2,}/g) ?? []).length;
    const parenSlots = (qt.match(/[（(]\s*[）)]/g) ?? []).length; // 空括号作答位（　）
    const numberedItems = (qt.match(/[（(]\s*\d{1,2}\s*[）)]/g) ?? []).length; // （1）（2）……
    const equationLines = (qt.match(/^\s*(?:\$[^$]*\$[^\n]*)?[^\n]*[=＝]\s*(?:\$\s*)?$/gm) ?? []).length; // 多行算式（每行末尾是 =）
    if (blanks >= 1 || parenSlots >= 1 || numberedItems >= 2 || equationLines >= 2) return false;
    // 再判「明确需要」：竖式类与解答类
    if (/竖式|笔算|脱式|递等式|验算|作图|画一画|画一个/.test(text)) {
        return true;
    }
    if (/solution|解决问题|应用题|列式|多少元|多少米|多少千克|多少盒|多少本/.test(text)) return true;
    // 其余（other/null）：题干自带横线的按填空处理，不留白
    return false;
}

/**
 * 小题横排时单个作答区高度。
 * 参考智能题库的编辑区数值（min-height 200px≈5.3cm / 280px≈7.4cm / 100px≈2.6cm），
 * 竖式写两行部分积 4.5cm 足够，不再给 8cm 那种大空白。
 */
function subSpaceClass(question: PrintQuestion): string {
    const text = `${question.questionType ?? ""} ${question.questionText ?? ""}`;
    if (/竖式|笔算|脱式|递等式|验算/.test(text)) return "h-[2.2cm]";
    if (/解决问题|应用题|一共|平均|每箱|买了|多少元|多少米|多少千米|多少分米|多少厘米|多少千克|多少克/.test(text)) return "h-[2cm]";
    return "h-[1.1cm]";
}

/** 题干开头的题号（9. / 第22题 / 1、）单独拿出来放序号列，保证选项和题干正文左对齐 */
function splitLeadingNumber(line: string): { number: string; rest: string } | null {
    const match = line.match(/^(\d{1,2}[.、．]|第\s*\d+\s*题)[\s\u3000]*/);
    if (!match) return null;
    return { number: match[1], rest: line.slice(match[0].length) };
}

/** 有独立作答区的题（竖式/解答），等号后的横线是多余的，去掉 */
function stripAnswerBlanks(text: string): string {
    return text.replace(/[\s]*_{2,}[\s]*/g, " ").trim();
}

/**
 * 括号里的横线去掉、留空括号（如「（____）」→「（　）」）：
 * 括号本身已经限定了填写位置，再加下划线又长又难看（选择题尤其明显）。
 * 只有句子中间紧跟着的空（如「正确读法是 ____。」）才保留横线。
 */
function stripBlanksInParens(text: string): string {
    return text.replace(/[（(]\s*_{2,}\s*[）)]/g, "（　）");
}

/**
 * 填空横线宽度。
 * 注意传进来的是「每个空分到的答案长度」：一道题常有 4 个空，
 * 若用答案总长会给每个空都撑成全长的横线（用户反馈「这两个横线留太多了」）。
 */
function sizeBlanksForFill(text: string, lengthOfBlank: (index: number) => number): string {
    let index = 0;
    return text.replace(/_{2,}/g, () => {
        const wide = Math.max(6, Math.min(36, Math.round(lengthOfBlank(index++) * 1.8) + 4));
        return "_".repeat(wide);
    });
}

const CN_NUM = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

export default function ReviewPrintPage() {
    usePageTitle("知识点复习单");
    const [data, setData] = useState<PrintData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    // 配额必须和屏幕页同源：写死 5 会让打印出的知识点与屏幕上推的不是同一批
    const [quota] = useState<number>(readReviewQuota);
    // ?scope=all → 全部错题复习单（自检/周末测），不受每日配额限制
    const [scope] = useState<string | null>(() =>
        typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("scope"),
    );
    const [sessionId] = useState<string | null>(() =>
        typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("session"),
    );

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const url = sessionId
                ? `/api/review/knowledge/print?session=${encodeURIComponent(sessionId)}`
                : scope === "all"
                  ? "/api/review/knowledge/print?scope=all"
                  : `/api/review/knowledge/print?quota=${quota}`;
            setData(await apiClient.get<PrintData>(url));
        } catch (err) {
            frontendLogger.error("[ReviewPrint]", "加载打印数据失败", { error: err });
            // 以前只记日志：接口一失败，纸上只印出「复习单 姓名__ 日期__」的表头白纸
            setError("复习单加载失败，请刷新或返回重试（现在不会打印空白页）");
            setData(null);
        } finally {
            setLoading(false);
        }
    }, [quota, scope, sessionId]);

    /**
     * 点「打印」时才生成清单快照：记住这张纸印了哪些题，
     * 隔天做完上传时按同一份清单批改（否则纸上的题不在当天清单里会被丢弃）。
     * 只是打开看一眼不打印 → 不生成快照，避免下次上传旧纸时被错配。
     */
    const createSnapshot = async () => {
        try {
            const questions = (data?.items ?? []).flatMap((item) =>
                item.questions.map((question) => ({ id: question.id, knowledgePoint: item.knowledgePoint })),
            );
            if (questions.length > 0) {
                const result = await apiClient.post<{ printSheetId?: string | null }>(
                    "/api/review/knowledge/print/snapshot",
                    { quota, questions },
                );
                if (result?.printSheetId) {
                    localStorage.setItem("review-print-sheet-id", result.printSheetId);
                }
            }
        } catch {
            // 快照失败不挡打印：批改会退回「上传当天重算」的老逻辑
        }
    };

    const handlePrint = async () => {
        await createSnapshot();
        window.print();
    };

    // 页面数据加载完就建快照（幂等）：用户用 Ctrl+P 不经过按钮也能被批改对上
    useEffect(() => {
        if (!loading && data && (data.items ?? []).length > 0) {
            void createSnapshot();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, data]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入打印页时加载
        void load();
    }, [load]);

    const today = new Date();
    const dateLabel = `${today.getFullYear()} 年 ${today.getMonth() + 1} 月 ${today.getDate()} 日`;

    if (loading) {
        return (
            <main className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在生成复习单…
            </main>
        );
    }

    return (
        <main className="review-print-compact mx-auto max-w-[820px] bg-white px-6 py-8 text-black print:max-w-none print:px-0 print:py-0">
            <PrintToolbar
                backHref="/review"
                backLabel="返回复习"
                onPrint={() => void handlePrint()}
                disabled={!!error || !data || data.items.length === 0}
                info={
                    sessionId
                        ? `本次复习 · ${data?.items.length ?? 0} 个知识点 · ${data?.items.reduce((sum, item) => sum + item.questions.length, 0) ?? 0} 道题`
                        : scope === "all"
                          ? `全部错题 · ${data?.items.length ?? 0} 个知识点 · ${data?.items.reduce((sum, item) => sum + item.questions.length, 0) ?? 0} 道题`
                          : `今天的 ${data?.items.length ?? 0} 个知识点（每天推 ${quota} 个）· ${data?.items.reduce((sum, item) => sum + item.questions.length, 0) ?? 0} 道题`
                }
            />

            {error && (
                <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
                    {error}
                    <button type="button" className="ml-3 underline" onClick={() => void load()}>重试</button>
                </div>
            )}

            {!error && <PrintHeader
                title={sessionId ? "本次复习单" : scope === "all" ? "全部错题复习单（自检）" : "知识点复习单"}
                className="mb-3 border-b-2 border-neutral-800"
                metaLeft={<span>姓名：____________</span>}
                metaRight={`日期：${dateLabel}`}
            />}

            {data && data.items.length === 0 && (
                <p className="py-10 text-center text-sm text-neutral-500">
                    今天没有要复习的知识点（未掌握的知识点已全部覆盖，或还没有带知识点的错题）
                </p>
            )}

            {data?.items.map((item, itemIndex) => (
                <section key={item.knowledgePoint} className="mb-1.5">
                    <h2 className="mb-2 border-l-4 border-neutral-800 pl-2 text-base font-semibold">
                        {CN_NUM[itemIndex] ?? itemIndex + 1}、{item.knowledgePoint}
                        {item.subjectKey && <span className="ml-2 text-xs font-normal text-neutral-500">{SUBJECT_NAME[item.subjectKey] ?? item.subjectKey}</span>}
                        {(() => {
                            const extras = new Set<string>();
                            for (const q of item.questions) {
                                try {
                                    const v = JSON.parse(q.knowledgePoints ?? "[]");
                                    if (Array.isArray(v)) {
                                        for (const k of v) {
                                            if (typeof k === "string" && k.trim() && k !== item.knowledgePoint) extras.add(k);
                                        }
                                    }
                                } catch {
                                    /* 忽略坏数据 */
                                }
                            }
                            return extras.size > 0
                                ? <span className="ml-2 text-[10px] font-normal text-neutral-400">涉及：{[...extras].join("、")}</span>
                                : null;
                        })()}
                    </h2>

                    {item.questions.map((question, questionIndex) => {
                        // 与错题详情页统一：直接用同一份「按答案定宽」文本交给 StructuredQuestion
                        const stemTextForRender = (question.sizedQuestionText ?? question.questionText).replace(/\[([^\]\n]+)\]\(#center\)/g, "$1");
                        const subjectName = item.subjectKey ? (SUBJECT_NAME[item.subjectKey] ?? null) : null;
                        // 题干用「服务端按答案定宽」的版本切分（与错题详情页统一），没有就退回原始题干
                        const stemText = question.sizedQuestionText ?? question.questionText;
                        const { intro, subs, options } = splitQuestion(stemText);
                        // 选项等宽网格：长选项两列、短选项最多四列（上下对齐，不再参差）
                        const optionCols = Math.min(options.length, options.some((o) => o.replace(/^\s*[A-FＡ-Ｆ][.、．)）]?/, "").length > 18) ? 2 : 4);
                        const leading = splitLeadingNumber((intro[0] ?? "").trim());
                        const numberLabel = leading?.number ?? `${questionIndex + 1}.`;
                        const introLines = leading ? [leading.rest, ...intro.slice(1)].filter(Boolean) : intro;
                        /* 表格必须整块渲染：以前是 `tableLines.map(line => <MarkdownRenderer content={line} />)`，
                           把 Markdown 表格按行拆开，每一行都变成独立的单行表格——列宽各自计算，
                           第一列被压窄后中文逐字竖排、表格结构散架（GVE55F，用户 2026-11-28）。
                           这里把**连续的 | 行**合并成一个块，一整块交给一个 MarkdownRenderer。 */
                        const tableBlocks = groupTableBlocks(introLines);
                        const textLines = introLines.filter((line) => !line.includes("|"));
                        const needSpace = needsAnswerSpace(question);
                        const answerLength = question.answerLength ?? 0;
                        // 一道题有多个空时，横线按「空数」均分答案长度，否则每个空都会被撑成全长的横线
                        const blankTotal = Math.max(1, (question.questionText.match(/_{2,}/g) ?? []).length);
                        const segments = question.answerSegmentLengths ?? [];
                        const perBlankLength = answerLength / blankTotal;
                        // 空在渲染时按顺序出现，用游标依次取：第 1 个空用第 1 段答案长度……
                        let blankCursor = 0;
                        const nextBlankLength = () => {
                            const index = blankCursor++;
                            return segments[index] ?? perBlankLength;
                        };
                        // 横线处理（三种情况）：
                        //   ① 有作答区（竖式/解答）→ 等号后的横线多余，去掉
                        //   ② 口算/估算「直接写出得数」→ 也不要横线，算式后面留空让孩子自己写
                        //   ③ 填空/选择 → 横线按答案长度撑长，避免写不下
                        const calcLike = /直接写出得数|口算|估算|≈/.test(
                            `${question.questionType ?? ""} ${question.questionText ?? ""}`,
                        );
                        const printFigures: FigureItem[] = (question.figures && question.figures.length > 0
                            ? question.figures
                            : question.figure ? [question.figure] : []
                        ).map((figure) => ({
                            imageUrl: figure.kind === "image" ? figure.value : null,
                            svg: figure.kind === "svg" ? figure.value : null,
                            // 打印时配图统一缩到 70%（2026-12-19 用户反馈：有些配图太大浪费空间）
                            scale: Math.max(10, Math.round((figure.scale ?? 100) * 0.7)),
                            align: figure.align ?? "center",
                            layout: figure.layout ?? "below",
                        }));
                        const formatInline = (text: string) => {
                            if (needSpace || calcLike) return stripAnswerBlanks(text);
                            // 填空/选择：服务端已按答案定宽（与错题详情页同一函数）→ 不再二次估算
                            if (question.sizedQuestionText) return text;
                            return stripBlanksInParens(sizeBlanksForFill(text, nextBlankLength));
                        };
                        // 竖式题（有作答区）一行 4 个，最省纸；
                        // 口算/估算题没有作答区，答案就写在算式后面，一行 2 个才留得下位置
                        // 注意：估算题的约等号在题干里是 LaTeX 命令 \approx，没有字面「≈」，
                        // 判据要把 \approx / \times 也算进去，否则估算题会被判成「非算式」
                        const compact =
                            needSpace &&
                            subs.length >= 2 &&
                            subs.every(
                                (sub) => sub.options.length === 0 && /[=＝≈]|\\approx|\\times/.test(sub.text) && sub.text.length <= 60,
                            );

                        return (
                            <div key={question.id} className="mb-1 break-inside-avoid">
                                {/* 题号单独一列，题干正文/选项/小题全部从同一左边界开始 ——
                                    ABCD 与题干第一个字对齐，而不是跟题号对齐 */}
                                <div className="flex gap-1.5 text-sm leading-[1.45]">
                                    <span className="shrink-0 font-medium">{numberLabel}</span>

                                    <div className="min-w-0 flex-1">
                                        {/* 与错题详情页统一：直接用同一个 StructuredQuestion 渲染题干/选项/小题/表格/公式，
                                            不再在打印页按行拆开（拆行会把公式块、内联选项、小题网格全拆散） */}
                                        <QuestionStemWithFigures
                                            stem={<StructuredQuestion text={stemTextForRender} subject={subjectName} />}
                                            figures={printFigures}
                                        />

                                        {/* 有作答区（竖式/解答）：在题干下方留一块 */}
                                        {needSpace && (
                                            <div className={`mt-1 rounded-sm border border-dashed border-neutral-300 ${spaceClass(question)}`} />
                                        )}

                                    </div>
                                </div>
                                {question.shortId && (
                                    <div
                                        className="mt-0.5 text-right font-mono text-[11px] font-medium leading-none tracking-wider text-neutral-600 print:text-[10px] print:text-neutral-700"
                                        title="错题编号：在错题本搜索框输入即可定位这道题"
                                    >
                                        【错题编号 {question.shortId}】
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </section>
            ))}

            <footer className="mt-8 border-t border-neutral-300 pt-2 text-[11px] text-neutral-500 print:hidden">
                做完后拍照上传到「复习」页 → AI 自动批改并更新掌握度
            </footer>
        </main>
    );
}
