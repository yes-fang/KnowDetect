/**
 * 收口后的中文数字转换：编号（docx 解析）与导出（to-docx）两处共用同一份实现。
 * 2026-12-22 合并前两份实现在 110 / 1005 / >9999 等边界不一致。
 */
import { describe, it, expect } from "vitest";
import { toChineseNumber } from "@/lib/question-format/chinese-number";
import { toChineseNumber as numberingToChinese } from "@/lib/import/file-parsers/docx/numbering";
import { toChineseNumber as docxToChinese } from "@/lib/question-format/to-docx";

const cases: Array<[number, string]> = [
    [1, "一"],
    [5, "五"],
    [10, "十"],
    [12, "十二"],
    [15, "十五"],
    [20, "二十"],
    [25, "二十五"],
    [42, "四十二"],
    [100, "一百"],
    [105, "一百零五"],
    [110, "一百一十"],
    [111, "一百一十一"],
    [120, "一百二十"],
    [1000, "一千"],
    [1005, "一千零五"],
    [1010, "一千零一十"],
    [1020, "一千零二十"],
    [1100, "一千一百"],
    [1234, "一千二百三十四"],
    [9999, "九千九百九十九"],
    [10000, "10000"],
    [-1, "-1"],
    [0, "0"],
];

describe("toChineseNumber 收口（共用实现 + 两处入口兼容）", () => {
    it("边界用例", () => {
        for (const [n, expected] of cases) {
            expect(toChineseNumber(n), `toChineseNumber(${n})`).toBe(expected);
        }
    });

    it("两个旧入口都转发到同一份实现", () => {
        expect(numberingToChinese).toBe(toChineseNumber);
        expect(docxToChinese).toBe(toChineseNumber);
        for (const [n, expected] of cases) {
            expect(numberingToChinese(n)).toBe(expected);
            expect(docxToChinese(n)).toBe(expected);
        }
    });
});
