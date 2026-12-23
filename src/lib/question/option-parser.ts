/**
 * 选项解析的**唯一出口**（2026-11-16 收口）。
 *
 * 背景：选项标记的识别原来散在 5 套实现里，形态各写各的：
 *   - question-split/text.ts        行首 `A. / A．/ A、 / A) / A）`（含全角字母）
 *   - markdown-math.ts              `CHOICE_OPTION_GLOBAL`（行内上下文约束）
 *   - exam/exam-answer-space.ts     `CHOICE_MARK`（与上面完全重复）
 *   - print/choice-options.ts       `leadingMarker/innerMarker`（打印拆栏）
 *   - components/question/structured-question.tsx  行首解析 + 多组判定
 *   - ai/bank-page.ts               规范化标记
 *
 * 结果：A–F 里某个分隔符写法，一处支持、另一处不支持，同题不同入口表现不一致。
 * 这里集中定义「字母范围」「分隔符集合」「行首/行内匹配」，各调用点复用。
 * 只做纯字符串处理，不依赖数据库/请求上下文。
 */

/** 选项字母（4 选项：选择题排版/拆栏） */
export const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

/** 选项字母（6 选项：题库导入/导出最多支持 A–F） */
export const OPTION_LETTERS_EXTENDED = ["A", "B", "C", "D", "E", "F"] as const;

/** 支持的选项字母：A–F（含全角 Ａ–Ｆ，OCR/教辅常见） */
export const OPTION_LETTER_CLASS = "[A-FＡ-Ｆ]";

/** 选项分隔符：点、句点、顿号、右括号、冒号（全半角） */
export const OPTION_SEPARATOR_CLASS = "[.．、)）:：]";

/**
 * 行首选项行：`A. xxx` / `A．xxx` / `A、xxx` / `A) xxx` / `A）xxx` / `A: xxx` / `(A) xxx` / `（A）xxx`
 * 要求标记后还有一个非空白字符（避免把只有字母的正文行当选项）。
 */
export const OPTION_LINE_RE = new RegExp(
    `^\\s*(?:${OPTION_LETTER_CLASS}\\s*${OPTION_SEPARATOR_CLASS}|[(（]${OPTION_LETTER_CLASS}[)）])\\s*\\S`,
);

/** 判断一行是否是选项行 */
export function isOptionLine(line: string | null | undefined): boolean {
    return OPTION_LINE_RE.test(line ?? "");
}

/** 解析一行选项：返回字母（统一成半角）与内容；不是选项行返回 null */
const OPTION_LINE_PARSE_RE = new RegExp(
    `^\\s*(?:(${OPTION_LETTER_CLASS})\\s*${OPTION_SEPARATOR_CLASS}|[(（](${OPTION_LETTER_CLASS})[)）])\\s*(\\S.*)$`,
);

export function parseOptionLine(line: string | null | undefined): { label: string; text: string } | null {
    const match = (line ?? "").match(OPTION_LINE_PARSE_RE);
    if (!match) return null;
    const raw = match[1] ?? match[2] ?? "";
    const code = raw.charCodeAt(0);
    const label = code >= 0xff21 && code <= 0xff26 ? String.fromCharCode(code - 0xfee0) : raw;
    return { label, text: (match[3] ?? "").trim() };
}

/** 题目文本的一段：普通文本，或一组选项（同一组、字母递增） */
export type QuestionSegment =
    | { type: "text"; text: string }
    | { type: "options"; options: { label: string; text: string }[] };

/**
 * 把题干切成「文本段 / 选项组」。
 *
 * 用户 2026-11-17 要求：夹在小问中间的选项（如 Km37XJ 的 A/B/C 在 (1) 与 (2) 之间）
 * 也要按同样的三档规则排版（一行 / 2+1 / 各一行），不能各自占一行。
 * 同一组 = 字母递增且不重复；多组（每小题各一组 A/B/C）会切成多个 options 段。
 */
