/**
 * 作业整页批改：一次请求读完整页，逐题输出「学生答案 / 正确答案 / 判定」。
 *
 * 为什么是页级而不是逐题：
 * - 服务端没有图像库，逐题需要裁图；整页则完全不需要裁切
 * - 一页一次调用，成本与耗时可控（一页 ~15 题）
 * - 只判最终结果对错（用户明确不要过程分）
 */

import {
    answersEquivalent as answersEquivalentValue,
    normalizeAnswerValue,
    symbolAnswersEquivalent,
} from "@/lib/answer/equivalence";

export type HomeworkVerdict = "correct" | "wrong" | "unknown";

export interface HomeworkGradedItem {
    no: string;
    question: string;
    studentAnswer: string;
    correctAnswer: string;
    verdict: HomeworkVerdict;
    confidence: number;
    subject: string | null;
    type: string | null;
}

export interface HomeworkPageResult {
    subject: string | null;
    grade: string | null;
    items: HomeworkGradedItem[];
}

export const HOMEWORK_GRADING_SYSTEM = `【角色】
你是小学数学、语文、英语作业的批改员。

【任务】
用户会给你一页已经作答的作业照片。请你逐题批改，**只判断最终结果对不对**，不判步骤分、不写讲解。

【判定规则】
1. verdict 只能是 correct / wrong / unknown：
   - 等价即正确：3/4 与 0.75、75% 视为同一答案；560m2 与 560 m² 视为同一答案；
     中文数字与阿拉伯数字等价；多答案顺序不同也算对；带余除法「7余2 / 7…2 / 7 R2」等价。
   - **学生答案与正确答案只是写法不同（大小写、括号、标点、题号、全半角）时，一律 correct**，
     例如学生写「(B)」「b」「B.」，正确答案「B」，必须判 correct，不许填 unknown。
   - 明确错误 → wrong。
   - 以下一律 unknown，**不要猜**：手写字看不清、题目要求作图或开放作答、题干本身缺失、
     学生答案被红笔划改覆盖到无法辨认。
2. 学生没有作答（留空）→ verdict 填 unknown，student 填空字符串。
3. 计算题必须自己先算一遍再判，注意单位与小数点位置。
4. **不要把老师的红勾、红叉、订正答案当成学生答案**：学生作答是铅笔/黑色笔迹；
   红笔是批改痕迹，忽略它。
4b. **学生写的字要逐字照字形抄，不要自动纠正错别字/同音字**（学生写「严诉」就写「严诉」，看清偏旁：讠≠肃）；
   把错别字抄成正确答案，等于把错题判对。
5. 一页可能含多个学科，每题单独给 subject（math / chinese / english / science）。

【输出格式】
只输出一个 JSON 对象，不要任何解释：
{"subject":"english","grade":"四年级上","items":[
  {"no":"1(1)","q":"给下列单词选择图片","student":"B","correct":"B","verdict":"correct","confidence":0.95,"subject":"english","type":"选择题"}
]}
字段说明：no 用题号原文（如 1(1)、二(3)）；q 用不超过 20 字概括题干；confidence 取 0~1。`;

export const HOMEWORK_GRADING_USER = "请逐题批改这一页作业，按约定 JSON 输出。";

const VERDICTS: HomeworkVerdict[] = ["correct", "wrong", "unknown"];

/**
 * 答案归一化：去掉题号、括号、标点、空白、大小写差异。
 * 例：「(B)」「b.」「Ｂ」→ 都是 "b"；「7余2」「7…2」「7 R2」→ "7余2"。
 *
 * 2026-11-16 收口：真正实现搬到 lib/answer/equivalence.ts，这里直接转发，
 * 避免「批改判对、复习判错」两套规则各写各的。
 */
/** @deprecated 兼容层：新代码直接用 `@/lib/answer/equivalence` 的 normalizeAnswerValue */
export function normalizeAnswer(raw: string): string {
    return normalizeAnswerValue(raw);
}

/**
 * 抽出答案里的「序号序列」：①②③④ 与 (1)(2)(3) 都算。
 *
 * 实测教训（2026-11-15）：排序题答案是「(4)(1)(2)(3) + 示例写话」两段拼在一起，
 * 学生序号排对了、写话却不可能与示例字面一致，整题被判存疑。序号一致就该算对。
 */
