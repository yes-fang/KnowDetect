import { describe, expect, it } from "vitest";
import { answerPieces, blankWidthFor, sizeBlanksByAnswer, splitBySubQuestion } from "@/lib/question/answer-blanks";
import { cleanStemText } from "@/lib/question/stem-text";

/**
 * 2026-11-20 用户定的规则（逐条都有真实错题对应）：
 *   ① 按小问号对齐答案；② 独占一行的空 = 整行书写区；③ 行内空 = 字数 × 1.15，上限 44；
 *   ④ 答案是选项符号（A/B/C/D）→ 括号里留白「（　　）」，不画横线；
 *   ⑤ 「请用“____”画出…」是划线指令标记，固定短横线；
 *   ⑥ 答案与空位数对不上时不动原横线。
 */
describe("splitBySubQuestion", () => {
    it("按（1）（2）（3）切块并保留导语", () => {
        const blocks = splitBySubQuestion("导语一句话。（1）第一问（2）第二问");
        expect(blocks.map((b) => b.label)).toEqual([null, "1", "2"]);
        expect(blocks[1].body).toBe("第一问");
    });
});

describe("answerPieces · 清洗答案", () => {
    it("去掉小问编号与「或」备选（kRS7VR）", () => {
        expect(answerPieces("（1）眺望；葱绿（或苍翠）；模模糊糊（或影影绰绰）。")).toEqual(["眺望", "葱绿", "模模糊糊"]);
    });

    it("序号题只留序号（QJNeZD）", () => {
        expect(answerPieces("（1）①　（2）②　（3）③")).toEqual(["①", "②", "③"]);
    });
});

describe("blankWidthFor · 只多 10~20%", () => {
    it("常见长度", () => {
        expect(blankWidthFor("眺望")).toBe(4);
        expect(blankWidthFor("模模糊糊")).toBe(5);
        expect(blankWidthFor("里来雁门开")).toBe(6);
        expect(blankWidthFor("东边水天相接的地方出现了一条白线")).toBe(18);
    });

    it("上限 44", () => {
        expect(blankWidthFor("很长".repeat(40))).toBe(44);
    });
});