export function splitOptionGroups(text: string | null | undefined): QuestionSegment[] {
    const lines = (text ?? "").split("\n");
    const segments: QuestionSegment[] = [];
    let buffer: string[] = [];
    const flushText = () => {
        const content = buffer.join("\n").replace(/^\n+|\n+$/g, "");
        if (content.trim()) segments.push({ type: "text", text: content });
        buffer = [];
    };

    let index = 0;
    while (index < lines.length) {
        const first = parseOptionLine(lines[index]);
        if (!first) {
            buffer.push(lines[index]);
            index += 1;
            continue;
        }
        const group = [{ label: first.label, text: first.text }];
        let lastLabel = first.label;
        let next = index + 1;
        while (next < lines.length) {
            let cursor = next;
            while (cursor < lines.length && lines[cursor].trim() === "") cursor += 1;
            const parsed = cursor < lines.length ? parseOptionLine(lines[cursor]) : null;
            if (!parsed) break;
            if (parsed.label <= lastLabel) break;
            group.push({ label: parsed.label, text: parsed.text });
            lastLabel = parsed.label;
            next = cursor + 1;
        }
        if (group.length >= 2) {
            flushText();
            segments.push({ type: "options", options: group });
            index = next;
        } else {
            buffer.push(lines[index]);
            index += 1;
        }
    }
    flushText();
    return segments;
}

/**
 * 行内选择题选项标记（带上下文约束，A–D）。
 *
 * 三选一形态，与历史 markdown-math / exam-answer-space 完全一致，保持向后兼容：
 *   ① 行首或空白/括号/句读后的 `A. / B．/ C: / D：`
 *   ② 行首或两个以上空白/括号后的 `A、`（不认普通文字中单个空格后的「A、B 两地」）
 *   ③ 括号包住的 `(A) / （B）`
 */
export const CHOICE_OPTION_GLOBAL = /(?:(?:^|[\s*+\-)）:：。？?；;，,_])([A-D])\s*[.．:：]|(?:^|\s{2,}|[)）:：。？?])([A-D])\s*、|[(（]([A-D])[)）])/gm;

/**
 * 文本里是否包含选择题选项（至少 A、B、C）。
 *
 * 只认 A、B 会把「A. 呼吸… B. 成分…」这类两行判断/二选一也当成选择题，
 * 进而走 separateChoiceOptions 的「单换行→段落换行」转换，把本该由
 * hardenLineBreaks 保留的硬换行改成段落空行（2026-11-16 单测回归）。
 * 至少三项才按选择题处理，两项题交给 hardenLineBreaks 保留换行。
 */
export function hasChoiceOptions(text: string | null | undefined): boolean {
    const letters = new Set(
        Array.from((text ?? "").matchAll(CHOICE_OPTION_GLOBAL), (m) => m[1] ?? m[2] ?? m[3]),
    );
    return letters.has("A") && letters.has("B") && letters.has("C");
}
/** 行首选项标记（用于打印拆栏）：返回该字母在行首的匹配正则，如 `^(?:A\s*[.．:：、]|[(（]A[)）])` */
export function leadingOptionMarker(letter: string): RegExp {
    const escaped = letter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`^(?:${escaped}\\s*[.．:：、)）]|[(（]${escaped}[)）])`);
}

/** 行内空白之后的选项标记（用于拆同一行里的多个选项） */
export function innerOptionMarker(letter: string): RegExp {
    const escaped = letter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\s(?:${escaped}\\s*[.．:：、)）]|[(（]${escaped}[)）])`);
}

/** 行首选项字母：`A.` / `(A)` / `（B）` 里的字母（A–F，含全角） */
const OPTION_LINE_LETTER = new RegExp(`^\\s*[(（]?\\s*(${OPTION_LETTER_CLASS})`, "i");

/**
 * 题干里是否存在「多组选项」：同一个选项字母出现两次及以上。
 *
 * 典型场景：一道大题下挂 3 个小题，每个小题各有一组 A/B/C。
 * 这种结构绝不能当「一道选择题」重排（否则只会留下第一组、其余被删）。
 */
export function hasMultipleOptionGroups(text: string | null | undefined): boolean {
    const seen = new Set<string>();
    for (const line of (text ?? "").split("\n")) {
        if (!isOptionLine(line)) continue;
        const letter = (line.match(OPTION_LINE_LETTER)?.[1] ?? "").toUpperCase();
        if (!letter) continue;
        if (seen.has(letter)) return true;
        seen.add(letter);
    }
    return false;
}

/** 抽出某个知识点/文本里各个选项字母（去重，按出现顺序） */
export function optionLettersIn(text: string | null | undefined): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const m of (text ?? "").matchAll(CHOICE_OPTION_GLOBAL)) {
        const letter = (m[1] ?? m[2] ?? m[3] ?? "").toUpperCase();
        if (letter && !seen.has(letter)) {
            seen.add(letter);
            out.push(letter);
        }
    }
    return out;
}