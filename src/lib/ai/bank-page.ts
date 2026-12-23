/** 教辅 PDF 页级提取：一道大题一块，答案+解析+配图+知识点+难度一次输出 */

export interface BankPageItem {
    label: string;
    questionText: string;
    answerText: string;
    analysis: string;
    hasFigure: boolean;
    figureTop: number | null;
    figureBottom: number | null;
    tagsPrimary: string | null;
    tagsSecondary: string[];
    /** 模型原始 TAGS 段（诊断用，不落库） */
    rawTags?: string;
    difficulty: number | null;
    /** 大题前提：该题所属大题的共享题干要求（如「一 选出与画线单词同类的一项。」） */
    groupStem?: string;
}

export function buildBankPageSystem(
    tagList: { code: string; name: string }[],
    subjectName: string,
    gradeSemester: string,
    textLayer?: string | null,
    /** 只抽这些题号（分批抽取时用），为空表示整页都要 */
    onlyLabels?: string[] | null,
): string {
    const trimmedLayer = (textLayer ?? "").trim();
    const onlySection = onlyLabels && onlyLabels.length > 0
        ? `
【本次只抽这些题号】\n${onlyLabels.join("、")}\n其余题目**不要输出**；题号与你看到的原文一致时照抄，不一致时按图片上的题号写。\n`
        : "";
    const textSection = trimmedLayer.length >= 40
        ? `
【本页 PDF 文字层（原文，仅供校对；可能有乱序/页眉页脚；上标与分数等会丢失）】
${trimmedLayer.slice(0, 6000)}

【转录规则】
1. 题干、选项、数字、题号、单位以**文字层为准**，逐字照抄，不要改写、不要"通顺化"。
2. 上标（如 m²）、分数、根号、图形、下划线：文字层会丢失或损坏，这些**以图片为准**。
3. 文字层里的页眉、页脚、页码、书名等无关内容：丢弃，不要写进题干。
4. 文字层若明显乱序（双栏排版常见）：按图片的阅读顺序重排，不要照搬文字层顺序。
5. 文字层与图片冲突时：普通文字信文字层，图形与符号信图片；拿不准就按图片写并在 EXPLANATION 里不提这件事。
6. 只输出属于本题的部分；文字层没有的内容（配图、表格线）从图片读。`
        : "";

    const tagListText = tagList.length > 0
        ? tagList.map((tag) => `${tag.code}｜${tag.name}`).join("\n")
        : "（无可用知识点，TAGS 留空）";
    return `你是${gradeSemester}${subjectName}教辅的录题助手。读这一页，按【大题】输出（同一大题下的小题合并成一条，不要把 26×48、307×23 拆开）。
${onlySection}

每题输出九段：
### LABEL
这道题在书上的原题号，逐字照抄（如「第3题」「二、1」「(4)」）；没有题号就写「无」
### GROUP_STEM
这道题所属**大题的共享题干要求**（逐字照抄，如「一 选出与画线单词同类的一项。」「二 单项选择。」）；没有就写「无」
### PROBLEM_TEXT
题干原文 + 该大题下所有小题 + 选项。**严格按下面的格式**（Markdown，公式用 $...$）：
1. **每个选项必须单独一行**，以「A. 」「B. 」「C. 」「D. 」开头；**禁止把两个选项写在同一行**
2. 填空位置统一写成「（　　）」（全角括号内两个全角空格）；横线式填空写成「____」
3. 公式**不得跨行**：一个 $...$ 内不允许出现换行，长算式整段保持在同一行
4. 题目里出现配图的位置写成「[图1]」，多张依次写「[图1] [图2]」
5. 禁止出现「题干略」「（原题缺失）」等占位；看不清就按图片最接近的样子转录
6. 同一大题下的小题保留编号（(1)(2)(3)），每个小题一行

### ANSWER
正确答案（只写结果；多小题按顺序给；需要过程时最多写一行为什么）

### EXPLANATION
围绕**知识点**写，三小段，不写计算流水账：
1. 考什么：一句话点出规律/方法
2. 怎么用：代入规律推理；只要求判断/选择时不给具体得数
3. 易错点：一句话

### HAS_FIGURE
yes 或 no（这题是否有图/表格/图形需要保留）

### FIGURE_BAND
若 HAS_FIGURE=yes，给图形的纵向范围：{"top":120,"bottom":260}（0=页顶，1000=页底）；否则写 {"top":null,"bottom":null}

### TAGS
主知识点 + 最多 2 个次知识点，**只能从下面名单里挑**，写编码（KP- 开头）：
主：KP-xxx；次：KP-yyy；次：KP-zzz
知识点名单（编码｜名称，只能选这些）：
${tagListText}

### DIFFICULTY
1-5 的整数（1 最易，5 最难）

【铁律】
1. 一页有几道大题就输出几道，禁止漏题；题目多也要全部输出。
2. TAGS 里的名字必须与名单完全一致，名单里没有的宁可不写。
3. 题与题之间单独一行：---PAGE_ITEM---
${textSection}`;
}

export const BANK_PAGE_USER = "请按要求输出这一页的每一道大题。";

const SECTION_RE = /^###\s*(GROUP_STEM|LABEL|PROBLEM_TEXT|ANSWER|EXPLANATION|HAS_FIGURE|FIGURE_BAND|TAGS|DIFFICULTY)\s*$/i;

function parseBand(raw: string): { top: number | null; bottom: number | null } {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return { top: null, bottom: null };
    try {
        const obj = JSON.parse(match[0].replace(/,\s*([}\]])/g, "$1")) as { top?: unknown; bottom?: unknown };
        const toNum = (v: unknown) => {
            const n = Number(v);
            return Number.isFinite(n) ? Math.max(0, Math.min(1000, Math.round(n))) : null;
        };
        return { top: toNum(obj.top), bottom: toNum(obj.bottom) };
    } catch {
        return { top: null, bottom: null };
    }
}

