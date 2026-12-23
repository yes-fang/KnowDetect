"use client";

/**
 * 校准页左栏的「题目预览 · 打印效果」＝文字版（原图由上面的「原图 · 本题切图」负责）。
 *
 * 2026-11-27 用户三条纠正，逐条对应：
 *  1. 配图要按解析页设的**位置**（左侧并排 / 下方 / 右侧并排）渲染 ——
 *     数据在 figuresJson[].layout（align 只是图块内对齐，不是位置，别再混）。
 *  2. 英语词库是**竖排**（一词一行）且在句子**右侧**，不能拍平成 "cleaner　　cooking" 一行两词。
 *  3. 文字紧凑：压掉连续空行，行距 1.7，不用 Markdown（它的块级 margin 会把题干撑成两倍高）。
 */
import { useMemo } from "react";
import { QuestionStemWithFigures } from "@/components/question/figure-layout";
import { PlainStemWithOptions } from "@/components/question/plain-stem-with-options";
import { resolveFigures } from "@/lib/question/figures";

interface BatchQuestionPreviewProps {
    questionText: string;
    figureImageUrl?: string | null;
    figureSvg?: string | null;
    figuresJson?: string | null;
    /** 显式位置覆盖（校准页可改），优先于 figuresJson 里的 layout */
    figureLayout?: "left" | "below" | "right" | null;
}

/** 词库识别：连续 ≥3 行短词（不含填空下划线、不含句末标点、≤ 24 字）→ 一词一行，排在句子右侧 */
export function splitWordBank(text: string): { stem: string; words: string[] } {
    const lines = text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
    const isWordLine = (line: string) =>
        line.length > 0 &&
        line.length <= 32 &&
        !/[＿_]/.test(line) &&
        !/[.。?？!！:：;；]/.test(line) &&
        !/^[（(]\s*[)）]/.test(line) &&
        !/^\d/.test(line) &&
        (line.match(/[A-Za-z\u4e00-\u9fa5]/g) ?? []).length >= 2;

    /* 词库有两种形态，都要认（用户 2026-11-28 反馈「cooking/cleaning/looking/helping 也要在一个框里」）：
         A. 标题式：`Word bank:` / `词库` / `可选词` 标记行 + 若干短词行（中间可能夹 --- 分隔线）
         B. 裸词段：任意位置连续 ≥3 行短词
       两种收集到的词合并去重、保持原文顺序；标记行、分隔线、词行都从题干里移除（打印统一成框）。 */
    const split = (line: string) => line.split(/[\u3000]+|[ ]{2,}/).map((part) => part.trim()).filter(Boolean);
    const isMark = (line: string) => /^(?:\*{0,2}|#{1,3}\s*)?(?:word\s*bank|words?:|词库|可选词|备选词|选词填空)/i.test(line.replace(/[*#]/g, "").trim());
    const isSeparator = (line: string) => /^[-_*]{3,}$/.test(line);

    const removed = new Set<number>();
    const words: string[] = [];
    const pushWords = (raw: string) => {
        for (const word of split(raw)) if (!words.includes(word)) words.push(word);
    };

    // A. 标记行之后紧跟的短词块（允许夹空行/分隔线）
    lines.forEach((line, index) => {
        if (!isMark(line)) return;
        removed.add(index);
        for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
            const next = lines[cursor];
            if (isSeparator(next)) { removed.add(cursor); continue; }
            if (!isWordLine(next)) break;
            removed.add(cursor);
            pushWords(next);
        }
    });

    // B. 裸词段：最长连续短词段（跳过已被 A 吃掉的行）
    if (words.length === 0) {
        let best: { start: number; end: number } | null = null;
        let runStart = -1;
        for (let index = 0; index <= lines.length; index += 1) {
            const isWord = index < lines.length && isWordLine(lines[index]) && !removed.has(index);
            if (isWord && runStart < 0) runStart = index;
            if (!isWord && runStart >= 0) {
                if (index - runStart >= 3 && (!best || index - runStart > best.end - best.start)) best = { start: runStart, end: index };
                runStart = -1;
            }
        }
        if (best) {
            const picked: { start: number; end: number } = best;
            const body = lines.slice(picked.start, picked.end);
            let start = picked.start;
            /* 标题剔除：第一行没有词间分隔、而后续行都有 → 这行是标题，不是词条 */
            if (body.length > 2 && split(body[0]).length === 1 && body.slice(1).every((line) => split(line).length >= 2)) {
                start += 1;
            }
            for (let index = start; index < picked.end; index += 1) {
                removed.add(index);
                pushWords(lines[index]);
            }
        }
    }

    if (words.length < 3) return { stem: text, words: [] };
    const stemLines = lines.filter((_, index) => !removed.has(index));
    return { stem: stemLines.join("\n").trim(), words };
}

export function BatchQuestionPreview({ questionText, figureImageUrl, figureSvg, figuresJson, figureLayout }: BatchQuestionPreviewProps) {
    const compactText = useMemo(
        () => questionText.replace(/\r\n/g, "\n").replace(/\n[ \t]*\n(?:[ \t]*\n)*/g, "\n").trim(),
        [questionText],
    );
    const { stem, words } = useMemo(() => splitWordBank(compactText), [compactText]);

    const figures = useMemo(() => {
        const list = resolveFigures({
            figuresJson: figuresJson ?? undefined,
            figureImageUrl: figureImageUrl ?? null,
            figureSvg: figureSvg ?? null,
        });
        // 位置覆盖：校准页刚改的 layout 立刻反映到预览
        if (figureLayout && list.length > 0) {
            return [{ ...list[0], layout: figureLayout }, ...list.slice(1)];
        }
        return list;
    }, [figuresJson, figureImageUrl, figureSvg, figureLayout]);

    return (
        <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">题目预览 · 打印效果</p>
            <div
                className={[
                    "rounded-lg border bg-white px-3 py-2.5 font-sans text-[13px] leading-[1.7] text-foreground/90 dark:bg-card",
                    "[&_img]:my-1 [&_img]:max-h-[26vh] [&_img]:w-auto [&_svg]:my-1 [&_svg]:max-h-[26vh]",
                ].join(" ")}
            >
                {stem || words.length > 0 ? (
                    <QuestionStemWithFigures
                        stem={
                            <div className="flex items-start gap-3">
                                <div className="min-w-[150px] flex-1">
                                    <PlainStemWithOptions text={stem} />
                                </div>
                                {/* 词库：一个框，上半组/下半组按列排（cleaner 与 cooking 同一行），上下对齐 */}
                                {words.length > 0 && (
                                    <div className="shrink-0 self-start rounded-md border bg-muted/20 px-2.5 py-1.5 text-[12px] leading-[1.75] text-foreground/85">
                                        <div
                                            className="grid gap-x-4"
                                            style={{
                                                gridTemplateRows: `repeat(${Math.max(1, Math.ceil(words.length / 2))}, minmax(0, 1fr))`,
                                                gridAutoFlow: "column",
                                            }}
                                        >
                                            {words.map((word, index) => (
                                                <div key={`${word}-${index}`} className="whitespace-nowrap">{word}</div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        }
                        figures={figures}
                    />
                ) : (
                    <span className="text-muted-foreground">（题干为空）</span>
                )}
            </div>
        </div>
    );
}