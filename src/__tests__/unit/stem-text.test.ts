import { describe, expect, it } from "vitest";
import { cleanStemText, extractStemNumber } from "@/lib/question/stem-text";

/**
 * 2026-11-19 用户报告（A6sWUf）：
 *   ①「图示：…」这段图注文字不该出现在题干里；
 *   ②「1. 观察柱形图…」被 Markdown 当成有序列表 → 题号单独一行 + 整段多缩进，
 *      导致选项看起来比题干/题号更靠左。换成全角「．」即可避开列表解析。
 */
describe("cleanStemText", () => {
    it("去掉图示/配图/注等图注行", () => {
        const text = [
            "为了了解更多人体呼吸的秘密，小秋搜索到比较图。",
            "图示：一个柱形图，纵坐标为百分比，横坐标分为四组。",
            "1. 观察柱形图，可以发现：____ 减少了。",
        ].join("\n");
        const out = cleanStemText(text);
        expect(out).not.toContain("图示：");
        expect(out).toContain("观察柱形图");
    });

    it("行首编号转全角，避免被当成有序列表", () => {
        const out = cleanStemText("1. 观察柱形图\n2. 人体呼吸时");
        expect(out).toContain("1．观察柱形图");
        expect(out).toContain("2．人体呼吸时");
        expect(out).not.toContain("1. 观察柱形图");
    });

    it("选项字母与正文不受影响", () => {
        const out = cleanStemText("A. 氧气\nB. 氮气");
        expect(out).toBe("A. 氧气\nB. 氮气");
    });
});
describe("cleanStemText · 句中被 OCR 折断的续行", () => {
    it("「（____）。」并回上一行", () => {
        const text = [
            "9. 多次使用自制打气筒后，塑料瓶易变形，可行的改进方法是",
            "（____）。",
            "A. 换更软的塑料瓶",
        ].join("\n");
        const out = cleanStemText(text);
        expect(out.split("\n")[0]).toContain("可行的改进方法是（＿＿＿＿）。"); // 半角下划线转全角，避免被 Markdown 当加粗
    });

    it("真正的独立短行不合并", () => {
        const out = cleanStemText("一、选择题\n1．下面说法正确的是");
        expect(out.split("\n")).toHaveLength(2);
    });
});
describe("extractStemNumber · 大题号抽成标签", () => {
    it("「第5题」抽出来，正文不含它（wk176J）", () => {
        const { number, rest } = extractStemNumber("第5题\n\n下列关于海陆风的流动方向,正确的是( )。");
        expect(number).toBe("第5题");
        expect(rest.startsWith("下列关于海陆风")).toBe(true);
    });

    it("「9.」抽出来（保留小题号）", () => {
        const { number, rest } = extractStemNumber("9. 多次使用自制打气筒后（____）。\n（1）小题一\n（2）小题二");
        expect(number).toBe("9.");
        expect(rest).toContain("（1）小题一");
        expect(rest).toContain("（2）小题二");
    });

    it("没有大题号时返回 null", () => {
        const { number, rest } = extractStemNumber("下列关于…的说法正确的是");
        expect(number).toBeNull();
        expect(rest).toBe("下列关于…的说法正确的是");
    });
});
describe("cleanStemText · 空括号作答位", () => {
    it("GVE55F：`( )` 补成 3 格横线，选择题才写得下选项", () => {
        const out = cleanStemText("通过分析,可以发现( )。\nA. 呼吸就是吸入氧气");
        expect(out).toContain("（＿＿＿）");
        expect(out).not.toContain("( )");
    });

    it("有内容的括号（注音）不动", () => {
        expect(cleanStemText("盱眙(xū yí)县的山上")).toContain("(xū yí)");
    });
});

