import { describe, expect, it } from "vitest";
import { duplicateMatchScore, stripOptionBlock, stripQuestionNumber } from "@/lib/question/question-identity";

/**
 * 真实回归样本：2026-11-15 拍照录题重复出现的两道题
 * （D6jkFm 带选项、6xpgyo 不带选项，之前判重没拦住）。
 */
const WITH_OPTIONS = `5. 一本诗集需要 32 张纸，学校四年级 298 名学生每人一本诗集，文印室至少需要准备多少张纸？4 名学生用不同的估算方法解决这个问题，你觉得（____）的方法最合适。

A. 小杭：$298\\times32\\approx8940$（张），$32\\downarrow30$

B. 小温：$298\\times32\\approx8700$（张），$298\\downarrow290$，$32\\downarrow30$

C. 小吉：$298\\times32\\approx9600$（张），$298\\downarrow300$

D. 小嘉：$298\\times32\\approx9000$（张），$298\\downarrow300$，$32\\downarrow30$`;

const WITHOUT_OPTIONS =
    "5. 一本诗集需要 32 张纸，学校四年级 298 名学生每人一本诗集，文印室至少需要准备多少张纸？4 名学生用不同的估算方法解决这个问题，你觉得（____）的方法最合适。";

describe("stripOptionBlock", () => {
    it("剥掉题尾的 A/B/C/D 选项块", () => {
        const stem = stripOptionBlock(WITH_OPTIONS);
        expect(stem).not.toContain("小杭");
        expect(stem).toContain("方法最合适");
    });

    it("没有选项时原样返回", () => {
        expect(stripOptionBlock(WITHOUT_OPTIONS)).toContain("一本诗集需要 32 张纸");
    });

    it("判断题里的 ( ) 和 T/F 不受影响", () => {
        const judge = "判断下列句子与图片是(T)否(F)相符。（　　）1. Put up the picture.";
        expect(stripOptionBlock(judge)).toBe(stripOptionBlock(judge));
        expect(stripOptionBlock(judge)).toContain("Put up the picture");
    });
});

describe("duplicateMatchScore", () => {
    it("同题：一次带选项、一次不带 → 判定重复", () => {
        expect(duplicateMatchScore(WITH_OPTIONS, WITHOUT_OPTIONS)).toBe(1);
    });

    it("只差一个数字（32 张 vs 33 张）→ 不是重复", () => {
        const other = WITHOUT_OPTIONS.replace("32 张纸", "33 张纸");
        expect(duplicateMatchScore(WITH_OPTIONS, other)).toBeNull();
    });

    it("题干完全不同 → 不是重复", () => {
        expect(duplicateMatchScore(WITH_OPTIONS, "计算：25×4=？并验算。")).toBeNull();
    });

    it("同题干但选项数字不同（298×32 估算 vs 298×33）→ 数字指纹不同，不是重复", () => {
        const changed = WITH_OPTIONS.replaceAll("298", "297");
        expect(duplicateMatchScore(WITH_OPTIONS, changed)).toBeNull();
    });
});
/**
 * 真实回归样本：同一道题被抽两次，题号从「第1题」变成「第3题」、选项内容也不同
 * （2026-11-12 19:10 同一次导入，相隔 7 秒，错题本里出现 LXZMr9 / MrKXv8 两条）。
 */
describe("题号不参与判重", () => {
    const a = "第3题 下面句子没有语病的一项是( )  A. 通过观察，使我了解了爬山虎的生长特点。 B. 蟋蟀把住宅建造得非常坚固、舒服。 C. 我们要学习法布尔留心观察、善于思考。";
    const b = "第1题 下面句子没有语病的一项是( ) A.通过观察,使我了解了爬山虎的生长特点。 B.虽然爬山虎的脚很小,但是能牢牢抓住墙壁。 C.因为我们仔细观察,所以发现了蟋蟀住宅的秘密。";

    it("题号不同、选项不同，但题干主干相同 → 判定为同一题", () => {
        expect(duplicateMatchScore(a, b)).toBe(1);
    });

    it("去掉题号后题干应完全一致", () => {
        expect(stripQuestionNumber(stripOptionBlock(a))).toBe(stripQuestionNumber(stripOptionBlock(b)));
    });
});

/**
 * 真实回归样本：同一道题三次录入，填空符写成 ___ / （） 两种，被当成三道题
 * （2026-11-09 ~ 11-12，错题本里 CduLJH / UNcBzh / dAEr2C 三条重复）。
 */
describe("填空符写法不同也算同一题", () => {
    const a = "两个锐角的度数和是135°,那么其中较大的角一定小于 ___ °,较小的角一定大于 ___ °.";
    const b = "第12题 两个锐角的度数和是 135°，那么其中较大的角一定小于 ___ °，较小的角一定大于 ___ °。";
    const c = "7.（名校期末真题）两个锐角的度数和是 135°，那么其中较大的角一定小于（）°，较小的角一定大于（）°。";

    it("___ 与 （） 视为同一个空", () => {
        expect(duplicateMatchScore(a, c)).not.toBeNull();
    });

    it("带题号与来源标注也能匹配", () => {
        expect(duplicateMatchScore(a, b)).not.toBeNull();
        expect(duplicateMatchScore(b, c)).not.toBeNull();
    });
});

/**
 * 真实回归：1aYFKJ（11/12）与 t99Jgr（11/11）是同题，只差「第2题」三个字。
 * 当时作业确认走的是原始相似度，所以放行了。
 */
describe("作业确认入库的判重", () => {
    const a = "小明开始写作业时，钟面上的时针指在5和6之间，分针指向6，完成作业时，分针正好转过了180°，时针转动了 ____ °。小明是在下午 ____ 时完成作业的，此时是（ ）时（ ）分。";
    const b = "第2题 小明开始写作业时，钟面上的时针指在5和6之间，分针指向6，完成作业时，分针正好转过了180°，时针转动了 ____ °。小明是在下午 ____ 时完成作业的，此时是（ ）时（ ）分。";
    it("只差题号也必须判为重复", () => {
        expect(duplicateMatchScore(a, b)).not.toBeNull();
    });
});
