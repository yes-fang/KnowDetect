import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PrintQuestionText } from "@/components/print-preview/print-question-text";

const TEXT = "第12题  选择正确的读音，“✓”\n(1) 闷(mēn mèn)唱                (2) 薄(bó báo)雾\n(3) 霎(shà chà)时                (4) 薄(bó báo)纸";

describe("打印题干保留换行", () => {
    it("三行题干渲染出至少两个换行，两列空格不塌缩", () => {
        const html = renderToStaticMarkup(<PrintQuestionText content={TEXT} />);
        const brs = (html.match(/<br\s*\/?>/g) ?? []).length;
        const nbspCount = (html.match(/\u00A0/g) ?? []).length;
        expect(brs).toBeGreaterThanOrEqual(2);
        // react-markdown 会把不间断空格原样输出（\u00A0），HTML 不会把它折叠成一个空格
        expect(nbspCount).toBeGreaterThan(10);
    });
});
