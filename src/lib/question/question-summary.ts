/**
 * 错题卡片的题干摘要：去掉 Markdown 格式，但保留公式源码，交给 KaTeX 渲染，
 * 避免复杂 LaTeX（嵌套分数、向量、三角函数等）被正则转成难以阅读的残留文本。
 */
import { cleanMarkdown } from '@/lib/markdown-utils';
import { extractMathSegments } from '@/lib/markdown-math';

/** 摘要片段：普通文字或行内公式 */
export type SummaryPart =
    | { type: 'text'; value: string }
    | { type: 'math'; tex: string };

const PLACEHOLDER_SPLIT = /@@MATH(\d+)@@/;

/** 公式按源码长度的一半计入摘要长度（渲染后通常比源码短） */
function mathWeight(tex: string): number {
    return Math.max(1, Math.ceil(tex.length / 2));
}

/**
 * 只有题号、没有正文的段落（「第8题」「（3）」「1.」「①」）。
 * AI 分题时常把题号单独写成第一段（`第8题\n\n直接写出得数…`），
 * 旧逻辑只取第一段 → 卡片摘要变成光秃秃一个「第8题」，题干整段丢失。
 */
const BARE_LABEL = /^(?:第\s*\d+\s*题|[（(]\s*\d+\s*[）)]|\d+[.、．]|[①-⑳])$/;

/**
 * 选出用于摘要的原始文本（仍带公式占位符）。
 * 第一段不是裸题号时保持原行为（只取第一段）；是裸题号时保留题号并补上后面的正文。
 */
function pickSummarySource(masked: string, maxLength: number): string {
    const paragraphs = masked.trim().split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    const first = paragraphs[0] ?? '';
    if (!BARE_LABEL.test(first)) return first;

    let body = '';
    for (const paragraph of paragraphs.slice(1)) {
        body = body ? `${body} ${paragraph}` : paragraph;
        if (body.length >= maxLength) break;
    }
    return body ? `${first} ${body}` : first;
}

/**
 * 取题干第一段生成摘要，超过 maxLength 时截断并加省略号；公式不会被截断到一半
 */
export function buildQuestionSummary(questionText: string | null | undefined, maxLength: number): SummaryPart[] {
    const { masked, segments } = extractMathSegments(questionText);
    // 先抽出公式再分段，避免 $$…$$ 块内的空行把公式拆开
    const summarySource = pickSummarySource(masked, maxLength);
    const cleaned = cleanMarkdown(summarySource);
    const pieces = cleaned.split(PLACEHOLDER_SPLIT);

    const parts: SummaryPart[] = [];
    let used = 0;
    let truncated = false;

    for (let i = 0; i < pieces.length && !truncated; i++) {
        if (i % 2 === 0) {
            const text = pieces[i];
            if (!text) continue;
            const remaining = maxLength - used;
            if (text.length > remaining) {
                parts.push({ type: 'text', value: text.substring(0, remaining) });
                truncated = true;
            } else {
                parts.push({ type: 'text', value: text });
                used += text.length;
            }
        } else {
            const tex = segments[Number(pieces[i])]?.tex.trim();
            if (!tex) continue;
            const weight = mathWeight(tex);
            if (used + weight > maxLength && used > 0) {
                truncated = true;
            } else {
                parts.push({ type: 'math', tex });
                used += weight;
            }
        }
    }

    if (truncated) {
        // 省略号接在最后一段文字后；最后是公式时单独追加
        const last = parts[parts.length - 1];
        if (last?.type === 'text') {
            last.value = `${last.value.trimEnd()}...`;
        } else {
            parts.push({ type: 'text', value: '...' });
        }
    }
    return parts;
}
