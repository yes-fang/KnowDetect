import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StructuredQuestion } from "@/components/question/structured-question";
import { decideRenderPlan } from "@/lib/question/render-plan";
import { cleanStemText, normalizeBracketSlot } from "@/lib/question/stem-text";

const SUBJECT: Record<string, string> = { english: "英语", chinese: "语文", math: "数学", science: "科学" };

type Row = { id: string; text: string; subject?: string | null };

function strip(html: string): string {
    return html
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, " ")
        .trim();
}

/** 只比较"实义字符"（去掉空白、markdown 标记、下划线），避免格式差异造成误报 */
function coreLen(text: string): number {
    return Array.from(text.replace(/[\s*#`>~|＿_\-—–]/g, "")).length;
}

/**
 * 渲染语料体检（工具，不是常规单测）：
 *   语料由 scripts/render-audit-export.py 从线上库导出到 cache/scratch/render-audit-input.json；
 *   文件不存在时自动跳过，不影响 CI。
 *   用途：任何渲染规则改动后跑一遍，确认"渲染后内容明显变少"的题没有增加。
 */
const CORPUS = "/tmp/render-audit-input.json";

describe.skipIf(!existsSync(CORPUS))("渲染语料体检", () => {
    it("全库跑一遍，找出丢内容的题", () => {
        const input = JSON.parse(readFileSync("/tmp/render-audit-input.json", "utf8")) as {
            errors: { shortId: string; text: string }[];
            bank: { subject: string; text: string }[];
        };
        const rows: Row[] = [
            ...input.errors.map((r) => ({ id: `E:${r.shortId}`, text: r.text, subject: null })),
            ...input.bank.map((r, i) => ({ id: `B:${i}`, text: r.text, subject: SUBJECT[r.subject] ?? null })),
        ];

        const problems: { id: string; kind: string; before: number; after: number; ratio: number; head: string }[] = [];
        const kinds: Record<string, number> = {};

        for (const row of rows) {
            const raw = row.text ?? "";
            if (coreLen(raw) < 8) continue; // 太短的题不判（避免噪声）
            let html = "";
            try {
                html = renderToStaticMarkup(<StructuredQuestion text={raw} subject={row.subject ?? undefined} />);
            } catch (error) {
                problems.push({ id: row.id, kind: "RENDER_THROW", before: coreLen(raw), after: 0, ratio: 0, head: String(error).slice(0, 60) });
                continue;
            }
            const after = coreLen(strip(html));
            const before = coreLen(raw);
            const cleaned = normalizeBracketSlot(cleanStemText(raw)).text;
            const kind = decideRenderPlan(cleaned, row.subject ?? null).kind;
            kinds[kind] = (kinds[kind] ?? 0) + 1;
            const ratio = before > 0 ? after / before : 1;
            if (ratio < 0.6) {
                problems.push({ id: row.id, kind, before, after, ratio: Number(ratio.toFixed(2)), head: raw.slice(0, 70).replace(/\n/g, "|") });
            }
        }

        writeFileSync(
            "/tmp/render-audit-result.json",
            JSON.stringify({ total: rows.length, kinds, problemCount: problems.length, problems: problems.slice(0, 60) }, null, 1),
            "utf8",
        );
        expect(rows.length).toBeGreaterThan(100);
    }, 600_000);
});