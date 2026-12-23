/**
 * 按答案长度生成填空横线（2026-11-20 用户连续反馈后定稿）。
 *
 * 背景与教训：
 *   · 下划线必须用全角「＿」——半角 `__` 会被 Markdown 当加粗吃掉，横线整条消失（PJvP9h）；
 *   · 宽度只比答案字数多 10~20%（d4GGgf「太夸张」）；
 *   · 语文阅读题一个空往往对应整段小问答案，不能按标点暴力切（boP9Mr 第一小题要写 150 字）；
 *   · 「请用“____”画出…」里的横线是**划线指令标记**，不是作答横线，不能按答案加长（boP9Mr）。
 *
 * 规则：
 *   ① 按小问号（1）（2）（3）对齐：题干某小问的空只在该小问的答案块里找，不跨小问；
 *   ② 小问内独占一行的空 → 整行书写区，按答案字数给 1~3 行；
 *   ③ 行内空 → 宽度 = 答案字数 × 1.15，下限 4、上限 44；
 *   ④ 答案本身是选项符号（A/B/C/D）→ 括号里只留空白「（　　）」，不画横线（用户 2026-11-20）；
 *   ⑤ 引号里的横线（“____”）一律保持短标记，不参与任何缩放；
 *   ⑥ 答案与空位数量对不上（无法可靠配对）时，不改动原有横线。
 */

const BLANK = "＿";
const PER_CHAR = 1.15;
const MIN_LEN = 4;
const MAX_INLINE_LEN = 44;
const WRITING_LINE_LEN = 40;
/** 数学/理科填空题横线上限：12 格够写 11 位数（atxJsm 的 10000000000） */
const MAX_MATH_LEN = 12;
const MAX_WRITING_LINES = 3;
/** 划线指令标记的固定宽度：「请用“＿＿”画出…」 */
const MARKER_LEN = 2;

/** 引号包裹的横线是「划线指令」，先换成固定短片全角横线，后续不再处理 */
const QUOTED_BLANK = /([“"'])\s*[＿_]{2,}\s*([”"'])/g;

/** 去掉「（1）」小问编号、「（或苍翠）」备选、句末标点 */
function cleanPiece(piece: string): string {
    return piece
        .replace(/^\s*[（(]\s*\d{1,2}\s*[）)]\s*/, "")
        .replace(/^\s*\d{1,2}\s*[.、．]\s*/, "")
        .replace(/[（(]\s*或[^）)]*[）)]/g, "")
        .replace(/\s+/g, "")
        .replace(/[。；;]$/, "")
        .trim();
}

/** 把一段文字按小问号切成块；label 为 null 表示不属于任何小问（导语） */
export function splitBySubQuestion(text: string): { label: string | null; marker: string; body: string }[] {
    const re = /[（(]\s*(\d{1,2})\s*[）)]/g;
    const blocks: { label: string | null; marker: string; body: string }[] = [];
    let last = 0;
    let pending: { label: string | null; marker: string } | null = null;
    let match: RegExpExecArray | null;

    while ((match = re.exec(text)) !== null) {
        const before = text.slice(last, match.index);
        if (pending) {
            blocks.push({ ...pending, body: before });
        } else if (before) {
            blocks.push({ label: null, marker: "", body: before });
        }
        pending = { label: match[1], marker: match[0] };
        last = match.index + match[0].length;
    }

    const tail = text.slice(last);
    if (pending) blocks.push({ ...pending, body: tail });
    else if (tail) blocks.push({ label: null, marker: "", body: tail });

    return blocks;
}

/** 把答案拆成按顺序排列的「每个空的答案」 */
export function answerPieces(answer: string | null | undefined): string[] {
    const raw = (answer ?? "").replace(/\n+/g, "、").trim();
    if (!raw) return [];

    const bold = [...raw.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => cleanPiece(m[1])).filter(Boolean);
    if (bold.length > 0) return bold;

    return raw
        .split(/[；;，,、。\u3000]+/)
        .map(cleanPiece)
        .filter((piece) => piece.length > 0);
}

/** 这一空的答案是否只需要写选项符号（A / B / C / D，或「…（A. 氧气）」这种形式） */
export function isOptionPiece(piece: string): boolean {
    const clean = piece.replace(/\s+/g, "");
    if (/^[A-Da-d]{1,4}$/.test(clean)) return true;
    // 答案被写成「呼吸为消化提供（A. 氧气）」：这个空实际只要写 A
    return /[（(][A-Da-d]{1,4}[.、．:：][^）)]{0,8}[）)]/.test(clean);
}

