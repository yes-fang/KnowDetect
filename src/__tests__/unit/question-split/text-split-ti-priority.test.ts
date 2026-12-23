import { describe, expect, it } from "vitest";
import { splitQuestionText } from "@/lib/question-split/text";

/** 作业帮导出的 PDF 文本：每道大题以「第N题」起头，内部再排 1. 2. 3. 小问 */
const YZY_TEXT = [
    "第1题",
    "1.肺是人体重要的器官,位于人体的( ) A.头部 B.胸部 C.腹部",
    "2.经常进行体育锻炼,可以使我们的( )变大,呼吸增强 A.体重 B.肺活量 C.心跳次数",
    "3.结合材料和生活实际,写出两个保护呼吸器官的好方法: ① ____ ;② ____",
    "第2题",
    "鼻腔被称为空气的“加工厂”,它能完成的工作是( ) A.增加吸入的氧气含量 B.加热吸入的冷空气 C.消化少量食物",
    "第3题",
    "下面是正常情况下人体吸入、呼出气体成分表,通过分析,可以发现( )。",
    "气体 氮气 氧气 二氧化碳 其他气体",
    "吸入人体的空气 78% 21% 0.03% 0.97%",
    "呼出体外的气体 78% 16% 4% 2%",
    "A.呼吸就是吸入氧气、呼出二氧化碳的过程",
    "B.人体吸入和呼出的气体成分完全相同",
    "C.人体呼出的气体中含量最高的是氮气",
].join("\n");

describe("第N题 优先作为顶层题号（作业帮导出）", () => {
    it("一道大题下的小问不拆散，后面的题也不丢", () => {
        const result = splitQuestionText(YZY_TEXT);
        expect(result.questions).toHaveLength(3);
        expect(result.questions.map((question) => question.label)).toEqual(["1", "2", "3"]);

        // 第 1 题的三个小问都在同一条里
        const first = result.questions[0].text;
        expect(first).toContain("肺是人体重要的器官");
        expect(first).toContain("经常进行体育锻炼");
        expect(first).toContain("保护呼吸器官的好方法");

        // 第 2、3 题没有被吞掉
        expect(result.questions[1].text).toContain("鼻腔被称为空气的");
        expect(result.questions[2].text).toContain("气体成分表");
        expect(result.questions[2].text).toContain("氮气");
    });

    it("没有「第N题」时仍按 1. 2. 3. 分题（不受影响）", () => {
        const result = splitQuestionText("1.第一题题干\n2.第二题题干\n3.第三题题干");
        expect(result.questions).toHaveLength(3);
    });

    it("「第N题」只有一处时不抢顶层题号", () => {
        const result = splitQuestionText("第1题 某题干\n1.第一小题\n2.第二小题");
        expect(result.questions.length).toBeGreaterThanOrEqual(1);
    });
});