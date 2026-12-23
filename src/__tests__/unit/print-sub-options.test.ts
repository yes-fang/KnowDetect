import { describe, expect, it } from "vitest";
import { splitQuestion } from "@/lib/print/print-question-lines";

/**
 * Km37XJ（2026-12-01 用户报告）：
 *   错题本里选项在第 (1) 小题后面，打印页却跑到整题最后。
 *
 * 两个叠加的根因：
 *   ① 小题判据只认半角 `_{2,}`，cleanStemText 已把 ____ 归一成全角 ＿＿＿＿ → 小题全识别失败
 *   ② 「选项出现在第一个小题之后」时，旧代码 subsBeforeOptions 把该小题退回题干，
 *      选项又统一在题末渲染 → 顺序变成「题干 → 选项 → 小题」
 */
const KM37XJ = `第2题  小科利用气球探究空气的特征.

(1)小科用手轻轻按压吹大的气球，会有鼓鼓的感觉，这说明____。气球可以被拧成不同的形状，主要是因为____。

A.空气没有固定的形状

B.空气能占据空间

C.空气可以被压缩

(2)小科将气球放入一个完整的塑料瓶中，将气球口拉开，套在塑料瓶口。他 ____ (填“能”或“不能”)把气球吹大，原因是 ____。

(3)为了吹大瓶内的气球，小科找到了剪刀、钉子、胶带等工具，请你选择一个合适的工具，想办法帮他把球吹大：____。

(4)小科又制作了一个气球小火箭，松开气球的口后，气球小火箭会向 ____ (填“左”或“右”)运动。`;

describe("小题自带选项（Km37XJ）", () => {
    it("4 个小问全部识别，选项归属第 1 个小问", () => {
        const { intro, subs, options } = splitQuestion(KM37XJ);

        // 题干只有大题说明行
        expect(intro).toHaveLength(1);
        expect(intro[0]).toContain("气球探究空气的特征");

        // 四个小问都在
        expect(subs).toHaveLength(4);
        expect(subs[0].text).toContain("这说明");
        expect(subs[1].text).toContain("完整的塑料瓶");
        expect(subs[2].text).toContain("剪刀、钉子、胶带");
        expect(subs[3].text).toContain("气球小火箭");

        // A/B/C 跟着第 1 问，不是题级选项
        expect(subs[0].options).toEqual(["A.空气没有固定的形状", "B.空气能占据空间", "C.空气可以被压缩"]);
        expect(subs[1].options).toEqual([]);
        expect(options).toEqual([]);
    });

    it("普通选择题（题干+选项，无小问）选项仍是题级", () => {
        const text = ["3. 呼吸为消化提供（____），消化为呼吸器官提供（____）。", "", "A. 氧气", "B. 二氧化碳", "C. 营养"].join("\n");
        const { intro, subs, options } = splitQuestion(text);
        expect(subs).toHaveLength(0);
        expect(options).toHaveLength(3);
        expect(intro[0]).toContain("呼吸为消化提供");
    });

    it("选项出现在第二个小问之后时归属第二个，不影响第一个", () => {
        const text = ["(1) 第一问：____。", "(2) 第二问：____。", "A. 甲", "B. 乙", "(3) 第三问：____。"].join("\n");
        const { subs } = splitQuestion(text);
        expect(subs).toHaveLength(3);
        expect(subs[0].options).toEqual([]);
        expect(subs[1].options).toEqual(["A. 甲", "B. 乙"]);
        expect(subs[2].options).toEqual([]);
    });
});