/**
 * 提炼答案要素：数学答案常把解题过程整段写进答案
 *   `∠1=90°-28°=62°，是锐角` → `62°，是锐角`
 *   `除以 18（缩小到原来的 1/18）` → `除以18`
 */
export function refineAnswerPiece(piece: string): string {
    let text = piece.replace(/[（(][^）)]{0,40}[）)]/g, "").trim();
    const parts = text.split("=");
    if (parts.length > 1) text = parts[parts.length - 1];
    return text.replace(/\s+/g, "").trim();
}

/** 这条答案是不是「数学/数值」类：决定用 12 格上限还是 44 格 */
function looksNumeric(piece: string): boolean {
    return /[0-9０-９]|×|÷|≈|°|\\angle|\\times/.test(piece);
}

/** 单条横线长度：只比答案多 10~20%；数学类上限 12 格 */
export function blankWidthFor(answerPiece: string, max = MAX_INLINE_LEN): number {
    const refined = refineAnswerPiece(answerPiece);
    const limit = looksNumeric(answerPiece) ? Math.min(max, MAX_MATH_LEN) : max;
    const chars = Array.from(refined.replace(/\s+/g, "")).length;
    if (chars === 0) return MIN_LEN;
    return Math.max(MIN_LEN, Math.min(limit, Math.round(chars * PER_CHAR)));
}

function repeat(count: number): string {
    return BLANK.repeat(count);
}

/** 选项空：括号里留书写位、不画横线 */
const OPTION_PLACEHOLDER = `（${"\u3000".repeat(2)}）`;

/**
 * 这个括号空是不是「填选项/判对错」用的空（不需要横线）：
 *   · 后续 ≤5 行内出现 ≥2 个 A./B./C. 选项行（选择题）；
 *   · 或该空的答案是 T/F、单个选项字母、①②这种序号。
 * 2026-11-20 用户：5tSQVs 小题1、KPCcCd 括号里都被加了多余横线。
 */
function isOptionStyleBlank(lines: string[], index: number, piece: string): boolean {
    const code = piece.replace(/\s+/g, "");
    if (/^[A-Da-d]{1,4}$/.test(code) || /^[TF]$/i.test(code) || /^[①-⑳]$/.test(code)) return true;
    let options = 0;
    for (let i = index + 1; i < Math.min(lines.length, index + 6); i += 1) {
        const line = lines[i].trim();
        if (/^[A-D][.．、)）]\s*\S/.test(line)) options += 1;
        else if (options > 0 && line !== "") break;
    }
    return options >= 2;
}

/** 一个空对应答案块里的若干段时：段数够就逐段，不够合并，多了均分 */
function piecesFor(answerBody: string, count: number): string[] {
    const pieces = answerPieces(answerBody);
    if (count <= 0) return [];
    if (pieces.length === count) return pieces;
    if (count === 1) return [pieces[0] ?? answerBody];
    if (pieces.length > count) {
        return [...pieces.slice(0, count - 1), pieces.slice(count - 1).join("，")];
    }
    if (pieces.length === 0) return [];
    // 段数不足（答案写成一整句）：按字数均分
    const whole = pieces.join("");
    const chars = Array.from(whole);
    const size = Math.ceil(chars.length / count);
    return Array.from({ length: count }, (_, index) => chars.slice(index * size, (index + 1) * size).join("")).filter(Boolean);
}

