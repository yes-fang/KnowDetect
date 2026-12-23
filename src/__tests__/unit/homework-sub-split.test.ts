import { describe, expect, it } from "vitest";
import { splitMergedSolution, splitCalculationList, splitMergedSolutions } from "@/lib/homework/sub-split";
import type { MarkdownSolution } from "@/lib/ai/homework-solve";

const base: MarkdownSolution = {
    no: "第3题",
    question: "",
    answer: "",
    explanation: "",
    studentAnswer: "",
    top: 100,
    bottom: 700,
};

describe("splitMergedSolution（合并小题强拆）", () => {
    it("真实样例1：四小题合并 → 拆成 4 条，答案逐条对应", () => {
        const solution: MarkdownSolution = {
            ...base,
            question:
                "（1）10个一亿是（____），（____）个十亿是一百亿。\n（2）3978408000是（____）位数，它的最高位是（____）位，“9”在（____）位上。\n（3）由21个亿、321个万、4321个一组成的数是（____）。\n（4）在读40500308000时，需要读出（____）个零；在读4050030800时，需要读出（____）个零。",
            answer: "十亿；10\n十；十亿；千万\n213214321（分级写作：21 0321 4321）\n2；2",
            top: 100,
            bottom: 500,
        };
        const parts = splitMergedSolution(solution);
        expect(parts).not.toBeNull();
        expect(parts!).toHaveLength(4);
        expect(parts![0].question).toContain("10个一亿");
        expect(parts![3].question).toContain("4050030800");
        expect(parts![1].answer).toContain("千万");
        // 纵向区间按条数均分
        expect(parts![0].top).toBe(100);
        expect(parts![3].bottom).toBe(500);
    });

    it("真实样例2：算盘题（有小标题前言）+ 连一连 → 拆成 3 条，前言进 groupStem", () => {
        const solution: MarkdownSolution = {
            ...base,
            question:
                "第一幅算盘：上图各档从高位到低位表示一个数，要求写出；第二幅算盘：下图各档表示一个数，要求读出。\n\n（1）写出或读出下面算盘上表示的数。\n写作：____________\n读作：____________\n（2）下面各数中的“8”分别表示多少？连一连。\n左列：580004900　87500070000　54800002000\n（3）读下列各数时，分别需要读出几个零？连一连。\n左列：708600800　7086008000　780000800",
            answer:
                "写作：9150915000；读作：一百九十一亿五千万六千\n580004900—8个千万；87500070000—8个千亿；54800002000—8个十亿\n708600800—读两个零；7086008000—读一个零；780000800—一个零也不读",
        };
        const parts = splitMergedSolution(solution);
        expect(parts).not.toBeNull();
        expect(parts!).toHaveLength(3);
        expect(parts![0].groupStem).toContain("第一幅算盘");
        expect(parts![1].question).toContain("连一连");
    });

    it("反例：正文里引用「见第(1)题」不触发拆分", () => {
        const solution: MarkdownSolution = {
            ...base,
            question: "小明做错了见第(1)题的答案，请重新写出这个数。",
            answer: "123",
        };
        expect(splitMergedSolution(solution)).toBeNull();
    });

    it("反例：答案条数对不上 → 不拆（宁可不拆也不乱拆）", () => {
        const solution: MarkdownSolution = {
            ...base,
            question: "（1）写出这个数。\n（2）读出这个数。",
            answer: "只有一个答案",
        };
        expect(splitMergedSolution(solution)).toBeNull();
    });

    it("答案行数多于小题数（小题内多空）→ 多出的行并入第一条", () => {
        const solution: MarkdownSolution = {
            ...base,
            question:
                "第一幅算盘：图注说明。\n\n（1）写出或读出下面算盘上表示的数。\n（2）下面各数中的“8”分别表示多少？连一连。\n（3）读下列各数时，分别需要读出几个零？连一连。",
            answer:
                "写作：9150915000\n读作：一百九十一亿五千万六千\n580004900—8个千万\n708600800—读两个零",
        };
        const parts = splitMergedSolution(solution);
        expect(parts).not.toBeNull();
        expect(parts!).toHaveLength(3);
        expect(parts![0].answer).toContain("写作：9150915000");
        expect(parts![0].answer).toContain("读作：一百九十一亿");
        expect(parts![2].answer).toContain("708600800");
    });
});
describe("splitCalculationList（口算/竖式整栏拆成一条一算式）", () => {
    it("真实样例：12 个口算 → 12 条，答案逐条对应", () => {
        const solution: MarkdownSolution = {
            ...base,
            no: "三",
            group: "三、计算",
            question:
                "直接写出得数。\n72÷6=____　32×70=____　500×80=____　44×200=____　520×40=____　404×79≈____\n450-80=____　142×30=____　120×80=____　160×9=____　240×50=____　189×32≈____",
            answer: "12；2240；40000；8800；20800；32000；370；4260；9600；1440；12000；5700",
            studentAnswer: "12 2240 40000 8800 20800 32000 370 4260 9600 1440 12000 5700",
        };
        const parts = splitCalculationList(solution);
        expect(parts).not.toBeNull();
        expect(parts!).toHaveLength(12);
        expect(parts![0].question).toBe("72÷6=____");
        expect(parts![0].answer).toBe("12");
        expect(parts![11].question).toBe("189×32≈____");
        expect(parts![11].answer).toBe("5700");
        // 区间按条数均分，首尾相接
        expect(parts![0].top).toBe(100);
        expect(parts![11].bottom).toBe(700);
        expect(parts![1].top).toBe(parts![0].bottom);
    });

    it("答案条数与算式数不一致时不动（宁可不拆，也不乱配）", () => {
        const solution: MarkdownSolution = {
            ...base,
            question: "72÷6=____　32×70=____　500×80=____",
            answer: "12；2240",
        };
        expect(splitCalculationList(solution)).toBeNull();
    });

    it("应用题里出现算式但答案不是数值列表时不拆", () => {
        const solution: MarkdownSolution = {
            ...base,
            question: "一本书 32 页，298 人每人一本，至少准备多少张纸？298×32≈____，300×32=____",
            answer: "选小吉的方法，把 298 看作 300",
        };
        expect(splitCalculationList(solution)).toBeNull();
    });

    it("splitMergedSolutions 自动对整页做两类拆分", () => {
        const solutions: MarkdownSolution[] = [
            { ...base, no: "三", question: "72÷6=____　32×70=____", answer: "12；2240" },
            { ...base, no: "四", question: "（1）求这个图形的面积是多少\n（2）求这个图形的周长是多少", answer: "320\n80" },
        ];
        const out = splitMergedSolutions(solutions);
        expect(out.length).toBe(4);
    });
});
