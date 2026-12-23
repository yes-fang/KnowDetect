/**
 * 题干渲染前的清洗（错题详情 / 打印共用）：
 *
 * 1. 「图示：…」「配图：…」「注：…」这类是给 AI 看/给读屏看的图注说明，
 *    打印和阅读时应当由配图本身表达，不该出现在题干正文里（用户 2026-11-19 A6sWUf）。
 * 2. 「1. 观察柱形图…」这种行首编号会被 Markdown 当成有序列表，
 *    渲染成「题号单独一行 + 正文缩进」，还会让后面的选项看起来比题干更靠左。
 *    把半角句点换成全角「．」，Markdown 就不认它是列表，题号与题干自然同行。
 */
const META_LINE = /^\s*(图示|配图|附图|示意图|注|备注|说明)[:：]/;
const LEADING_NUMBER = /^(\s*)(\d{1,2})\.\s+/gm;

/**
 * 抽掉题干开头的大题号（「第5题」/「9.」/「5、」），返回题号与剩余正文。
 * 小题号（1）（2）不动 —— 它们属于正文结构，用户要求保留。
 */
export function extractStemNumber(text: string | null | undefined): { number: string | null; rest: string } {
    const raw = (text ?? "").replace(/\\n/g, "\n");
    const match = raw.match(/^\s*(第\s*\d+\s*题|\d{1,2}\s*[.．、])\s*[\n\u3000 ]*/);
    if (!match) return { number: null, rest: raw };
    const number = match[1].replace(/\s+/g, "");
    return { number, rest: raw.slice(match[0].length) };
}

/**
 * 「括号作答位」形态归一化（错题详情 / 打印共用，2026-11-20 用户 5n4KQi）。
 *
 * OCR 录进来的英语选择题有两种写法：
 *   · `（____）1.` + 选项各自一行（WyCpEw）
 *   · `1. ( ) A. teacher B. doctor C. sweep`（题号在前、选项同行，5n4KQi）
 * 内容完全一样，但下游一律按「行首是括号作答位」解析，题号在前的形态会被判成普通正文：
 *   详情页被「空格对齐成列」分支拆成网格（括号被切成 `（` 和 `）1. A. teacher` 两格），
 *   打印页退回整体选项拆栏。所以在**入口处**统一重排，而不是每个渲染分支各认一套形态。
 *
 * 输出：`（　）1. A. teacher　　  B. doctor　　  C. sweep`（括号作答位在前 + 选项间全角双空格）。
 * 只重排文字顺序、不改内容；`changed` 供调用方判断是否发生过重排。
 */
export function normalizeBracketSlot(text: string | null | undefined): { text: string; changed: boolean } {
    let changed = false;
    const lines = (text ?? "").split("\n").map((raw) => {
        const line = raw.trim();
        if (!line) return raw;
        // ① `1. ( ) A. x B. y` → `（　）1. A. x　　B. y`
        //    括号里可能被 OCR/答案撑出空白或下划线，放宽到 8 个字符
        const head = line.match(/^(\d{1,2})\s*[.、．]\s*[（(]\s*[_＿\s]{0,8}[）)]\s*(.+)$/);
        if (head) {
            changed = true;
            return `（　）${head[1]}. ${spreadInlineOptions(head[2].trim())}`;
        }
        // ② `（ ）1. xxx` → `（　）1. xxx`（括号统一成留白作答位）
        const tail = line.match(/^[（(]\s*[_＿\s]{0,8}[）)]\s*(\d{1,2})\s*[.、．]\s*(.*)$/);
        if (tail) {
            changed = true;
            return `（　）${tail[1]}. ${spreadInlineOptions((tail[2] ?? "").trim())}`.trimEnd();
        }
        return raw;
    });
    return { text: lines.join("\n"), changed };
}

/** 同一行的多个选项之间用两个全角空格隔开，避免挤成一团 */
function spreadInlineOptions(text: string): string {
    return text.replace(/\s+(?=[A-D][.．、)）]\s)/g, "\u3000\u3000");
}

