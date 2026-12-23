import "server-only";

import type { AIService, GradeLevel, ParsedQuestion, DifficultyLevel, ReanswerQuestionResult, GeogebraAnalysisResult, MasteryEvaluationInput, MasteryEvaluationResult, AnswerGradingInput, AnswerGradingResult, TagSuggestionInput, TagSuggestionResult, CandidateTags, FigureResult } from "./types";
import type { LatexFixInput, LatexFixResult } from './latex-fix';
import type { QuestionSplitInput, QuestionSplitResult } from './question-split';
import type { TextFixInput, TextFixResult } from './text-fix';
import { generateGradeRecognitionRequest, generateAnalyzeRequest, generateSimilarQuestionRequest, generateReanswerRequest, generateGeogebraRequest, generateMasteryRequest, generateGradingRequest, generateTagSuggestRequest, generateFigureRequest, generateSvgAnimationRequest, generateSvgNarrationRequest, generateLatexFixRequest, generateQuestionSplitRequest, generateTextFixRequest } from './prompt-requests';
import { generateClassifyQuestionTypesRequest, parseClassifyResponse } from "./prompts/bank-classify";
import { generateCompareAnswersRequest, generateReadSheetRequest, generateTalkThroughRequest, parseTalkThrough } from './prompts';
import { parseNarration, sanitizeSvgAnimation } from '../svg-animation';
import type { NarrationSegment } from '../svg-animation';
import { parseLatexFix } from './latex-fix';
import { getAppConfig } from '../config';
import { parseGradeRecognition, parseMasteryEvaluation, parseAnswerGrading, normalizeSubject, parseTagSuggestion, parseDifficultyStars, parseQuestionType, parseFigure, extractJsonObject } from './schema';
import { extractTag, parseQuestionResponse, splitKnowledgePoints } from './response-parser';
import { prefetchSubjectTags } from './tag-service';
import { createLogger } from '../logger';
import { parseErrorCode } from './error-classification';
import { normalizeMistakeStatusForSave } from '@/lib/question/mistake-status';
import { parseRecognizedGrade } from '@/lib/question/question-grade';
import { normalizeGeneratedQuestion } from './generated-question';
import { normalizeAiQuestionTags } from './knowledge-points';
import { isImageUnsupportedError, parseQuestionSplit, AI_IMAGE_NOT_SUPPORTED } from './question-split';
import { parseTextFix } from './text-fix';
import type { CompletionObserver, CompletionResult } from './completion';
import { completionErrorCode } from './completion';

const logger = createLogger('ai:base');

/** 一次补全请求：system 为系统提示词，user 为用户提示词，image 为可选图片 */
export interface CompletionImage {
    base64: string;
    mimeType?: string;
}

export type CompletionTask =
    | 'analyze'
    | 'similar'
    | 'reanswer'
    | 'geogebra'
    | 'mastery'
    | 'recognize-grade'
    | 'grading'
    | 'tag-suggest'
    | 'figure'
    | 'latex-fix'
    | 'svg-animation'
    | 'svg-narration'
    | 'question-split'
    | 'text-fix'
    | 'talk-through';

export interface CompletionRequest {
    task: CompletionTask;
    system: string;
    user: string;
    image?: CompletionImage;
    /** 附加在图片后的额外文字（如配图重绘时的提示） */
    extraUserText?: string;
    /** 取消信号（批改主备超时后中止仍在跑的上游请求，避免两路并发占网关） */
    signal?: AbortSignal;
}

/**
 * AI 提供商公共基类：实现 AIService 的 14 个业务方法。
 * 子类只需实现 providerName（日志用）、configuredModel 和 complete（调用各自 SDK，返回正文、用量与请求 ID）。
 * 业务方法统一经 run 调用 complete，run 负责计时并通知补全观察者。
 */
export abstract class BaseAIProvider implements AIService {
    protected abstract readonly providerName: string;
    /** 发送一次补全，返回正文及 token 用量、实际模型和请求 ID */
    protected abstract complete(request: CompletionRequest): Promise<CompletionResult>;
    /** 配置的模型名，服务商未返回实际模型时用于记录 */
    protected abstract readonly configuredModel: string;

    private completionObserver?: CompletionObserver;

    /** 设置补全观察者：每次补全结束（成功或失败）后收到一条记录 */
    observeCompletions(observer: CompletionObserver | undefined): void {
        this.completionObserver = observer;
    }

