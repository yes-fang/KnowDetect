/**
 * 画线标记的解析与安全阀：
 * 模型只许插 <u>…</u>，去掉标记后文字必须与原文一致，否则丢弃该题结果（防止改写题干）。
 */
import { describe, it, expect } from "vitest";
import { parsePageUnderlines, stripUnderlineTags } from "@/lib/ai/underline-detect-page";
import { hasUnderlineMarkup, stripUnderlineMarkup } from "@/lib/question/underline-markup";

const questions = [
    { key: "0", label: "1", text: "The child is from China." },
    { key: "1", label: "2", text: "My father is a teacher." },
];

describe("parsePageUnderlines", () => {
    it("采纳只加标记的结果", () => {
        const raw = JSON.stringify({ items: [{ key: "0", text: "The <u>ch</u>ild is from China." }] });
        const result = parsePageUnderlines(raw, questions);
        expect(result[0].text).toBe("The <u>ch</u>ild is from China.");
    });

    it("模型改写题干时丢弃，回退原文", () => {
        const raw = JSON.stringify({ items: [{ key: "0", text: "The <u>ch</u>ild comes from China." }] });
        const result = parsePageUnderlines(raw, questions);
        expect(result[0].text).toBe("The child is from China.");
    });

    it("标签不成对时丢弃", () => {
        const raw = JSON.stringify({ items: [{ key: "0", text: "The <u>child is from China." }] });
        expect(parsePageUnderlines(raw, questions)[0].text).toBe("The child is from China.");
    });

    it("嵌套自己时丢弃", () => {
        const raw = JSON.stringify({ items: [{ key: "0", text: "<u><u>ch</u></u>ild" }] });
        expect(parsePageUnderlines(raw, questions)[1].text).toBe("My father is a teacher.");
    });

    it("纯空白差异不算改写", () => {
        const raw = JSON.stringify({ items: [{ key: "1", text: "My  <u>th</u>father is a teacher." }] });
        // 原文 "My father..."，这里多了个 th 属于改写 -> 丢弃
        expect(parsePageUnderlines(raw, questions)[1].text).toBe("My father is a teacher.");
        const okRaw = JSON.stringify({ items: [{ key: "1", text: "My father is a  <u>tea</u>cher." }] });
        expect(parsePageUnderlines(okRaw, questions)[1].text).toContain("<u>tea</u>");
    });

    it("模型返回垃圾/非 JSON 时全部回退原文", () => {
        const result = parsePageUnderlines("抱歉，我看不清这张图。", questions);
        expect(result.map((item) => item.text)).toEqual(questions.map((question) => question.text));
    });

    it("没返回的题保持原文", () => {
        const raw = JSON.stringify({ items: [{ key: "0", text: "The <u>ch</u>ild is from China." }] });
        expect(parsePageUnderlines(raw, questions)[1].text).toBe("My father is a teacher.");
    });
});

describe("underline-markup 工具", () => {
    it("识别与剥离标记", () => {
        expect(hasUnderlineMarkup("The <u>ch</u>ild")).toBe(true);
        expect(hasUnderlineMarkup("The child")).toBe(false);
        expect(stripUnderlineMarkup("The <u>ch</u>ild")).toBe("The child");
        expect(stripUnderlineTags("<U>ch</U>")).toBe("ch");
    });
});
