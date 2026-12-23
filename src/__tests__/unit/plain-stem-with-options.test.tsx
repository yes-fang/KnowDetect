import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { PlainStemWithOptions } from "@/components/question/plain-stem-with-options";
import { BatchQuestionPreview } from "@/components/import-batch/batch-question-preview";

const WATER = "18.（名校期末真题）往热水瓶中倒水，随着瓶中水位的升高，听到的声音(____)。\n\nA. 越来越高\nB. 没有变化\nC. 越来越低";

describe("PlainStemWithOptions（排版规范 v1.0 收口）", () => {
    it("含选项 → 选项走 OptionGrid（ul/grid），不再一行一个", () => {
        const html = renderToStaticMarkup(<PlainStemWithOptions text={WATER} />);
        expect(html).toContain("<ul");
        expect(html).toContain("grid-template-columns");
        expect((html.match(/<li/g) ?? []).length).toBe(3);
        // 题干文本仍在
        expect(html).toContain("往热水瓶中倒水");
    });

    it("无选项纯文本 → 仍走紧凑纯文本（不撑高、无网格）", () => {
        const plain = "这是一段普通题干，没有选项。\n第二行继续。";
        const html = renderToStaticMarkup(<PlainStemWithOptions text={plain} />);
        expect(html).not.toContain("<ul");
        expect(html).toContain("whitespace-pre-wrap");
        expect(html).toContain("第二行继续");
    });

    it("同行内联选项（A. 600t B. 6000t）→ 不误拆成网格，保持纯文本", () => {
        const inline = "一台机器重（　）。A. 600t   B. 6000t   C. 60t";
        const html = renderToStaticMarkup(<PlainStemWithOptions text={inline} />);
        // 同行内联不触发选项组（splitOptionGroups 只认行首独立选项行）
        expect((html.match(/<li/g) ?? []).length).toBe(0);
    });

    it("多组选项（每小问一组）→ 每组各自成网格，不串组", () => {
        const multi = "（1）____\nA. 甲\nB. 乙\nC. 丙\n（2）____\nA. 丁\nB. 戊\nC. 己";
        const html = renderToStaticMarkup(<PlainStemWithOptions text={multi} />);
        expect((html.match(/<ul/g) ?? []).length).toBe(2);
        expect((html.match(/<li/g) ?? []).length).toBe(6);
    });
});

describe("BatchQuestionPreview（校准页预览）改后走选项网格", () => {
    it("热水瓶题：预览出现 ul/grid，三个 li", () => {
        const html = renderToStaticMarkup(<BatchQuestionPreview questionText={WATER} />);
        expect(html).toContain("<ul");
        expect(html).toContain("grid-template-columns");
        expect((html.match(/<li/g) ?? []).length).toBe(3);
    });

    it("无选项纯文本：预览保持纯文本、不出网格", () => {
        const plain = "阅读下面的短文，回答问题。\n作者描写了春天的景色。";
        const html = renderToStaticMarkup(<BatchQuestionPreview questionText={plain} />);
        expect(html).not.toContain("<ul");
    });

    it("英语词库题：词库框仍在，且不被选项网格吃掉", () => {
        const wordBank = "Fill in the blanks.\nWord bank:\ncleaner\ncooking\nlooking\nhelping";
        const html = renderToStaticMarkup(<BatchQuestionPreview questionText={wordBank} />);
        // 词库被抽成右侧框（gridAutoFlow column），题干保留
        expect(html).toContain("grid-auto-flow");
    });
});