function parseTags(
    raw: string,
    tagList: { code: string; name: string }[],
): { primary: string | null; secondary: string[] } {
    const byCode = new Map(tagList.map((tag) => [tag.code.toUpperCase(), tag.name]));
    const names = tagList.map((tag) => tag.name);

    const picked: string[] = [];
    const push = (name: string | null) => {
        if (name && !picked.includes(name) && picked.length < 3) picked.push(name);
    };

    // ① 直接抓 KP 编码（模型常写成「主：KP-…（名称）」或「KP-…」）
    for (const code of raw.match(/KP-[A-Z0-9-]+/gi) ?? []) {
        push(byCode.get(code.toUpperCase()) ?? null);
    }

    // ② 名称包含匹配（长名优先，避免「乘法」吃掉「笔算乘法」）
    if (picked.length === 0) {
        const sortedNames = [...names].sort((a, b) => b.length - a.length);
        for (const line of raw.split(/[；;\n]/)) {
            const hit = sortedNames.find((name) => line.includes(name));
            if (hit) push(hit);
        }
    }

    return { primary: picked[0] ?? null, secondary: picked.slice(1) };
}

/**
 * 录题文本规范化：把「选项黏连、填空丢失、图描述散落」三类缺陷在入库前修掉。
 * 纯函数、无副作用，可对存量数据重放。
 */
export function normalizeBankQuestionText(text: string): string {
    if (!text) return "";
    let out = text.replace(/\r\n?/g, "\n");
    // 1) 选项标记统一成「A. 」（含「配图/牌」的行是图注，不动）
    out = out.split("\n").map((line) => (
        /配图|牌/.test(line) ? line : line.replace(/^[ \t\u3000]*([A-D])\s*[、)）]\s*/, "$1. ")
    )).join("\n");
    // 2) 同一行里的第二个及以后的选项拆到新行（含全角空格分隔）
    out = out.replace(/[ \t\u3000]+(?=[A-D]\s*[.．、)）]\s*\S)/g, "\n");
    // 3) 空括号 → 统一填空占位；连续下划线统一成 4 个
    out = out.replace(/[（(]\s{0,6}[）)]/g, "（　　）");
    // 只补不足：1~3 个下划线补成 4 个；更长的保留原宽度（填空宽窄本身有语义）
    out = out.replace(/(?<![\d_])_{1,3}(?![\d_])/g, "____");
    // 4) 去掉被转义的下划线（Markdown 会把 \_ 当成字面量）
    out = out.replace(/\\_/g, "_");
    // 5) 图描述 → 图锚点
    out = out.replace(/[（(]\s*图\s*[:：][^）)]{0,40}[）)]/g, "[图1]");
    out = out.replace(/\[\s*图\s*[:：][^\]]{0,40}\]/g, "[图1]");
    // 6) 压掉多余空行
    out = out.replace(/\n{3,}/g, "\n\n").trim();
    return out;
}

export function parseBankPage(text: string, tagList: { code: string; name: string }[] = []): BankPageItem[] {
    const blocks = text.split(/---PAGE_ITEM---/).map((s) => s.trim()).filter((s) => s.includes("###"));
    const items: BankPageItem[] = [];
    for (const block of blocks) {
        const lines = block.split("\n");
        const buf: Record<string, string[]> = {
            GROUP_STEM: [],
            LABEL: [],
            PROBLEM_TEXT: [],
            ANSWER: [],
            EXPLANATION: [],
            HAS_FIGURE: [],
            FIGURE_BAND: [],
            TAGS: [],
            DIFFICULTY: [],
        };
        let current: string | null = null;
        for (const line of lines) {
            const m = line.match(SECTION_RE);
            if (m) {
                current = m[1].toUpperCase();
                continue;
            }
            if (current) buf[current].push(line);
        }
        const questionText = normalizeBankQuestionText(buf.PROBLEM_TEXT.join("\n").trim());
        if (questionText.length < 6) continue;
        const hasFigure = /yes|是|有/i.test(buf.HAS_FIGURE.join(" ").trim());
        const band = parseBand(buf.FIGURE_BAND.join("\n"));
        const tags = parseTags(buf.TAGS.join("\n"), tagList);
        const difficultyRaw = Number((buf.DIFFICULTY.join(" ").match(/[1-5]/) ?? [""])[0]);
        const answerText = buf.ANSWER.join("\n").trim();
        const analysis = buf.EXPLANATION.join("\n").trim();
        const rawLabel = buf.LABEL.join(" ").trim().replace(/^[：:\s]+/, "");
        const rawGroupStem = buf.GROUP_STEM.join(" ").trim().replace(/^[：:\s]+/, "");
        items.push({
            label: rawLabel && rawLabel !== "无" ? rawLabel.slice(0, 40) : `第${items.length + 1}题`,
            groupStem: rawGroupStem && rawGroupStem !== "无" ? rawGroupStem.slice(0, 200) : undefined,
            questionText: questionText.slice(0, 4000),
            answerText: answerText.slice(0, 1500),
            analysis: analysis.slice(0, 4000),
            hasFigure: hasFigure && band.top !== null && band.bottom !== null,
            figureTop: band.top,
            figureBottom: band.bottom,
            tagsPrimary: tags.primary,
            tagsSecondary: tags.secondary,
            rawTags: buf.TAGS.join("\n").trim().slice(0, 300),
            difficulty: Number.isFinite(difficultyRaw) ? difficultyRaw : null,
        });
    }
    return items;
}