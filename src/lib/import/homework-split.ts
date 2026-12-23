/**
 * 录入错题「自动分题」复刻批改作业的切题管线。
 *
 * 背景（2026-12-17 用户）：批改作业的切题已经比较准，但「录入错题」的图片自动分题
 * 走的是老的 splitQuestions（让模型直接吐 0-1000 的 x/y/w/h），模型坐标很飘、
 * 切出来惨不忍睹。这里改成和批改作业完全同一条链路：
 *   1) SOLVE_MARKDOWN 逐题解题，模型只给「每题题干 + 纵向 BAND（top/bottom，0-1000）」；
 *   2) 本地 OCR 行 → detectColumnLayout 判单/双栏；
 *   3) assignItemColumns 用「题干文本锚点 + 栏归属」确定性地重算每题的框。
 * 区域坐标最终换算成录入批次草稿用的「整图 0-1」矩形。
 */
import { getAIService } from "@/lib/ai";
import type { QuestionSplitResult, SplitQuestion } from "@/lib/ai/question-split";
import type { DraftRegion } from "@/lib/question-split/draft";
import { detectColumnLayout, assignItemColumns } from "@/lib/homework/column-detect";
import { ocrImage } from "./ocr-client";


/** 归一化：去掉空白/标点，用于题干与 OCR 行做模糊匹配 */
function normalizeForMatch(text: string): string {
    return (text ?? "")
        .normalize("NFKC")
        .replace(/[\s\u3000]/g, "")
        .replace(/[。，、；：？！“”‘’（）()【】\[\]…—\-·.．,:;?!"']/g, "");
}

/** LCS 长度 */
function lcsLength(a: string, b: string): number {
    if (!a || !b) return 0;
    const prev = new Array<number>(b.length + 1).fill(0);
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i += 1) {
        for (let j = 1; j <= b.length; j += 1) {
            cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
        }
        for (let j = 0; j <= b.length; j += 1) prev[j] = cur[j];
    }
    return prev[b.length];
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
}

/**
 * 锚点候选文本：卷面上的「原始题干」可能被模型放进 GROUP_STEM / MATERIAL / PROBLEM_TEXT 任意一处
 * （实测同一张 PS 拼接数学页两次跑：一次在 GROUP_STEM、一次在 MATERIAL，PROBLEM_TEXT 只剩 (1)(2)）。
 * 三处都当候选，分别去 OCR 卡行，取最早命中的那一行当框顶。
 * MATERIAL 里若只是「图形说明」（如「数轴：标有 78万…」）也没关系——它若命中更靠后的选项行，
 * 会被「取最早」淘汰；只有它正好是真题干时才会胜出。
 */
export function anchorCandidatesOf(solution: { groupStem?: string; material?: string; question?: string }): string[] {
    const stem = (solution.groupStem ?? "").trim();
    const material = (solution.material ?? "").trim();
    const question = (solution.question ?? "").trim();
    const list: string[] = [];
    if (stem && stem !== "无") list.push(`${stem}\n${question}`);
    if (material && material !== "—" && material !== "无") list.push(`${material}\n${question}`);
    if (question) list.push(question);
    return list;
}

interface AnchorHit {
    index: number;
    top: number;
    bottom: number;
}

function locateAnchor(
    questionText: string,
    lines: { text: string; y: number; h: number; x?: number; w?: number }[],
    nearY: number,
    used: Set<number>,
): AnchorHit | null {
    const target = normalizeForMatch(questionText).slice(0, 60);
    if (target.length < 6) return null;
    const scored: { index: number; score: number; dist: number }[] = [];
    lines.forEach((line, index) => {
        if (used.has(index)) return;
        const normalized = normalizeForMatch(line.text);
        if (normalized.length < 4) return;
        const shared = lcsLength(target, normalized);
        const score = shared / Math.min(target.length, normalized.length);
        if (shared < 6 || score < 0.5) return;
        scored.push({ index, score, dist: Math.abs(line.y - nearY) });
    });
    if (scored.length === 0) return null;
    const maxScore = Math.max(...scored.map((item) => item.score));
    const pool = scored.filter((item) => item.score >= maxScore - 0.2);
    pool.sort((a, b) => lines[a.index].y - lines[b.index].y);
    const picked = pool[0];
    const line = lines[picked.index];

    // 往上吸到卡片序号标签（x 很左、宽度很小、内容是「1·3.」「6」这类）
    let top = line.y - 0.006;
    const badge = lines
        .filter((candidate) => {
            const text = (candidate.text ?? "").trim();
            if (!/^\d{1,2}(?:[.·]\d{1,2})?\.?$/.test(text)) return false;
            if ((candidate.x ?? 1) > 0.14 || (candidate.w ?? 1) > 0.14) return false;
            return candidate.y <= line.y + 0.005 && line.y - candidate.y <= 0.08;
        })
        .sort((a, b) => b.y - a.y)[0];
    if (badge) top = Math.min(top, badge.y - 0.004);
    return { index: picked.index, top: Math.max(0, top), bottom: line.y + (line.h ?? 0.02) };
}

/**
 * 用题干文本在 OCR 行里找锚点。
 * - 只取「分数接近最高分里最靠上」的那一行：题干首行常被模型漏掉，取最上的一行才对；
 * - 找到后往上吸到最近的卡片序号标签（PS 拼接图的「1·3.」蓝色标签），让框从卡片顶部开始。
 */
export function findTextAnchor(
    questionText: string,
    lines: { text: string; y: number; h: number; x?: number; w?: number }[],
    nearY: number,
    used: Set<number>,
): { top: number; bottom: number } | null {
    const hit = locateAnchor(questionText, lines, nearY, used);
    if (!hit) return null;
    used.add(hit.index);
    return { top: hit.top, bottom: hit.bottom };
}

/** 多候选文本各卡一遍，取「最早（y 最小）命中的那一行」作为框顶（当前题尚未消耗任何行） */
export function findTextAnchorMulti(
    texts: string[],
    lines: { text: string; y: number; h: number; x?: number; w?: number }[],
    nearY: number,
    used: Set<number>,
): { top: number; bottom: number } | null {
    let best: AnchorHit | null = null;
    for (const text of texts) {
        if (!text || !text.trim()) continue;
        const hit = locateAnchor(text, lines, nearY, used);
        if (hit && (!best || hit.top < best.top)) best = hit;
    }
    if (!best) return null;
    used.add(best.index);
    return { top: best.top, bottom: best.bottom };
}

export async function splitImageWithHomeworkPipeline(
    userId: string,
    imageBase64: string,
    mimeType: string,
): Promise<QuestionSplitResult> {
    const ai = await getAIService({ userId, kind: "split" });
    const rawSolutions = await ai.solveHomeworkPageMarkdown(imageBase64, mimeType);
    if (rawSolutions.length === 0) return { questions: [], ignored: [], warnings: [] };

    // 录入错题：同一大题（GROUP 相同）的几个小问合成一条（应用题 (1)(2) 是一个错题），
    // 并把 GROUP 里共享的 MATERIAL（题干/材料）并进题干文本（原来只放在 material 字段、框也从 (1) 开始）。
    let solutions = rawSolutions;
    // 锚点文本 = 卷面上的「原始题干」：GROUP_STEM（真题干原文）+ 未掺 MATERIAL 描述的 PROBLEM_TEXT。
    // 不能直接拿 solution.question 去卡行：它开头可能被 MATERIAL（模型写的「材料/图形说明」，
    // 如「数轴：标有 78万…」「横放的题文材料：…24÷8=3…」）占了，那不是卷面原话，OCR 找不到对应行，
    // 框会锚到选项行/算式行 → 整体下移、吃掉或漏掉题干（2026-12-18 PS 拼接数学页复测实证）。
    let anchorCandidates: string[][];
    {
        const merged: typeof rawSolutions = [];
        for (const sol of rawSolutions) {
            const group = (sol.group ?? "").trim();
            const last = merged[merged.length - 1];
            const sameGroup = group !== "" && group !== "无" && last !== undefined && (last.group ?? "").trim() === group;
            if (sameGroup && last) {
                last.question = `${last.question}\n${sol.question}`;
                last.bottom = sol.bottom ?? last.bottom;
                if (!last.groupStem && sol.groupStem) last.groupStem = sol.groupStem;
            } else {
                merged.push({ ...sol });
            }
        }
        // ① 先按「原始题干候选」生成锚点（此时 question 还没被 MATERIAL 描述污染）
        anchorCandidates = merged.map((sol) => anchorCandidatesOf(sol));
        // ② 再为展示把 MATERIAL（材料/图形说明）并进题干文本（保持原行为）
        solutions = merged.map((sol) => {
            const material = (sol.material ?? "").trim();
            if (material && material !== "—" && !sol.question.includes(material.slice(0, 12))) {
                return {
                    ...sol,
                    question: `${material}\n${sol.question}`,
                    material: "",
                };
            }
            return sol;
        });
    }

    const ocr = await ocrImage(imageBase64).catch(() => null);
    const lines = ocr?.lines ?? [];

    // 模型给的纵向区间（0-1000 纸面）；缺失时按相邻题推算，保证每题都有框
    const bands = solutions.map((solution, index) => {
        const top = solution.top;
        const bottom = solution.bottom;
        const fallbackTop = index === 0 ? 0 : (solutions[index - 1].bottom ?? 0);
        const startTop = top ?? fallbackTop;
        const startBottom = bottom ?? Math.min(1000, startTop + 100);
        return {
            top: Math.max(0, Math.min(1000, startTop)),
            bottom: Math.max(0, Math.min(1000, startBottom > startTop ? startBottom : startTop + 20)),
        };
    });

    // 双栏页：用与批改作业完全相同的锚点逻辑重算栏归属与纵向区间
    let hints: ReturnType<typeof assignItemColumns> = solutions.map(() => null);
    if (lines.length > 0) {
        const layout = detectColumnLayout(lines);
        if (layout.kind === "two_column") {
            hints = assignItemColumns(
                solutions.map((solution, index) => ({
                    top: bands[index].top,
                    bottom: bands[index].bottom,
                    text: anchorCandidates[index]?.[0] ?? solution.question,
                })),
                lines,
                layout,
            );
        }
    }

    // 单栏页：模型 band 常常偏半行/漏掉题干首行（实测：题干在 0.577，band 从 0.62 开始）。
    // 用题干文本在 OCR 行里找锚点，把 top 吸到题干首行；bottom 取下一题锚点。
    const anchoredTop: number[] = bands.map((band) => band.top);
    if (lines.length > 0 && hints.every((hint) => !hint)) {
        const used = new Set<number>();
        solutions.forEach((solution, index) => {
            const candidates = anchorCandidates[index] ?? [solution.question];
            const anchor = findTextAnchorMulti(candidates, lines, bands[index].top / 1000, used);
            if (anchor) anchoredTop[index] = Math.max(0, Math.min(1000, Math.round(anchor.top * 1000)));
        });
    }

    const questions: SplitQuestion[] = solutions.map((solution, index) => {
        const hint = hints[index];
        const top = hint?.top ?? anchoredTop[index];
        const nextTop = index + 1 < solutions.length ? (hints[index + 1]?.top ?? anchoredTop[index + 1]) : null;
        const bottom = hint?.bottom ?? (nextTop !== null && nextTop > top ? Math.min(bands[index].bottom, nextTop - 4) : bands[index].bottom);
        const y = clamp01(top / 1000);
        const height = Math.max(0.02, clamp01(bottom / 1000) - y);
        const x = hint ? clamp01(hint.left / 1000) : 0;
        const width = hint ? Math.max(0.1, clamp01(hint.right / 1000) - x) : 1;
        const region: DraftRegion = {
            x: Number(x.toFixed(4)),
            y: Number(y.toFixed(4)),
            width: Number(width.toFixed(4)),
            height: Number(Math.min(1 - y, height).toFixed(4)),
        };
        return {
            label: solution.no || null,
            text: solution.question,
            material: solution.groupStem && solution.groupStem !== "无" ? solution.groupStem : null,
            section: solution.group && solution.group !== "无" ? solution.group : null,
            regions: [region],
            hasFigure: false,
            flags: [],
        };
    });

    return { questions, ignored: [], warnings: [] };
}