describe("sizeBlanksByAnswer · 真实错题", () => {
    it("kRS7VR：三个近义词各按词长给线", () => {
        const q = "（1）写出下列词语的近义词。\n远眺——（____）\n葱郁——（____）\n隐隐约约——（____）";
        const answer = "（1）眺望；葱绿（或苍翠）；模模糊糊（或影影绰绰）。";
        expect(sizeBlanksByAnswer(q, answer)).toBe(
            "（1）写出下列词语的近义词。\n远眺——（＿＿＿＿）\n葱郁——（＿＿＿＿）\n隐隐约约——（＿＿＿＿＿）",
        );
    });

    it("QJNeZD：填序号不需要横线（2026-11-20 用户改口：填选项/序号只留空白）", () => {
        const q = "（1）孩子们簇拥着乐队走进少年宫。（____）\n（2）花团锦簇。（____）\n（3）一簇菊花。（____）";
        const answer = "（1）①　（2）②　（3）③";
        expect(sizeBlanksByAnswer(q, answer)).toBe(
            "（1）孩子们簇拥着乐队走进少年宫。（　　）\n（2）花团锦簇。（　　）\n（3）一簇菊花。（　　）",
        );
    });

    it("PJvP9h：无小问编号，答案逐行对应", () => {
        expect(sizeBlanksByAnswer("①立了秋，____。\n②二八月，____，乱穿衣。", "把扇丢\n乱穿衣")).toBe(
            "①立了秋，＿＿＿＿。\n②二八月，＿＿＿＿，乱穿衣。",
        );
    });

    it("wQAxdG：答案是选项符号 → 括号留白不画横线", () => {
        const q = "3. 呼吸为消化提供（____），消化为呼吸器官提供（____）。";
        const answer = "呼吸为消化提供（A. 氧气），消化为呼吸器官提供（C. 营养）。";
        expect(sizeBlanksByAnswer(q, answer)).toBe("3. 呼吸为消化提供（　　），消化为呼吸器官提供（　　）。");
    });

    it("boP9Mr：书写区按答案给行数 + 划线指令不打长", () => {
        const q =
            "（1）概括起因、经过和结果。\n____\n（2）“苦不堪言”的意思是 _____________________________ 请用“____”画出描写人们“苦不堪言”的句子。\n（3）体会到____。";
        const answer =
            "（1）起因：天空有十二个太阳同时照射大地，气候炎热，草木枯焦，人们苦不堪言，二郎神决心捉拿太阳为民除害。经过：二郎神担起两座山追赶太阳，摔死了十个太阳。结果：最后一个太阳早出晚归。\n（2）痛苦得无法用言语表达（形容痛苦到了极点）。画出句子：天空有十二个太阳同时照射大地。\n（3）体会到他英勇无畏、为民除害、机智聪慧的英雄形象。";
        const out = sizeBlanksByAnswer(q, answer);
        const lines = out.split("\n");

        // （1）书写区：答案 150 字左右 → 3 行书写线（渲染层按满宽显示）
        const writing = lines.filter((line) => /^＿+$/.test(line));
        expect(writing.length).toBe(3);

        // （2）划线指令里的横线保持短标记，不被答案撑长
        expect(out).toContain("请用“＿＿”画出");

        // （2）作答横线按「痛苦得无法用言语表达」给长度
        const widths = (lines.find((line) => line.includes("的意思是")) ?? "").match(/＿+/g) ?? [];
        const first = (widths[0] ?? "").length;
        // 答案去掉「（形容痛苦到了极点）」补充后 10 字 → 12 格
        expect(first).toBeGreaterThanOrEqual(10);
        expect(first).toBeLessThanOrEqual(20);
    });

    it("So6fP2：答案里的「（注：…）」不算进书写行数", () => {
        const q = "（1）“被”字句：自古以来，中国人把尊师重道放在首位。\n____\n（2）“把”字句：小猫把妈妈心爱的花瓶打碎了。\n____";
        const answer =
            "（1）自古以来，尊师重道被中国人放在首位。\n（2）妈妈心爱的花瓶被小猫打碎了。（注：原句已是“把”字句，若题目要求写出对应的“被”字句即为该答案；若原题本意为改为“把”字句，则原句无误。）";
        const out = sizeBlanksByAnswer(q, answer);
        const writing = out.split("\n").filter((line) => /^＿+$/.test(line));
        // 两小题各 1 行，不会因为「（注：…）」把第二小题撑成 2 行
        expect(writing.length).toBe(2);
        // 书写线前后要有空行，否则 Markdown 会把它并入题干段落、渲染成深色窄文字线
        expect(out).toContain("\n\n＿");
    });

    it("So6fP2 真实链路：cleanStemText 把横线转全角后，仍要按答案撑满宽", () => {
        /* 2026-11-28 回归：打印链路是 cleanStemText → sizeBlanksByAnswer。
           cleanStemText 会把半角 __ 换成全角 ＿（防 Markdown 吃成加粗），
           而判据若仍只认半角，整段逻辑会被跳过，横线停在 4 个字符（用户看到的"横线很短"）。
           这里必须走真实顺序，不能只测半角输入。 */
        const q = "第7题\n把字句、被字句\n(1)“被”字句：自古以来，中国人把尊师重道放在首位。\n____\n(2)“把”字句：小猫把妈妈心爱的花瓶打碎了。\n____";
        const a = "（1）自古以来，尊师重道被中国人放在首位。\n（2）妈妈心爱的花瓶被小猫打碎了。（注：原句已是“把”字句。）";
        const out = sizeBlanksByAnswer(cleanStemText(q), a);
        const writing = out.split("\n").filter((line) => /^＿+$/.test(line));
        // 两小题各一条书写线，且每条都是满宽（40 格），不是原来的 4 格
        expect(writing.length).toBe(2);
        for (const line of writing) expect(Array.from(line).length).toBe(40);
    });

    it("答案与空位数量对不上时不动原横线", () => {
        const q = "1.肺是人体重要的器官,位于人体的( )\n3.写出两个方法:\n① ____ ;② ____";
        const answer = "1. B（胸部）\n2. B（肺活量）\n3. 示例：①经常开窗通风；②坚持体育锻炼。";
        expect(sizeBlanksByAnswer(q, answer)).toContain("① ____ ;② ____");
    });

    it("没有答案时原样返回", () => {
        expect(sizeBlanksByAnswer("①立了秋，____。", "")).toBe("①立了秋，____。");
    });
});
