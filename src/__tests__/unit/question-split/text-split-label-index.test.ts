import { describe, expect, it } from "vitest";
import { splitQuestionText } from "@/lib/question-split/text";

/**
 * 用户 PDF 文字层的真实样子：作业帮把每题的「第N题」红框标题抽成连续三行排在开头，
 * 正文里再没有题号标记。必须按「题号索引块」切分，否则第1题会消失、后面全体错位。
 */
const REAL_PDF_TEXT = [
    "第1题",
    "第2题",
    "第3题",
    "1.肺是人体重要的器官,位于人体的( )",
    "A.头部",
    "B.胸部",
    "C.腹部",
    "2.经常进行体育锻炼,可以使我们的( )变大,呼吸增强",
    "A.体重",
    "B.肺活量",
    "C.心跳次数",
    "3.结合材料和生活实际,写出两个保护呼吸器官的好方法:",
    "① ____ ;② ____",
    "鼻腔被称为空气的\"加工厂\",它能完成的工作是( )",
    "A.增加吸入的氧气含量",
    "B.加热吸入的冷空气",
    "C.消化少量食物",
    "下面是正常情况下人体吸入、呼出气体成分表,通过分析,可以发现( )。",
    "气体 氮气 氧气 二氧化碳 其他气体",
    "吸入人体的空气 78% 21% 0.03% 0.97%",
    "呼出体外的气体 78% 16% 4% 2%",
    "A. 呼吸就是吸入氧气、呼出二氧化碳的过程",
    "B. 人体吸入和呼出的气体成分完全相同",
    "C. 人体呼出的气体中含量最高的是氮气",
].join("\n");

describe("题号索引块（作业帮 PDF 真实结构）", () => {
    it("切成 3 段，与 3 个题号一一对应", () => {
        const result = splitQuestionText(REAL_PDF_TEXT);
        expect(result.questions).toHaveLength(3);
        expect(result.questions.map((question) => question.label)).toEqual(["1", "2", "3"]);

        // 第 1 题：三个小问 + 各自选项
        expect(result.questions[0].text).toContain("肺是人体重要的器官");
        expect(result.questions[0].text).toContain("经常进行体育锻炼");
        expect(result.questions[0].text).toContain("保护呼吸器官的好方法");
        expect(result.questions[0].text).toContain("C.心跳次数");

        // 第 2 题：鼻腔题，且不夹带第 1 题内容
        expect(result.questions[1].text).toContain("鼻腔被称为空气的");
        expect(result.questions[1].text).toContain("C.消化少量食物");
        expect(result.questions[1].text).not.toContain("肺是人体重要的器官");
        expect(result.questions[1].text).not.toContain("气体成分表");

        // 第 3 题：表格 + 选项都在同一条
        expect(result.questions[2].text).toContain("气体成分表");
        expect(result.questions[2].text).toContain("氮气");
        expect(result.questions[2].text).toContain("人体呼出的气体中含量最高的是氮气");
        // 题号行本身不该留在正文里
        expect(result.questions[2].text).not.toContain("第3题");
    });

    it("没有索引块时不影响原有分题（1. 2. 3. 正常排版）", () => {
        const result = splitQuestionText("1.第一题题干\n2.第二题题干\n3.第三题题干");
        expect(result.questions).toHaveLength(3);
    });

    it("索引块后面若还有「第N题」行，说明是正常排版，不用索引块逻辑", () => {
        const text = ["第1题", "第2题", "第1题", "题干甲", "第2题", "题干乙"].join("\n");
        const result = splitQuestionText(text);
        expect(result.questions.length).toBeGreaterThanOrEqual(1);
    });
});