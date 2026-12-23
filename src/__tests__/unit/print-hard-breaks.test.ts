import { describe, expect, it } from "vitest";
import { withHardBreaks } from "@/lib/print/hard-breaks";

/**
 * 真实回归：题干里 (1)(2)(3)(4) 靠换行分列，打印预览里不能挤成一行。
 */
describe("withHardBreaks", () => {
    it("单个换行变硬换行（行尾补两个空格）", () => {
        const text = "第12题 选择正确的读音\n（1）闷（mēn mèn）唱\n（2）薄（bó báo）雾";
        expect(withHardBreaks(text)).toBe("第12题 选择正确的读音  \n（1）闷（mēn mèn）唱  \n（2）薄（bó báo）雾  ");
    });

    it("行内多个空格换成不间断空格，保住两列对齐", () => {
        const text = "（1）闷（mēn mèn）唱                （2）薄（bó báo）雾";
        const out = withHardBreaks(text);
        expect(out).toContain("\u00A0\u00A0");
    });

    it("空行保持为空（仍是段落分隔）", () => {
        expect(withHardBreaks("第一段\n\n第二段")).toBe("第一段  \n\n第二段  ");
    });

    it("代码块内容不动", () => {
        const text = "```\na\nb\n```";
        expect(withHardBreaks(text)).toBe("```\na\nb\n```");
    });

    it("没有换行时原样返回", () => {
        expect(withHardBreaks("单行题干")).toBe("单行题干");
        expect(withHardBreaks(null)).toBe("");
    });
});
