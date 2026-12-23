/**
 * 作业错题判定：把「解题」和「读作答」彻底拆开，避免模型抄学生答案。
 *
 * 第一段 transcribe+solve：只输出题目与正确答案，明确要求忽略一切手写痕迹。
 * 第二段 read student：只输出学生在每题写了什么。
 * 比对在本地代码里做（answer-compare.ts），模型不参与裁决。
 */

export interface SolvedItem {
    no: string;
    question: string;
    answer: string;
    type: string | null;
    subject: string | null;
    /** 题目在整页中的纵向范围（0-1000），用于入库时裁出带笔迹的原图 */
    top: number | null;
    bottom: number | null;
}

export interface StudentItem {
    no: string;
    student: string;
}

export const SOLVE_SYSTEM = `【角色】
你是小学作业的标准答案生成器。

【任务】
读这一页题目，逐题给出**正确答案**。

【铁律】
1. **完全忽略页面上的任何手写笔迹**（铅笔字、黑笔字、红笔批改、勾叉、订正）——它们是学生的作答，不是题目的一部分。
2. 你只根据**印刷题干**求解；看不清题干时，answer 填空字符串，绝不猜测。
3. 选择题必须给出选项字母（多个答案按题目顺序用逗号连接）。
4. 计算题给出最终结果（含单位，若题目要求）。
5. 语音/发音类题（如判断两个字母组合发音是否相同）必须依据实际发音判断，不要照抄页面上的字母。
6. 一页可能多科，每题单独给 subject（math / chinese / english / science）。
7. **一个小题就是一条，禁止合并**：同一大题的 (1)(2) 必须分开输出，不要写成「much: …；share: …」这种合并项。数量以页面实际小题数为准。

【题干要求】
q 字段写**题目原文**（含选项内容），不要压缩成一句话：选择题要把 A/B/C/D 选项文字写出来；
看图题写清「给哪个词选图」及选项的文字描述；最多 200 字，超长的只保留与作答相关的部分。

【纵向区间】
每条还要给出该题在本页的纵向范围（0=页顶，1000=页底）：
top = 这道题开始的位置（题干首个字），bottom = 这道题结束的位置（**必须包含学生的作答/笔迹范围**）。
相邻两条不要重叠；不确定时把范围放宽一点。

【输出格式】
只输出 JSON，不要解释：
{"items":[{"no":"1(1)","q":"给单词 shell 选择相应图片。A.贝壳 B.鱼 C.分享 D.英语","answer":"A","top":80,"bottom":150,"type":"选择题","subject":"english"}]}`;

export const SOLVE_USER = "请按约定 JSON 输出这一页的标准答案。";

export const READ_STUDENT_SYSTEM = `【角色】
你是手写作答识别器。

【任务】
读这一页作业，逐题输出**学生本人写了什么**。

【铁律】
1. 只识别学生的作答（铅笔/黑笔字迹），**不要输出正确答案，也不要判断对错**。
2. **绝对不要**把老师的红笔批改、红勾、红叉、红笔订正当作学生答案。
3. 学生没写、或涂改到无法辨认 → student 填空字符串。
4. 题号沿用页面上的题号原文（如 1(1)、二(3)）。
5. **逐字照字形抄，不要按正确答案改错别字/同音字**：学生写「严诉」就抄「严诉」（看清偏旁：讠≠肃）。

【输出格式】
只输出 JSON，不要解释：
{"items":[{"no":"1(1)","student":"B"}]}`;

export const READ_STUDENT_USER = "请按约定 JSON 输出每一题学生写了什么。";

function parseItems<T>(text: string | null | undefined, map: (raw: Record<string, unknown>, index: number) => T): T[] {
    if (!text) return [];
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(match[0]);
    } catch {
        try {
            parsed = JSON.parse(match[0].replace(/,\s*([}\]])/g, "$1"));
        } catch {
            return [];
        }
    }
    const raw = (parsed as { items?: unknown }).items;
    if (!Array.isArray(raw)) return [];
    return raw.map((item, index) => map((item ?? {}) as Record<string, unknown>, index));
}

