import { describe, expect, it } from "vitest";
import {
    duplicateMatchScore,
    normalizeQuestionText,
    stripLatexCommands,
    stripQuestionNumber,
} from "@/lib/question/question-identity";

/**
 * LaTeX 题干归一（2026-11-17）。
 * 实测：同一道题一条按 LaTeX 存、一条按 OCR 纯文本存，相似度只有 0.3721 → 判重漏判，
 * 错题本出现 FizCVY / qQLy8y 两条同题。剥离 LaTeX 后相似度 1.0000。
 */
const LATEX = String.raw`第14题

在 \(\bigcirc\) 里填上 ">" "<" 或 "="

(1) \(18\text{万} \bigcirc 180500\)               (2) \(30 \times 190 \bigcirc 19 \times 300\)

(3) \(1\text{周角} \bigcirc 3\text{直角}\)`;

const PLAIN = `在◯里填上">""<"或"="
(1)18万◯ 180500
(2)30 × 190 ◯ 19 × 300
(3)1周角◯ 3直角`;

/** 比较时压掉空白（stripLatexCommands 只剥命令，不负责排版空格） */
const squash = (value: string) => value.replace(/\s+/g, "");

describe("stripLatexCommands", () => {
    it("去除数学定界符，避免残留成普通括号", () => {
        expect(squash(stripLatexCommands(String.raw`\(18\text{万} \bigcirc 180500\)`))).toBe("18万◯180500");
    });

    it("\\bigcirc / \\times / \\text 还原成普通字符", () => {
        expect(squash(stripLatexCommands(String.raw`30 \times 190 \bigcirc 19`))).toBe("30×190◯19");
    });

    it("普通文本不受影响", () => {
        const plain = "小明有5个苹果，吃了2个，还剩几个？";
        expect(stripLatexCommands(plain)).toBe(plain);
    });
});

describe("判重：LaTeX 与纯文本同题", () => {
    it("实测样例 FizCVY / qQLy8y 判为同一题（score=1）", () => {
        expect(duplicateMatchScore(LATEX, PLAIN)).toBe(1);
    });

    it("剥题号并压空白后题干完全一致", () => {
        expect(squash(stripQuestionNumber(normalizeQuestionText(LATEX))))
            .toBe(squash(stripQuestionNumber(normalizeQuestionText(PLAIN))));
    });

    it("填空题占位符仍统一为 □（LaTeX 剥离不能吃掉 \\underline）", () => {
        expect(normalizeQuestionText(String.raw`面积是 \underline{\quad} 平方米`)).toContain("□");
        expect(normalizeQuestionText("面积是____平方米")).toContain("□");
    });

    it("不同题不会被误合并（数字指纹不同）", () => {
        expect(duplicateMatchScore(PLAIN, PLAIN.replace("180500", "180600"))).toBeNull();
    });
});