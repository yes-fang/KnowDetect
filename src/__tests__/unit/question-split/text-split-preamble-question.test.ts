import { describe, expect, it } from "vitest";
import { splitQuestionText } from "@/lib/question-split/text";

/**
 * 作业帮导出的 PDF 文字层里，「第1题」常是图片标题，文字直接从 1. 开始；
 * 这种前置内容必须单独成题，不能被当成「公共材料」挂到第 2 题身上。
 */
const NO_TI_PREFIX = [
    "1.肺是人体重要的器官,位于人体的( ) A.头部 B.胸部 C.腹部",
    "2.经常进行体育锻炼,可以使我们的( )变大,呼吸增强 A.体重 B.肺活量 C.心跳次数",
    "3.结合材料和生活实际,写出两个保护呼吸器官的好方法: ① ____ ;② ____",
    "第2题",
    "鼻腔被称为空气的“加工厂”,它能完成的工作是( ) A.增加吸入的氧气含量 B.加热吸入的冷空气 C.消化少量食物",
    "第3题",
    "下面是正常情况下人体吸入、呼出气体成分表,通过分析,可以发现( )。",
    "气体 氮气 氧气 二氧化碳 其他气体",
    "吸入人体的空气 78% 21% 0.03% 0.97%",
    "A.呼吸就是吸入氧气、呼出二氧化碳的过程",
    "B.人体吸入和呼出的气体成分完全相同",
    "C.人体呼出的气体中含量最高的是氮气",
].join("\n");

describe("首题之前的题目内容不能当公共材料", () => {
    it("缺「第1题」行时，前面的 1./2./3. 单独成题", () => {
        const result = splitQuestionText(NO_TI_PREFIX);
        expect(result.questions).toHaveLength(3);

        const [first, second, third] = result.questions;
        // 第 1 题由前置内容合成，题号按下一题推出来
        expect(first.label).toBe("1");
        expect(first.material).toBeNull();
        expect(first.text).toContain("肺是人体重要的器官");
        expect(first.text).toContain("经常进行体育锻炼");
        expect(first.text).toContain("保护呼吸器官的好方法");

        // 第 2 题的题干只有自己的内容，不再背着一坨材料
        expect(second.label).toBe("2");
        expect(second.text).toContain("鼻腔被称为空气的");
        expect(second.text).not.toContain("肺是人体重要的器官");
        expect(second.material).toBeNull();

        expect(third.label).toBe("3");
        expect(third.text).toContain("气体成分表");
    });

    it("真正的阅读材料仍然作为公共材料（不误判成题）", () => {
        const text = [
            "阅读下面的短文，回答问题。",
            "春天来了，小草从土里钻出来，柳树发芽了，燕子从南方飞回来。孩子们在草地上放风筝，笑声传得很远。",
            "第1题",
            "短文中写了哪些春天的景物？",
            "第2题",
            "孩子们在做什么？",
        ].join("\n");
        const result = splitQuestionText(text);
        expect(result.questions).toHaveLength(2);
        expect(result.questions[0].material).toContain("春天来了");
        expect(result.questions[0].text).toContain("春天");
        expect(result.questions[0].text).not.toContain("小草从土里钻出来");
    });
});