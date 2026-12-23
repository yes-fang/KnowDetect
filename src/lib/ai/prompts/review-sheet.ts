/**
 * 复习单批改：从学生做完的复习单照片里读出每道题的手写作答。
 *
 * 只做「抄答案」，不判对错 —— 判对错交给本地 answer-parts（与批改作业同一套规则），
 * 这样同一道题在「批改作业」和「复习单批改」两处不会给出不同结论。
 */

export interface ReviewSheetQuestion {
    /** 打印单上的题号，如「1」「2」 */
    label: string;
    /** 题干前若干字，供模型定位是哪道题 */
    text: string;
}

export interface ReadSheetRequest {
    system: string;
    user: string;
}

export function generateReadSheetRequest(questions: ReviewSheetQuestion[]): ReadSheetRequest {
    // 题量大时（全部错题单可能一百多题）把题干预览压到 28 字：
    // 模型只需要靠前几个字定位题号，长题干只会把提示词撑大、拖慢首字延迟。
    const briefLen = questions.length > 80 ? 22 : questions.length > 35 ? 32 : 90;
    const list = questions
        .map((question, index) => {
            const brief = question.text.replace(/\s+/g, " ").slice(0, briefLen);
            return `${index + 1}. 【题号 ${question.label}】${brief}`;
        })
        .join("\n");

    const system = `你是阅卷助手。用户会给你一张学生做完的复习单照片，以及这份复习单上的题目清单。

你的唯一任务：把学生在每道题上写的答案**照抄**出来。不要判断对错、不要纠正错别字、不要补全、不要改写。

规则：
1. 只输出一个 JSON 数组，不要输出任何解释文字，不要用 markdown 代码块包裹。
2. 每项格式：{"q": 题目在清单中的序号（数字，从 1 开始）, "p": 0 或 1, "s": "错题编号（看到才写）", "t": "这道题的题干前 30 个字（照抄照片上的，别用清单里的）", "a": "学生写的答案原文"}
3. "p" 表示「这道题在不在这张照片上」：**只看照片里有没有这道题的题号或题干**。
   - 看得到题号/题干 → p=1（即使学生这题完全空白、或答案看不清，也必须 p=1）
   - 完全看不到这道题（没有题号、没有题干文字）→ p=0
   注意：p 与「有没有作答」无关，不要因为空白就给 0；用户分页上传，给 0 的题会被直接丢弃。
4. 学生该题没写或完全空白时，"a" 用空字符串（但 p 仍按是否看得到给 1）。
5. 有多个空时，按题干里空的顺序用「/」分隔填写，例如 "1248/7061"。
6. 手写字看不清时，看不清的字用「?」代替，不要凭答案合理与否去猜测。
7. 题干里出现的文字不是学生作答；只抄学生手写部分。
8. 清单里的每一道题都要返回一项；确定照片里没有这道题的，p 给 0。
9. 【重要】如果照片上还有**清单里没有列出的题目**（比如这张复习单是前几天打印的，题和今天清单不同），
   也要把它们抄出来，q 固定写 0，并加一个 "t" 字段写该题题干的前 60 个字。
   只抄**完整题目**：只有题号/页码/标题、没有题干正文的（如「5.」「六、」），不要当成题目输出。
   {"q": 0, "p": 1, "t": "题干前60字", "s": "错题编号（看到才写）", "a": "学生写的答案"}
   这类条目可以有多条；题干抄不全就抄能看清的部分，不要编造。
10. 只抄「题目区域」的内容：页眉、页脚、时间戳、知识点标题、答案与解析区都不算题目。
11. 【错题编号】每道题下方右侧常印有一行小字「错题编号 XXXXX」（5~6 位字母数字）。
    如果看得到，请把编号填进该题的 "s" 字段（照抄，区分大小写）；看不到就不要写 "s"，不要编造。
    这条非常重要：服务端按编号直接把这道题对回题库原题和标准答案，不依赖题干模糊匹配。`;

    const user = `题目清单（共 ${questions.length} 题）：\n${list}\n\n请按清单序号返回学生在照片里的作答。`;

    return { system, user };
}

export interface CompareAnswerItem {
    index: number;
    questionText: string;
    studentAnswer: string;
    answerText: string;
}

/**
 * 句意比对：规则层比不出来时才用（阅读题、开放题、解答题）。
 * 只比意思，不比字数；学生只写结论而标准答案是过程，结论一致即 same。
 */
export function generateCompareAnswersRequest(items: CompareAnswerItem[]): ReadSheetRequest {
    const blocks = items
        .map((item) => [
            `【第 ${item.index} 题】`,
            `题干：${item.questionText.replace(/\s+/g, " ").slice(0, 200)}`,
            `学生答案：${item.studentAnswer.replace(/\s+/g, " ").slice(0, 300)}`,
            `标准答案：${item.answerText.replace(/\s+/g, " ").slice(0, 400)}`,
        ].join("\n"))
        .join("\n\n");

    const system = `你是小学阅卷老师。给你若干题的学生答案与标准答案，判断两者**意思是否相同**。

规则：
1. 只看意思，不看字数、标点、空格、繁简、语序、单位写法；学生写得更简略但结论一致 → same。
2. 标准答案常包含解题过程或解析，学生只写最终结论 → 只要结论一致就是 same。
3. 学生答案出现明确错误（数值/读音/选项不同，或结论相反）→ different。
4. 学生答案含糊、缺关键内容、看不出结论 → unclear。不要猜。
5. 只输出一个 JSON 数组，不要解释文字，不要用 markdown 代码块包裹。
6. 每项格式：{"q": 题号（数字，与输入一致）, "v": "same" 或 "different" 或 "unclear", "r": "不超过 30 字的中文理由"}
7. 输入的每一题都要返回一项。`;

    const user = `待比对（共 ${items.length} 题）：\n\n${blocks}\n\n请按题号返回判断结果。`;

    return { system, user };
}
