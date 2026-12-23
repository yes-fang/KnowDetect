import { describe, expect, it } from "vitest";
import { auditBlanks, countBlanks, countValues, withIncompleteNote } from "@/lib/homework/blank-audit";
import { mergeByGroup } from "@/lib/homework-group";
import type { MarkdownSolution } from "@/lib/ai/homework-solve";

/**
 * 真实回归样本（2026-11-15 天都峰那道阅读题）：
 * 第 2 小问有两个空（____ 描写 + ____ 的心情），AI 只给了「心理」一个答案，
 * 按空对齐时整题对不上。空数对账要能把这种情况标成「识别不全」。
 */
const SUB_WITH_TWO_BLANKS = "“我爬得上去吗？”这一处是对“我”的 ______ 描写，写出了“我” ______ 的心情。";

describe("countBlanks / countValues", () => {
    it("数下划线与空括号", () => {
        expect(countBlanks(SUB_WITH_TWO_BLANKS)).toBe(2);
        expect(countBlanks("选段主要按什么顺序写的？（ ）")).toBe(1);
        expect(countBlanks("没有空的陈述句。")).toBe(0);
    });

    it("答案值按换行/分号/顿号拆（取较大值），逗号不拆", () => {
        // 4 行答案，但顿号拆出 5 段（「害怕、发抖」）→ 取 5，避免漏报为缺项
        expect(countValues("指心里害怕、发抖。\n心理\nB\nC")).toBe(5);
        expect(countValues("语言；紧张、胆怯")).toBe(3); // 分号 2 段、顿号 3 段 → 取 3
        expect(countValues("1,234")).toBe(1);
        expect(countValues("")).toBe(0);
    });
});

describe("auditBlanks — 识别不全检测", () => {
    it("两个空只给一个答案 → 识别不全", () => {
        const audit = auditBlanks(SUB_WITH_TWO_BLANKS, "心理", "语言；紧张、胆怯");
        expect(audit.blanks).toBe(2);
        expect(audit.answerValues).toBe(1);
        expect(audit.suspicious).toBe(true);
        expect(audit.reason).toContain("2 个空");
    });

    it("答案值够数 → 不算识别不全", () => {
        const audit = auditBlanks(SUB_WITH_TWO_BLANKS, "心理；紧张、不自信", "");
        expect(audit.suspicious).toBe(false);
    });

    it("只有一个空的题不参与判定（避免误报）", () => {
        expect(auditBlanks("选段按什么顺序写的？（ ）", "C", "(C)").suspicious).toBe(false);
    });

    it("没有答案时不误判", () => {
        expect(auditBlanks(SUB_WITH_TWO_BLANKS, "", "").suspicious).toBe(false);
    });

    it("原因文本会带进解析（学生写了而答案没写时才提示）", () => {
        const audit = auditBlanks(SUB_WITH_TWO_BLANKS, "心理", "语言；紧张、胆怯");
        expect(withIncompleteNote("原解析", audit)).toContain("【识别不全】");
    });

    it("学生没作答时不报缺项（没证据说明答案漏了）", () => {
        expect(auditBlanks(SUB_WITH_TWO_BLANKS, "心理", "").suspicious).toBe(false);
    });

    it("组词题不能误报：题干 2 空、答案 1 值、学生也只给 1 值", () => {
        // 端到端实测踩到：这类题曾把整页拖成存疑
        const audit = auditBlanks("冈——（ ）（ ）", "纲（提纲/纲目）", "纲（提纲）");
        expect(audit.suspicious).toBe(false);
    });
});

describe("mergeByGroup — 小问识别不全会传到整题", () => {
    const solution = (over: Partial<MarkdownSolution>): MarkdownSolution => ({
        no: "2", group: "阅读一", material: "天都峰选段",
        question: "联系上下文说说“发颤”的意思。",
        answer: "指心里害怕、发抖。",
        studentAnswer: "语言",
        explanation: "…",
        top: 10, bottom: 20,
        ...over,
    } as MarkdownSolution);

    it("识别不全只跟在自己那条小题上（不再整题带）", () => {
        const merged = mergeByGroup([
            { solution: solution({}), judgement: { verdict: "correct", confidence: 0.9 }, no: "2(1)" },
            {
                solution: solution({ question: SUB_WITH_TWO_BLANKS, answer: "心理", studentAnswer: "语言；紧张、胆怯" }),
                judgement: { verdict: "correct", confidence: 0.9 },
                no: "2(2)",
                incomplete: "题干有 2 个空，标准答案只给了 1 个值（可能漏识别），请对照原图",
            },
        ]);
        expect(merged).toHaveLength(2);
        expect(merged[0].incomplete).toBeUndefined();
        expect(merged[1].incomplete).toContain("2 个空");
    });

    it("全组都完整 → 不带标记", () => {
        const merged = mergeByGroup([
            { solution: solution({}), judgement: { verdict: "correct", confidence: 0.9 }, no: "2(1)" },
        ]);
        expect(merged[0].incomplete).toBeUndefined();
    });
});