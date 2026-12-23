import { describe, expect, it } from "vitest";
import { generateClassifyQuestionTypesRequest, parseClassifyResponse } from "@/lib/ai/prompts/bank-classify";

describe("题型批量补判 — 提示词", () => {
    it("只送题干前 500 字，避免长阅读题把上下文撑爆", () => {
        const long = "阅".repeat(1200);
        const { user } = generateClassifyQuestionTypesRequest([
            { index: 1, questionText: long, subjectKey: "chinese" },
        ]);
        expect(user).not.toContain("阅".repeat(501));
        expect(user).toContain("阅".repeat(500));
    });
});

describe("题型批量补判 — 解析", () => {
    it("正常数组", () => {
        const parsed = parseClassifyResponse('[{"i":1,"t":"single_choice"},{"i":2,"t":"calculation"}]');
        expect(parsed).toEqual([
            { index: 1, questionType: "single_choice" },
            { index: 2, questionType: "calculation" },
        ]);
    });

    it("夹在解释文字和代码块里也能剥出来", () => {
        const text = '好的，结果如下：\n```json\n[{"i":3,"t":"reading"}]\n```\n以上。';
        expect(parseClassifyResponse(text)).toEqual([{ index: 3, questionType: "reading" }]);
    });

    it("非法题型 key 丢弃，不污染数据", () => {
        const parsed = parseClassifyResponse('[{"i":1,"t":"选择题"},{"i":2,"t":"fill_blank"}]');
        expect(parsed).toEqual([{ index: 2, questionType: "fill_blank" }]);
    });

    it("非 JSON 返回空数组", () => {
        expect(parseClassifyResponse("无法判断")).toEqual([]);
    });
});
