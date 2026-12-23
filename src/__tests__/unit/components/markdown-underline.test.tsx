/**
 * 英语题画线：题干里的 <u>…</u> 必须渲染成下划线，且不允许塞别的 HTML。
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownRenderer } from "@/components/markdown-renderer";

describe("MarkdownRenderer 支持画线标记", () => {
    it("<u> 渲染成下划线元素，页面上不出现标签源码", () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={"The <u>ch</u>ild is from China."} />);
        expect(html).toContain("<u");
        expect(html).toContain(">ch</u>");
        // 页面上不能出现被转义的标签原文
        expect(html).not.toContain("&lt;u&gt;");
    });

    it("多段画线都能渲染", () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={"<u>ch</u>ild 和 <u>te</u>acher"} />);
        expect((html.match(/<u/g) ?? []).length).toBe(2);
    });

    it("其它 HTML 一律转义成文字，不会被执行", () => {
        const html = renderToStaticMarkup(
            <MarkdownRenderer content={'普通一段\n\n<script>alert(1)</script>\n\nThe <u>ch</u>ild'} />,
        );
        expect(html).not.toContain("<script");
        expect(html).not.toContain("<iframe");
        expect(html).toContain("&lt;script&gt;");
        expect(html).toContain(">ch</u>");
    });

    it("没有画线标记的文本照常渲染", () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={"The child is from China."} />);
        expect(html).toContain("The child is from China.");
        expect(html).not.toContain("<u");
    });
});