function clampPercent(value: unknown): number | null {
    const num = Number(value);
    if (!Number.isFinite(num)) return null;
    return Math.max(0, Math.min(1000, num));
}

export function parseSolved(text: string | null | undefined): SolvedItem[] {
    return parseItems(text, (item, index) => ({
        no: String(item.no ?? `第${index + 1}题`).slice(0, 20),
        question: String(item.q ?? item.question ?? "").slice(0, 300),
        answer: String(item.answer ?? item.correct ?? "").slice(0, 200),
        type: typeof item.type === "string" ? item.type : null,
        subject: typeof item.subject === "string" ? item.subject : null,
        top: clampPercent(item.top),
        bottom: clampPercent(item.bottom),
    }));
}

export function parseStudent(text: string | null | undefined): StudentItem[] {
    return parseItems(text, (item, index) => ({
        no: String(item.no ?? `第${index + 1}题`).slice(0, 20),
        student: String(item.student ?? item.answer ?? "").slice(0, 200),
    }));
}

/** 第一段：把印刷题干转成纯文字（不解答、不带手写） */
export const TRANSCRIBE_SYSTEM = `【角色】
你是题目转写器。

【任务】
把这页作业的**印刷题干**按题号转写成文字清单。

【铁律】
1. **完全忽略一切手写**：铅笔/黑笔作答、红笔批改、勾叉、订正涂改，都不是题目，禁止写入。
2. **不要解题、不要输出答案**，只转写题干原意（可精简，但数字、单位、选项必须准确）。
3. 看不清的题干该处写 [?]，不要猜。
4. 一页可能多科，每题单独给 subject（math / chinese / english / science）。
5. 题号用页面上的原文（如 1(1)、二(3)、4-1(2)）。

【输出格式】
只输出 JSON：
{"items":[{"no":"1(1)","q":"给单词 shell 选择相应图片","type":"选择题","subject":"english"}]}`;

export const TRANSCRIBE_USER = "请按约定 JSON 转写这一页的印刷题干。";

/** 第二段：只根据文字题干解题（**不提供图片**，模型看不到任何手写） */
export const SOLVE_FROM_TEXT_SYSTEM = `【角色】
你是小学作业的标准答案生成器。

【输入】
你会收到一个 JSON，包含若干道题的题号与题干文字。**没有图片**。

【任务】
逐题给出正确答案。

【规则】
1. 选择题给选项字母；多选按题目顺序用逗号连接。
2. 计算题给出最终结果，题目要求单位时带单位。
3. 语音/发音类题（如判断两个单词画线部分发音是否相同）必须自己判断发音，不要参照外部信息。
4. 题干含 [?] 或缺信息、无法确定答案时，answer 填空字符串，**不要猜**。

【输出格式】
只输出 JSON：
{"items":[{"no":"1(1)","answer":"B"}]}`;

export function buildSolveFromTextUser(questions: { no: string; q: string }[]): string {
    return `题目清单：\n${JSON.stringify({ items: questions })}\n请按约定 JSON 输出每题标准答案。`;
}

export function parseTranscribed(text: string | null | undefined): SolvedItem[] {
    return parseItems(text, (item, index) => ({
        no: String(item.no ?? `第${index + 1}题`).slice(0, 20),
        question: String(item.q ?? item.question ?? "").slice(0, 200),
        answer: "",
        type: typeof item.type === "string" ? item.type : null,
        subject: typeof item.subject === "string" ? item.subject : null,
        top: clampPercent(item.top),
        bottom: clampPercent(item.bottom),
    }));
}

/** 只解析第二段的答案，合并到题干上 */
export function parseAnswers(text: string | null | undefined): { no: string; answer: string }[] {
    return parseItems(text, (item, index) => ({
        no: String(item.no ?? `第${index + 1}题`).slice(0, 20),
        answer: String(item.answer ?? item.correct ?? "").slice(0, 200),
    }));
}