describe("cleanStemText · 靠空格的居中标题", () => {
    it("长串空格开头的短行转成居中标记（qjaDZd「潘多拉的盒子」）", () => {
        const text = "                                             潘多拉的盒子\n\n    普罗米修斯把火种带到人间后……";
        const out = cleanStemText(text);
        expect(out).toContain("[潘多拉的盒子](#center)");
        // 正文里的两格缩进不动
        expect(out).toContain("    普罗米修斯");
    });

    it("以句末标点结尾的长句不会被误判成标题", () => {
        const out = cleanStemText("    潘多拉明知道不能打开盒子，为什么最后还是打开了？");
        expect(out).not.toContain("#center");
    });

    it("首行带分值（（3分）/（4点））是题干要求，不居中（QJNeZD）", () => {
        const text = "3. 恰当解释我会选。（3分）\n\n簇：①聚集。②聚集成的团或堆。③量词，用于聚集成团或成堆的东西。\n\n（1）孩子们簇拥着乐队走进少年宫。（____）\n\n（2）炎夏，花园里花团锦簇，分外娇艳。（____）\n\n（3）一进院，一簇菊花引起了我的注意。（____）";
        const out = cleanStemText(text);
        expect(out).not.toContain("#center");
        // 题干第一行保持左对齐
        expect(out.split("\n")[0]).toContain("恰当解释我会选");
    });

    it("首行下面紧跟小题行（(1)/①）→ 首行是题干/指令不居中（So6fP2）", () => {
        // 与真实渲染路径一致：question-card 先 extractStemNumber 剥掉「第7题」再交给 cleanStemText
        const raw = "第7题\n把字句、被字句\n(1)“被”字句：自古以来，中国人把尊师重道放在首位。\n____\n(2)“把”字句：小猫把妈妈心爱的花瓶打碎了。\n____";
        const { rest } = extractStemNumber(raw);
        const out = cleanStemText(rest);
        expect(out).not.toContain("#center");
    });

    it("真正的阅读标题（下面紧跟正文段落）仍居中（boP9Mr 二郎神担山赶太阳）", () => {
        const text = "二郎神担山赶太阳\n\n传说在很久很久以前，天空有十二个太阳同时照射大地，气候炎热无比，草木枯焦，人们汗如雨，苦不堪言。当时，在东南方盱眙(xū yí)县的山上，有一位法力无边的大师……\n\n(1)根据文章内容，概括二郎神担山赶太阳的起因、经过和结果。\n____\n\n(2)二郎神决心捉拿太阳，他担起两座山追赶太阳，摔死了十个太阳，第十一个钻进了海，第十二个太阳被二郎神放了。\n____\n\n(3)通过二郎神做的事情体会他的形象。\n____";
        const out = cleanStemText(text);
        expect(out).toContain("[二郎神担山赶太阳](#center)");
    });

    it("cleanStemText 幂等：调两次首行缩进仍是 2 字符（boP9Mr/qjaDZd 打印曾变 4 字符）", () => {
        const text = "二郎神担山赶太阳\n\n传说在很久很久以前，天空有十二个太阳同时照射大地，气候炎热无比，草木枯焦，人们汗如雨，苦不堪言。当时，在东南方盱眙(xū yí)县的山上，有一位法力无边的大师……\n\n(1)根据文章内容，概括二郎神担山赶太阳的起因、经过和结果。\n____\n\n(2)二郎神决心捉拿太阳，他担起两座山追赶太阳，摔死了十个太阳，第十一个钻进了海，第十二个太阳被二郎神放了。\n____\n\n(3)通过二郎神做的事情体会他的形象。\n____";
        const once = cleanStemText(text);
        const twice = cleanStemText(once);
        const lineOnce = once.split("\n").find((l) => l.includes("传说在很久")) ?? "";
        const lineTwice = twice.split("\n").find((l) => l.includes("传说在很久")) ?? "";
        expect(lineOnce.startsWith("\u3000\u3000")).toBe(true);
        expect(lineOnce.startsWith("\u3000\u3000\u3000\u3000")).toBe(false);
        expect(lineTwice.startsWith("\u3000\u3000\u3000")).toBe(false);
    });
});