export function cleanStemText(text: string | null | undefined): string {
    const raw = (text ?? "").replace(/\\n/g, "\n");
    const kept = raw
        .split("\n")
        .filter((line) => !META_LINE.test(line));

    // OCR 常在句中折断：「…可行的改进方法是」+「（____）。」
    // 这类极短续行（含填空横线 / 以括号开头）并回上一行，否则会单独占一行
    // （2026-11-20 用户反馈 nVmMTt）。
    for (let i = kept.length - 1; i > 0; i -= 1) {
        const line = kept[i].trim();
        const prev = kept[i - 1];
        // 「（____）1.」是新的小问起点（括号作答位 + 题号），不是上一行的续行，
        // 否则会被并到上一个选项行尾（WyCpEw：C. farmer（____）2.）
        const isNewItemHead = /^[（(][\s_＿]{2,}[）)]\s*\d/.test(line);
        // 以横线开头的续行（1aYFKJ：`____ ∘。小明是在下午…`）即使较长也要并回上一行，
        // 否则会出现「一行没写满就换行」。上限放到 200 字：这类行几乎不可能是独立新条目，
        // 原来是 40 字，导致 57 字的续行被挡住、横线被迫另起一行（用户 2026-11-21 1aYFKJ）。
        const startsWithBlank = /^[＿_]{2,}/.test(line);
        const isContinuation = !isNewItemHead
            && (line.length <= 10 || (startsWithBlank && line.length <= 200))
            && (/_{2,}/.test(line) || /^[（(]/.test(line));
        if (isContinuation && !/[。！？；：:!?]$/.test(prev.trim())) {
            kept[i - 1] = `${prev}${line}`;
            kept.splice(i, 1);
        }
    }

    // 「靠行首空格居中」的标题（如语文阅读题的篇名「潘多拉的盒子」）：
    // Markdown 会吃掉行首空格 → 变成左对齐。这里转成 [文字](#center)，由渲染器居中。
    // 古诗词：有作者行（[唐]刘禹锡 等）时整首居中（诗题/作者/诗句），3RHejH
    const isPoem = kept.some((line) => /^\s*[\[（(【]?\s*(唐|宋|元|明|清|汉|三国|晋|南北朝)\s*[\]）)】]/.test(line));
    const centered = kept.map((line) => {
        if (isPoem) {
            const trimmed = line.trim();
            if (!trimmed) return line;
            return `[${trimmed}](#center)`;
        }
        // 只有「缩进 ≥6 格」的短行才算标题：正文段落通常缩进 2~4 格，不能误判
        const match = line.match(/^[\u3000 ]{6,}(\S[^\n]{0,20})$/);
        if (!match) return line;
        const text = match[1].trim();
        if (/[，。！？；：、,.!?;:…]$/.test(text)) return line;
        return `[${text}](#center)`;
    });

    // 阅读题首行标题：顶格、短、无标点结尾 → 视为文章标题居中（boP9Mr「二郎神担山赶太阳」）
    // 2026-12-15 两个守卫（QJNeZD/So6fP2 误居中）：
    //   1. 首行带分值「（3分）」是题干要求，不是文章标题 → 不判
    //   2. 标题下紧跟的是「小问行（(1)/①/数字题号）」→ 首行是题干/指令，不是文章标题。
    //      真正的文章标题后面是正文段落（二郎神担山赶太阳 → 传说在很久以前…）
    const firstContent = centered.findIndex((line) => line.trim() !== "");
    if (firstContent >= 0 && centered.length - firstContent >= 4) {
        const title = centered[firstContent].trim();
        // 以题号/序号开头的行是题目本身，不是文章标题（ZZX8Mz「1.肺是…」被误判成标题）
        const startsWithMarker = /^\s*(\d{1,2}\s*[.．、]|[（(]\s*\d+\s*[）)]|[①-⑳])/.test(title);
        // 分值标记：题干要求带分（「（3分）」「（4点）」，QJNeZD）→ 一定是题干不是标题
        const hasScoreMark = /[（(]\s*\d{1,2}\s*(分|点)\s*[）)]/.test(title);
        // 结构证据：标题下面紧跟的是「小问/大题的行」→ 首行只是题干/段落名，不居中（So6fP2）
        const nextLine = centered.slice(firstContent + 1).find((line) => line.trim() !== "");
        const followsQuestion = !nextLine || /^\s*([（(]\s*\d{1,2}\s*[）)]|[①-⑳])/.test(nextLine);
        // 只认「阅读短文」形态：后面至少有两个小问（1）（2），且整篇 ≥6 行
        const subQuestionCount = (raw.match(/[（(]\s*\d{1,2}\s*[）)]/g) ?? []).length;
        const looksLikePassage = centered.length >= 6 && subQuestionCount >= 2;
        const isTitle = looksLikePassage && !startsWithMarker && !hasScoreMark && !followsQuestion
            && title.length > 0 && title.length <= 20
            && !/[，。？；：、,.!?;:…]\s*$/.test(title)
            && !/[＿_]{2,}/.test(title);
        if (isTitle) {
            centered[firstContent] = `[${title}](#center)`;
            // 阅读短文正文段首缩进 2 字符（boP9Mr）：标题后的长正文行加全角两空格；
            // 小问（(1)/（1））与短行不缩进
            for (let i = firstContent + 1; i < centered.length; i += 1) {
                const t = centered[i].trim();
                if (!t) continue;
                if (/^[（(]\s*\d{1,2}\s*[）)]/.test(t)) continue;
                if (t.length < 25) continue;
                // 幂等：已经缩进过（cleanStemText 被调用两次：服务端定宽一次、渲染组件再一次）
                // 不能再加一遍 → 否则变成首行缩进 4 字符（boP9Mr/qjaDZd 打印实测）
                if (centered[i].startsWith("\u3000\u3000")) continue;
                // 统一成「2 个全角空格」：OCR 原文自带的行首半角空格（qjaDZd 有 4 个）先去掉，否则看起来像缩进 4 字符
                centered[i] = `\u3000\u3000${centered[i].replace(/^[\u3000\s]+/, "")}`;
            }
        }
    }

    // 半角下划线是 Markdown 的强调符号：`____` 成对出现时会被当成 **加粗** 吃掉，
    // 题干里的填空横线就整条消失（2026-11-20 用户反馈 PJvP9h）。
    // 统一换成全角下划线 ＿（U+FF3F）：视觉同样是横线，Markdown 不会解析它。
    //
    // 两种特殊横线要区别对待（2026-11-20 用户 boP9Mr）：
    //   · 引号里的「请用“____”画出…」是**划线指令标记**，固定短横线，不随答案变长；
    //   · 空括号「（ ）」在选择题里是选项作答位，留空白「（　　）」，非选择题才补作答横线。
    const choiceAhead = (lines: string[], index: number): boolean => {
        let hits = 0;
        for (let i = index + 1; i < Math.min(lines.length, index + 7); i += 1) {
            const line = lines[i].trim();
            if (/^[A-D][.、．]\s*\S/.test(line)) hits += 1;
            else if (hits > 0 && line !== "") break;
        }
        return hits >= 2;
    };

    const parens = centered.map((line, index) => {
        const withMarker = line.replace(/([“"'])\s*_{2,}\s*([”"'])/g, "$1＿＿$2");
        // 同一行就带着 ≥2 个选项 → 这是选择题的作答位（5n4KQi 的选项全部同行内联）
        const inlineChoice = (withMarker.match(/[A-D][.．、)）]\s*\S/g) ?? []).length >= 2;
        // 括号紧跟着题号（`（　）1.`）本身就是小问的作答位，必须留空白让学生填字母。
        // 补成「（＿＿＿）」会把括号撑宽、把选项挤到下一行，还会让后续按行解析认错
        // （5n4KQi / WyCpEw：用户 2026-11-20 反馈「括号被横线撑开」）
        return withMarker.replace(
            /[（(][\s\u3000]*[）)](\s*\d{1,2}\s*[.．、])?/g,
            (whole: string, number: string | undefined) =>
                // 括号后紧跟题号＝小问起点，只留一格空白：写成两格会命中
                // inlineOptionsAfterBlank 的 {2,} 判据，把多个小问并成一行（实测回归）
                number
                    ? `（\u3000）${number}`
                    : inlineChoice || choiceAhead(centered, index)
                      ? `（${"\u3000".repeat(2)}）`
                      : "（＿＿＿）",
        );
    });
    const blanks = parens.map((line) => line.replace(/_{2,}/g, (run) => "＿".repeat(run.length)));

    return separateLongOptionParagraphs(blanks.join("\n")).replace(LEADING_NUMBER, "$1$2．");
}

/**
 * 长选项（整句）单独成段。
 *
 * Markdown 会把连续行并进同一个 `<p>`（用 `<br/>` 换行），段落级样式（`pl-[3.5ch]` 缩进）
 * 就落不到每一行上——kRS7VR 的 A/B 长选项实测就是这样失效的。
 * 给「行首是 A./B. 且整行 >20 字」的选项前插一个空行，让它成为独立段落。
 */
export function separateLongOptionParagraphs(text: string): string {
    const out: string[] = [];
    for (const line of text.split("\n")) {
        const trimmed = line.trim();
        const isLongOption = /^[A-D][.．、)）]\s*\S/.test(trimmed) && trimmed.replace(/\s+/g, "").length > 20;
        if (isLongOption && out.length > 0 && out[out.length - 1].trim() !== "") out.push("");
        out.push(line);
    }
    return out.join("\n");
}
