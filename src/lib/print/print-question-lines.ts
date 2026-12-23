/**
 * 复习打印单的题干切分：把一段题干拆成「正文行 / 小题 / 选项」三类，分别排版。
 *
 * 2026-11-17 从 app/review/print/page.tsx 抽出（便于单测）：
 * Markdown 表格必须整块保留，按行拆开渲染会丢掉表头分隔行、表格散架。
 */
import { cleanStemText, normalizeBracketSlot } from "@/lib/question/stem-text";

export function splitInlineFormulas(line: string): string[] {
    if (!/[\u3000]|\s{2,}/.test(line)) return [line];
    const parts = line
        .split(/[\u3000]+|\s{2,}/)
        .map((part) => part.trim())
        .filter(Boolean);
    const formulas = parts.filter((part) => /[=＝≈]|\\approx|\\times/.test(part));
    // 只有「大部分是算式」时才拆，避免把普通句子拆碎
    return formulas.length >= 2 ? formulas : [line];
}

/**
 * 把「含 | 的连续行」合并成表格块。
 *
 * 为什么必须整块：Markdown 表格是**一个**结构（表头 + 分隔 + 数据行），
 * 按行拆开交给多个渲染器，每一行都会变成独立的单行表格——
 * 列宽各自计算，第一列被压窄后中文逐字竖排、表格散架（GVE55F，2026-11-28）。
 *
 * 例：
 *   ["题干", "| 气体 | 氮气 |", "| --- | --- |", "| 吸入 | 78% |", "选项A"]
 *   → ["| 气体 | 氮气 |\n| --- | --- |\n| 吸入 | 78% |"]
 */
export function groupTableBlocks(lines: readonly string[]): string[] {
    const blocks: string[] = [];
    let buffer: string[] = [];
    for (const line of lines) {
        if (line.includes("|")) {
            buffer.push(line);
        } else if (buffer.length > 0) {
            blocks.push(buffer.join("\n"));
            buffer = [];
        }
    }
    if (buffer.length > 0) blocks.push(buffer.join("\n"));
    return blocks;
}

/** 一个小问 + 原题里紧跟其后的选项（选项属于某个小问，不能统一提到题末） */
export interface PrintSubQuestion {
    text: string;
    options: string[];
}

export function splitQuestion(text: string): {
    intro: string[];
    subs: PrintSubQuestion[];
    /** 不属于任何小问的整题选项（普通选择题走这里） */
    options: string[];
} {
    // 图注行（「图示：…」）与行首编号（→全角）统一在这里清洗，复习单与打印预览共用；
    // 括号作答位也在这里归一（`1. ( ) A. x` → `（　）1. A. x`），否则题号在前的题
    // 认不到小问起点、打印出来与详情页不一致（用户 2026-11-20 5n4KQi）
    const lines = normalizeBracketSlot(cleanStemText(text))
        .text.split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean);
    const intro: string[] = [];
    const subs: PrintSubQuestion[] = [];
    const options: string[] = [];
    /** 最近一个小题：它后面紧跟的选项归它，不能统一提到题末（Km37XJ，2026-12-01） */
    let currentSub: PrintSubQuestion | null = null;
    /** Markdown 表格分隔行，如 |---|---| 或 | :--- | ---: | */
    const isTableSeparator = (line: string) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-+:?\s*)+\|?$/.test(line);
    for (let index = 0; index < lines.length; index += 1) {
        const rawLine = lines[index];
        // 表格必须整块保留：按行拆开渲染会失去表头/分隔行，表格就散了
        if (rawLine.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
            const block = [rawLine, lines[index + 1]];
            let next = index + 2;
            while (next < lines.length && lines[next].includes("|")) {
                block.push(lines[next]);
                next += 1;
            }
            intro.push(block.join("\n"));
            index = next - 1;
            continue;
        }
        for (const line of splitInlineFormulas(rawLine)) {
            // 选项（A. / B、）单独收起来：短的能一排排完，不再各占一行
            if (/^[A-DＡ-Ｄ][.、．]/.test(line)) {
                if (currentSub) currentSub.options.push(line);
                else options.push(line);
                continue;
            }
            // 小题判定：
            //   ① 括号编号 (1)（1） 只要带等号/约等号/横线 → 一定是小题（公式长度不可控，别用字数卡）
            //   ② 「9. xxx」这种点号编号 → 必须同时很短（<=30 字）才当小题，
            //      否则「9. 下列问题中，不能用算式…（____）。」这种大题干会被误判、整行丢失
            const parenNumbered = /^[（(]\d{1,2}[）)]/.test(line);
            const dotNumbered = /^\d{1,2}[.、．]/.test(line);
            // 必须同时认半角 _ 和全角 ＿：cleanStemText 会把 ____ 归一成全角，
            // 只认半角时小题判据永远失效、整个大题被当成题干（Km37XJ，2026-12-01）
            const hasBlank = /[=＝≈]|_{2,}|＿{2,}/.test(line);
            // 无编号的纯算式行（如「$72 \times 40 =$ ____」）也要当小题：
            // 口算/估算题常常整行只有算式，没有 (1)(2) 编号
            /* 无编号纯算式行才走这条：必须**不含中文**。
               否则「3. 呼吸为消化提供（＿＿）。」这种整题题干会被当成算式小题，
               整题降级进小题网格（2026-12-01 回归）。
               小问仍是括号编号 (1)，点号编号的短行另有 dotNumbered 覆盖。 */
            const hasChinese = /[\u4e00-\u9fa5]/.test(line);
            const bareFormula = !hasChinese && /^[$（(]?\s*\d/.test(line) && hasBlank && line.length <= 40;
            const isSub =
                (parenNumbered && hasBlank) || (dotNumbered && hasBlank && line.length <= 30) || bareFormula;
            if (isSub) {
                const sub: PrintSubQuestion = { text: line, options: [] };
                subs.push(sub);
                currentSub = sub;
            } else intro.push(line);
        }
    }
    /* 只有一个编号行、并且选项全挂在它下面 → 那不是「小问」，是整题的题号
       （「5. 下列说法正确的一项是____」+ A/B/C/D，2026-12-01 体检）。
       真题里的小问至少有两个，单编号 + 全部选项退回题干样式，
       否则普通单选题会降级成小字网格。 */
    if (subs.length === 1 && options.length === 0 && subs[0].options.length > 0) {
        intro.push(subs[0].text);
        options.push(...subs[0].options);
        subs.length = 0;
    }

    // OCR 常在句中断行（如「…可行的改进方法是」+「（____）。」），打印出来就变成两行。
    // 末尾的极短片段（≤8 字且上句没有句末标点）并回上一行，恢复成一行。
    // 放在「单编号退题干」之后：退回的行也要参与合并。
    for (let i = intro.length - 1; i > 0; i -= 1) {
        const line = intro[i];
        const prev = intro[i - 1];
        if (line.length <= 8 && !/[。！？；：:!?]$/.test(prev)) {
            intro[i - 1] = `${prev}${line}`;
            intro.splice(i, 1);
        }
    }

    return { intro, subs, options };
}

