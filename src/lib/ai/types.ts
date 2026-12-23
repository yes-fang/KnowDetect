// Re-export the Zod-validated type from schema.ts
export type { ParsedQuestionFromSchema as ParsedQuestion } from './schema';
import type { ParsedQuestionFromSchema } from './schema';

// Import and re-export MistakeStatus from the single source of truth
import type { MistakeStatus } from '@/lib/question/mistake-status';
import type { QuestionType } from '@/lib/question/question-type';
import type { NarrationSegment } from '../svg-animation';
export type { MistakeStatus };

export type DifficultyLevel = 'easy' | 'medium' | 'hard' | 'harder';

/** 年级数字：1-6 小学，7-9 初中，10-12 高中 */
export type GradeLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export interface ReanswerQuestionResult {
    gradeSemester?: string | null;
    answerText: string;
    analysis: string;
    knowledgePoints: string[];
    wrongAnswerText: string;
    mistakeAnalysis: string;
    mistakeStatus: MistakeStatus;
    subject?: string; // AI 判断的学科，自定义模板未输出时为空
    difficultyStars?: number | null; // AI 评定的难度星级 1~5，未输出时为空
    questionType?: QuestionType | null; // AI 判断的题型，未输出或无法识别时为空
}

export type { FigureResult } from './schema';
export type { LatexFixInput, LatexFixResult } from './latex-fix';
export type { TextFixInput, TextFixResult } from './text-fix';
import type { LatexFixInput, LatexFixResult } from './latex-fix';
import type { FigureResult } from './schema';
export type { QuestionSplitInput, QuestionSplitResult } from './question-split';
import type { QuestionSplitInput, QuestionSplitResult } from './question-split';
import type { TextFixInput, TextFixResult } from './text-fix';

export interface GeogebraAnalysisResult {
    suitable: boolean;
    commands: string[];
    description: string;
}

export type PracticeResult = 'correct' | 'wrong' | 'not_attempted';

export interface MasteryHistoryEntry {
    date: string;            // ISO 时间
    difficulty: DifficultyLevel | string | null;
    result: PracticeResult;
    source: 'practice' | 'exam' | string;
}

export interface MasteryEvaluationInput {
    /** 本次评估的 UTC 时间；未提供时按请求时间评估。 */
    evaluatedAt?: string;
    questionText: string;
    knowledgePoints: string[];
    mistakeStatus?: string | null;
    history: MasteryHistoryEntry[];
    ruleProbability: number; // 0~1，规则公式的参考值
    language?: 'zh' | 'en';
}

export interface AnswerGradingInput {
    questionText: string;
    answerText: string;
    analysis?: string | null;
    userAnswer: string;
    language?: 'zh' | 'en';
}

export interface AnswerGradingResult {
    correct: boolean;
    /** 一句话说明判定依据 */
    reason: string;
}

export interface MasteryEvaluationResult {
    probability: number; // 0~1
    reason: string;
}

export interface TagSuggestionInput {
    questionText: string;
    answerText?: string | null;
    analysis?: string | null;         // 解答过程
    wrongAnswerText?: string | null;  // 学生作答
    mistakeAnalysis?: string | null;  // 错因分析
    subject: string;          // 中文学科名，如「数学」
    allowedTags: string[];    // 可选知识点（标签库中的精确名称）
    gradeSemester?: string | null;
}

export type { TagSuggestionResult } from './schema';
import type { TagSuggestionResult } from './schema';

/** 交给 AI 的候选知识点：来自错题本的学段 + 学科，AI 只能从中选择 */
export interface CandidateTags {
    subjectName: string;   // 中文学科名，如「数学」
    tags: string[];
}

