import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StructuredQuestion, hasMultipleOptionGroups } from "@/components/question/structured-question";

/**
 * 真实事故（2026-11-16）：英语「选出不同类的一项」一道大题挂 3 个小题，每小题各一组 A/B/C。
 * 渲染层把它当单道选择题：只留第一组选项，还把第 2、3 组的选项行当重复删掉，
 * 页面上只剩 A friend / B teacher / C farmer。
 */
const MULTI_GROUP = `一 选出不同类的一项。

（____）1.
A. friend
B. teacher
C. farmer

（____）2.
A. kind
B. funny
C. hair

（____）3.
A. smile
B. quiet
C. play`;

describe("hasMultipleOptionGroups", () => {
    it("同一字母出现两次 → 判定为多组选项", () => {
        expect(hasMultipleOptionGroups(MULTI_GROUP)).toBe(true);
    });

    it("正常单选题（A/B/C/D 各一次）→ 不是多组", () => {
        expect(hasMultipleOptionGroups("下列哪个是动物？\nA. 猫\nB. 桌子\nC. 铅笔\nD. 石头")).toBe(false);
    });

    it("空文本不炸", () => {
        expect(hasMultipleOptionGroups("")).toBe(false);
        expect(hasMultipleOptionGroups(null)).toBe(false);
    });
});

describe("StructuredQuestion 多组选项渲染", () => {
    it("三组选项全部保留，一组都不能少", () => {
        const html = renderToStaticMarkup(<StructuredQuestion text={MULTI_GROUP} />);
        for (const text of ["friend", "teacher", "farmer", "kind", "funny", "hair", "smile", "quiet", "play"]) {
            expect(html).toContain(text);
        }
    });

    it("CbXnF7：4 行「( ) A… B… C… D…」是 4 个独立小题，一个都不能少", () => {
        /* 2026-11-28 事故：被判成 inline-options（一道题的一组选项），4 行合并成一组，
           预览只剩第一行。每行都是完整小题，必须逐行渲染。 */
        const text = [
            "( ) A.cook B. cleaner C. hospital D.firefighter",
            "( ) A. take B. song C. make D. sing",
            "( ) A. am B. is C. are D. he",
            "( ) A.sing B.making C.telling D.cleaning",
        ].join("\n");
        const html = renderToStaticMarkup(<StructuredQuestion text={text} subject="英语" />);
        for (const word of ["cook", "firefighter", "take", "sing", "am", "are", "making", "cleaning"]) {
            expect(html).toContain(word);
        }
    });

    it("每组各成一个选项列表，不会被合成一个九项列表", () => {
        const html = renderToStaticMarkup(<StructuredQuestion text={MULTI_GROUP} />);
        // 三组 → 三个 ul，各 3 个 li（2026-11-17 起每组按三档规则排版）
        expect((html.match(/<ul/g) ?? []).length).toBe(3);
        expect((html.match(/<li/g) ?? []).length).toBe(9);
        // 组间顺序保持原文：friend → kind → smile
        expect(html.indexOf("friend")).toBeLessThan(html.indexOf("kind"));
        expect(html.indexOf("kind")).toBeLessThan(html.indexOf("smile"));
    });
});