/** 「72×40=____」这类算式：等号后面不该有横线，留两个全角空格即可（QozxGe） */
function dropBlankAfterEquals(text: string): string {
    // 注意数学题常写成 `$72\times40=$ ____`：等号后面还有一个 `$`，
    // 必须原样保留，否则公式定界符成对关系被破坏 → 页面上直接露出 \times（QozxGe）
    // 约等号（`\approx` / `≈`）与等号同等处理：算式后面不留横线，只留两个全角空格（用户 2026-11-21 QozxGe）
    //
    // 但不能见 `=` 就删：`$\angle 1=$ ____$^\circ$` 里的空是**答案位**，
    // 删除后题目就少了一个空（2026-11-21 实测 Qa7Qj2 由 4 个空变 2 个）。
    // 只在「空后面是行尾 / 全角空格 / 下一道算式」时才当「算式结果空」处理；
    // 后面跟着 `$^\circ`（度数）之类的单位时说明这是填空，必须保留。
    return text.replace(
        /([=＝]|\\approx|≈)(\$?)[ \u3000]*[＿_]{2,}(?=\s*(?:$|\n|\u3000|[（(]|\d|\$(?!\^)))/gm,
        (_all, eq: string, dollar: string) => `${eq}${dollar}\u3000\u3000`,
    );
}

/** 逐空铺线：括号里的空按答案定宽（填选项/判对错的留白不画线），裸横线按答案定宽 */
function fillBlanks(body: string, pieces: string[], fallback: string): string {
    const lines = body.split("\n");
    let cursor = 0;
    return lines
        .map((line, index) =>
            line.replace(/([（(])\s*[＿_]{2,}\s*([）)])|[＿_]{2,}/g, (whole, open?: string) => {
                const piece = pieces[cursor] ?? fallback;
                cursor += 1;
                if (open) {
                    if (isOptionPiece(piece) || isOptionStyleBlank(lines, index, piece)) return OPTION_PLACEHOLDER;
                    return `（${repeat(blankWidthFor(piece))}）`;
                }
                return repeat(blankWidthFor(piece));
            }),
        )
        .join("\n");
}

/** 把某个小问的答案块铺到该小问的空上 */
function fillBlock(body: string, answerBody: string): string {
    const blankCount = (body.match(/[＿_]{2,}/g) ?? []).length;
    if (blankCount === 0) return body;

    /* 引号内的横线是「划线指令标记」（请用“____”画出…），**不参与缩放**（boP9Mr）。
       以前靠"它已是全角、正则只认半角"侥幸躲过；现在正则两种都认，必须显式保护：
       先换哨兵 → 行处理 → 最后还原。 */
    const OPEN_QUOTE = "\u0001";
    const guarded = body.replace(/([“"'])\s*([＿_]{2,})\s*([”"'])/g, (_m, open: string, blanks: string, close: string) => `${open}${OPEN_QUOTE.repeat(blanks.length)}${close}`);
    const source = guarded;

    // 「（注：…）」「（也可答…）」是答案附注，不该算进书写行数（So6fP2 第二小题被算成 2 行）
    const core = answerBody.replace(/[（(]\s*(注|也可答|或答|说明|提示)[：:][\s\S]*?[）)]/g, "");
    const chars = Array.from(core.replace(/\s+/g, "")).length;
    const writingLines = Math.max(1, Math.min(MAX_WRITING_LINES, Math.ceil(chars / WRITING_LINE_LEN)));
    const pieces = piecesFor(answerBody, blankCount);

    let cursor = 0;
    const allLines = source.split("\n");
    return allLines
        .map((line, lineIndex) => {
            // 整行只有下划线 = 书写区
            if (/^\s*[＿_]{2,}\s*$/.test(line)) {
                cursor += 1;
                // 前后都留空行：Markdown 单换行不分段，贴着题干会退化成「深色文字横线」，
                // 与满宽边框线深浅不一（So6fP2 一小节深、二小节浅）
                const lines = Array.from({ length: writingLines }, () => repeat(WRITING_LINE_LEN)).join("\n\n");
                return `\n\n${lines}\n\n`;
            }
            return line.replace(/([（(])\s*[＿_]{2,}\s*([）)])|[＿_]{2,}/g, (whole, open?: string) => {
                const piece = pieces[cursor] ?? answerBody;
                cursor += 1;
                if (open) {
                    if (isOptionPiece(piece) || isOptionStyleBlank(allLines, lineIndex, piece)) return OPTION_PLACEHOLDER;
                    return `（${repeat(blankWidthFor(piece))}）`;
                }
                return repeat(blankWidthFor(piece));
            });
        })
        .join("\n")
        .replaceAll(OPEN_QUOTE, "＿");
}

/**
 * 把题干里的每条 ______ 换成按答案算出的长度；答案取不到或无法配对时原样返回。
 */
export function sizeBlanksByAnswer(question: string | null | undefined, answer: string | null | undefined): string {
    const text = question ?? "";
    const answerText = (answer ?? "").trim();

    // ⑤ 划线指令：「请用“____”画出…」里的横线是标记，不是作答横线
    const marked = text.replace(QUOTED_BLANK, `$1${BLANK.repeat(MARKER_LEN)}$2`);

    // 空括号「（    ）」本身也是作答位（OCR 常常只留一对空括号）：
    // 先补成占位横线，下面按答案再决定「填选项就留白 / 填空才画线」
    const slots = marked.replace(/[（(][\s\u3000]{0,6}[）)]/g, "（____）");

    // 判断题（答案全是 T/F）：括号里只写 T 或 F，不需要横线（Ca9SUw / bxjkqz / 5tSQVs）
    const tfOnly = answerText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .every((line) => /^(\d{1,2}\s*[.、]?\s*)?[TF√×对错]\s*$/i.test(line));
    if (tfOnly) {
        return slots.replace(/[（(]\s*[＿_]{2,}\s*[）)]/g, OPTION_PLACEHOLDER);
    }

    if (!answerText || !/[＿_]{2,}/.test(slots)) return slots;

    const answerBlocks = splitBySubQuestion(answerText);
    const byLabel = new Map<string, string>();
    for (const block of answerBlocks) {
        if (block.label) byLabel.set(block.label, `${block.marker}${block.body}`);
    }

    const questionBlocks = splitBySubQuestion(slots);
    const hasSubQuestions = questionBlocks.some((block) => block.label);

    if (hasSubQuestions && byLabel.size > 0) {
        return dropBlankAfterEquals(questionBlocks
            .map((block) => {
                if (!block.label) return block.marker + block.body;
                const answerBody = byLabel.get(block.label);
                if (!answerBody) return block.marker + block.body;
                return block.marker + fillBlock(block.body, answerBody);
            })
            .join(""));
    }

    // ⑥ 没有小问编号时只能顺序配对；数量对不上就不动原有横线，避免越改越糟
    const pieces = answerPieces(answerText);
    const blankCount = (slots.match(/[＿_]{2,}/g) ?? []).length;
    if (pieces.length !== blankCount) {
        // 答案与空位数量对不上：不动普通横线，但括号里「填选项/判对错」的空依旧留白
        // （4RtjGP：括号要写 A，后面还有一处填空，答案只有 1 段，原来整篇都不处理）
        const lines = slots.split("\n");
        // 「① ______ ;② ______」这种一行两个长空：合成**一条整行书写线**
        // （用户 2026-11-20 ZZX8Mz：写出两个方法，下面一行就够，不要两条 40 格）
        const merged = lines.map((line, index) => {
            const runs = line.match(/_{20,}/g) ?? [];
            if (runs.length >= 2) return `\n\n${repeat(WRITING_LINE_LEN)}\n\n`;
            return line.replace(/([（(])\s*[＿_]{2,}\s*([）)])/g, (whole) =>
                isOptionStyleBlank(lines, index, "") ? OPTION_PLACEHOLDER : whole);
        });
        return dropBlankAfterEquals(merged.join("\n"));
    }

    return dropBlankAfterEquals(fillBlanks(slots, pieces, answerText));
}
