import { describe, expect, it } from "vitest";

import { generateTalkThroughRequest, parseTalkThrough } from "@/lib/ai/prompts/talk-through";

const FULL = {
    condition: "① 12 月前 3 天共 468 千瓦时\n② 隐藏条件：12 月有 31 天\n需要求：这个月一共节约多少",
    knowledge: "总数 ÷ 份数 ＝ 每份数；母题：归一；关键一步是先求一天",
    thinking: "想要求 31 天 → 先求 468 ÷ 3 → 再求 156 × 31",
    solution: "第一步 468 ÷ 3 = 156（千瓦时）\n第二步 156 × 31 = 4836（千瓦时）\n【答】4836 千瓦时",
    extension: "换个条件：前 4 天共 620 → 155 × 31 = 4805",
    reflection: "最容易错：把「一共」算成 31 − 3 = 28 天",
    topic: "归一问题",
};

describe("说题单提示词", () => {
    it("把题干、答案、错答都带进 user 提示词", () => {
        const { system, user } = generateTalkThroughRequest({
            questionText: "12 月份前 3 天共节约用电 468 千瓦时……",
            answerText: "4836 千瓦时",
            wrongAnswerText: "4368 千瓦时",
            subject: "数学",
            gradeSemester: "四年级上",
        });

        expect(system).toContain("说条件");
        expect(system).toContain("不要用 markdown 代码块包裹");
        expect(user).toContain("12 月份前 3 天共节约用电 468 千瓦时");
        expect(user).toContain("4836 千瓦时");
        expect(user).toContain("4368 千瓦时");
        expect(user).toContain("四年级上");
    });

    it("没有错答时不出现「学生的错答」这一行", () => {
        const { user } = generateTalkThroughRequest({ questionText: "一道题" });
        expect(user).not.toContain("学生的错答");
    });
});

describe("说题单解析", () => {
    it("解析标准 JSON", () => {
        expect(parseTalkThrough(JSON.stringify(FULL))).toEqual(FULL);
    });

    it("容忍 ```json 代码块包裹", () => {
        const wrapped = "```json\n" + JSON.stringify(FULL) + "\n```";
        expect(parseTalkThrough(wrapped).solution).toContain("4836");
    });

    it("容忍中文键名", () => {
        const zh = { 条件: "条件", 知识: "知识", 思路: "思路", 解法: "解法", 拓展: "拓展", 反思: "反思", 母题: "归一问题" };
        expect(parseTalkThrough(JSON.stringify(zh))).toMatchObject({ condition: "条件", topic: "归一问题" });
    });

    it("缺格直接抛错，不返回残单", () => {
        const broken = { ...FULL, solution: "" };
        expect(() => parseTalkThrough(JSON.stringify(broken))).toThrow(/AI_TALK_THROUGH_PARSE_FAILED/);
    });

    it("返回的不是 JSON 时抛错", () => {
        expect(() => parseTalkThrough("抱歉，我无法完成")).toThrow(/AI_TALK_THROUGH_PARSE_FAILED/);
    });

    it("母题缺失时兜底为「综合应用」", () => {
        const { topic: _topic, ...withoutTopic } = FULL;
        expect(parseTalkThrough(JSON.stringify(withoutTopic)).topic).toBe("综合应用");
    });
});
