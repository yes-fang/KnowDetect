/**
 * 错因归因：批改出错题时当场判定，而不是事后拿题干去猜。
 *
 * 体系口径见 src/lib/question/error-cause.ts（12 类行为错因 + E1–E9），本文件只负责
 * 「让模型选一个行为 + 给一句依据」，编号由契约映射决定，模型不许自己编号。
 *
 * 关键教训（实测踩过两次）：
 *   ① 没有学生作答时，不能当交白卷判「前置知识断层」——那是信息缺失，不是证据；
 *   ② 提示词里把「概念不清」列第一位，模型就会默认选它（79/95 全被这么判）。
 * 所以判据改成「先比对错答与正确答案的差异类型」，并禁止默认项。
 */

import { codeForBehavior, isErrorBehavior } from "@/lib/question/error-cause";

export interface AttributionInput {
    questionText: string;
    /** 学生错答原文；为空表示没拍到/没记录 */
    studentAnswer: string;
    answerText: string;
    analysis?: string | null;
}

export interface AttributionOutput {
    behavior: string | null;
    ecode: string | null;
    evidence: string;
    confidence: number;
}

export const ATTRIBUTION_SYSTEM = `【角色】你是错因归因器。只判断「学生为什么会错」，不重解题、不改题干。

【行为错因只能从这 12 个里选一个，不得自造】
概念不清 / 审题偏差 / 步骤断裂 / 方法选择错误 / 计算不稳 / 表达不清 / 记忆不牢 / 迁移困难 / 注意力或启动困难 / 假装会了 / 提示依赖 / 前置知识断层

【判据：先看学生答案与标准答案差在哪，再定行为】
A. 数字/结果算错、抄错、进位退位错、符号抄反，但用的规则是对的 → 计算不稳
B. 公式/定义/规则本身用错（周长当面积、倍数关系搞反）→ 概念不清
C. 答案对但过程缺步/跳步 → 步骤断裂
D. 会做但选了笨办法或错方法，该用简便算法没用 → 方法选择错误
E. 问的没答、答非所问、漏看条件、单位/范围看错 → 审题偏差
F. 定义、公式、口诀、单词记不住（默写/背诵/复述题）→ 记忆不牢
G. 会写但表达混乱、语无伦次、答不到点上 → 表达不清
H. 换个数/换个情境就不会，同类型题迁移失败 → 迁移困难
I. 学生确实在纸上写了，但明显敷衍、乱写、跳着写 → 注意力或启动困难 / 假装会了（二选一，给依据）
J. 教学提示后才做对、独立做不会 → 提示依赖
K. 缺的是更早的底层知识（分数不会因为乘法表不熟）→ 前置知识断层

【禁止】
1. 不要因为题目看着是概念题就选「概念不清」，必须走上面 A–K 的对应关系。
2. 看不到学生作答（显示「无学生作答」）时，behavior 返回 null，不要硬塞一个。
3. evidence 必须引用具体差异（如「把 12×82 算成 984」），不超过 40 字。
4. confidence 0~1；证据不充分不要超过 0.6。

【输出】严格 JSON 数组，顺序与输入题目一致，不要解释：
[{"index":0,"behavior":"计算不稳","evidence":"12×82 算成 984，进位错","confidence":0.8},
 {"index":1,"behavior":null,"evidence":"无学生作答","confidence":0}]`;

export function buildAttributionUser(items: AttributionInput[]): string {
    const blocks = items.map((item, index) => {
        const student = item.studentAnswer.trim() || "（无学生作答记录）";
        return [
            `【第 ${index} 题】`,
            `题干：${item.questionText.slice(0, 600)}`,
            `学生错答：${student.slice(0, 300)}`,
            `标准答案：${(item.answerText || "—").slice(0, 300)}`,
            item.analysis ? `解析：${item.analysis.slice(0, 400)}` : "",
        ].filter(Boolean).join("\n");
    });
    return `${blocks.join("\n\n")}\n\n请输出 JSON 数组。`;
}

/** 解析模型输出：行为非法或没给行为都按「待补作答」处理，绝不兜底成某个行为 */
export function parseAttributions(raw: string, count: number): AttributionOutput[] {
    const fallback = (): AttributionOutput => ({ behavior: null, ecode: null, evidence: "缺少学生作答，无法归因", confidence: 0 });
    const results: AttributionOutput[] = Array.from({ length: count }, fallback);

    const start = raw.indexOf("[");
    const end = raw.lastIndexOf("]");
    if (start < 0 || end <= start) return results;

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw.slice(start, end + 1));
    } catch {
        return results;
    }
    if (!Array.isArray(parsed)) return results;

    for (const entry of parsed) {
        if (!entry || typeof entry !== "object") continue;
        const record = entry as { index?: unknown; behavior?: unknown; evidence?: unknown; confidence?: unknown };
        const index = Number(record.index);
        if (!Number.isInteger(index) || index < 0 || index >= count) continue;
        const behavior = typeof record.behavior === "string" ? record.behavior.trim() : "";
        if (!isErrorBehavior(behavior)) continue;
        const confidenceRaw = Number(record.confidence);
        results[index] = {
            behavior,
            ecode: codeForBehavior(behavior),
            evidence: typeof record.evidence === "string" ? record.evidence.slice(0, 80) : "",
            confidence: Number.isFinite(confidenceRaw) ? Math.max(0, Math.min(1, confidenceRaw)) : 0.5,
        };
    }
    return results;
}

