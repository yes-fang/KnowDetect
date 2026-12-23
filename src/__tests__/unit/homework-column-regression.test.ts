import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { detectColumnLayout, assignItemColumns } from "@/lib/homework/column-detect";
import type { OcrLine } from "@/lib/import/label-bands";

/**
 * 双栏框选回归样例集（2026-12-17 建）
 *
 * 每张真实页存了：OCR 行 + 每题的题干文本 + 最终 regionJson（column/top/bottom 期望值）。
 * 以后改 column-detect.ts 先跑这份，避免「改好 A 又弄坏 B」来回多轮。
 * 只比 column / top / bottom（left/right 依赖纸面参数，另行手工核对）。
 */

interface Fixture {
    name: string;
    /** 缺省 two_column；single = 该页应判单栏（不切栏） */
    kind?: string;
    pt: number;
    ps: number;
    ocr: OcrLine[];
    items: { text: string; top: number | null; bottom: number | null }[];
    expected: { column?: string; top?: number; bottom?: number }[];
}

const dir = path.join(__dirname, "..", "fixtures", "column-regression");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();

describe("双栏框选回归（真实页面）", () => {
    for (const file of files) {
        const fx = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as Fixture;
        it(`${fx.name}：${fx.kind === "single" ? "应判单栏" : `${fx.items.length} 题的栏与区间稳定`}`, () => {
            const layout = detectColumnLayout(fx.ocr);
            if (fx.kind === "single") {
                expect(layout.kind).not.toBe("two_column");
                return;
            }
            expect(layout.kind).toBe("two_column");
            const hints = assignItemColumns(fx.items, fx.ocr, layout, fx.pt, fx.ps, 0, 1);
            const problems: string[] = [];
            fx.items.forEach((item, i) => {
                const h = hints[i];
                const e = fx.expected[i];
                if (!h) {
                    problems.push(`#${i} hint=null expected=${JSON.stringify(e)} text=${(item.text || "").slice(0, 20)}`);
                    return;
                }
                if (e.column && h.column !== e.column) {
                    problems.push(`#${i} column ${h.column} != ${e.column} (${(item.text || "").slice(0, 20)})`);
                }
                if (h.top !== undefined && e.top !== undefined && Math.abs(h.top - e.top) > 6) {
                    problems.push(`#${i} top ${h.top} != ${e.top} (${(item.text || "").slice(0, 20)})`);
                }
                if (h.bottom !== undefined && e.bottom !== undefined && Math.abs(h.bottom - e.bottom) > 6) {
                    problems.push(`#${i} bottom ${h.bottom} != ${e.bottom} (${(item.text || "").slice(0, 20)})`);
                }
            });
            expect(problems).toEqual([]);
        });
    }
});