    /** 执行一次补全并通知观察者，返回正文；观察者出错只记日志，不影响调用结果 */
    /** 教辅 PDF 单页提取：大题块 + 答案 + 解析 + 配图 + 知识点 + 难度 */
    async extractBankPage(
        imageBase64: string,
        mimeType: string,
        tagList: { code: string; name: string }[],
        subjectName: string,
        gradeSemester: string,
        textLayer?: string | null,
        onlyLabels?: string[] | null,
    ): Promise<import('./bank-page').BankPageItem[]> {
        const { buildBankPageSystem, BANK_PAGE_USER, parseBankPage } = await import('./bank-page');
        const text = await this.run({
            task: 'analyze',
            system: buildBankPageSystem(tagList, subjectName, gradeSemester, textLayer, onlyLabels),
            user: BANK_PAGE_USER,
            image: { base64: imageBase64, mimeType },
        });
        return parseBankPage(text, tagList);
    }

    /** 答案册单页解析：拆出「题号 → 答案」，用于回填官方答案 */
    async extractBankAnswers(
        imageBase64: string | null,
        mimeType: string,
        textLayer?: string | null,
    ): Promise<import('./bank-answer').BankAnswerItem[]> {
        const { BANK_ANSWER_SYSTEM, BANK_ANSWER_USER, parseBankAnswers } = await import('./bank-answer');
        const layer = (textLayer ?? "").trim();
        const user = layer.length >= 80
            ? `${BANK_ANSWER_USER}\n\n【本页文字层原文（以它为准，逐字照抄）】\n${layer.slice(0, 6000)}`
            : BANK_ANSWER_USER;
        const text = await this.run({
            task: 'analyze',
            system: BANK_ANSWER_SYSTEM,
            user,
            ...(layer.length >= 80 || !imageBase64 ? {} : { image: { base64: imageBase64, mimeType } }),
        });
        return parseBankAnswers(text);
    }

    /** 错题详情页 AI 助手：把多轮对话拼成单次请求（系统提示词里带题面上下文） */
    async chatWithContext(system: string, messages: { role: "user" | "assistant"; content: string }[]): Promise<string> {
        const transcript = messages
            .map((msg) => `${msg.role === "user" ? "用户" : "助手"}：${msg.content}`)
            .join("\n\n");
        const lastUser = [...messages].reverse().find((msg) => msg.role === "user")?.content ?? "";
        const user = `【对话记录】\n${transcript}\n\n【请针对最后一条用户消息作答】\n${lastUser}`;
        return this.run({ task: "text-fix", system, user });
    }

    /** 单题解析：批改主路径不再产出解析，判错/存疑的题按需调用这里生成 */
    async explainQuestion(input: {
        questionText: string;
        answerText: string | null;
        studentAnswer?: string | null;
        subject?: string | null;
        gradeSemester?: string | null;
    }): Promise<string> {
        const { ITEM_ANALYSIS_SYSTEM, buildItemAnalysisUser } = await import('./homework-solve');
        const text = await this.run({
            task: 'reanswer',
            system: ITEM_ANALYSIS_SYSTEM,
            user: buildItemAnalysisUser(input),
        });
        return text.trim();
    }

    protected async run(request: CompletionRequest): Promise<string> {
        const startedAt = Date.now();
        try {
            const result = await this.complete(request);
            this.notifyCompletion({
                task: request.task,
                status: 'succeeded',
                durationMs: Date.now() - startedAt,
                usage: result.usage,
                model: result.model || this.configuredModel,
                requestId: result.requestId,
            });
            return result.text;
        } catch (error) {
            this.notifyCompletion({
                task: request.task,
                status: 'failed',
                durationMs: Date.now() - startedAt,
                model: this.configuredModel,
                errorCode: completionErrorCode(error),
            });
            throw error;
        }
    }

    private notifyCompletion(event: Parameters<CompletionObserver>[0]): void {
        const observer = this.completionObserver;
        if (!observer) return;
        try {
            Promise.resolve(observer(event)).catch((error: unknown) => {
                logger.error({ error, task: event.task }, 'AI completion observer failed');
            });
        } catch (error) {
            logger.error({ error, task: event.task }, 'AI completion observer failed');
        }
    }

    protected handleError(error: unknown): void {
        logger.error({ error }, 'AI provider error');
        if (error instanceof Error) {
            if (error.message.startsWith('AI_RESPONSE_ERROR:')) {
                throw error;
            }
        }
        const code = parseErrorCode(error);
        throw new Error(code, { cause: error });
    }

