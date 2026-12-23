import { describe, expect, it } from "vitest";
import { compareAnswerParts, countMismatch } from "@/lib/answer-parts";

/**
 * 语文多空按空比对：整题判错没有信息量，家长要知道「哪一空写错」。
 * 规则：标签优先对齐 → 顺序补齐；对不上的一律 unknown，绝不误标红。
 */
describe("compareAnswerParts", () => {
    it("按「标签：答案」对齐，指出具体写错的那一空", () => {
        const parts = compareAnswerParts(
            "孙悟空：神通广大；诸葛亮：神机妙算；哪吒：三头六臂",
            "孙悟空：神通广大；诸葛亮：神机秒算；哪吒：三头六臂",
        );
        expect(parts.map((part) => part.status)).toEqual(["match", "mismatch", "match"]);
        expect(parts[1].label).toBe("诸葛亮");
        expect(countMismatch(parts)).toBe(1);
    });

    it("顿号分隔的诗句按顺序对齐", () => {
        const parts = compareAnswerParts(
            "白日依山尽、黄河入海流",
            "白日依山尽、黄河入海留",
        );
        expect(parts).toHaveLength(2);
        expect(parts[0].status).toBe("match");
        expect(parts[1].status).toBe("mismatch");
    });

    it("学生多写修饰语不算错（包含即算对）", () => {
        const parts = compareAnswerParts("静夜思、李白", "静夜思、唐代诗人李白");
        expect(parts[1].status).toBe("match");
    });

    it("学生漏空：对不上的空保持 unknown，不标红", () => {
        const parts = compareAnswerParts("甲、乙、丙", "甲、乙");
        expect(parts).toHaveLength(2);
        expect(parts.every((part) => part.status !== "mismatch")).toBe(true);
    });

    it("正确答案为空时全部 unknown", () => {
        const parts = compareAnswerParts("", "甲、乙");
        expect(parts.every((part) => part.status === "unknown")).toBe(true);
    });

    it("单字差异也算不同（不因短而放过）", () => {
        const parts = compareAnswerParts("炎帝之少女，名曰女娃", "炎帝之少女，名曰女蛙");
        expect(parts[0].status).toBe("mismatch");
    });

    it("学生用空格分空、答案用分号分空 → 逐行按空对齐，只标错写错的空", () => {
        const parts = compareAnswerParts(
            "0；7\n十万；10；10\n百万；万\n七；百万；百万；8；8；十万\n千万；百万；十万；一万",
            "0 7\n十万 10 10\n百万 万\n七 百万 百万 8 8 十万\n百万 十万 十万 一万",
        );
        expect(parts).toHaveLength(17);
        expect(countMismatch(parts)).toBe(2);
        expect(parts.slice(-4).map((part) => part.status)).toEqual(["mismatch", "mismatch", "match", "match"]);
    });

    it("学生连续写（默默）（干脆）… → 按括号逐个拆成 8 空，不再整行算 1 空", () => {
        const parts = compareAnswerParts(
            "默默；干脆；训练；离开；惩处；激动；燃烧；严肃",
            "（默默）（干脆）（训练）（离开）\n（惩处）（激动）（燃烧）（严肃）",
        );
        expect(parts).toHaveLength(8);
        expect(countMismatch(parts)).toBe(0);
    });

    it("连续括号里写错一个字 → 只红圈那一空", () => {
        const parts = compareAnswerParts(
            "默默；干脆；训练；离开；惩处；激动；燃烧；严肃",
            "（默默）（干脆）（训练）（离开）\n（惩处）（激动）（燃烧）（严诉）",
        );
        expect(parts).toHaveLength(8);
        expect(countMismatch(parts)).toBe(1);
        expect(parts[7].status).toBe("mismatch");
        expect(parts[7].text).toBe("严诉");
    });
});
