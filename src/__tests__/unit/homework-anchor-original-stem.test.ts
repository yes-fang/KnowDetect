import { describe, it, expect } from "vitest";
import { anchorCandidatesOf, findTextAnchor, findTextAnchorMulti } from "@/lib/import/homework-split";

/**
 * 回归（2026-12-18，PS 拼接数学页 2480×7087 复测）
 *
 * 根因：锚点拿 solution.question 开头 60 字去 OCR 卡行，而题干被模型写进 MATERIAL / GROUP_STEM，
 * question 开头是「图/材料说明」或只剩 (1)(2)：
 *   - 应用题框从「24÷8=3」算式起、漏掉「一块长方形绿地」题干；
 *   - 第 8 题题干被锚进上一条框、选项另起一框。
 * 实测同一张图两次跑，模型把题干放的字段还不一样（一次 GROUP_STEM、一次 MATERIAL）。
 * 修法：groupStem / material / question 三处都当候选各卡一遍，取最早命中的那一行当框顶。
 */

type L = { text: string; x: number; y: number; w: number; h: number };
const line = (y: number, text: string, x = 0.1, w = 0.3): L => ({ text, x, y, w, h: 0.02 });

/** 本图 OCR（:8805 实测行，y 为 0-1 归一化） */
const OCR: L[] = [
    line(0.0101, "用4颗珠子在计数器上拨出20010，如果只移动一颗珠子，使移动后的数大"),
    line(0.0731, "古时候，人们通过在绳子上打结来记录数量，", 0.106, 0.456),
    line(0.2611, "一个数省略亿位后面的尾数是3亿，这个数不可能在", 0.116, 0.619),
    line(0.3387, "A.a和b", 0.111, 0.122),
    line(0.3392, "B.a和c", 0.331, 0.122),
    line(0.3891, "页（A）中的虚线框可以表示", 0.582, 0.311),
    line(0.3906, "一个数省略万位后面的尾数是80万，下面选项", 0.116, 0.481),
    line(0.4103, "这个数的范围。", 0.069, 0.152),
    line(0.4491, "78万79万80万81万82万", 0.144, 0.325),
    line(0.4924, "78万79万80万81万82万", 0.145, 0.320),
    line(0.5418, "块长方形绿地的面积是320m²（如下图），若长不变，宽增加到", 0.128, 0.796),
    line(0.5741, "24m，则扩大后绿地面积比原来增加了多少平方米？（6分）", 0.103, 0.716),
    line(0.6139, "小温这样算：", 0.117, 0.155),
    line(0.6462, "24÷8=33-1=2320X2=640（m²", 0.115, 0.475),
    line(0.7137, "（填“正确”或“错误”）。（1分）", 0.149, 0.356),
    line(0.7450, "（2）请换一种方法解决这个问题。（5分）", 0.108, 0.480),
    line(0.8609, "5.周末，乐乐去参加绘画兴趣班，兴趣班下年2：00开始，4：30结束。开始时钟", 0.009, 0.867),
];

// 应用题合并题（变体 A：模型把真题干放 GROUP_STEM，MATERIAL 是图形说明）
const APP_STEM = "一块长方形绿地的面积是 320 m²（如下图），若长不变，宽增加到 24 m，则扩大后绿地面积比原来增加了多少平方米？（6 分）";
const APP_PROBLEM = "（1）上面是小温解决问题的过程：你认为他的解法正确吗？（　）（填“正确”或“错误”）。（1 分）\n（2）请换一种方法解决这个问题。（5 分）";
const APP_MATERIAL_DESC = "横放的题文材料：长方形绿地示意图，宽 8 m，面积 320 m²；小题（1）中给出小温的解法：24÷8=3，3-1=2，320×2=640(m²)。";

// 应用题合并题（变体 B：模型把题干放 MATERIAL，PROBLEM_TEXT 只剩 (1)(2)）
const APP_MATERIAL_STEM = "一块长方形绿地面积是320m²（如下图），图中标出宽8 m，长方形内标注320 m²。";

// 第 8 题（带图单题：MATERIAL 是数轴图形说明，PROBLEM_TEXT 是真题干+选项）
const Q8_PROBLEM = "个数省略万位后面的尾数是 80 万，下面选项（　）中的虚线框可以表示这个数的范围。\nA. 数轴上 79万 至 81万 之间的虚线框\nB. 数轴上 80万 至 81万 之间的虚线框\nC. 数轴上 79.5万 至 80.5万 之间的虚线框\nD. 数轴上 79.5万 至 80万 之间的虚线框";
const Q8_MATERIAL_DESC = "数轴：标有 78万、79万、80万、81万、82万，每两万之间等分刻度；各选项在数轴上画出虚线框表示数的范围。";

describe("homework-split 锚点：原始题干多候选卡行（取最早命中）", () => {
    it("应用题（变体A：题干在 GROUP_STEM）→ 卡到题干首行 0.5418", () => {
        const cands = anchorCandidatesOf({ groupStem: APP_STEM, material: APP_MATERIAL_DESC, question: APP_PROBLEM });
        const anchor = findTextAnchorMulti(cands, OCR, 0.64, new Set());
        expect(anchor).not.toBeNull();
        expect(anchor!.top).toBeGreaterThan(0.50);
        expect(anchor!.top).toBeLessThan(0.56);
    });

    it("应用题（变体B：题干在 MATERIAL、question 只剩 (1)(2)）→ 仍卡到题干首行 0.5418", () => {
        const cands = anchorCandidatesOf({ material: APP_MATERIAL_STEM, question: APP_PROBLEM });
        const anchor = findTextAnchorMulti(cands, OCR, 0.71, new Set());
        expect(anchor).not.toBeNull();
        expect(anchor!.top).toBeGreaterThan(0.50);
        expect(anchor!.top).toBeLessThan(0.56);
    });

    it("带图第8题（MATERIAL 是说明）→ 卡到题干首行 0.3906，不落到选项行 0.4491", () => {
        const cands = anchorCandidatesOf({ material: Q8_MATERIAL_DESC, question: Q8_PROBLEM });
        const anchor = findTextAnchorMulti(cands, OCR, 0.44, new Set());
        expect(anchor).not.toBeNull();
        expect(anchor!.top).toBeGreaterThan(0.36);
        expect(anchor!.top).toBeLessThan(0.42);
    });

    it("负向对照：只看 question（(1)(2) 文本）→ 落到 0.7137 那一块，复现原 bug", () => {
        const anchor = findTextAnchor(APP_PROBLEM, OCR, 0.71, new Set());
        expect(anchor).not.toBeNull();
        expect(anchor!.top).toBeGreaterThan(0.68);
    });

    it("负向对照：第8题拿 MATERIAL 说明当唯一文本 → 锚到选项行（≥0.42）", () => {
        const anchor = findTextAnchor(`${Q8_MATERIAL_DESC}\n${Q8_PROBLEM}`, OCR, 0.44, new Set());
        expect(anchor).not.toBeNull();
        expect(anchor!.top).toBeGreaterThan(0.42);
    });
});