    async analyzeImage(imageBase64: string, mimeType: string = "image/jpeg", language: 'zh' | 'en' = 'zh', grade?: GradeLevel | null, subject?: string | null, gradeSemester?: string | null, candidateTags?: CandidateTags, referenceText?: string | null): Promise<ParsedQuestion> {
        const config = getAppConfig();
        const tagOptions = candidateTags ? { candidateTags } : await prefetchSubjectTags(subject, grade);
        const systemPrompt = generateAnalyzeRequest(language, grade, subject, {
            customTemplate: config.prompts?.analyze,
            ...tagOptions,
        }, gradeSemester, referenceText);

        logger.box('🔍 AI Image Analysis Request', {
            provider: this.providerName,
            imageSize: `${imageBase64.length} bytes`,
            mimeType,
            language,
            grade: grade || 'all'
        });
        logger.box('📝 Full System Prompt', systemPrompt.system);

        try {
            const text = await this.run({ task: 'analyze', system: systemPrompt.system, user: systemPrompt.user, image: { base64: imageBase64, mimeType } });
            logger.box('🤖 AI Raw Response', text);
            const parsedResult = normalizeAiQuestionTags(parseQuestionResponse(text), tagOptions);
            logger.box('✅ Parsed & Validated Result', JSON.stringify(parsedResult, null, 2));
            return parsedResult;
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during AI analysis');
            this.handleError(error);
            throw error;
        }
    }

    /**
     * 复习单批改：读照片里的学生手写作答。
     * 只负责「抄答案」，判对错由调用方用本地 answer-parts 完成。
     */
    async readSheetAnswers(input: {
        imageBase64: string;
        mimeType: string;
        questions: { label: string; text: string }[];
    }): Promise<{ index: number; answer: string; present: boolean; text?: string; code?: string }[]> {
        if (input.questions.length === 0) return [];
        const prompt = generateReadSheetRequest(input.questions);
        const text = await this.run({
            task: 'grading',
            system: prompt.system,
            user: prompt.user,
            image: { base64: input.imageBase64, mimeType: input.mimeType },
        });

        // 模型可能包一层 ```json，也可能夹杂说明文字：取第一个 [ 到最后一个 ]
        const start = text.indexOf("[");
        const end = text.lastIndexOf("]");
        if (start < 0 || end <= start) return [];
        let parsed: unknown;
        try {
            parsed = JSON.parse(text.slice(start, end + 1));
        } catch {
            return [];
        }
        if (!Array.isArray(parsed)) return [];

        const result: { index: number; answer: string; present: boolean; text?: string; code?: string }[] = [];
        for (const entry of parsed) {
            if (typeof entry !== "object" || entry === null) continue;
            const record = entry as Record<string, unknown>;
            const rawIndex = record.q ?? record.index;
            const index = Number(rawIndex);
            if (!Number.isFinite(index)) continue;
            const answer = typeof record.a === "string" ? record.a : typeof record.answer === "string" ? record.answer : "";
            // p=0 表示这页上没有这道题（分页上传时用来过滤）；缺省按「有」处理，兼容老模型输出
            const presentRaw = record.p ?? record.present;
            const present = presentRaw === undefined || presentRaw === null
                ? true
                : Number(presentRaw) === 1 || presentRaw === true;
            // q=0 是「清单外题目」：保留题干（t），服务端按指纹去错题库找标准答案
            const extraText = typeof record.t === "string" ? record.t.trim() : "";
            const rawCode = typeof record.s === "string" ? record.s : typeof record.code === "string" ? record.code : "";
            const code = rawCode.trim().toUpperCase() || undefined;
            if (Math.round(index) === 0 && !extraText && !code) continue;
            result.push({
                index: Math.round(index),
                answer: answer.trim(),
                present,
                ...(extraText ? { text: extraText } : {}),
                ...(code ? { code } : {}),
            });
        }
        return result;
    }

    /**
     * 句意比对：规则层（judgeAnswer）比不出来时才调，纯文本、不带图。
     * 一次请求处理整张单的所有待判题，避免逐题调用。
     */
    async classifyQuestionTypes(input: {
        items: { index: number; questionText: string; subjectKey?: string | null }[];
    }): Promise<{ index: number; questionType: string }[]> {
        if (input.items.length === 0) return [];
        const prompt = generateClassifyQuestionTypesRequest(input.items);
        const text = await this.run({ task: 'tag-suggest', system: prompt.system, user: prompt.user });
        return parseClassifyResponse(text);
    }