/* ============ P1：Markdown 分节解题（替代严格 JSON，避免长页截断） ============ */

export const SOLVE_MARKDOWN_SYSTEM = `【角色】
你是小学作业批改助手。读这一页，逐小题输出（一条 = 卷面上一个有自己题号/作答位的小题）。

【每题格式】
### GROUP
这道小题所属的大题，逐字照抄大题号/标题（如「六、解决问题」「第12题」）；独立一题写「无」
### GROUP_STEM
这道小题所属**大题的共享题干要求**（逐字照抄，如「一 选出与画线单词同类的一项。」「二 单项选择。」）；没有就写「无」
### MATERIAL
该组共享的材料、图形说明（如「一块长方形绿地面积320m²，如下图…」）。**只在同组第一条写内容，同组后续小题写「—」**
### PROBLEM_TEXT
题号 + 题干原文（选择题把 A/B/C/D 选项文字写出来；分小问时保留（1）（2）标号）
**作答位置一个都不能丢**（用户 2026-11-20 明确要求）：
- 原文里的横线（连续下划线）、作答括号「（　）」、「我是这样列式的：____」、「数量关系式：____」、「答：____」全部原样写出，不许省略成空白；
- 原文里的表格用 Markdown 表格转写，一行一格（如「单价 / 数量 / 总价」三列表），不要把表格压成一句话；
- 题干里表示书写位置的连续下划线统一写成 4 个以上半角下划线，不要改成长横线或空白；
- 原文要求「画直线／画波浪线」等标注动作时，把被标注的表格列一并写出。
### TYPE
本小题的题型大类，三选一：objective（有唯一标准答案：选择/判断/填空/计算）｜subjective（主观题：简答/问答/写话/作文等开放题）｜unknown（不确定就写 unknown）
### FORMAT
答题形式，四选一：choice（选择）｜fill_blank（填空）｜other（其他）｜unknown
### ANSWERMODE
这个小题的答案与填写顺序是否有关：ordered（按空依次对位，顺序固定）｜unordered（答案是一组结果、顺序不限，如「写一写所有可能的数」「哪些」）｜unknown（不确定就写 unknown）
### STUDENT_ANSWER
学生在**这一小题**上写的内容：只抄手写笔迹（竖式、算式、答句都算），老师红笔批改/勾叉/订正不算；没写就留空
**逐字照字形抄，绝对不要按正确答案自动纠正错别字/同音字**（如学生写「严诉」就必须抄「严诉」，看清偏旁：讠≠肃）——
把错别字抄成正确写法，等于把错题判成对题，这是批改的根。
### EXPLANATION
围绕**这道题考查的知识点**写，目的是让孩子掌握这一类题，不是只给得数：
1. 考什么：一句话点出知识点/规律/方法
2. 怎么用：把条件代入规律推理；只要求判断/比较/选择时，不写具体计算结果
3. 易错点：一句话说明容易错在哪
（可加 #### Step N 分段，但不要罗列各选项得数、不要写计算流水账）
### ANSWER
正确答案（只写结果）。作图题/画图题写「作图题，答案见原图」
### BAND
这一小题在本页的纵向范围：{"top":80,"bottom":150}（0=页顶，1000=页底，必须包含学生作答区域）

【铁律】
0. **条数 = 卷面小题数，整道大题不是一条**（2026-12-18 用户明确要求）：
   - 「一、填空题 1~12」→ 输出 12 条；「二、选择题 1~5」→ 5 条；
   - 「三、计算 · 直接写出得数」12 个算式 → 12 条；「列竖式计算」5 个算式 → 5 条（**一个算式一条**，不许把整栏写成一条）；
   - **ANSWER 只写本条这一小题的答案**，禁止写成「1. … 2. …」这种编号列表；出现编号列表说明你合并了题，必须拆开重写；
   - **大题标题（一、填空题 / 二、选择题 / 三、计算）不是 GROUP**，它不会把小题黏在一起；GROUP 只用来标记「共用同一段材料」；
   - 自检：只输出 3 条而卷面有三十来道小题，就是违反了本条。
1. **解析围绕知识点写，不写计算流水账**——把各个选项分别算出得数即不合格；题目只要求判断/比较/选择时，解析里不要出现具体得数。EXPLANATION 每道题都要写，但不许空泛。
2. **先独立思考出 ANSWER，再看 STUDENT_ANSWER**；ANSWER 绝不能受学生作答影响。
3. 一道小题一段，禁止漏题；题目多也要全部输出。
4. **GROUP 只在「共用同一段材料/图形/公共条件」时才写**（如阅读短文、（1）（2）共用同一个长方形图）：
   - 共用材料 → 同一个小问一条，GROUP 写同一段材料标识，MATERIAL 只在第一条写内容，后续写「—」；
   - **各自独立成题 → GROUP 一律写「无」**：如 (1)(2)(3) 各有自己的题干与作答位（本例「单价/总价/数量关系式」三小问、「乘积最大/最小/末尾两个0」三小问），必须各成一条，不许合并；
   - 纯口算/竖式的一栏多行（同一列算式）→ **每个算式各一条**，不许把整栏写成一条；每条只属于自己的得数。
   判断标准：**合并后孩子看到的是不是一道题的多个小问**；若原本是并列的独立题目，就不能合并。
5. STUDENT_ANSWER 必须是这一小题的作答，不要串到别的题。
6. 忽略红笔批改痕迹。
7. BAND 必须是这一小题自己的纵向范围；左右并排的小题区间可以相同。
8. 题与题之间单独一行：---PROBLEM_SEPARATOR---
9. **一个小问 = 一条**：同一大题下的 (1)(2)(3) 若各自有独立的作答位置（各自的括号／横线／列式空），必须分别输出，不许压成一句话；原文若有「三行／三空」这类重复作答位，也按 (1)(2)(3) 逐条输出，不许只留一条。`;

