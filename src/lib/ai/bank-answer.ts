/** 答案册解析：把答案页拆成「题号 → 答案」，用于给已导入的题目回填官方答案 */

export interface BankAnswerItem {
    label: string;
    answer: string;
}

export const BANK_ANSWER_SYSTEM = `你是教辅答案册的录入助手。读这一页，把每道题的答案拆出来。

每题输出两段：
### A_LABEL
该题在书上的原题号，逐字照抄（如「第1题」「1.」「(4)」「二、3」）
### A_TEXT
这道题的答案，逐字照抄（多小题按顺序给，如「(1)1813 (2)11890」）

【铁律】
1. 一页有几道题的答案就输出几段，禁止漏题、禁止合并。
2. 只抄答案，不要写解析、不要重算、不要改动数字。
3. 页眉、页脚、页码丢弃。
4. 题与题之间单独一行：---ANSWER_ITEM---`;

export const BANK_ANSWER_USER = "请按要求输出这一页的每道题的答案。";

export function parseBankAnswers(text: string): BankAnswerItem[] {
    const blocks = text.split(/---ANSWER_ITEM---/).map((s) => s.trim()).filter((s) => s.includes("###"));
    const out: BankAnswerItem[] = [];
    for (const block of blocks) {
        const labelMatch = block.match(/###\s*A_LABEL\s*\n([\s\S]*?)(?=\n###|\n---|$)/i);
        const textMatch = block.match(/###\s*A_TEXT\s*\n([\s\S]*?)(?=\n###|\n---|$)/i);
        const label = (labelMatch?.[1] ?? "").trim().split("\n")[0].replace(/^[：:\s]+/, "");
        const answer = (textMatch?.[1] ?? "").trim();
        if (!label || !answer) continue;
        if (/^(无|略|见答案|同上)$/.test(answer)) continue;
        out.push({ label: label.slice(0, 40), answer: answer.slice(0, 600) });
    }
    return out;
}

/** 题号归一：抽出数字序列与中文段号，「第3题」「3.」「（3）」→ "3"；「二、1」→ "2-1" */
export function normalizeLabel(label: string): string {
    const text = (label || "").replace(/\s+/g, "").replace(/[（）()：:.、,，]/g, "");
    const cnDigits: Record<string, string> = { 一: "1", 二: "2", 三: "3", 四: "4", 五: "5", 六: "6", 七: "7", 八: "8", 九: "9", 十: "10" };
    const sectionMatch = text.match(/^([一二三四五六七八九十]+)/);
    const section = sectionMatch ? (cnDigits[sectionMatch[1]] ?? sectionMatch[1]) : "";
    const digits = text.replace(/[^0-9]/g, "");
    if (sectionMatch && digits) return `${section}-${digits.replace(/^0+/, "")}`;
    return digits.replace(/^0+/, "");
}