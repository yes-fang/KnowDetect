import { prisma } from "@/lib/prisma";
import { defaultScoreForType } from "@/lib/exam/exam-score";

/**
 * 从「题库」出卷（D1）。
 *
 * 与错题出卷的区别：错题出卷要 AI 举一反三或复制 ErrorItem 快照；
 * 题库出卷是直接把 BankQuestion 的题干/答案/解析快照进 ExamQuestion，
 * 因此 ExamQuestion.errorItemId 留空、sourceShortId 存题库题 id 的尾号。
 */
export interface BankExamQuestionInput {
    id: string;
    questionText: string;
    groupStem?: string | null;
    optionsJson?: string | null;
    answerText: string | null;
    analysis: string | null;
    questionType: string | null;
    difficulty: number | null;
    figureImageUrl?: string | null;
}

export interface CreateBankExamArgs {
    userId: string;
    title: string;
    subjectKey?: string | null;
    questions: BankExamQuestionInput[];
}

export async function createExamPaperFromBank(args: CreateBankExamArgs) {
    const { userId, title, subjectKey, questions } = args;
    const paper = await prisma.examPaper.create({
        data: {
            userId,
            title,
            status: "ready",
            // 复用现有枚举值，避免列表页的 scope 文案映射出现未知值
            scope: "all",
            difficulty: "medium",
            mode: "original",
            requestedCount: questions.length,
            subjectIds: JSON.stringify(subjectKey ? [subjectKey] : []),
        },
    });

    await prisma.examQuestion.createMany({
        data: questions.map((question, index) => ({
            paperId: paper.id,
            order: index + 1,
            sourceShortId: question.id.slice(-8),
            status: "ready",
            questionText: question.questionText,
            groupStem: question.groupStem ?? null,
            optionsJson: question.optionsJson ?? null,
            answerText: question.answerText,
            analysis: question.analysis,
            questionType: question.questionType,
            // 题库配图走 figuresJson（打印/详情都从 resolveFigures 取 src），
            // 不再拼进题干 markdown——data: URL 会被打印页 markdown 的 urlTransform 剥掉，图显示不出来
            figuresJson: question.figureImageUrl
                ? JSON.stringify([
                      {
                          imageUrl: question.figureImageUrl,
                          svg: null,
                          scale: 100,
                          align: "center",
                          layout: "below",
                      },
                  ])
                : null,
            // 题库题没有分值，建卷时按题型给初值，避免整卷「未设」
            score: defaultScoreForType(question.questionType),
        })),
    });

    return paper;
}
