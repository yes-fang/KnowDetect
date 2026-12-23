import { describe, expect, it } from "vitest";
import { mergeByGroup } from "@/lib/homework-group";
import type { MarkdownSolution } from "@/lib/ai/homework-solve";

function sol(partial: Partial<MarkdownSolution>): MarkdownSolution {
    return {
        no: "12",
        question: "",
        answer: "",
        explanation: "",
        studentAnswer: "",
        top: 100,
        bottom: 200,
        ...partial,
    };
}

/**
 * 2026-12-18 起：**每道小题一条**，不再按 GROUP 合并。
 * 真实事故：模型把「一、填空题 1~10」的 GROUP 都写成大标题，合并后 10 道小题压成 1 条，
 * 一个空填错就要整题入库，答案变编号列表后对齐失败、全判存疑。
 */
describe("mergeByGroup 小题拆分（不再按大题合并）", () => {
    it("同一 GROUP 的两条各自成条，共享材料回填到每条的 groupStem", () => {
        const merged = mergeByGroup([
            {
                solution: sol({ group: "六、解决问题", material: "一块长方形绿地面积320m²，如下图", question: "（1）小温的解法正确吗？", answer: "不正确", explanation: "考分析", studentAnswer: "正确" }),
                judgement: { verdict: "wrong", confidence: 0.85 },
                no: "12",
            },
            {
                solution: sol({ group: "六、解决问题", material: "—", question: "（2）请换一种方法解决", answer: "320÷8×20", explanation: "考面积", studentAnswer: "320÷8", top: 210, bottom: 300 }),
                judgement: { verdict: "unknown", confidence: 0.3 },
                no: "13",
            },
        ]);

        expect(merged).toHaveLength(2);
        expect(merged.every((item) => item.subCount === 1)).toBe(true);
        // 每条只保留自己的题干，不再把两问拼成一段
        expect(merged[0].question).toBe("（1）小温的解法正确吗？");
        expect(merged[1].question).toBe("（2）请换一种方法解决");
        // 共享材料回填到两条的 groupStem（展示用），题干里不重复
        expect(merged[0].groupStem).toBe("一块长方形绿地面积320m²，如下图");
        expect(merged[1].groupStem).toBe("一块长方形绿地面积320m²，如下图");
        expect(merged[1].question).not.toContain("320m²");
        // 判定不再组内联动
        expect(merged[0].verdict).toBe("wrong");
        expect(merged[1].verdict).toBe("unknown");
        // 区间各自独立（不再取组内并集）
        expect(merged[0].top).toBe(100);
        expect(merged[1].bottom).toBe(300);
    });

    it("占位符「—」不会变成材料，也不会重复拼进 groupStem", () => {
        const merged = mergeByGroup([
            { solution: sol({ group: "二、1", material: "一块绿地面积320m²", question: "（1）求面积" }), judgement: { verdict: "correct", confidence: 0.9 }, no: "1" },
            { solution: sol({ group: "二、1", material: "—", question: "（2）换一种方法" }), judgement: { verdict: "correct", confidence: 0.9 }, no: "2" },
        ]);
        expect(merged).toHaveLength(2);
        expect(merged[1].groupStem).toBe("一块绿地面积320m²");
        expect(merged[1].groupStem).not.toContain("—");
        expect(merged[0].question).not.toContain("320m²");
    });

    it("独立题（GROUP=无）不合并，groupStem 为空", () => {
        const merged = mergeByGroup([
            { solution: sol({ group: "无", question: "1+1=", answer: "2" }), judgement: { verdict: "correct", confidence: 0.9 }, no: "1" },
            { solution: sol({ group: "无", question: "2+2=", answer: "4" }), judgement: { verdict: "correct", confidence: 0.9 }, no: "2" },
        ]);
        expect(merged).toHaveLength(2);
        expect(merged[0].groupStem).toBeUndefined();
    });

    it("大题标题当 GROUP（一、填空题 10 条）也照样拆成 10 条", () => {
        const entries = Array.from({ length: 10 }, (_, index) => ({
            solution: sol({ group: "一、填空题", groupStem: "一、填空题", question: `第${index + 1}小题`, answer: String(index + 1) }),
            judgement: { verdict: "correct" as const, confidence: 0.9 },
            no: String(index + 1),
        }));
        const merged = mergeByGroup(entries);
        expect(merged).toHaveLength(10);
        expect(merged[9].correctAnswer).toBe("10");
        expect(merged[0].groupStem).toBe("一、填空题");
    });
});