export const SOLVE_MARKDOWN_USER = "请按约定格式输出这一页每一道题的题干、分步解析与答案。";

/** 结构化解析结果（Markdown 分节 → 对象） */
/**
 * 单题解析（按需生成）：批改主路径不再产出解析，判错/存疑的题点开时才生成。
 * 口吻与原来的 EXPLANATION 一致：考什么 / 怎么用 / 易错点，围绕知识点讲，而不是算一遍题。
 */
export const ITEM_ANALYSIS_SYSTEM = `【角色】
你是小学老师，要把一道**学生做错或没做对的题**讲清楚，目标是让孩子掌握这一类题。

【输出格式】
只输出三段，不要寒暄、不要标题层级、不要 Markdown 代码块：
【考什么】一句话点出这道题考的知识点/规律/方法
【怎么用】把本题的条件代入那个规律上推理；只要求判断/比较/选择的题，不要写具体计算结果
【易错点】一句话说明孩子容易错在哪（结合他的实际作答）

【铁律】
1. 紧扣知识点讲这类题的做法，不要写成计算流水账，不要把每个选项都算一遍。
2. 不要重复题干，不要输出答案以外的题目原文。
3. 语言简短，三段合计不超过 120 字。`;

/** 组装单题解析的 user 消息 */
export function buildItemAnalysisUser(input: {
    questionText: string;
    answerText: string | null;
    studentAnswer?: string | null;
    subject?: string | null;
    gradeSemester?: string | null;
}): string {
    const lines = [`【题目】${input.questionText}`];
    if (input.answerText) lines.push(`【正确答案】${input.answerText}`);
    if (input.studentAnswer) lines.push(`【学生作答】${input.studentAnswer}`);
    if (input.subject) lines.push(`【学科】${input.subject}`);
    if (input.gradeSemester) lines.push(`【年级】${input.gradeSemester}`);
    return lines.join("\n");
}

