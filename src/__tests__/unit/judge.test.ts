import { describe, expect, it } from "vitest";
import { judgeAnswer, normalizeAnswerForCompare } from "@/lib/review/judge";

describe("judgeAnswer 规则层", () => {
    it("标准答案带加粗与「即应选」总结，学生只写结论 → 判对（不再因 80 字上限放弃比对）", () => {
        const answer = "(1) 闷(**mēn**)唱\n(2) 薄(**bó**)雾\n(3) 霎(**shà**)时\n(4) 薄(**báo**)纸\n\n即应选：mēn、bó、shà、báo。";
        const judged = judgeAnswer(answer, "mēn/bó/shà/báo");
        expect(judged.correct).toBe(true);
        expect(judged.uncertain).toBe(false);
        expect(judged.needsSemantic).toBeFalsy();
    });

    it("各小问逐项比对：排版不同但每项一致 → 判对", () => {
        const answer = "1. 12\n2. 30\n3. 45";
        const judged = judgeAnswer(answer, "12/30/45");
        expect(judged.correct).toBe(true);
    });

    it("解答题结论数值一致（多「约」、乘数顺序不同）→ 判对", () => {
        const answer = "468÷3=156 156×31=4836 答：约4836千瓦时";
        const judged = judgeAnswer(answer, "468÷3=156 31×156=4836 答：4836千瓦时");
        expect(judged.correct).toBe(true);
    });

    it("短答案字面不一致 → 直接判错，不进 AI", () => {
        const judged = judgeAnswer("A", "B");
        expect(judged.correct).toBe(false);
        expect(judged.uncertain).toBe(false);
        expect(judged.needsSemantic).toBeFalsy();
    });

    it("T/F 串：学生 T/T/T/F/T 对标准 T/T/F/F/F → 判错（数据修正后会变对）", () => {
        const judged = judgeAnswer("1. T\n2. T\n3. F\n4. F\n5. F", "T/T/T/F/T");
        expect(judged.correct).toBe(false);
        expect(judged.needsSemantic).toBeFalsy();
    });

    it("阅读题长答案不一致 → 交给 AI 判句意（needsSemantic）", () => {
        const answer = "起因：天空有十二个太阳同时照射大地，气候炎热，草木枯焦，人们苦不堪言，二郎神决心捉拿太阳为民除害。经过：二郎神担起两座山追赶太阳，摔死了十个太阳。结果：最后一个太阳早出晚归，有规律地照耀世界。";
        const student = "答：起因：天空有十二个太阳同时照射大地，炎热无比。经过：二郎神看见了，摔死了十个太阳，还有一个太阳被吓的跳进海里。结果：只留下了一个太阳照亮大地，钻进海里的变成了月亮。";
        const judged = judgeAnswer(answer, student);
        expect(judged.correct).toBe(false);
        expect(judged.uncertain).toBe(true);
        expect(judged.needsSemantic).toBe(true);
    });

    it("学生只写选项字母，标准答案带选项原文 → 判对", () => {
        const judged = judgeAnswer("C. Let's read together", "C");
        expect(judged.correct).toBe(true);
    });

    it("选项序列 C/A/B/D 对标准 1. C 2. A 3. B 4. D → 判对；顺序不同 → 判错", () => {
        expect(judgeAnswer("1. C 2. A 3. B 4. D", "C/A/B/D").correct).toBe(true);
        const wrong = judgeAnswer("1. C 2. D 3. B 4. A", "C/A/B/D");
        expect(wrong.correct).toBe(false);
        expect(wrong.reason).toContain("选项序列");
    });

    it("判断题带编号的标准答案 T/F 序列逐项比对", () => {
        expect(judgeAnswer("1. F 2. F 3. F 4. F 5. T", "F/F/F/F/T").correct).toBe(true);
        const wrong = judgeAnswer("1. F 2. F 3. F 4. T", "F/F/F/F/T");
        expect(wrong.correct).toBe(false);
        expect(wrong.reason).toContain("判断符号");
    });

    it("没读到作答 → 存疑", () => {
        const judged = judgeAnswer("A", "");
        expect(judged.uncertain).toBe(true);
        expect(judged.reason).toContain("没读到作答");
    });

    it("归一化会去掉 markdown 与顿号分隔", () => {
        expect(normalizeAnswerForCompare("**mēn**、bó")).toBe("mēn/bó");
    });
});