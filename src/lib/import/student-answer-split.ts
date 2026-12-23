/**
 * 把题干末尾的「学生作答：…」段落剥出来。
 *
 * 作业帮等导出的 PDF/DOCX 会把学生作答直接排在题干下面（「学生作答：（150）°…」），
 * 入库时如果不剥，题干里就多一段作答、并且与 wrongAnswerText 重复。
 *
 * 只在「行首」出现且后面确实跟内容的行才剥，避免误伤题目里正常提到的「作答」二字。
 */

const ANSWER_MARKER = /^\s*(?:学\s*生\s*(?:的|错误)?\s*作\s*答|作\s*答|我\s*的\s*作\s*答)\s*[:：]\s*/;

export interface SplitStudentAnswerResult {
    /** 去掉作答段后的题干 */
    questionText: string;
    /** 剥出来的作答原文；没有标记时为 null */
    studentAnswer: string | null;
}

export function splitStudentAnswerFromQuestionText(raw: string): SplitStudentAnswerResult {
    const text = raw ?? "";
    if (!text.trim()) return { questionText: text, studentAnswer: null };
    const lines = text.split("\n");
    const markerIndex = lines.findIndex((line) => ANSWER_MARKER.test(line));
    if (markerIndex < 0) return { questionText: text, studentAnswer: null };

    // 标记行本身可能是「学生作答：xxx」，也可能是「学生作答：」+ 后续若干行
    const markerLine = lines[markerIndex];
    const inline = markerLine.replace(ANSWER_MARKER, "").trim();
    const tail = lines.slice(markerIndex + 1);
    const answer = [inline, ...tail].filter((part) => part.trim().length > 0).join("\n").trim();
    if (!answer) return { questionText: text, studentAnswer: null };

    const questionText = lines.slice(0, markerIndex).join("\n").trim();
    // 题干被剥空说明整段都是作答，保持原样交给人工
    if (!questionText) return { questionText: text, studentAnswer: null };
    return { questionText, studentAnswer: answer };
}