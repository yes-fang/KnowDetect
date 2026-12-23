/**
 * 复习单批改回归用例：全部来自家长 2026-12-21~22 实际揪出的错判。
 * 改 judgeAnswer / compareAnswerParts / normalizeChoiceAnswer / 选择题规则前后，
 * 必须先跑这个文件（以及 judge.test.ts / answer-parts.test.ts），任何一条变红都不许上线。
 */
import { describe, it, expect } from "vitest";
import { judgeAnswer } from "@/lib/review/judge";
import { compareAnswerParts, countMismatch } from "@/lib/answer-parts";
import { normalizeChoiceAnswer } from "@/lib/review/choice-answer";

describe("复习单批改回归（用户实测案例）", () => {
    it("Fred 家庭 4 空（题型被标成 single_choice 也不能折叠答案）", () => {
        const q = "十一、Fred 在“我爱我家”班会上介绍家庭情况。根据介绍，完成下列任务。\n1. ____ 2. ____ 3. ____ 4. ____\nA. Mum\nB. Uncle\nC. Grandma\nD. Dad";
        const ans = "1. D (Dad)\n2. C (Grandma)\n3. A (Mum)\n4. B (Uncle)";
        expect(normalizeChoiceAnswer(q, ans, "single_choice")).toBe(ans);
        expect(judgeAnswer(ans, "D/C/A/B").correct).toBe(true);
    });

    it("呼吸为消化提供（）消化为呼吸器官提供（） 填 A/C 判对，A/B 判错", () => {
        const ans = "呼吸为消化提供（A. 氧气），消化为呼吸器官提供（C. 营养）。";
        expect(judgeAnswer(ans, "A/C").correct).toBe(true);
        expect(judgeAnswer(ans, "A/B").correct).toBe(false);
    });

    it("呼吸综合 6 空答案（填空）不被选择题归一化折掉", () => {
        const q = "为了了解更多人体呼吸的秘密……\n1. ____减少了，____和____增加了，____不变。\n2. 人体呼吸时，吸收了空气中的（ ），同时排出了体内的（ ）。\nA. 氧气\nB. 氮气\nC. 二氧化碳\n3. 由右图可知 ____";
        const ans = "1. 氧气；二氧化碳；其他气体；氮气\n2. A；C\n3. 气体交换";
        expect(normalizeChoiceAnswer(q, ans, "fill_blank")).toBe(ans);
    });

    it("选择题：学生只写字母，答案带解析/括号/小写都要判对", () => {
        expect(judgeAnswer("A（227×46=10442）", "A").correct).toBe(true);
        expect(judgeAnswer("B。烟向蜡烛方向飘动。", "B").correct).toBe(true);
        expect(judgeAnswer("c", "C").correct).toBe(true);
        expect(judgeAnswer("选A", "A").correct).toBe(true);
        expect(judgeAnswer("C。xxx", "B").correct).toBe(false);
    });

    it("选择题：答案写成文字，按题干选项归一化成字母", () => {
        const q = "6. 一个数省略亿位后面的尾数是 3 亿，这个数不可能在（ ）之间。\nA. a 和 b\nB. a 和 c\nC. b 和 c\nD. c 和 d";
        const a = normalizeChoiceAnswer(q, "不可能在 \\(b\\) 和 \\(c\\) 之间。", "single_choice");
        expect(a.startsWith("C")).toBe(true);
        expect(judgeAnswer(a, "C").correct).toBe(true);
    });

    it("多音字：即应选总结句逐空比，只圈错的空", () => {
        const ans = "(1) 闷(**mēn**)唱\n(2) 薄(**bó**)雾\n(3) 霎(**shà**)时\n(4) 薄(**báo**)纸\n\n即应选：mēn、bó、shà、báo。";
        expect(judgeAnswer(ans, "mēn/bó/shà/báo").correct).toBe(true);
        const parts = compareAnswerParts(ans, "mèn/bó/shà/bó");
        expect(parts.length).toBe(4);
        expect(countMismatch(parts)).toBe(2);
    });

    it("竖式答案逐位单字行不能被学生写单个「3」撞上判对", () => {
        const ans = "(1)竖式计算:\n49 × 37 = 1813\n4\n9\n×\n3\n7\n3\n4\n3\n1\n41\n7\n1\n8\n1\n3\n(2)竖式计算:\n205 × 58 = 11890\n2\n0\n5";
        expect(judgeAnswer(ans, "3").correct).toBe(false);
    });

    it("判断题序列：T/F 带编号的标准答案逐项比", () => {
        expect(judgeAnswer("1. F  2. F  3. F  4. F  5. T", "F/F/F/F/T").correct).toBe(true);
        const wrong = judgeAnswer("1. F  2. F  3. F  4. T", "F/F/F/F/T");
        expect(wrong.correct).toBe(false);
        expect(wrong.reason).toContain("判断符号");
    });
});
