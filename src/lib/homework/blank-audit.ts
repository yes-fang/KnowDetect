/**
 * 空数对账：题干里有几个空，答案/学生作答各有几个值。
 *
 * 实测教训（2026-11-15 天都峰那道阅读题）：
 * 4 个小问共 5 个空，AI 给的答案只有 4 个值（第 2 小问只写了「心理」，漏了「____ 的心情」），
 * 按空逐一对齐时全对不上，整题被判存疑/错。这类「答案缺项」必须能被识别出来。
 */

export interface BlankAudit {
    /** 题干里的空数 */
    blanks: number;
    /** 标准答案的值数 */
    answerValues: number;
    /** 学生作答的值数 */
    studentValues: number;
    /** 是否疑似识别不全（答案比题干空少） */
    suspicious: boolean;
    /** 给人看的原因 */
    reason?: string;
}

/** 题干里的空：下划线、空括号（中英文）、空方括号 */
export function countBlanks(questionText: string): number {
    const text = (questionText ?? "").replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
    const underline = (text.match(/_{2,}/g) ?? []).length;
    const roundParen = (text.match(/[（(]\s*[）)]/g) ?? []).length;
    const square = (text.match(/[\[［]\s*[\]］]/g) ?? []).length;
    return underline + roundParen + square;
}

/**
 * 数一个答案字段里有几个「值」。
 *
 * 两种拆法取较大值，宁可少报「识别不全」：
 * - 换行 / 分号：多空答案的标准写法（「心理；紧张、不自信」）
 * - 顿号：数学多空常用（「3、4、5」），但顿号也常出现在一个答案内部（「害怕、发抖」）
 * 取 max 可以避免把「害怕、发抖」误拆成两个值而漏报；真正的缺项靠**逐小问**对账来抓。
 */
export function countValues(raw: string | null | undefined): number {
    const text = (raw ?? "").trim();
    if (!text) return 0;
    const count = (pattern: RegExp) =>
        text.split(pattern).map((part) => part.trim()).filter(Boolean).length;
    return Math.max(count(/[\n；;]/), count(/[\n；;、]/));
}

/**
 * 对账。判定条件必须三个同时成立，宁少报不多报：
 *   ① 题干至少 2 个空
 *   ② 答案值数少于空数
 *   ③ **学生作答的值数多于标准答案的值数**  ← 关键
 *
 * 第 ③ 条是端到端实测补上的：只按 ①② 会把「组词题」全标成缺项
 * （题干「冈（ ）（ ）」12 个空、答案「纲（提纲/纲目）」6 个值，其实每字一个答案就够），
 * 结果整页题目被拖成存疑。真正缺答案的题，一定是学生写了而答案没写的空更多。
 */
export function auditBlanks(
    questionText: string | null | undefined,
    answerText: string | null | undefined,
    studentAnswer?: string | null,
): BlankAudit {
    const blanks = countBlanks(questionText ?? "");
    const answerValues = countValues(answerText);
    const studentValues = countValues(studentAnswer);
    if (blanks < 2 || answerValues === 0) {
        return { blanks, answerValues, studentValues, suspicious: false };
    }
    if (answerValues >= blanks) {
        return { blanks, answerValues, studentValues, suspicious: false };
    }
    if (studentValues <= answerValues) {
        return { blanks, answerValues, studentValues, suspicious: false };
    }
    return {
        blanks,
        answerValues,
        studentValues,
        suspicious: true,
        reason: `题干有 ${blanks} 个空，标准答案只给了 ${answerValues} 个值（可能漏识别），请对照原图`,
    };
}

/** 写进 HomeworkItem.analysis 的标记前缀，界面据此显示「识别不全」 */
export const INCOMPLETE_MARK = "【识别不全】";

/** 把对账结果拼进解析文本（不覆盖原有解析） */
export function withIncompleteNote(analysis: string | null | undefined, audit: BlankAudit): string {
    const base = (analysis ?? "").trim();
    if (!audit.suspicious || !audit.reason) return base;
    const note = `${INCOMPLETE_MARK}${audit.reason}`;
    return base ? `${note}\n${base}` : note;
}