export interface AIService {
    /** 错题详情页的 AI 助手：带题面上下文的多轮对话，可返回修正建议 */
    chatWithContext?(system: string, messages: { role: "user" | "assistant"; content: string }[]): Promise<string>;
    /** 复习单批改：从照片里读出每道题的手写作答（只抄答案，不判对错） */
    readSheetAnswers?(input: {
        imageBase64: string;
        mimeType: string;
        questions: { label: string; text: string }[];
    }): Promise<{ index: number; answer: string; present: boolean; text?: string; code?: string }[]>;
    /** 复习单批改：规则比不出来时，用纯文本判「学生答案与标准答案句意是否相同」 */
    /** 题库题型批量补判（题目 → 题型 key） */
    classifyQuestionTypes?(input: {
        items: { index: number; questionText: string; subjectKey?: string | null }[];
    }): Promise<{ index: number; questionType: string }[]>;

    compareAnswerMeaning?(input: {
        items: { index: number; questionText: string; studentAnswer: string; answerText: string }[];
    }): Promise<{ index: number; verdict: "same" | "different" | "unclear"; reason: string }[]>;
    /** 单题解析（按需生成，只对判错/存疑的题调用） */
    explainQuestion?(input: {
        questionText: string;
        answerText: string | null;
        studentAnswer?: string | null;
        subject?: string | null;
        gradeSemester?: string | null;
    }): Promise<string>;
    /** 答案册单页解析（题号 → 答案） */
    extractBankAnswers?(imageBase64: string | null, mimeType: string, textLayer?: string | null): Promise<import("./bank-answer").BankAnswerItem[]>;
    /** 教辅 PDF 单页提取（题库批量导入） */
    extractBankPage?(imageBase64: string, mimeType: string, tagList: { code: string; name: string }[], subjectName: string, gradeSemester: string, textLayer?: string | null, onlyLabels?: string[] | null): Promise<import("./bank-page").BankPageItem[]>;
    /** 只识别年级学期，用于直接录入或外部识别结果缺少年级的情况。 */
    recognizeGrade(questionText: string): Promise<string | null>;
    analyzeImage(imageBase64: string, mimeType?: string, language?: 'zh' | 'en', grade?: GradeLevel | null, subject?: string | null, gradeSemester?: string | null, candidateTags?: CandidateTags, referenceText?: string | null): Promise<ParsedQuestionFromSchema>;
    /** originalFigureSvg：原题的 SVG 配图，新题需要配图时据此重新绘制 */
    generateSimilarQuestion(originalQuestion: string, knowledgePoints: string[], language?: 'zh' | 'en', difficulty?: DifficultyLevel, gradeSemester?: string | null, originalFigureSvg?: string | null): Promise<ParsedQuestionFromSchema>;
    /** 根据题目图片单独重绘配图 */
    generateFigureSvg(imageBase64: string, mimeType: string, questionText?: string | null): Promise<FigureResult>;
    /** 只定位配图区域（不绘制），返回归一化外接矩形，供前端按原图裁切 */
    detectFigureBox(imageBase64: string, mimeType: string): Promise<import('./figure-detect').FigureBoxResult>;
    /** 整页一次：逐题判断有无配图并给出整页归一化框 */
    detectFigureBoxesPage(
        imageBase64: string,
        mimeType: string,
        questions: import('./figure-detect-page').PageFigureQuestion[],
    ): Promise<import('./figure-detect-page').PageFigureResult[]>;
    /** 整页一次：把每道题里「被画横线」的部分补成 <u>…</u>（英语发音题必需） */
    detectUnderlinesPage(
        imageBase64: string,
        mimeType: string,
        questions: import('./underline-detect-page').PageUnderlineQuestion[],
    ): Promise<import('./underline-detect-page').PageUnderlineResult[]>;
    /** 说题单：把一道应用题拆成「条件/知识/思路/解法/拓展/反思」六格，供打印 */
    generateTalkThrough?(input: import('./prompts/talk-through').TalkThroughInput): Promise<import('./prompts/talk-through').TalkThroughCells>;
    /** 错因归因：按「错答 vs 标准答案」的差异判 12 类行为错因（批改时调用） */
    attributeErrorCauses(
        items: import('./error-attribution').AttributionInput[],
    ): Promise<import('./error-attribution').AttributionOutput[]>;
    /** 按题裁图读学生作答 */
    readStudentAnswerFromCrop(imageBase64: string, mimeType: string): Promise<string>;
    /** 单题补解（传入该题裁图） */
    solveSingleQuestion(imageBase64: string, mimeType: string): Promise<import('./homework-solve').MarkdownSolution | null>;
    /** P1：Markdown 分节解题（题干 + 分步解析 + 答案） */
    solveHomeworkPageMarkdown(imageBase64: string, mimeType: string, hint?: string, signal?: AbortSignal): Promise<import('./homework-solve').MarkdownSolution[]>;
    /** 每道小题的纵向区间（0-1000，相对纸面） */
    detectQuestionBands(imageBase64: string, mimeType: string): Promise<import('./homework-solve').BandResult>;
    /** 作业第一段：转写印刷题干（不含手写、不解答） */
    transcribeHomeworkPage(imageBase64: string, mimeType: string): Promise<import('./homework-solve').SolvedItem[]>;
    /** 作业第二段：只凭文字题干解题（不提供图片） */
    solveFromText(questions: { no: string; q: string }[]): Promise<{ no: string; answer: string }[]>;
    /** 作业旧版一段式：只解标准答案，忽略手写 */
    solveHomeworkPage(imageBase64: string, mimeType: string): Promise<import('./homework-solve').SolvedItem[]>;
    /** 作业第二段：只读学生作答 */
    readStudentAnswersPage(imageBase64: string, mimeType: string): Promise<import('./homework-solve').StudentItem[]>;
    /** 作业整页批改：逐题给判定（correct / wrong / unknown） */
    gradeHomeworkPage(imageBase64: string, mimeType: string): Promise<import('./homework-grading').HomeworkPageResult>;
    reanswerQuestion(questionText: string, language?: 'zh' | 'en', subject?: string | null, imageBase64?: string, gradeSemester?: string | null, candidateTags?: CandidateTags): Promise<ReanswerQuestionResult>;
    analyzeForGeogebra(questionText: string, answerText: string, analysis: string, previousErrors?: string): Promise<GeogebraAnalysisResult>;
    /** 只修复各字段中的 LaTeX 语法，返回 AI 修复后的字段内容 */
    fixLatex(input: LatexFixInput): Promise<LatexFixResult>;
    /** 生成 SVG 动画讲解（已净化），无有效 SVG 时返回 null；figureSvg 为题目配图，language 决定动画中文字的语言 */
    generateSvgAnimation(questionText: string, answerText: string, analysis: string, figureSvg?: string | null, language?: 'zh' | 'en'): Promise<string | null>;
    /** 为已有的 SVG 动画补写语音讲解稿（画面不变），无有效讲解稿时返回 null；language 决定讲解的语言 */
    generateSvgNarration(questionText: string, answerText: string, analysis: string, svgAnimation: string, language?: 'zh' | 'en'): Promise<NarrationSegment[] | null>;
    evaluateMastery(input: MasteryEvaluationInput): Promise<MasteryEvaluationResult>;
    /** 对照标准答案判定学生答案是否正确 */
    gradeAnswer(input: AnswerGradingInput): Promise<AnswerGradingResult>;
    /** 从标签库中选知识点，并评定难度星级 */
    suggestKnowledgeTags(input: TagSuggestionInput): Promise<TagSuggestionResult>;
    /** 把多题文字（按行号）或一张多题图片分成独立的题目；图片分题必须把图片随请求发给模型 */
    splitQuestions(input: QuestionSplitInput): Promise<QuestionSplitResult>;
    /** 修正题目文字：删去混入的草稿、修正 OCR 错字，数字和算式保持原样 */
    fixQuestionText(input: TextFixInput): Promise<TextFixResult>;
}

export interface AIConfig {
    apiKey?: string;
    /** 以 Authorization: Bearer 发送的令牌（OAuth 登录的渠道），仅 Anthropic 兼容接口使用 */
    authToken?: string;
    baseUrl?: string;
    model?: string;
    /** 推理强度（reasoning_effort），不填则按接口默认 */
    reasoningEffort?: string;
    // Azure OpenAI 特有字段
    azureDeployment?: string;   // Azure 部署名称
    azureApiVersion?: string;   // API 版本 (如 2024-02-15-preview)
}
