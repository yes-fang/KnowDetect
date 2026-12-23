/**
 * 题干里的 `<u>…</u>` 标记（英语题「画线部分」）。
 *
 * 这些标记只用于展示；做摘要、相似度、搜索、导出时必须先剥掉，
 * 否则列表卡片会把标签当文字显示，相似度也会被标签拉低。
 */

const UNDERLINE_TAG = /<\/?u\s*>/gi;

/** 是否带画线标记 */
export function hasUnderlineMarkup(text: string): boolean {
    return /<u\s*>/i.test(text ?? "");
}

/** 去掉画线标记，只留文字 */
export function stripUnderlineMarkup(text: string): string {
    return (text ?? "").replace(UNDERLINE_TAG, "");
}

/**
 * 列表/一行预览里把 LaTeX 源码变成可读文本：
 *   $640\\times82=52480$ → 640×82=52480
 * 只做常见的 \\times \\div \\cdot 替换，复杂公式仍建议走 MarkdownRenderer。
 */
export function stripMathSource(text: string): string {
    if (!text) return "";
    return text
        .replace(/\$([^$]+)\$/g, "$1")
        .replace(/\\times/g, "×")
        .replace(/\\div/g, "÷")
        .replace(/\\cdot/g, "·")
        .replace(/\\left|\\right/g, "")
        .replace(/[{}]/g, "")
        .replace(/\\[a-zA-Z]+/g, "");
}