export interface MarkdownSolution {
    no: string;
    /** 所属大题（用于把小问合并成一条） */
    group?: string;
    /** 该组共享材料（只有组内第一条有内容） */
    material?: string;
    /** 所属大题的共享题干要求（如「一 选出与画线单词同类的一项。」） */
    groupStem?: string;
    question: string;
    answer: string;
    explanation: string;
    /** 学生手写作答（同一题） */
    studentAnswer: string;
    /** 该题在本页的纵向区间（0-1000） */
    top: number | null;
    bottom: number | null;
    /** 可选弱信号题型：objective | subjective | unknown */
    type?: string;
    /** 可选弱信号答题形式：choice | fill_blank | other | unknown */
    format?: string;
    /** 多空答案是否与顺序有关：ordered | unordered | unknown（弱信号，缺失/非法=unknown） */
    answerMode?: string;
}

function normalizeSolutionEnum(raw: string, allowed: readonly string[]): string {
    const lower = (raw ?? "").toLowerCase();
    const hit = allowed.find((value) => value !== "unknown" && new RegExp(`(?:^|[^a-z])${value}(?:[^a-z]|$)`).test(lower));
    return hit ?? "unknown";
}

const SECTION_RE = /^###\s*(GROUP_STEM|GROUP|MATERIAL|PROBLEM_TEXT|TYPE|FORMAT|ANSWERMODE|STUDENT_ANSWER|EXPLANATION|ANSWER|BAND)\s*$/i;

/**
 * 兼容模型返回的 JSON 数组格式（2026-12-16 实测：补抽调用在「按约定 JSON 输出」诱导下
 * 吐出 [{GROUP,PROBLEM_TEXT,ANSWER,BAND:{top,bottom}}...]，Markdown 分节解析会得到 0 题）。
 * 字段名与 Markdown 分节一致；只在检测到顶层 JSON 数组时才走这里，否则返回 null 走原 Markdown 解析。
 */
function parseJsonSolutions(text: string): MarkdownSolution[] | null {
    const clean = text.replace(/```json/gi, "").replace(/```/g, "").trim();
    if (!clean.startsWith("[")) return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(clean);
    } catch {
        return null;
    }
    if (!Array.isArray(parsed)) return null;
    const clamp = (v: unknown): number | null => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(0, Math.min(1000, Math.round(n))) : null;
    };
    const out: MarkdownSolution[] = [];
    for (const entry of parsed) {
        if (!entry || typeof entry !== "object") continue;
        const r = entry as Record<string, unknown>;
        const s = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
        const question = s("PROBLEM_TEXT").trim();
        const answer = s("ANSWER").trim();
        if (!question && !answer) continue;
        const band = r.BAND && typeof r.BAND === "object" ? (r.BAND as Record<string, unknown>) : {};
        const groupStem = s("GROUP_STEM").trim();
        out.push({
            no: (question.match(/^第?\s*[\d一二三四五六七八九十]+\s*[.．、]?/) ?? [""])[0].replace(/\s/g, "").slice(0, 20),
            group: s("GROUP").trim() || "无",
            groupStem: groupStem && groupStem !== "无" ? groupStem.slice(0, 200) : undefined,
            material: s("MATERIAL").trim(),
            question: question.slice(0, 3000),
            answer: cleanAnswerText(answer).slice(0, 500),
            explanation: s("EXPLANATION").slice(0, 8000),
            studentAnswer: cleanStudentAnswer(stripSeparatorNoise(s("STUDENT_ANSWER"))).slice(0, 800),
            top: clamp(band.top),
            bottom: clamp(band.bottom),
            type: normalizeSolutionEnum(s("TYPE"), ["objective", "subjective", "unknown"] as const),
            format: normalizeSolutionEnum(s("FORMAT"), ["fill_blank", "choice", "other", "unknown"] as const),
            answerMode: normalizeSolutionEnum(s("ANSWERMODE"), ["ordered", "unordered", "unknown"] as const),
        });
    }
    return out.length > 0 ? out : null;
}

