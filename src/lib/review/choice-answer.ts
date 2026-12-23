/**
 * 选择题标准答案归一化：题库里选择题的 answerText 有时不是字母，而是一句文字
 * （如「不可能在 \(b\) 和 \(c\) 之间。」），与题干里的选项对不上就会把学生写的 A/B/C/D 判错。
 *
 * 做法：答案已经是字母开头 → 原样；否则从题干里解析 A/B/C/D 选项，找出与答案文字匹配的那个选项，
 * 归一化成「C. b 和 c」，让选择题只比字母的规则生效。
 */

function norm(text: string): string {
    return (text ?? "")
        .replace(/\\[()[\]]/g, "")
        .replace(/\\(?:text|mathrm|mathbf)\{([^{}]*)\}/g, "$1")
        .replace(/[\\{}]/g, "")
        .replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, "")
        .toLowerCase();
}

function parseOptions(questionText: string): { letter: string; text: string }[] {
    const options: { letter: string; text: string }[] = [];
    const re = /(?:^|[\s\n])([A-F])\s*[.、．)）]\s*([^\n]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(questionText ?? "")) !== null) {
        options.push({ letter: m[1].toUpperCase(), text: m[2].trim() });
    }
    return options;
}

export function normalizeChoiceAnswer(questionText: string, answerText: string, questionType?: string | null): string {
    const answer = (answerText ?? "").trim();
    if (!answer) return answer;
    // 只对真正的选择题做归一化：填空题的答案里也可能出现「A. 氧气」，被折成 A. 氧气 就把多空答案弄丢了
    if (questionType && questionType !== "single_choice" && questionType !== "multiple_choice") return answer;
    // 题库里题型标错的很多（例：Fred 家庭 4 空题被标成 single_choice，答案「1. D (Dad)\n2. C (Grandma)…」）：
    // 多行 / 带题号 / 多空的答案一律不折成单个选项
    const answerLines = answer.split(/\n+/).map((line) => line.trim()).filter(Boolean);
    if (answerLines.length >= 2) return answer;
    if (/^\s*\d+\s*[.、．]/.test(answer)) return answer;
    const blanks = ((questionText ?? "").match(/_{2,}|（\s*）|\(\s*\)/g) ?? []).length;
    if (blanks >= 2) return answer;
    // 已经是「A」「B. xxx」「（C）」这类字母答案 → 不动
    if (/^[\s（(【[]*[A-F](?:[.、．。，,：:)）】\]]|\s|$)/i.test(answer)) return answer;
    const options = parseOptions(questionText ?? "");
    if (options.length < 2) return answer;
    const na = norm(answer);
    if (!na) return answer;
    for (const option of options) {
        const nt = norm(option.text);
        if (nt.length >= 2 && (na === nt || na.includes(nt) || nt.includes(na))) {
            return `${option.letter}. ${option.text}`;
        }
    }
    return answer;
}
