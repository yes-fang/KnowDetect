import { describe, expect, it } from "vitest";
import { assessQuestionText, looksLikeAnswerKey } from "@/lib/bank/question-guard";

/**
 * 回归样本全部取自真实题库（2026-11-15 清理的 109 条垃圾题 + 现有 2092 道真题）。
 * 两组都必须过：垃圾要拦住，真题一条都不能误伤。
 */

describe("题级闸门 — 必须拦住（答案页被当成题）", () => {
    const garbage = [
        "（本页为参考答案页，原题题干和选项未显示）\n答案：B",
        "（本页为答案页，题干未显示；对应答案页条目：13）",
        "本页答案条目（原题干见试卷）：6 1 4 2 3 5",
        "（参考答案，原题干未显示）联系 耐心 虚弱 哲学 蚊子 豌豆 苍蝇 奥秘 研究 按照 雷达 创造",
        "本页呈现的答案条目（原题干见试卷）：2. 大房套小房，小房挨大房，洞洞相连，功能各异。3. 打比方，列数字。",
        "本页为教辅书《小学学霸冲A卷 期末冲刺训练（语文四年级上 RJ版）》的封面，包含书名、副标题、卡通插图、二维码及出版社信息，无具体的题目内容。",
    ];

    it.each(garbage)("拦掉：%s…", (text) => {
        expect(assessQuestionText(text).ok).toBe(false);
    });

    it("给出可统计的原因", () => {
        expect(assessQuestionText("（本页为参考答案页，原题题干和选项未显示）\n答案：B").reason).toBe("placeholder");
        expect(assessQuestionText("").reason).toBe("empty");
        expect(assessQuestionText("1.B 2.A 3.C 4.D").ok).toBe(false);
    });
});

describe("题级闸门 — 听力题不导入（用户 2026-11-15 要求）", () => {
    const listening = [
        "Ⅰ. 听录音，选出你所听到的单词。每个单词读两遍。（10分）\n（　　）1. A. colour B. clear C. clean",
        "Ⅱ. 听录音，按照你所听到的句子顺序给下列图片标号。每个句子读两遍。（10分）",
        "Listen and choose the words you hear.",
        "听力部分（30 分）一、听句子，选择正确的图片。",
    ];

    it.each(listening)("拦掉听力题：%s…", (text) => {
        expect(assessQuestionText(text).reason).toBe("listening");
    });

    it("语文「听写」不算听力题（有文字题干可用）", () => {
        expect(assessQuestionText("一、听写词语。\n1. 宽阔 2. 笼罩 3. 灿烂").ok).toBe(true);
    });
});

describe("题级闸门 — 答案页条目（卷名 + 大题号 + 答案）", () => {
    const entries = [
        "第六单元自主检测 三、D",
        "第五单元自主检测 一、jí biàn shā zhèng",
        "第一单元 考点过关 四、 11. 示例：天空乌云密布，好像被蒙上了一层黑布。",
    ];

    it.each(entries)("拦掉：%s…", (text) => {
        expect(assessQuestionText(text).ok).toBe(false);
    });

    it("正常大题（卷名 + 大题号 + 指令句）必须留下", () => {
        expect(assessQuestionText("第三单元检测 一、看拼音写词语。\nyóu rú（　　）").ok).toBe(true);
    });
});

describe("题级闸门 — 一条都不能误伤（真实真题）", () => {
    const legit = [
        // 正常大题：Ⅲ. 下面挂 1./2./3. 小题（曾被我误判成"多题被合并"）
        "Ⅲ. 选出每组单词中不同类的一项。（10 分）\n（　　）1.\nA. aunt\nB. teacher\nC. uncle\n（　　）2.\nA. sister\nB. doctor\nC. nurse",
        // 判断题
        "VI. 判断下列句子与图片是(T)否(F)相符。（10 分）\n（　　）1. Put up the picture.\n（　　）2. He has long hair.",
        // 补全对话
        "A: Good morning, John. Welcome to my home!\nB: Wow! It's so big. 1. ________\nA: There are four.",
        // 单选
        "3. 298×32 估算，结果大约是（　　）。\nA. 9600\nB. 9000\nC. 6000",
        // 阅读理解
        "阅读短文，完成练习。\n秋天的雨，是一把钥匙。它带着清凉和温柔，轻轻地，轻轻地，趁你没留意，把秋天的大门打开了。\n1. 这段话把秋雨比作什么？",
        // 语文看拼音写词
        "一、看拼音，写词语。\nyóu rú（　　）  kuān kuò（　　）  mǎn yì（　　）",
        // 短计算题
        "计算：25×4=",
    ];

    it.each(legit)("保留：%s…", (text) => {
        expect(assessQuestionText(text).ok).toBe(true);
    });

    it("旧接口行为保持一致", () => {
        expect(looksLikeAnswerKey("（本页为参考答案页，原题题干未显示）")).toBe(true);
        expect(looksLikeAnswerKey("计算：25×4=")).toBe(false);
    });
});