    async compareAnswerMeaning(input: {
        items: { index: number; questionText: string; studentAnswer: string; answerText: string }[];
    }): Promise<{ index: number; verdict: "same" | "different" | "unclear"; reason: string }[]> {
        if (input.items.length === 0) return [];
        const prompt = generateCompareAnswersRequest(input.items);
        const text = await this.run({ task: 'grading', system: prompt.system, user: prompt.user });

        const start = text.indexOf("[");
        const end = text.lastIndexOf("]");
        if (start < 0 || end <= start) return [];
        let parsed: unknown;
        try {
            parsed = JSON.parse(text.slice(start, end + 1));
        } catch {
            return [];
        }
        if (!Array.isArray(parsed)) return [];

        const result: { index: number; verdict: "same" | "different" | "unclear"; reason: string }[] = [];
        for (const entry of parsed) {
            if (typeof entry !== "object" || entry === null) continue;
            const record = entry as Record<string, unknown>;
            const index = Number(record.q ?? record.index);
            if (!Number.isFinite(index)) continue;
            const raw = String(record.v ?? record.verdict ?? "").toLowerCase();
            const verdict = raw === "same" ? "same" : raw === "different" ? "different" : "unclear";
            const reason = typeof record.r === "string" ? record.r : typeof record.reason === "string" ? record.reason : "";
            result.push({ index: Math.round(index), verdict, reason: reason.trim() });
        }
        return result;
    }

    async generateSimilarQuestion(originalQuestion: string, knowledgePoints: string[], language: 'zh' | 'en' = 'zh', difficulty: DifficultyLevel = 'medium', gradeSemester?: string | null, originalFigureSvg?: string | null): Promise<ParsedQuestion> {
        const config = getAppConfig();
        const systemPrompt = generateSimilarQuestionRequest(language, originalQuestion, knowledgePoints, difficulty, {
            customTemplate: config.prompts?.similar,
            originalFigureSvg,
        }, gradeSemester);
        const userPrompt = systemPrompt.user;

        logger.info({ provider: this.providerName, difficulty, language }, 'Generate Similar Question Request');

        try {
            const text = await this.run({ task: 'similar', system: systemPrompt.system, user: userPrompt });
            logger.box('🤖 AI Raw Response', text);
            return normalizeGeneratedQuestion(parseQuestionResponse(text));
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during question generation');
            this.handleError(error);
            throw error;
        }
    }

    async reanswerQuestion(questionText: string, language: 'zh' | 'en' = 'zh', subject?: string | null, imageBase64?: string, gradeSemester?: string | null, candidateTags?: CandidateTags): Promise<ReanswerQuestionResult> {
        const prompt = generateReanswerRequest(language, questionText, subject, { candidateTags }, gradeSemester);

        logger.info({
            provider: this.providerName,
            questionLength: questionText.length,
            subject: subject || 'auto',
            hasImage: !!imageBase64
        }, 'Reanswer Question Request');

        try {
            const text = await this.run({ task: 'reanswer', system: prompt.system, user: prompt.user, image: imageBase64 ? { base64: imageBase64 } : undefined });
            logger.debug({ rawResponse: text }, 'AI raw response');

            const wrongAnswerText = extractTag(text, "wrong_answer_text") || "";
            return normalizeAiQuestionTags({
                answerText: extractTag(text, "answer_text") || "",
                analysis: extractTag(text, "analysis") || "",
                knowledgePoints: splitKnowledgePoints(extractTag(text, "knowledge_points")),
                wrongAnswerText,
                mistakeAnalysis: extractTag(text, "mistake_analysis") || "",
                mistakeStatus: normalizeMistakeStatusForSave(extractTag(text, "mistake_status"), wrongAnswerText),
                subject: normalizeSubject(extractTag(text, "subject")),
                gradeSemester: parseRecognizedGrade(extractTag(text, "grade_semester")),
                difficultyStars: parseDifficultyStars(extractTag(text, "difficulty_stars")),
                questionType: parseQuestionType(extractTag(text, "question_type")),
            }, { candidateTags });
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during reanswer');
            this.handleError(error);
            throw error;
        }
    }

