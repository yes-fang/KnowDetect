import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FigureBlock } from "@/components/error-detail/figure-block";
import type { FigureItem } from "@/lib/question/figures";

// FigureBlock 内部子组件用到 useLanguage，SSR 渲染需要提供上下文
// 文案对象用「万能代理」：任何层级取属性都返回空字符串，避免逐个补 key
const anyText: unknown = new Proxy(function anyTextValue() { return ""; }, {
    get: () => anyText,
});
vi.mock("@/contexts/LanguageContext", () => ({
    useLanguage: () => ({ t: anyText, language: "zh", setLanguage: () => undefined }),
}));

/**
 * 用户要求（2026-11-17）：「AI 重新生成配图」放在「再加一张」后面。
 * 临时镜像账号不带 originalImageUrl，界面上这两个按钮都不渲染，所以用组件级断言锁住顺序。
 */
describe("FigureBlock 按钮顺序", () => {
    const figures: FigureItem[] = [{ imageUrl: "data:image/png;base64,xx", svg: null, scale: 100, align: "center", layout: "right" }];

    it("折叠态：再加一张 → AI 重新生成配图", () => {
        const html = renderToStaticMarkup(
            <FigureBlock
                itemId="item-1"
                figures={figures}
                originalImageUrl="data:image/png;base64,xx"
                collapsible
                onSaveFigures={vi.fn(async () => undefined)}
                extraActions={<button type="button">AI 重新生成配图</button>}
            />,
        );
        const add = html.indexOf("再加一张");
        const ai = html.indexOf("AI 重新生成配图");
        expect(add).toBeGreaterThan(-1);
        expect(ai).toBeGreaterThan(-1);
        expect(add).toBeLessThan(ai);
    });

    it("展开态：再加一张配图 之后才是 AI 按钮，且排布三选存在", () => {
        const html = renderToStaticMarkup(
            <FigureBlock
                itemId="item-1"
                figures={figures}
                originalImageUrl="data:image/png;base64,xx"
                onSaveFigures={vi.fn(async () => undefined)}
                extraActions={<button type="button">AI 重新生成配图</button>}
            />,
        );
        expect(html.indexOf("再加一张配图")).toBeLessThan(html.indexOf("AI 重新生成配图"));
        for (const label of ["下方", "右侧", "左侧", "全部放右侧", "全部放下方"]) {
            expect(html).toContain(label);
        }
    });
});