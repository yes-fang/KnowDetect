/**
 * 说题单（Talk-through）：把一道应用题拆成「说条件 → 说知识 → 说思路 → 说解法 → 说拓展 → 说反思」六格，
 * 供家长打印成 A4 给孩子照着讲。
 *
 * 设计要点：
 * - 六格是固定的，缺一格打印出来就是空白，所以解析后必须逐格校验，缺项直接报错而不是静默补空。
 * - 面向四年级小学生：句子短、口语化，不写「本题考查……的思想方法」这类教辅腔。
 * - 只能用题目里真实存在的数字和条件，不许自己编条件（否则孩子照着说会说出题目里没有的东西）。
 */

import { extractJsonObject } from '../schema';

export interface TalkThroughInput {
    questionText: string;
    answerText?: string | null;
    /** 学生这次的错答；有值时「说拓展」要拿它做对照 */
    wrongAnswerText?: string | null;
    analysis?: string | null;
    subject?: string | null;
    gradeSemester?: string | null;
    knowledgePoints?: string | null;
}

export interface TalkThroughCells {
    /** 说条件：已知条件 / 隐藏条件 / 要求什么 */
    condition: string;
    /** 说知识：公式、方法、母题类别、关键一步 */
    knowledge: string;
    /** 说思路：先求什么 → 再求什么 → 最后求什么 */
    thinking: string;
    /** 说解法：分步列式 + 答 */
    solution: string;
    /** 说拓展：另一种解法，或改条件后的变式 */
    extension: string;
    /** 说反思：最容易错在哪 + 下次怎么防 */
    reflection: string;
    /** 母题类别（如「盈亏问题」「归一问题」），打印在「说知识」格 */
    topic: string;
}

export interface TalkThroughRequest {
    system: string;
    user: string;
}

const MAX_CELL_CHARS = 150;

export function generateTalkThroughRequest(input: TalkThroughInput): TalkThroughRequest {
    const brief = (text: string | null | undefined, limit: number) =>
        (text ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);

    const system = `你是小学四年级数学老师，正在给一道应用题写「说题单」——让孩子能照着格子一步一步把这道题讲出来。

请输出六格内容，外加一个母题名，共 7 个字段：

- "condition"（说条件）：先分条写已知条件（用①②③编号），再写隐藏条件（题目没直说但要用到的，比如「12月份有31天」「每人多分了2颗」），最后写要求的是什么。没有隐藏条件就省略这一句。
- "knowledge"（说知识）：要用到的公式或方法（写成算式关系，如「总数 ÷ 份数 ＝ 每份数」）；这题属于哪类母题；这类母题的关键一步是什么。
- "thinking"（说思路）：按「想要求…… → 先求…… → 再去求…… → 最后求……」写，每步带上具体数字，不要写空话。
- "solution"（说解法）：分步列式，每步一行，写成「第一步 468 ÷ 3 = 156（千瓦时）」这种格式；最后一行写「【答】……」。计算必须正确，单位要写。
- "extension"（说拓展）：给一个具体的变式——换一种解法（如列方程），或把某个条件换成新数字并算出新结果。变式必须算对。
- "reflection"（说反思）：这题最容易错在哪（要具体，如「把 90 当成总数」），以及下次怎么防（给一个可执行的动作）。
- "topic"：母题名，4-8 个字，如「盈亏问题」「归一问题」「和差问题」「信息筛选」。判断不了就写「综合应用」。

硬性要求：
1. 只输出一个 JSON 对象，不要解释文字，不要用 markdown 代码块包裹。
2. 七个字段都必须是字符串，不能为空、不能是 null。
3. 每格不超过 ${MAX_CELL_CHARS} 字，句子短，用四年级学生看得懂的话；不要写「本题考查」「综上所述」这类词。
4. 只能用题目里真实出现的数字和条件，绝不虚构条件或数字；算不准就不写具体变式。
5. 中文标点，算式里的运算符两侧留一个空格（如「218 × 24 = 5232（个）」）。
6. 如果给了「学生的错答」，"extension" 里要拿它做对照：先指出错在哪一步，再说这题如果问法变了、这个算式什么时候才是对的。`;

    const lines = [
        `题目：${brief(input.questionText, 400)}`,
        input.answerText ? `标准答案：${brief(input.answerText, 400)}` : '',
        input.wrongAnswerText ? `学生的错答：${brief(input.wrongAnswerText, 300)}` : '',
        input.analysis ? `已有解析（可参考，不必照抄）：${brief(input.analysis, 300)}` : '',
        input.knowledgePoints ? `知识点标签：${brief(input.knowledgePoints, 120)}` : '',
        input.gradeSemester ? `年级学期：${brief(input.gradeSemester, 20)}` : '',
    ].filter(Boolean);

    const user = `${lines.join('\n')}\n\n请按上面的六格要求输出 JSON。`;

    return { system, user };
}

function pickString(source: Record<string, unknown>, keys: string[]): string {
    for (const key of keys) {
        const value = source[key];
        if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return '';
}

/**
 * 解析模型返回的六格。任一格缺失都抛错 —— 少一格打印出来就是空栏，
 * 与其让孩子面对一张残单，不如让前端提示「重新生成」。
 */
export function parseTalkThrough(text: string): TalkThroughCells {
    let raw: unknown;
    try {
        raw = extractJsonObject(text);
    } catch {
        throw new Error('AI_TALK_THROUGH_PARSE_FAILED: 模型返回的不是合法 JSON');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('AI_TALK_THROUGH_PARSE_FAILED: 模型返回的不是对象');
    }
    const source = raw as Record<string, unknown>;

    const cells: TalkThroughCells = {
        condition: pickString(source, ['condition', '条件', '说条件']),
        knowledge: pickString(source, ['knowledge', '知识', '说知识']),
        thinking: pickString(source, ['thinking', '思路', '说思路']),
        solution: pickString(source, ['solution', '解法', '说解法']),
        extension: pickString(source, ['extension', '拓展', '说拓展']),
        reflection: pickString(source, ['reflection', '反思', '说反思']),
        topic: pickString(source, ['topic', '母题', '母题类别']) || '综合应用',
    };

    const missing = (Object.keys(cells) as (keyof TalkThroughCells)[]).filter(
        (key) => key !== 'topic' && !cells[key],
    );
    if (missing.length > 0) {
        throw new Error(`AI_TALK_THROUGH_PARSE_FAILED: 缺少 ${missing.join('、')}`);
    }

    return cells;
}
