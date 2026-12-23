import { describe, expect, it } from "vitest";
import { applyArithmeticCheck, extractArithmetic, matchesArithmetic } from "@/lib/homework/arith-check";
import { isCleanBankAnswer, pickBankAnswer, bigNumbers } from "@/lib/homework/bank-answer-match";

describe("extractArithmetic — 只认纯算式题", () => {
    it("全角/半角运算符与等号、填空横线都能认", () => {
        expect(extractArithmetic("72+49=____")?.value).toBe(121);
        expect(extractArithmetic("450−80＝____")?.value).toBe(370);
        expect(extractArithmetic("209×57＝____")?.value).toBe(11913);
        expect(extractArithmetic("3608－183=____")?.value).toBe(3425);
        expect(extractArithmetic("720÷8=____")?.value).toBe(90);
    });

    it("除不尽 / 除零 / 带前后文字 → 不认（不参与校验）", () => {
        expect(extractArithmetic("7÷3=____")?.value).toBeNull();
        expect(extractArithmetic("5÷0=____")?.value).toBeNull();
        expect(extractArithmetic("直接写出得数。72+49=____")?.value).toBeUndefined();
        expect(extractArithmetic("小明有72元，又得49元，一共多少元？")).toBeNull();
    });

    it("估算题带 ≈ 标记", () => {
        const expr = extractArithmetic("404×79≈____");
        expect(expr?.approx).toBe(true);
        expect(expr?.value).toBe(31916);
    });
});

describe("matchesArithmetic — 判定容差", () => {
    it("精确题必须完全相等", () => {
        const expr = extractArithmetic("72+49=____")!;
        expect(matchesArithmetic(expr, "121")).toBe(true);
        expect(matchesArithmetic(expr, "121箱")).toBe(true);
        expect(matchesArithmetic(expr, "122")).toBe(false);
        expect(matchesArithmetic(expr, "")).toBeNull();
    });

    it("估算题允许 10% 容差，离谱答案仍判错", () => {
        const expr = extractArithmetic("404×79≈____")!;
        expect(matchesArithmetic(expr, "≈32000")).toBe(true);
        expect(matchesArithmetic(expr, "≈4910（改5860）")).toBe(false);
        expect(matchesArithmetic(expr, "约 30000")).toBe(true);
    });
});

describe("applyArithmeticCheck — 纠正模型答案并按学生作答重判", () => {
    it("模型答案错 → 改成算式结果；学生答对 → 判对（抓漏判）", () => {
        const items = [
            {
                question: "72+49=____",
                correctAnswer: "49", // 模型算错
                studentAnswer: "121",
                verdict: "wrong" as string,
                type: "objective",
                analysis: "",
            },
        ];
        expect(applyArithmeticCheck(items)).toBe(1);
        expect(items[0].correctAnswer).toBe("121");
        expect(items[0].verdict).toBe("correct");
        expect(items[0].analysis).toContain("算式校验");
    });

    it("模型把对的判成错：学生写错 → 判错（学生答错时不冤）", () => {
        const items = [
            { question: "44×200＝____", correctAnswer: "8800", studentAnswer: "6600", verdict: "correct" as string, type: "objective", analysis: "" },
        ];
        applyArithmeticCheck(items);
        expect(items[0].verdict).toBe("wrong");
        expect(items[0].correctAnswer).toBe("8800");
    });

    it("非算式题（应用题/选择）一律不动", () => {
        const items = [
            { question: "小明买3份套餐，共有几种买法？A.2 B.3 C.4", correctAnswer: "B", studentAnswer: "A", verdict: "wrong" as string, type: "objective", analysis: "" },
        ];
        expect(applyArithmeticCheck(items)).toBe(0);
        expect(items[0].verdict).toBe("wrong");
    });
});

describe("pickBankAnswer — 题库撞库纯匹配", () => {
    const candidates = [
        { id: "q1", questionText: "右图有（___）个平行四边形，有（___）个梯形。", groupStem: "", answerText: "2；6" },
        { id: "q2", questionText: "批发部上午售出187箱冰棍，比下午售出的多14箱，批发部今天一共售出（___）箱。", groupStem: "", answerText: "360" },
        { id: "q3", questionText: "已知 A×□=432，那么（A×2）×□=（___）。", groupStem: "", answerText: "864" },
    ];

    it("题干一致（填空横线长短不同）能命中", () => {
        const hit = pickBankAnswer("右图有（____）个平行四边形，有（____）个梯形。", candidates);
        expect(hit?.answer).toBe("2；6");
    });

    it("数字不同的近似题不命中（防串题）", () => {
        const hit = pickBankAnswer("批发部上午售出187箱冰棍，比下午售出的多15箱，批发部今天一共售出（___）箱。", candidates);
        expect(hit).toBeNull();
    });

    it("答案不干净（整段解析）的候选被跳过", () => {
        expect(isCleanBankAnswer("这道题先算上午的，再算下午的……".repeat(6))).toBe(false);
        expect(isCleanBankAnswer("360")).toBe(true);
    });

    it("bigNumbers 提取 ≥2 位数字", () => {
        expect(bigNumbers("72+49 与 1404890000 和 8")).toEqual(["72", "49", "1404890000"]);
    });

});

describe("answerValue — 学生把过程写进答案时不能取错数字（2026-12-19 实测回归）", () => {
    it("293×64=18752（竖式…）→ 取等号后的 18752，不是 293", () => {
        const expr = extractArithmetic("293×64=____")!;
        expect(matchesArithmetic(expr, "293×64=18752（竖式：1172+1758=1875")).toBe(true);
    });
    it("606×50=30300（竖式606×50=30300）→ 取第一个等号后 30300", () => {
        const expr = extractArithmetic("606×50=____")!;
        expect(matchesArithmetic(expr, "606×50=30300（竖式606×50=30300）")).toBe(true);
    });
    it("≈49110 仍判错（估算容差 10%）", () => {
        const expr = extractArithmetic("404×79≈____")!;
        expect(matchesArithmetic(expr, "≈49110")).toBe(false);
    });
    it("答：一共 360 箱 → 取 360", () => {
        const expr = extractArithmetic("180+180=____")!;
        expect(matchesArithmetic(expr, "180+180=360 答：一共360箱")).toBe(true);
    });
});
