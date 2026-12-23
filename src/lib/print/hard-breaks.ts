/**
 * 让 Markdown 里的单个换行变成真正的换行（`<br>`）。
 *
 * 实测教训（2026-11-15）：题干里 `（1）…（2）…` 是靠换行/多空格排成两列的，
 * 打印预览走 MarkdownRenderer，而标准 Markdown 会把单个换行折叠成一个空格，
 * 结果 (1)(2) 挤成一行、还只隔一个空格，看着像一道题。
 *
 * 做法：给每行末尾补两个空格（Markdown 硬换行语法），不引入新依赖。
 * 代码块（```）里的内容不动，避免破坏代码展示。
 */
export function withHardBreaks(text: string | null | undefined): string {
    if (!text) return "";
    // 单行也要处理：题干常在同一行里用多个空格把 (1)(2) 排成两列
    const keepSpaces = (line: string) => line.replace(/[ \u3000]{2,}/g, (spaces) => "\u00A0".repeat(spaces.length));
    if (!text.includes("\n")) return keepSpaces(text);
    let inFence = false;
    return text
        .split("\n")
        .map((line) => {
            if (line.trimStart().startsWith("```")) {
                inFence = !inFence;
                return line;
            }
            if (inFence) return line;
            const trimmedRight = line.replace(/\s+$/, "");
            if (trimmedRight.length === 0) return "";
            // 行内的连续空格（题干常用空格把 (1)(2) 排成两列）会被 HTML 折叠成一个，
            // 换成不间断空格保住列宽，否则两列会挤在一起
            const kept = keepSpaces(trimmedRight);
            // 行尾补两个空格 = Markdown 硬换行
            return `${kept}  `;
        })
        .join("\n");
}
