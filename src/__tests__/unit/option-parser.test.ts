import { describe, expect, it } from "vitest";
import {
    hasChoiceOptions,
    hasMultipleOptionGroups,
    isOptionLine,
    leadingOptionMarker,
    innerOptionMarker,
    optionLettersIn,
} from "@/lib/question/option-parser";

/**
 * 选项解析收口（2026-11-16）：A–F 各写法统一识别，避免一处支持、另一处不支持。
 */
describe("isOptionLine", () => {
    it("A. / A、 / A． / A) / A） / A： / A: 都是选项行", () => {
        for (const line of ["A. 甲", "A、甲", "A．甲", "A) 甲", "A）甲", "A：甲", "A: 甲"]) {
            expect(isOptionLine(line)).toBe(true);
        }
    });

    it("括号包裹 (A) / （A） 也是选项行", () => {
        expect(isOptionLine("(A) 甲")).toBe(true);
        expect(isOptionLine("（A）甲")).toBe(true);
    });

    it("支持 A–F 与全角字母", () => {
        for (const line of ["E. 五", "F. 六", "Ｄ. 四", "Ｆ、六"]) {
            expect(isOptionLine(line)).toBe(true);
        }
    });

    it("普通正文 / 空白 / 只有字母都不算", () => {
        expect(isOptionLine("下列正确的是")).toBe(false);
        expect(isOptionLine("A")).toBe(false);
        expect(isOptionLine("")).toBe(false);
    });
});

describe("leadingOptionMarker / innerOptionMarker", () => {
    it("行首标记识别 A. 与 (A)", () => {
        expect(leadingOptionMarker("A").test("A. 甲")).toBe(true);
        expect(leadingOptionMarker("A").test("(A) 甲")).toBe(true);
        expect(leadingOptionMarker("B").test("A. 甲")).toBe(false);
    });

    it("行内标记识别空白后的 B。", () => {
        expect(innerOptionMarker("B").test("甲  B. 乙")).toBe(true);
    });
});

describe("hasChoiceOptions / optionLettersIn", () => {
    it("至少 A、B、C 才算选择题（两项题交给 hardenLineBreaks）", () => {
        expect(hasChoiceOptions("A. 1\nB. 2\nC. 3")).toBe(true);
        expect(hasChoiceOptions("A. 呼吸\nB. 成分")).toBe(false);
    });

    it("按出现顺序抽字母去重", () => {
        expect(optionLettersIn("A. 1\nB. 2\nC. 3\nD. 4")).toEqual(["A", "B", "C", "D"]);
    });
});

describe("hasMultipleOptionGroups（多组选项）", () => {
    it("同一字母出现两次 → 多组（不能重排，否则会删掉后面几组）", () => {
        const text = "1. 选出不同类的一项\nA. friend\nB. teacher\nC. farmer\n2. 第二小题\nA. apple\nB. banana\nC. pear";
        expect(hasMultipleOptionGroups(text)).toBe(true);
    });

    it("单组 A/B/C/D 不算多组", () => {
        expect(hasMultipleOptionGroups("A. 1\nB. 2\nC. 3\nD. 4")).toBe(false);
    });

    it("兼容 A) / （A） 等写法", () => {
        const text = "小题一\nA) 甲\nB) 乙\n小题二\nA) 丙\nB) 丁";
        expect(hasMultipleOptionGroups(text)).toBe(true);
    });
});