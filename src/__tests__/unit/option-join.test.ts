import { describe, expect, it } from "vitest";
import { parseOptionLine, splitOptionGroups } from "@/lib/question/option-parser";

/**
 * 题干切段（2026-11-17 用户报 Km37XJ：第一小题 A/B/C 各占一行，1 行能放下）。
 * 规则：同一组（字母递增不重复）的选项切成一个 options 段，交给选项排版组件按
 * 「一行 / 2+1 / 各一行」三档排版；多组选项各自成段，不串组。
 */
describe("splitOptionGroups", () => {
    const km37xj = [
        "第2题  小科利用气球探究空气的特征.",
        "",
        "(1)小科用手轻轻按压吹大的气球，会有鼓鼓的感觉，这说明____。气球可以被拧成不同的形状，主要是因为____。",
        "",
        "A.空气没有固定的形状",
        "",
        "B.空气能占据空间",
        "",
        "C.空气可以被压缩",
        "",
        "(2)小科将气球放入一个完整的塑料瓶中，将气球口拉开，套在塑料瓶口。他 ____ (填“能”或“不能”)把气球吹大，原因是 ____。",
    ].join("\n");

    it("夹在小问中间的 A/B/C 切成一个选项组，前后文本保留", () => {
        const segments = splitOptionGroups(km37xj);
        const optionSegments = segments.filter((segment) => segment.type === "options");
        expect(optionSegments).toHaveLength(1);
        expect(optionSegments[0]).toEqual({
            type: "options",
            options: [
                { label: "A", text: "空气没有固定的形状" },
                { label: "B", text: "空气能占据空间" },
                { label: "C", text: "空气可以被压缩" },
            ],
        });
        const text = segments.filter((segment) => segment.type === "text").map((segment) => segment.text).join("\n");
        expect(text).toContain("小科利用气球探究空气的特征");
        expect(text).toContain("(2)小科将气球放入");
    });

    it("多组选项各自成段，不串组", () => {
        const text = "1.\nA.apple\n\nB.banana\n\nC.pear\n\n2.\nA.red\n\nB.blue\n\nC.green";
        const groups = splitOptionGroups(text).filter((segment) => segment.type === "options");
        expect(groups).toEqual([
            { type: "options", options: [{ label: "A", text: "apple" }, { label: "B", text: "banana" }, { label: "C", text: "pear" }] },
            { type: "options", options: [{ label: "A", text: "red" }, { label: "B", text: "blue" }, { label: "C", text: "green" }] },
        ]);
    });

    it("单个选项行不算选项组；字母重复不合并", () => {
        expect(splitOptionGroups("A. 只有一个选项")).toEqual([{ type: "text", text: "A. 只有一个选项" }]);
        const repeated = splitOptionGroups("A. 甲\n\nA. 乙").filter((segment) => segment.type === "options");
        expect(repeated).toHaveLength(0);
    });

    it("全角字母与括号写法都能识别", () => {
        expect(parseOptionLine("（Ｃ）空气可以被压缩")).toEqual({ label: "C", text: "空气可以被压缩" });
        const segments = splitOptionGroups("（A）甲\n\n（B）乙");
        expect(segments).toEqual([{ type: "options", options: [{ label: "A", text: "甲" }, { label: "B", text: "乙" }] }]);
    });

    it("空文本不炸", () => {
        expect(splitOptionGroups("")).toEqual([]);
        expect(splitOptionGroups(null)).toEqual([]);
    });
});