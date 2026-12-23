import { describe, expect, it } from "vitest";
import { splitQuestion } from "@/lib/print/print-question-lines";

/**
 * 复习打印单题干切分：表格必须整块保留（2026-11-17 用户报告 qf6tuR 详情页有表格、打印单没有）。
 */
describe("splitQuestion · Markdown 表格", () => {
    const withTable = [
        "5.（新情境·人文景观）开封市清明上河园景区是中原地区最大的仿宋古建筑群。12位老师带领150名学生去该景区游玩，买门票一共要花多少钱？（5分）",
        "",
        "| 票种 | 价格 |",
        "|------|------|",
        "| 成人票 | 120元/人 |",
        "| 学生票 | 60元/人 |",
    ].join("\n");

    it("表格整块进正文，不被拆成多行", () => {
        const { intro, subs, options } = splitQuestion(withTable);
        expect(intro).toHaveLength(2);
        expect(intro[1]).toBe("| 票种 | 价格 |\n|------|------|\n| 成人票 | 120元/人 |\n| 学生票 | 60元/人 |");
        expect(subs).toHaveLength(0);
        expect(options).toHaveLength(0);
    });

    it("表格行不会被当成选项或小题", () => {
        const { intro, subs, options } = splitQuestion(withTable);
        expect(options.some((line) => line.startsWith("|"))).toBe(false);
        expect(subs.some((sub) => sub.text.startsWith("|"))).toBe(false);
        expect(intro.filter((line) => line.includes("\n")).length).toBe(1);
    });

    it("对齐写法（:--- / ---:）同样识别，表格后可继续普通行", () => {
        const text = [
            "题干一句话。",
            "| 项目 | 数值 |",
            "| :--- | ---: |",
            "| 甲 | 1 |",
            "做题要求：写出过程。",
        ].join("\n");
        const { intro } = splitQuestion(text);
        expect(intro[0]).toBe("题干一句话。");
        expect(intro[1]).toBe("| 项目 | 数值 |\n| :--- | ---: |\n| 甲 | 1 |");
        expect(intro[2]).toBe("做题要求：写出过程。");
    });

    it("普通题干仍按原规则进正文", () => {
        const { intro, subs } = splitQuestion("1. 直接写出得数。\n(1) $72\\times40=$ ____");
        // 行首编号统一转全角，避开 Markdown 有序列表（题号会独占一行 + 整段缩进）
        expect(intro[0]).toBe("1．直接写出得数。");
        expect(subs).toEqual([{ text: "(1) $72\\times40=$ ＿＿＿＿", options: [] }]);
    });
});
/**
 * 2026-11-19 用户报告：复习单打印时选项跑到题干前面（wQAxdG、6iS6eY）。
 * 根因：含 ____ 的题干被误判成「小题」，而小题渲染在选项之后。
 * 规则：有选项时，选项之前的「小题」一律并回题干。
 */
describe("splitQuestion · 选项之前的行不能算小题", () => {
    it("含 ____ 的题干排在小题位后要归位", () => {
        const text = [
            "3. 呼吸为消化提供（____），消化为呼吸器官提供（____）。",
            "",
            "A. 氧气",
            "",
            "B. 二氧化碳",
            "",
            "C. 营养",
        ].join("\n");
        const { intro, subs, options } = splitQuestion(text);
        expect(options).toHaveLength(3);
        expect(subs).toHaveLength(0);
        expect(intro[0]).toContain("呼吸为消化提供");
    });

    it("题干与选项同一行时仍然先题干后选项", () => {
        const text = [
            "1枚1元硬币重约6 g，照这样计算，1亿枚1元硬币重约（____）。（选择最合适的答案）",
            "",
            "A. 600 t",
            "B. 6000 t",
            "C. 6000000 kg",
            "D. 600000000 g",
        ].join("\n");
        const { intro, subs, options } = splitQuestion(text);
        expect(options).toHaveLength(4);
        expect(subs).toHaveLength(0);
        expect(intro[0]).toContain("1枚1元硬币");
    });
});
/**
 * 2026-11-19 用户报告：物理题一行能放下，打印出来变两行（nVmMTt）。
 * 根因是 OCR 在句中插了换行，末尾只有「（____）。」这种极短片段。
 */
describe("splitQuestion · 句中断行要并回一行", () => {
    it("极短尾行并回上一行", () => {
        const text = [
            "9. 多次使用自制打气筒后，塑料瓶易变形，可行的改进方法是",
            "（____）。",
            "A. 换更软的塑料瓶",
            "B. 用更软的气球皮",
            "C. 在瓶身上缠胶带",
        ].join("\n");
        const { intro, options } = splitQuestion(text);
        expect(options).toHaveLength(3);
        expect(intro).toHaveLength(1);
        // 填空横线在 cleanStemText 里统一转全角 ＿（半角 _ 会被 Markdown 当强调吃掉）
        expect(intro[0]).toContain("可行的改进方法是（＿＿＿＿）。");
    });

    it("正常分段不合并", () => {
        const text = ["一、选择题", "1. 下面说法正确的是"].join("\n");
        const { intro } = splitQuestion(text);
        expect(intro).toHaveLength(2);
    });
});
