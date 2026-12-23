import { describe, expect, it } from "vitest";
import { splitStudentAnswerFromQuestionText } from "@/lib/import/student-answer-split";

describe("splitStudentAnswerFromQuestionText", () => {
    it("剥掉题干末尾的「学生作答：…」（真实样本 rujz6D）", () => {
        const raw = "上午10时整，钟面上时针与分针所成的较小角是（　）°；下午5时整，钟面上时针与分针所成的较小角是（　）°。\n学生作答：（150）°；（150）°。";
        const { questionText, studentAnswer } = splitStudentAnswerFromQuestionText(raw);
        expect(questionText).toBe("上午10时整，钟面上时针与分针所成的较小角是（　）°；下午5时整，钟面上时针与分针所成的较小角是（　）°。");
        expect(studentAnswer).toBe("（150）°；（150）°。");
    });

    it("标记行后面还有多行时整段都算作答", () => {
        const raw = "计算：\n1+1=\n学生作答：\n2\n（写得很乱）";
        const { questionText, studentAnswer } = splitStudentAnswerFromQuestionText(raw);
        expect(questionText).toBe("计算：\n1+1=");
        expect(studentAnswer).toContain("2");
        expect(studentAnswer).toContain("写得很乱");
    });

    it("没有标记时原样返回", () => {
        const raw = "这道题要求写出你的作答思路。";
        expect(splitStudentAnswerFromQuestionText(raw)).toEqual({ questionText: raw, studentAnswer: null });
    });

    it("标记后面没内容时不剥（避免把题干切坏）", () => {
        const raw = "题干\n学生作答：";
        expect(splitStudentAnswerFromQuestionText(raw).studentAnswer).toBeNull();
    });

    it("整段都是作答时原样返回，交给人工处理", () => {
        const raw = "学生作答：（150）°";
        const result = splitStudentAnswerFromQuestionText(raw);
        expect(result.questionText).toBe(raw);
        expect(result.studentAnswer).toBeNull();
    });

    it("题干里正常出现的「作答」二字不误伤", () => {
        const raw = "请根据要求作答：把答案写在横线上。";
        expect(splitStudentAnswerFromQuestionText(raw).studentAnswer).toBeNull();
    });
});