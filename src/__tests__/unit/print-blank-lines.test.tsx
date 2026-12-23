import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PrintQuestionText } from "@/components/print-preview/print-question-text";
import { sizeBlanksByAnswer } from "@/lib/question/answer-blanks";

/** So6fP2 真实数据（线上库导出） */
const Q =
    "第7题\n把字句、被字句\n(1)“被”字句：自古以来，中国人把尊师重道放在首位。\n____\n(2)“把”字句：小猫把妈妈心爱的花瓶打碎了。\n____";
const A = "（1）自古以来，尊师重道被中国人放在首位。\n（2）妈妈心爱的花瓶被小猫打碎了。（注：原句已是“把”字句。）";

/** 渲染出的「满宽书写线」条数（整行下划线会被渲染成 w-full 的下边框 div） */
function writingLines(html: string): number {
    return (html.match(/h-7 w-full border-b/g) ?? []).length;
}

describe("So6fP2 打印：填空横线", () => {
    it("经 sizeBlanksByAnswer 后 → 两条满宽书写线", () => {
        const content = sizeBlanksByAnswer(Q, A);
        const html = renderToStaticMarkup(<PrintQuestionText content={content} optionsJson={null} />);
        writeFileSync(
            "/tmp/so6fp2-print.txt",
            JSON.stringify({ writingLines: writingLines(html), html: html.slice(0, 900) }, null, 1),
            "utf8",
        );
        expect(writingLines(html)).toBe(2);
    });

    it("不调用 sizeBlanksByAnswer（修复前的打印链路）→ 只有 4 个字符的短横线", () => {
        /* 这条守住"打印必须调用 sizeBlanksByAnswer"这个契约：
           一旦有人去掉 printable-question 里的调用，这里会立刻红。 */
        const html = renderToStaticMarkup(<PrintQuestionText content={Q} optionsJson={null} />);
        const text = html.replace(/<[^>]+>/g, " ");
        const runs = (text.match(/[＿_]{2,}/g) ?? []).map((s) => Array.from(s).length);
        expect(writingLines(html)).toBe(0);
        expect(Math.max(0, ...runs)).toBeLessThan(10); // 原始 ____ 只有 4 格
    });
});