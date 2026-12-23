/**
 * 题库题型批量补判：题干 → 题型 key。
 *
 * 为什么需要：教辅导入抽取时模型没给题型，全库 questionType 为空，
 * 导致组卷/按题型筛选/「只练选择题」全部失效。
 */

export const QUESTION_TYPE_KEYS = [
    "single_choice",
    "multiple_choice",
    "true_false",
    "fill_blank",
    "calculation",
    "solution",
    "reading",
    "cloze",
    "writing",
    "other",
] as const;

export type QuestionTypeKey = (typeof QUESTION_TYPE_KEYS)[number];

export interface ClassifyItem {
    index: number;
    questionText: string;
    subjectKey?: string | null;
}

export function generateClassifyQuestionTypesRequest(items: ClassifyItem[]): { system: string; user: string } {
    const system = [
        "你是小学教辅题库的题型标注员。任务：给每道题判定唯一题型。",
        "只能使用以下 key：",
        "- single_choice：单选题（只有一个正确选项，题干含 A/B/C/D 选项）",
        "- multiple_choice：多选题（多个正确答案）",
        "- true_false：判断题（判断对错、T/F、打√×）",
        "- fill_blank：填空题（有横线、括号、空格要填）",
        "- calculation：计算题（口算、竖式、脱式、简便计算、解方程）",
        "- solution：解答题/应用题（要写过程、说明理由、解决实际问题）",
        "- reading：阅读理解（给一段短文/文章，后面跟若干小题）",
        "- cloze：完形填空（英语短文挖空选词）",
        "- writing：写作/作文/看图写话/书面表达",
        "- other：以上都不是（连线、画图、排序、口语交际等）",
        "判定要点：",
        "1. 有选项字母且只能选一个 → single_choice；选项前写「多选」或答案多于一个 → multiple_choice。",
        "2. 同一段材料下挂多个小题且整体是文章 → reading；单个小题不必拆成独立题型。",
        "3. 数学纯算式求值 → calculation；带情境描述需要列式解答 → solution。",
        "4. 拿不准时优先按「学生要动笔做什么」判断，不要按学科猜。",
        "只输出 JSON 数组，不要解释，不要 markdown 代码块。格式：[{\"i\":1,\"t\":\"single_choice\"}]",
    ].join("\n");

    const payload = items.map((item) => ({
        i: item.index,
        s: item.subjectKey ?? "",
        t: (item.questionText ?? "").slice(0, 500),
    }));

    const user = [
        `请判定下列 ${items.length} 道题的题型，输出 JSON 数组，i 对应题号、t 是题型 key：`,
        JSON.stringify(payload, null, 0),
    ].join("\n");

    return { system, user };
}

/** 从模型输出里解析 [{index, questionType}]，非法 key 丢弃 */
export function parseClassifyResponse(text: string): { index: number; questionType: QuestionTypeKey }[] {
    const start = text.indexOf("[");
    const end = text.lastIndexOf("]");
    if (start < 0 || end <= start) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];
    const allowed = new Set<string>(QUESTION_TYPE_KEYS);
    const out: { index: number; questionType: QuestionTypeKey }[] = [];
    for (const entry of parsed) {
        if (typeof entry !== "object" || entry === null) continue;
        const record = entry as Record<string, unknown>;
        const index = Number(record.i ?? record.index);
        const raw = String(record.t ?? record.type ?? "").trim().toLowerCase();
        if (!Number.isFinite(index) || !allowed.has(raw)) continue;
        out.push({ index: Math.round(index), questionType: raw as QuestionTypeKey });
    }
    return out;
}
