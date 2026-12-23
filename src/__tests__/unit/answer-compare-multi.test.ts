import { describe, expect, it } from "vitest";
import { compareAnswers } from "@/lib/answer-compare";

describe("compareAnswers 多空数值比对", () => {
    it("两空数值：第一空错→判错（150°；150° vs 60°；150°）", () => {
        const result = compareAnswers("60°；150°", "150°；150°", "上午10时整，钟面上时针与分针所成的较小角是（　）°；下午5时整…");
        expect(result.verdict).toBe("wrong");
    });

    it("两空数值全对→判对", () => {
        expect(compareAnswers("60°；150°", "60°；150°").verdict).toBe("correct");
    });

    it("三空数值按顺序比较", () => {
        expect(compareAnswers("3；4；5", "3，4，5").verdict).toBe("correct");
        expect(compareAnswers("3；4；5", "3，4，6").verdict).toBe("wrong");
    });

    it("单位写法差异不误判", () => {
        expect(compareAnswers("60°；150°", "60度；150度").verdict).toBe("correct");
    });

    it("学生答案带括号：（）° 也能逐空比", () => {
        expect(compareAnswers("60°；150°", "（150）°；（150）°").verdict).toBe("wrong");
        expect(compareAnswers("60°；150°", "（60）°；（150）°").verdict).toBe("correct");
    });

    it("选择题字母不同→判错", () => {
        expect(compareAnswers("A", "C").verdict).toBe("wrong");
        expect(compareAnswers("B", "b").verdict).toBe("correct");
        expect(compareAnswers("AC", "A,C").verdict).toBe("correct");
    });

    it("空的个数不一致时不硬判错", () => {
        expect(compareAnswers("60°；150°", "60°").verdict).toBe("unknown");
    });

    it("看拼音写词语：学生写（A）（B）… 连写，错一字→整题判错，全对→判对", () => {
        const answer = "默默；干脆；训练；离开；惩处；激动；燃烧；严肃";
        const right = "（默默）（干脆）（训练）（离开）\n（惩处）（激动）（燃烧）（严肃）";
        const wrong = "（默默）（干脆）（训练）（离开）\n（惩处）（激动）（燃烧）（严诉）";
        expect(compareAnswers(answer, right, "看拼音，写词语。", "ordered").verdict).toBe("correct");
        expect(compareAnswers(answer, wrong, "看拼音，写词语。", "ordered").verdict).toBe("wrong");
    });
});