export function sequenceOf(raw: string): number[] {
    // 全角数字先转半角，否则「（２）」里的 ２ 匹配不到
    const text = (raw ?? "").normalize("NFC").replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    const out: number[] = [];
    const pattern = /[\u2460-\u2473]|\(\s*(\d{1,2})\s*\)|（\s*(\d{1,2})\s*）/g;
    for (const match of text.matchAll(pattern)) {
        const token = match[0];
        if (match[1] ?? match[2]) {
            out.push(Number(match[1] ?? match[2]));
            continue;
        }
        // ① 是 U+2460，依次 +1
        out.push(token.codePointAt(0)! - 0x2460 + 1);
    }
    return out;
}

/** 答案是否「以序号开头」——只有排序题的答案才长这样 */
export function startsWithSequence(raw: string): boolean {
    const text = (raw ?? "").normalize("NFC").replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    return /^\s*[\u2460-\u2473]/.test(text)
        || /^\s*[\(（]\s*\d{1,2}\s*[\)）]/.test(text);
}

/**
 * 序号序列是否一致（排序题）。
 *
 * 收紧条件：**两边都必须以序号开头**。否则多小问的答案正文里恰好有 ①②③④，
 * 会被误判成对——实测踩到过：学生「猪八戒：神机妙算」写反了，但两边都含 ①②③④。
 */
export function sequencesEquivalent(student: string, correct: string): boolean {
    if (!startsWithSequence(correct) || !startsWithSequence(student)) return false;
    const left = sequenceOf(student);
    const right = sequenceOf(correct);
    if (left.length < 2 || right.length < 2) return false;
    if (left.length < right.length) return false;
    return right.every((value, index) => left[index] === value);
}

/** 两个答案是否等价（只做严格归一化比较，不做模糊匹配） */
/** @deprecated 兼容层：新代码直接用 `@/lib/answer/equivalence` 的 answersEquivalentValue */
export function answersEquivalent(student: string, correct: string): boolean {
    return answersEquivalentValue(student, correct);
}

function toVerdict(value: unknown): HomeworkVerdict {
    const text = String(value ?? "").toLowerCase();
    return (VERDICTS.find((verdict) => verdict === text) ?? "unknown") as HomeworkVerdict;
}

/** 从模型输出里解析批改结果；任何缺字段都收敛为安全值，不抛错 */
export function parseHomeworkGrading(text: string | null | undefined): HomeworkPageResult {
    const empty: HomeworkPageResult = { subject: null, grade: null, items: [] };
    if (!text) return empty;
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return empty;

    let parsed: unknown;
    try {
        parsed = JSON.parse(match[0]);
    } catch {
        try {
            parsed = JSON.parse(match[0].replace(/,\s*([}\]])/g, "$1"));
        } catch {
            return empty;
        }
    }

    const data = parsed as { subject?: unknown; grade?: unknown; items?: unknown };
    const rawItems = Array.isArray(data.items) ? data.items : [];

    const items: HomeworkGradedItem[] = rawItems.map((raw, index) => {
        const item = (raw ?? {}) as Record<string, unknown>;
        const confidence = Number(item.confidence);
        const subject = typeof item.subject === "string" ? item.subject : null;
        const studentAnswer = String(item.student ?? item.studentAnswer ?? "").slice(0, 200);
        const correctAnswer = String(item.correct ?? item.correctAnswer ?? "").slice(0, 200);
        // 确定性兜底：AI 常把「阅读/看图」类题一律填 unknown，但答案明明一样。
        // 只要两边归一化后相同，就按正确算（不看 AI 的 verdict）。
        const sameByValue = answersEquivalent(studentAnswer, correctAnswer)
            || sequencesEquivalent(studentAnswer, correctAnswer)
            // 符号题（填 > < =）：学生 OCR 常连写成 `</=/>`，标准答案带序号 (1)(2)(3)。
            // 归一化会删掉比较符号，必须单独按空位对齐比对（2026-11-17 实测误判）。
            || symbolAnswersEquivalent(studentAnswer, correctAnswer);
        const verdict = sameByValue ? "correct" : toVerdict(item.verdict);
        return {
            no: String(item.no ?? `第${index + 1}题`).slice(0, 20),
            question: String(item.q ?? item.question ?? "").slice(0, 120),
            studentAnswer,
            correctAnswer,
            verdict,
            confidence: sameByValue
                ? Math.max(0.95, Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0)
                : Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0,
            subject,
            type: typeof item.type === "string" ? item.type : null,
        };
    });

    return {
        subject: typeof data.subject === "string" ? data.subject : null,
        grade: typeof data.grade === "string" ? data.grade : null,
        items,
    };
}