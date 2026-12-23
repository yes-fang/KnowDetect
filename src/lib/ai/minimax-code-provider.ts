import { AnthropicProvider } from "./anthropic-provider";
import type { AIService } from "./types";
import type { CompletionObserver } from "./completion";
import { MINIMAX_CODE_LLM_BASE_URL } from "../minimax-code/api";
import { withAccessToken } from "../minimax-code/auth";
import { DEFAULT_MINIMAX_CODE_MODEL } from "../minimax-code/constants";
import type { MiniMaxCodeConfig } from "../minimax-code/constants";

/**
 * MiniMax Code OAuth 渠道：用网页登录得到的 Access Token 调用 MiniMax Code 的 Anthropic 兼容接口。
 * 每次调用前取有效 Token（快到期时自动续期），上游返回 401 时刷新后重试一次。
 */
export class MiniMaxCodeProvider implements AIService {
    private model: string;
    private completionObserver?: CompletionObserver;

    constructor(config?: MiniMaxCodeConfig) {
        this.model = config?.model?.trim() || DEFAULT_MINIMAX_CODE_MODEL;
    }

    /** 补全观察者传给每次创建的 Anthropic 提供商 */
    observeCompletions(observer: CompletionObserver | undefined): void {
        this.completionObserver = observer;
    }

    private run<T>(call: (provider: AnthropicProvider) => Promise<T>): Promise<T> {
        return withAccessToken((authToken) => {
            const provider = new AnthropicProvider({
                authToken,
                baseUrl: MINIMAX_CODE_LLM_BASE_URL,
                model: this.model,
            });
            provider.observeCompletions(this.completionObserver);
            return call(provider);
        });
    }

    analyzeImage(...args: Parameters<AIService['analyzeImage']>) {
        return this.run((p) => p.analyzeImage(...args));
    }

    recognizeGrade(...args: Parameters<AIService['recognizeGrade']>) {
        return this.run((p) => p.recognizeGrade(...args));
    }

    generateSimilarQuestion(...args: Parameters<AIService['generateSimilarQuestion']>) {
        return this.run((p) => p.generateSimilarQuestion(...args));
    }

    generateFigureSvg(...args: Parameters<AIService['generateFigureSvg']>) {
        return this.run((p) => p.generateFigureSvg(...args));
    }

    detectFigureBox(...args: Parameters<AIService['detectFigureBox']>) {
        return this.run((p) => p.detectFigureBox(...args));
    }

    detectFigureBoxesPage(...args: Parameters<AIService['detectFigureBoxesPage']>) {
        return this.run((p) => p.detectFigureBoxesPage(...args));
    }

    detectUnderlinesPage(...args: Parameters<AIService['detectUnderlinesPage']>) {
        return this.run((p) => p.detectUnderlinesPage(...args));
    }

    attributeErrorCauses(...args: Parameters<AIService['attributeErrorCauses']>) {
        return this.run((p) => p.attributeErrorCauses(...args));
    }

    gradeHomeworkPage(...args: Parameters<AIService['gradeHomeworkPage']>) {
        return this.run((p) => p.gradeHomeworkPage(...args));
    }

    solveHomeworkPage(...args: Parameters<AIService['solveHomeworkPage']>) {
        return this.run((p) => p.solveHomeworkPage(...args));
    }

    transcribeHomeworkPage(...args: Parameters<AIService['transcribeHomeworkPage']>) {
        return this.run((p) => p.transcribeHomeworkPage(...args));
    }

    readStudentAnswerFromCrop(...args: Parameters<AIService['readStudentAnswerFromCrop']>) {
        return this.run((p) => p.readStudentAnswerFromCrop(...args));
    }

    solveSingleQuestion(...args: Parameters<AIService['solveSingleQuestion']>) {
        return this.run((p) => p.solveSingleQuestion(...args));
    }

    solveHomeworkPageMarkdown(...args: Parameters<AIService['solveHomeworkPageMarkdown']>) {
        return this.run((p) => p.solveHomeworkPageMarkdown(...args));
    }

    detectQuestionBands(...args: Parameters<AIService['detectQuestionBands']>) {
        return this.run((p) => p.detectQuestionBands(...args));
    }

    solveFromText(...args: Parameters<AIService['solveFromText']>) {
        return this.run((p) => p.solveFromText(...args));
    }

    readStudentAnswersPage(...args: Parameters<AIService['readStudentAnswersPage']>) {
        return this.run((p) => p.readStudentAnswersPage(...args));
    }

    reanswerQuestion(...args: Parameters<AIService['reanswerQuestion']>) {
        return this.run((p) => p.reanswerQuestion(...args));
    }

    analyzeForGeogebra(...args: Parameters<AIService['analyzeForGeogebra']>) {
        return this.run((p) => p.analyzeForGeogebra(...args));
    }

    fixLatex(...args: Parameters<AIService['fixLatex']>) {
        return this.run((p) => p.fixLatex(...args));
    }

    generateSvgAnimation(...args: Parameters<AIService['generateSvgAnimation']>) {
        return this.run((p) => p.generateSvgAnimation(...args));
    }

    generateSvgNarration(...args: Parameters<AIService['generateSvgNarration']>) {
        return this.run((p) => p.generateSvgNarration(...args));
    }

    evaluateMastery(...args: Parameters<AIService['evaluateMastery']>) {
        return this.run((p) => p.evaluateMastery(...args));
    }

    gradeAnswer(...args: Parameters<AIService['gradeAnswer']>) {
        return this.run((p) => p.gradeAnswer(...args));
    }

    suggestKnowledgeTags(...args: Parameters<AIService['suggestKnowledgeTags']>) {
        return this.run((p) => p.suggestKnowledgeTags(...args));
    }

    splitQuestions(...args: Parameters<AIService['splitQuestions']>) {
        return this.run((p) => p.splitQuestions(...args));
    }

    fixQuestionText(...args: Parameters<AIService['fixQuestionText']>) {
        return this.run((p) => p.fixQuestionText(...args));
    }
}
