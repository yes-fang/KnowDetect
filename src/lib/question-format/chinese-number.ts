/**
 * 阿拉伯数字 → 中文数字（1~9999，覆盖大题分组序号）。
 *
 * 2026-12-22 收口：原 `import/file-parsers/docx/numbering.ts` 与
 * `question-format/to-docx.ts` 两份实现边界不一致（>9999、100+、1005 等），
 * 统一到这一份纯函数；两处旧入口保留 re-export 兼容。
 */
export function toChineseNumber(value: number): string {
    if (!Number.isFinite(value) || value <= 0 || value > 9999) return String(value);
    const digits = "零一二三四五六七八九";
    if (value < 10) return digits[value];
    if (value < 20) return `十${value % 10 ? digits[value % 10] : ""}`;
    if (value < 100) {
        const tens = Math.floor(value / 10);
        const ones = value % 10;
        return `${digits[tens]}十${ones ? digits[ones] : ""}`;
    }
    if (value < 1000) {
        const hundreds = Math.floor(value / 100);
        const rest = value % 100;
        if (rest === 0) return `${digits[hundreds]}百`;
        if (rest < 10) return `${digits[hundreds]}百零${digits[rest]}`;
        if (rest < 20) return `${digits[hundreds]}百一${toChineseNumber(rest)}`;
        return `${digits[hundreds]}百${toChineseNumber(rest)}`;
    }
    const thousands = Math.floor(value / 1000);
    const rest = value % 1000;
    if (rest === 0) return `${digits[thousands]}千`;
    if (rest < 10) return `${digits[thousands]}千零${digits[rest]}`;
    if (rest < 20) return `${digits[thousands]}千零一${toChineseNumber(rest)}`;
    if (rest < 100) return `${digits[thousands]}千零${toChineseNumber(rest)}`;
    return `${digits[thousands]}千${toChineseNumber(rest)}`;
}
