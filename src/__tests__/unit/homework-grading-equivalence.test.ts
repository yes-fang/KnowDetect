import { describe, expect, it } from "vitest";
import { answersEquivalent, normalizeAnswer, parseHomeworkGrading, sequenceOf, sequencesEquivalent } from "@/lib/ai/homework-grading";

/**
 * 真实回归样本：作业批改把「他的答案 (B) / 正确答案 B」判成存疑
 * （2026-11-15 用户截图，阅读题一律 unknown）。
 */

describe("answersEquivalent — 写法差异不能判存疑", () => {
    it("括号/大小写/句点", () => {
        expect(answersEquivalent("(B)", "B.")).toBe(true);
        expect(answersEquivalent("b", "B")).toBe(true);
        expect(answersEquivalent("（Ｃ）", "C")).toBe(true);
    });

    it("多选：顺序与顿号", () => {
        expect(answersEquivalent("A、C", "AC")).toBe(true);
        expect(answersEquivalent("(A)(C)", "A、C")).toBe(true);
    });

    it("判断题：勾叉与对错、T/F", () => {
        expect(answersEquivalent("√", "对")).toBe(true);
        expect(answersEquivalent("×", "F")).toBe(true);
        expect(answersEquivalent("✓", "T")).toBe(true);
    });

    it("带余除法写法", () => {
        expect(answersEquivalent("7…2", "7余2")).toBe(true);
        expect(answersEquivalent("7 R2", "7余2")).toBe(true);
    });

    it("题号前缀不影响", () => {
        expect(answersEquivalent("3. 25", "25")).toBe(true);
    });

    it("真不一样就是不一样", () => {
        expect(answersEquivalent("C", "B")).toBe(false);
        expect(answersEquivalent("32 张", "33 张")).toBe(false);
        expect(answersEquivalent("", "B")).toBe(false);
    });
});

describe("normalizeAnswer", () => {
    it("去标点、空白、全角", () => {
        expect(normalizeAnswer("（ B ）")).toBe("b");
        expect(normalizeAnswer("A、 C ")).toBe("ac");
    });
});

describe("parseHomeworkGrading — unknown 被答案一致性覆盖", () => {
    const payload = (student: string, correct: string, verdict: string) => JSON.stringify({
        subject: "chinese",
        grade: "四年级上",
        items: [{ no: "2", q: "修辞手法和作用", student, correct, verdict, confidence: 0.4, subject: "chinese", type: "选择题" }],
    });

    it("AI 说 unknown，但 (B) 与 B 相同 → 判对", () => {
        const result = parseHomeworkGrading(payload("(B)", "B", "unknown"));
        expect(result.items[0].verdict).toBe("correct");
        expect(result.items[0].confidence).toBeGreaterThanOrEqual(0.95);
    });

    it("AI 说 wrong，但答案其实一致 → 判对", () => {
        const result = parseHomeworkGrading(payload("（Ｂ）", "B.", "wrong"));
        expect(result.items[0].verdict).toBe("correct");
    });

    it("答案确实不同 → 保留 wrong", () => {
        const result = parseHomeworkGrading(payload("C", "B", "wrong"));
        expect(result.items[0].verdict).toBe("wrong");
    });

    it("两边都空 → 保持 unknown", () => {
        const result = parseHomeworkGrading(payload("", "", "unknown"));
        expect(result.items[0].verdict).toBe("unknown");
    });
});
/**
 * 真实回归样本（2026-11-15 用户截图）：排序题答案是「(4)(1)(2)(3) + 示例写话」，
 * 学生序号排对、写话不同，整题被判存疑。序号一致必须算对。
 */
describe("序号序列判对", () => {
    const STUDENT = "(4) 妈妈看见了，夸我是个爱劳动的好孩子。\n(1) 星期天，我决定帮妈妈洗碗。\n(2) 我先把碗放进水池，再倒上洗洁精，认真地擦洗。\n(3) 最后，我用清水把碗冲得干干净净，整齐地放进碗柜。\n星期天，我决定帮奶奶扫地。我先拿起扫把…最后，奶奶直夸我乖。";
    const ANSWER = "(4) (1) (2) (3)\n示例：星期天，我决定帮奶奶扫地。我先拿起扫把，仔细地扫起每个角落的灰尘；接着…最后，我把地拖得干干净净。奶奶直夸我长大了。";

    it("抽出序号：括号式与圈号式都认", () => {
        expect(sequenceOf("(4) (1) (2) (3)")).toEqual([4, 1, 2, 3]);
        expect(sequenceOf("④①②③")).toEqual([4, 1, 2, 3]);
        expect(sequenceOf("（２）（１）")).toEqual([2, 1]);
    });

    it("排序一致、写话不同 → 判对", () => {
        expect(sequencesEquivalent(STUDENT, ANSWER)).toBe(true);
        const parsed = parseHomeworkGrading(JSON.stringify({
            subject: "chinese", grade: "四年级上",
            items: [{ no: "3", q: "排序并写话", student: STUDENT, correct: ANSWER, verdict: "unknown", confidence: 0.3 }],
        }));
        expect(parsed.items[0].verdict).toBe("correct");
    });

    it("序号顺序错 → 不判对（学生 1 2 4 3）", () => {
        const wrong = STUDENT.replace("(4) 妈妈看见了", "(1) 妈妈看见了");
        expect(sequencesEquivalent(wrong, ANSWER)).toBe(false);
    });

    it("多小问答案正文里含 ①②③④，但学生内容写反了 → 不判对", () => {
        const student = "孙悟空：神通广大、腾云驾雾；猪八戒：神机妙算；哪吒：三头六臂；\n《希腊神话》；①宙斯；②普罗米修斯；③；④赫拉克";
        const answer = "孙悟空：神通广大；猪八戒：腾云驾雾；哪吒：三头六臂；\n《希腊神话》；①宙斯；②普罗米修斯；③赫淮斯托斯；④赫拉克勒斯";
        expect(sequencesEquivalent(student, answer)).toBe(false);
    });

    it("只有一个序号时不做判断（避免误判）", () => {
        expect(sequencesEquivalent("(3) 我先把碗…", "(3)")).toBe(false);
    });
});