/** 解析 Markdown 分节解题结果；容忍缺失小节与多余空行；兼容模型偶尔返回的 JSON 数组 */
/**
 * 去掉模型多吐出来的分隔线残渣（2026-12-18）：模型有时把 `---PROBLEM_SEPARATOR---`
 * 或 Markdown 分隔线 `---` 写进 ANSWER 等段落，答案变成「360\n---」→ 跟学生答案比对不上，
 * 整页 14 道题被判「存疑」。这里把这类行统一清掉。
 */
export function stripSeparatorNoise(text: string | null | undefined): string {
    return (text ?? "")
        .replace(/^\s*-{2,}\s*PROBLEM_SEPARATOR\s*-{2,}\s*$/gim, "")
        .replace(/-{2,}\s*PROBLEM_SEPARATOR\s*-{2,}/gi, "")
        .replace(/^\s*[-—–]{3,}\s*$/gim, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/** 去掉题干开头的题号（第3题 / 3. / 3、 / （3））；算式开头的数字（72÷6=）不是题号，必须保留 */
function stripQuestionLabel(text: string): string {
    let out = text.trimStart();
    for (let i = 0; i < 3; i += 1) {
        const next = out
            .replace(/^第\s*[\d一二三四五六七八九十]+\s*题\s*[.．、:：]?\s*/, "")
            .replace(/^[\d一二三四五六七八九十]{1,3}\s*[.．、](?!\d)\s*/, "")
            .replace(/^[（(]\s*\d{1,2}\s*[)）]\s*/, "");
        if (next === out) break;
        out = next;
    }
    return out.trim();
}

export function parseMarkdownSolutions(text: string | null | undefined): MarkdownSolution[] {
    if (!text) return [];
    const jsonResult = parseJsonSolutions(text);
    if (jsonResult) return jsonResult;
    let chunks = text.split(/---\s*PROBLEM_SEPARATOR\s*---/i);
    // 模型偶尔不输出约定的 PROBLEM_SEPARATOR（2026-12-16 实测 auto+reasoning_effort none 用 Markdown --- 分隔）：
    // 没有分隔符但出现了多个 ### PROBLEM_TEXT → 按新的 ### GROUP 块边界切题，否则整页会并成 1 道题
    if (chunks.length === 1 && (text.match(/###\s*PROBLEM_TEXT/gi) ?? []).length > 1) {
        const byGroup = text.split(/(?=^###\s*GROUP\s*$)/im).filter((s) => s.trim().length > 0);
        if (byGroup.length > 1) chunks = byGroup;
    }
    const out: MarkdownSolution[] = [];
    for (const chunk of chunks) {
        const lines = chunk.split("\n");
        let key: string | null = null;
        const buf: Record<string, string[]> = { GROUP: [], GROUP_STEM: [], MATERIAL: [], PROBLEM_TEXT: [], TYPE: [], FORMAT: [], ANSWERMODE: [], STUDENT_ANSWER: [], EXPLANATION: [], ANSWER: [], BAND: [] };
        for (const line of lines) {
            const m = SECTION_RE.exec(line.trim());
            if (m) {
                key = m[1].toUpperCase();
                continue;
            }
            if (key && buf[key]) buf[key].push(line);
        }
        const question = stripSeparatorNoise(buf.PROBLEM_TEXT.join("\n"));
        const answer = stripSeparatorNoise(buf.ANSWER.join("\n"));
        const explanation = stripSeparatorNoise(buf.EXPLANATION.join("\n"));
        if (!question && !answer) continue;
        // 题号：只认「第X题 / X. / X、 / （X）」这种带分隔符的写法。
        // 2026-12-18 修：原正则把「72÷6=____」开头的 72 当题号吃掉，口算题变成「÷6=____」，
        // 再多条被去掉数字后相似度去重，整栏 12 个算式只剩几条。算式开头是数字但不是题号，不能剥。
        const noMatch = question.match(/^(第\s*[\d一二三四五六七八九十]+\s*题|[\d一二三四五六七八九十]{1,3}\s*[.．、]|[（(]\s*\d{1,2}\s*[)）])/);
        const rawNo = (noMatch?.[0] ?? "").replace(/\s+/g, "").slice(0, 20);
        const cleaned = stripQuestionLabel(question);
        // BAND 段形如 {"top":80,"bottom":150}
        const bandText = buf.BAND.join("\n");
        let top: number | null = null;
        let bottom: number | null = null;
        const bandMatch = bandText.match(/\{[\s\S]*\}/);
        if (bandMatch) {
            try {
                const band = JSON.parse(bandMatch[0].replace(/,\s*([}\]])/g, "$1")) as { top?: unknown; bottom?: unknown };
                top = clampPercent(band.top);
                bottom = clampPercent(band.bottom);
            } catch {
                top = null;
                bottom = null;
            }
        }

        const rawGroupStem = buf.GROUP_STEM.join(" ").trim().replace(/^[：:\s]+/, "");
        out.push({
            no: rawNo,
            group: buf.GROUP.join(" ").trim().replace(/^[：:\s]+/, "") || "无",
            groupStem: rawGroupStem && rawGroupStem !== "无" ? rawGroupStem.slice(0, 200) : undefined,
            material: buf.MATERIAL.join("\n").trim(),
            question: (cleaned || question).slice(0, 3000),
            answer: cleanAnswerText(answer).slice(0, 500),
            explanation: explanation.slice(0, 8000),
            studentAnswer: cleanStudentAnswer(stripSeparatorNoise(buf.STUDENT_ANSWER.join("\n"))).slice(0, 800),
            top,
            bottom,
            // 可选弱信号题型（v2 收敛）：缺失/非法一律 unknown，绝不因此丢题或改判
            type: normalizeSolutionEnum(buf.TYPE.join(" "), ["objective", "subjective", "unknown"] as const),
            format: normalizeSolutionEnum(buf.FORMAT.join(" "), ["fill_blank", "choice", "other", "unknown"] as const),
            // 可选弱信号：多空答案是否与顺序有关（缺失/非法 = unknown，判分按 ordered 走）
            answerMode: normalizeSolutionEnum(buf.ANSWERMODE.join(" "), ["ordered", "unordered", "unknown"] as const),
        });
    }
    return out;
}

/* ============ 题目纵向区间（单独一次轻量调用，输出小、不易截断） ============ */

export const BAND_SYSTEM = `你是版面标注器。读这一页，给出**每道小题**的纵向范围。
规则：
1. top = 题干开始（0-1000，相对纸面），bottom = 该题结束（必须包含学生作答区域）。
2. 小题之间不要重叠；一题一条，禁止合并。
3. 同时给出这一页的主要学科（math / chinese / english / science，多科时写 mixed）。
4. 只输出 JSON：{"subject":"math","items":[{"no":"1(1)","top":80,"bottom":120}]}
4. 看不清就按相邻题的中线估，不要留空。`;

export const BAND_USER = "请输出每道小题的纵向范围 JSON。";

export interface BandItem {
    no: string;
    top: number;
    bottom: number;
}

export function parseBands(text: string | null | undefined): BandItem[] {
    return parseItems(text, (item, index) => ({
        no: String(item.no ?? index + 1),
        top: clampPercent(item.top) ?? 0,
        bottom: clampPercent(item.bottom) ?? 0,
    }));
}

export interface BandResult {
    subject: string | null;
    items: BandItem[];
}

/** 区间 + 学科（同一份 JSON 根对象里取） */
export function parseBandResult(text: string | null | undefined): BandResult {
    const items = parseBands(text);
    let subject: string | null = null;
    const match = (text ?? "").match(/\{[\s\S]*\}/);
    if (match) {
        try {
            const parsed = JSON.parse(match[0].replace(/,\s*([}\]])/g, "$1")) as { subject?: unknown };
            if (typeof parsed.subject === "string") {
                const value = parsed.subject.trim().toLowerCase();
                subject = ["math", "chinese", "english", "science"].includes(value) ? value : value === "mixed" ? "mixed" : null;
            }
        } catch {
            subject = null;
        }
    }
    return { subject, items };
}


/* ============ 单题补解（漏题 / 题干为空时的兜底） ============ */

export const SINGLE_SOLVE_SYSTEM = `【角色】
你是小学作业解题器。图片里**只有一道题**（可能带学生笔迹）。

【任务】
输出这道题的：题干原文、分步解析、最终答案。

【规则】
1. 忽略手写与红笔批改，只依据印刷题干。
2. 格式：
### PROBLEM_TEXT
题干原文（含选项文字）
### EXPLANATION
围绕**这道题考查的知识点**写，目的是掌握这一类题，不是只给得数：
1. 考什么：一句话点出知识点/规律/方法
2. 怎么用：把条件代入规律推理；只要求判断/比较/选择时，不写具体计算结果
3. 易错点：一句话说明容易错在哪
（可加 #### Step N 分段，但不要罗列各选项得数、不要写计算流水账）
### ANSWER
最终答案（只写结果）
3. **作图题/画图题**：ANSWER 写「作图题，答案见原图」，EXPLANATION 写画法步骤；不要把题干抄进 ANSWER。
4. 图片里若确实没有题干，PROBLEM_TEXT 写「[?]」，ANSWER 写「未知」。`;

export const SINGLE_SOLVE_USER = "请输出这张图片里那道题的题干、分步解析与答案。";


/* ============ 按题裁图读学生作答（几何对齐，避免题号错位） ============ */

export const READ_ONE_STUDENT_SYSTEM = `图片里只有一道题。请只输出**学生在这道题上写的内容**：
1. 只识别铅笔/圆珠笔的手写笔迹；老师的红笔批改、勾叉、订正不算学生答案。
2. 学生没写就输出空字符串。
3. **逐字照字形抄，不要按正确答案改错别字/同音字**（学生写「严诉」就抄「严诉」，看清偏旁）。
3. **只输出作答内容本身**，不要题干、不要解释、不要加「答案：」前缀。
4. 竖式、多行作答可换行输出。`;

export const READ_ONE_STUDENT_USER = "请输出学生在这道题上的作答（只输出内容本身）。";

/** 把模型返回的单题作答清理成纯文本 */
export /** 答案解析分离：答案只留结果，去掉「验算」「答句」等附加内容 */
function cleanAnswerText(text: string): string {
    let value = (text || "").replace(/^\$\$?\s*/, "").trim();
    // 「8100；验算：8100÷25=324」/「8100（验算：…）」→ 8100
    value = value.split(/[；;]\s*(?:验算|检验|答)/)[0];
    value = value.split(/[（(]\s*(?:验算|检验|答)/)[0];
    // 「8100（或25×324=8100）」→ 8100
    value = value.split(/[（(]\s*或/)[0];
    // 去掉结果后面的括号补充说明（保留带单位括号前的内容）
    value = value.replace(/[（(]\s*(?:或|也可以|即)[^）)]*[）)]/g, "");
    return value.trim();
}

export function cleanStudentAnswer(text: string | null | undefined): string {
    if (!text) return "";
    const cleaned = text
        .replace(/```[a-zA-Z]*/g, " ")
        .replace(/```/g, " ")
        .replace(/^\s*(学生作答|作答|答案)[:：]\s*/i, "")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    if (/^(无|未作答|没有作答|空|空白|none|null|n\/a|-+)$/i.test(cleaned)) return "";
    return cleaned.slice(0, 600);
}
