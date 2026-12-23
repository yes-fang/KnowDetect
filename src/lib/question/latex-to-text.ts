/**
 * 列表摘要用：把常见 LaTeX 转成纯文本符号，避免侧栏露出源码。
 * 批改结果页与批改分析表共用同一套规则，防止两处漂移。
 */
export function latexToPlain(text: string | null | undefined): string {
    if (!text) return "";
    return text
        .replace(/\\times/g, "×")
        .replace(/\\div/g, "÷")
        .replace(/\\cdot/g, "·")
        .replace(/\\pm/g, "±")
        .replace(/\\leq|\\le/g, "≤")
        .replace(/\\geq|\\ge/g, "≥")
        .replace(/\\neq|\\ne/g, "≠")
        .replace(/\\circ/g, "°")
        .replace(/\\angle/g, "∠")
        .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "$1/$2")
        .replace(/\\sqrt\{([^{}]+)\}/g, "√$1")
        .replace(/\\text\{([^{}]*)\}/g, "$1")
        .replace(/\\[a-zA-Z]+/g, "")
        .replace(/[\\$]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}