    async analyzeForGeogebra(questionText: string, answerText: string, analysis: string, previousErrors?: string): Promise<GeogebraAnalysisResult> {
        const prompt = generateGeogebraRequest(questionText, answerText, analysis, previousErrors);
        logger.info({ provider: this.providerName, questionLength: questionText.length }, 'GeoGebra Analysis Request');

        try {
            const text = await this.run({ task: 'geogebra', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'GeoGebra AI raw response');
            const parsed = extractJsonObject(text) as { suitable?: unknown; commands?: unknown; description?: unknown };
            return {
                suitable: Boolean(parsed.suitable),
                commands: Array.isArray(parsed.commands) ? parsed.commands : [],
                description: typeof parsed.description === 'string' ? parsed.description : "",
            };
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during GeoGebra analysis');
            this.handleError(error);
            throw error;
        }
    }

    async evaluateMastery(input: MasteryEvaluationInput): Promise<MasteryEvaluationResult> {
        const prompt = generateMasteryRequest(input);
        logger.info({ provider: this.providerName, historyCount: input.history.length }, 'Mastery Evaluation Request');

        try {
            const text = await this.run({ task: 'mastery', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Mastery AI raw response');
            return parseMasteryEvaluation(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during mastery evaluation');
            this.handleError(error);
            throw error;
        }
    }

    async recognizeGrade(questionText: string): Promise<string | null> {
        const prompt = generateGradeRecognitionRequest(questionText);
        try {
            const text = await this.run({ task: 'recognize-grade', system: prompt.system, user: prompt.user });
            return parseGradeRecognition(text);
        } catch (error) {
            logger.error({ error }, '识别题目年级失败');
            this.handleError(error);
            throw error;
        }
    }

    async gradeAnswer(input: AnswerGradingInput): Promise<AnswerGradingResult> {
        const prompt = generateGradingRequest(input);
        logger.info({ provider: this.providerName }, 'Answer Grading Request');

        try {
            const text = await this.run({ task: 'grading', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Grading AI raw response');
            return parseAnswerGrading(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during answer grading');
            this.handleError(error);
            throw error;
        }
    }

    async suggestKnowledgeTags(input: TagSuggestionInput): Promise<TagSuggestionResult> {
        const prompt = generateTagSuggestRequest(input);
        logger.info({ provider: this.providerName, subject: input.subject, allowedTagCount: input.allowedTags.length }, 'Tag Suggestion Request');

        try {
            const text = await this.run({ task: 'tag-suggest', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Tag suggestion AI raw response');
            return parseTagSuggestion(text, input.allowedTags);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during tag suggestion');
            this.handleError(error);
            throw error;
        }
    }

    /** 说题单：一道应用题拆成六格，缺格直接抛错（打印稿不允许残单） */
    async generateTalkThrough(input: import('./prompts/talk-through').TalkThroughInput): Promise<import('./prompts/talk-through').TalkThroughCells> {
        const prompt = generateTalkThroughRequest(input);
        logger.info({ provider: this.providerName, subject: input.subject }, 'Talk-through request');

        try {
            const text = await this.run({ task: 'talk-through', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Talk-through AI raw response');
            return parseTalkThrough(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error generating talk-through sheet');
            this.handleError(error);
            throw error;
        }
    }

    /** 按题裁图读学生作答（几何对齐，避免整页读作答与解题题号错位） */
    async readStudentAnswerFromCrop(imageBase64: string, mimeType: string): Promise<string> {
        const { READ_ONE_STUDENT_SYSTEM, READ_ONE_STUDENT_USER, cleanStudentAnswer } = await import('./homework-solve');
        try {
            const text = await this.run({
                task: 'grading',
                system: READ_ONE_STUDENT_SYSTEM,
                user: READ_ONE_STUDENT_USER,
                image: { base64: imageBase64, mimeType },
            });
            return cleanStudentAnswer(text);
        } catch (error) {
            logger.warn({ error }, 'Read student answer from crop failed');
            return '';
        }
    }

    /** 单题补解：把某一题的裁图单独交给模型（漏题/题干为空时兜底） */
    async solveSingleQuestion(imageBase64: string, mimeType: string): Promise<import('./homework-solve').MarkdownSolution | null> {
        const { SINGLE_SOLVE_SYSTEM, SINGLE_SOLVE_USER, parseMarkdownSolutions } = await import('./homework-solve');
        try {
            const text = await this.run({
                task: 'grading',
                system: SINGLE_SOLVE_SYSTEM,
                user: SINGLE_SOLVE_USER,
                image: { base64: imageBase64, mimeType },
            });
            const parsed = parseMarkdownSolutions(text);
            return parsed[0] ?? null;
        } catch (error) {
            logger.warn({ error }, 'Single question solve failed');
            return null;
        }
    }

    /** P1：Markdown 分节解题（题干 + 分步解析 + 答案），长页不截断 */
    async solveHomeworkPageMarkdown(imageBase64: string, mimeType: string, hint?: string, signal?: AbortSignal): Promise<import('./homework-solve').MarkdownSolution[]> {
        const { SOLVE_MARKDOWN_SYSTEM, SOLVE_MARKDOWN_USER, parseMarkdownSolutions } = await import('./homework-solve');
        try {
            const text = await this.run({
                task: 'grading',
                system: SOLVE_MARKDOWN_SYSTEM,
                user: hint ? `${SOLVE_MARKDOWN_USER}\n${hint}` : SOLVE_MARKDOWN_USER,
                image: { base64: imageBase64, mimeType },
                ...(signal ? { signal } : {}),
            });
            return parseMarkdownSolutions(text);
        } catch (error) {
            logger.error({ error }, 'Error during markdown homework solve');
            this.handleError(error);
            throw error;
        }
    }

    /** 题目纵向区间（单独轻量调用） */
    async detectQuestionBands(imageBase64: string, mimeType: string): Promise<import('./homework-solve').BandResult> {
        const { BAND_SYSTEM, BAND_USER, parseBandResult } = await import('./homework-solve');
        try {
            const text = await this.run({
                task: 'grading',
                system: BAND_SYSTEM,
                user: BAND_USER,
                image: { base64: imageBase64, mimeType },
            });
            return parseBandResult(text);
        } catch (error) {
            logger.warn({ error }, 'Band detection failed');
            return { subject: null, items: [] };
        }
    }

    /** 作业第一段：转写印刷题干（不含手写、不解答） */
    async transcribeHomeworkPage(imageBase64: string, mimeType: string): Promise<import('./homework-solve').SolvedItem[]> {
        const { TRANSCRIBE_SYSTEM, TRANSCRIBE_USER, parseTranscribed } = await import('./homework-solve');
        try {
            const text = await this.run({ task: 'grading', system: TRANSCRIBE_SYSTEM, user: TRANSCRIBE_USER, image: { base64: imageBase64, mimeType } });
            return parseTranscribed(text);
        } catch (error) {
            logger.error({ error }, 'Error during homework transcribe');
            this.handleError(error);
            throw error;
        }
    }

    /** 第二段：只根据文字题干解题（不提供图片，模型看不到任何手写） */
    async solveFromText(questions: { no: string; q: string }[]): Promise<{ no: string; answer: string }[]> {
        const { SOLVE_FROM_TEXT_SYSTEM, buildSolveFromTextUser, parseAnswers } = await import('./homework-solve');
        try {
            const text = await this.run({ task: 'grading', system: SOLVE_FROM_TEXT_SYSTEM, user: buildSolveFromTextUser(questions) });
            return parseAnswers(text);
        } catch (error) {
            logger.error({ error }, 'Error during text-only solve');
            this.handleError(error);
            throw error;
        }
    }

    /** 旧版一段式：只看印刷题干，独立解出标准答案（忽略所有手写） */
    async solveHomeworkPage(imageBase64: string, mimeType: string): Promise<import('./homework-solve').SolvedItem[]> {
        const { SOLVE_SYSTEM, SOLVE_USER, parseSolved } = await import('./homework-solve');
        try {
            const text = await this.run({
                task: 'grading',
                system: SOLVE_SYSTEM,
                user: SOLVE_USER,
                image: { base64: imageBase64, mimeType },
            });
            logger.debug({ rawResponse: text }, 'Homework solve raw response');
            return parseSolved(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during homework solve');
            this.handleError(error);
            throw error;
        }
    }

    /** 第二段：只读学生手写作答（不含批改痕迹、不判对错） */
    async readStudentAnswersPage(imageBase64: string, mimeType: string): Promise<import('./homework-solve').StudentItem[]> {
        const { READ_STUDENT_SYSTEM, READ_STUDENT_USER, parseStudent } = await import('./homework-solve');
        try {
            const text = await this.run({
                task: 'grading',
                system: READ_STUDENT_SYSTEM,
                user: READ_STUDENT_USER,
                image: { base64: imageBase64, mimeType },
            });
            logger.debug({ rawResponse: text }, 'Homework student answers raw response');
            return parseStudent(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during reading student answers');
            this.handleError(error);
            throw error;
        }
    }

    /** 作业整页批改：逐题给出学生答案、正确答案与判定（旧版单次调用，保留兼容） */
    async gradeHomeworkPage(imageBase64: string, mimeType: string): Promise<import('./homework-grading').HomeworkPageResult> {
        const { HOMEWORK_GRADING_SYSTEM, HOMEWORK_GRADING_USER, parseHomeworkGrading } = await import('./homework-grading');
        try {
            const text = await this.run({
                task: 'grading',
                system: HOMEWORK_GRADING_SYSTEM,
                user: HOMEWORK_GRADING_USER,
                image: { base64: imageBase64, mimeType },
            });
            logger.debug({ rawResponse: text }, 'Homework grading raw response');
            return parseHomeworkGrading(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during homework grading');
            this.handleError(error);
            throw error;
        }
    }

    /** 只定位配图区域（不画图）：返回归一化外接矩形，供前端按原图裁切 */
    async detectFigureBox(imageBase64: string, mimeType: string): Promise<import('./figure-detect').FigureBoxResult> {
        const { FIGURE_DETECT_SYSTEM, FIGURE_DETECT_USER, parseFigureBox } = await import('./figure-detect');
        try {
            const text = await this.run({ task: 'figure', system: FIGURE_DETECT_SYSTEM, user: FIGURE_DETECT_USER, image: { base64: imageBase64, mimeType } });
            logger.debug({ rawResponse: text }, 'Figure box detect raw response');
            return parseFigureBox(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during figure box detection');
            this.handleError(error);
            throw error;
        }
    }

    /**
     * 整页配图定位：一次调用判断这一页上每道题有没有配图、图在哪。
     * 比逐题调用省 N-1 次，且模型能看到整页版面（图可能画在题号上方）。
     */
    async detectFigureBoxesPage(
        imageBase64: string,
        mimeType: string,
        questions: import('./figure-detect-page').PageFigureQuestion[],
    ): Promise<import('./figure-detect-page').PageFigureResult[]> {
        const { PAGE_FIGURE_SYSTEM, buildPageFigureUser, parsePageFigureBoxes } = await import('./figure-detect-page');
        try {
            const text = await this.run({
                task: 'figure',
                system: PAGE_FIGURE_SYSTEM,
                user: buildPageFigureUser(questions),
                image: { base64: imageBase64, mimeType },
            });
            logger.debug({ rawResponse: text }, 'Page figure detect raw response');
            return parsePageFigureBoxes(text, questions);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during page figure detection');
            this.handleError(error);
            throw error;
        }
    }

    /**
     * 错因归因：一次调用判一批错题（批改时学生作答就在手里，证据最全）。
     * 返回的行为由 12 类契约校验，编号由映射决定，模型不许自己编号。
     */
    async attributeErrorCauses(
        items: import('./error-attribution').AttributionInput[],
    ): Promise<import('./error-attribution').AttributionOutput[]> {
        const { ATTRIBUTION_SYSTEM, buildAttributionUser, parseAttributions } = await import('./error-attribution');
        if (items.length === 0) return [];
        try {
            const text = await this.run({
                task: 'grading',
                system: ATTRIBUTION_SYSTEM,
                user: buildAttributionUser(items),
            });
            logger.debug({ rawResponse: text }, 'Error attribution raw response');
            return parseAttributions(text, items.length);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during attribution');
            // 归因失败不能影响批改，返回全空（前端显示「待补作答」）
            return items.map(() => ({ behavior: null, ecode: null, evidence: '归因失败', confidence: 0 }));
        }
    }

    /**
     * 整页画线识别：一次调用把每道题的下划线补成 <u>…</u>。
     * 下划线在 PDF 文字层里不存在（是图形层画的线），拍照 OCR 也只有纯文本，
     * 所以只能靠模型对照原图补标记；解析端会校验「去掉标记后原文不变」，防止模型改写题干。
     */
    async detectUnderlinesPage(
        imageBase64: string,
        mimeType: string,
        questions: import('./underline-detect-page').PageUnderlineQuestion[],
    ): Promise<import('./underline-detect-page').PageUnderlineResult[]> {
        const { PAGE_UNDERLINE_SYSTEM, buildPageUnderlineUser, parsePageUnderlines } = await import('./underline-detect-page');
        try {
            const text = await this.run({
                task: 'figure',
                system: PAGE_UNDERLINE_SYSTEM,
                user: buildPageUnderlineUser(questions),
                image: { base64: imageBase64, mimeType },
            });
            logger.debug({ rawResponse: text }, 'Page underline detect raw response');
            return parsePageUnderlines(text, questions);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during page underline detection');
            this.handleError(error);
            throw error;
        }
    }

    async generateFigureSvg(imageBase64: string, mimeType: string, questionText?: string | null): Promise<FigureResult> {
        const prompt = generateFigureRequest(questionText);
        logger.info({ provider: this.providerName, imageSize: imageBase64.length }, 'Figure SVG Request');

        try {
            const text = await this.run({ task: 'figure', system: prompt.system, user: prompt.user, image: { base64: imageBase64, mimeType }, extraUserText: '请重新绘制图中题目的配图。' });
            logger.debug({ rawResponse: text }, 'Figure SVG AI raw response');
            return parseFigure(extractTag(text, "has_figure"), extractTag(text, "figure_svg"));
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during figure SVG generation');
            this.handleError(error);
            throw error;
        }
    }

    async fixLatex(input: LatexFixInput): Promise<LatexFixResult> {
        const prompt = generateLatexFixRequest(input);
        logger.info({ provider: this.providerName, fields: Object.keys(input) }, 'LaTeX Fix Request');

        try {
            const text = await this.run({ task: 'latex-fix', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'LaTeX fix AI raw response');
            return parseLatexFix(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during LaTeX fix');
            this.handleError(error);
            throw error;
        }
    }

    async generateSvgAnimation(questionText: string, answerText: string, analysis: string, figureSvg?: string | null, language: 'zh' | 'en' = 'zh'): Promise<string | null> {
        const prompt = generateSvgAnimationRequest(questionText, answerText, analysis, figureSvg, language);
        logger.info({ provider: this.providerName, questionLength: questionText.length }, 'SVG Animation Request');

        try {
            const text = await this.run({ task: 'svg-animation', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'SVG animation AI raw response');
            return sanitizeSvgAnimation(extractTag(text, "svg_animation") || text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during SVG animation generation');
            this.handleError(error);
            throw error;
        }
    }

    async generateSvgNarration(questionText: string, answerText: string, analysis: string, svgAnimation: string, language: 'zh' | 'en' = 'zh'): Promise<NarrationSegment[] | null> {
        const prompt = generateSvgNarrationRequest(questionText, answerText, analysis, svgAnimation, language);
        logger.info({ provider: this.providerName, svgLength: svgAnimation.length }, 'SVG Narration Request');

        try {
            const text = await this.run({ task: 'svg-narration', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'SVG narration AI raw response');
            return parseNarration(extractTag(text, "narration") || text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during SVG narration generation');
            this.handleError(error);
            throw error;
        }
    }

    async splitQuestions(input: QuestionSplitInput): Promise<QuestionSplitResult> {
        const prompt = generateQuestionSplitRequest(input);
        logger.info({ provider: this.providerName, kind: input.kind }, 'Question Split Request');
        const image = input.kind === 'image' ? { base64: input.imageBase64, mimeType: input.mimeType } : undefined;

        try {
            const text = await this.run({ task: 'question-split', system: prompt.system, user: prompt.user, image });
            logger.debug({ rawResponse: text }, 'Question split AI raw response');
            return parseQuestionSplit(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during question split');
            if (input.kind === 'image' && isImageUnsupportedError(error)) throw new Error(AI_IMAGE_NOT_SUPPORTED, { cause: error });
            this.handleError(error);
            throw error;
        }
    }

    async fixQuestionText(input: TextFixInput): Promise<TextFixResult> {
        const prompt = generateTextFixRequest(input);
        logger.info({ provider: this.providerName, questions: input.length }, 'Text Fix Request');

        try {
            const text = await this.run({ task: 'text-fix', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Text fix AI raw response');
            return parseTextFix(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during text fix');
            this.handleError(error);
            throw error;
        }
    }
}

/** 从模型回复中提取 JSON 对象（2026-11-17：私有副本已删除，统一走 schema.extractJsonObject） */
