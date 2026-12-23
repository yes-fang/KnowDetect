import { z } from "zod";
import { isValidFigureAlign, isValidFigureScale } from "@/lib/figure-scale";
import { MAX_FIGURE_SVG_LENGTH } from "@/lib/figure-svg";

/** PUT /api/error-items/:id 请求体（所有字段可选，前端按需发送） */
export const updateErrorItemSchema = z.object({
    knowledgePoints: z.union([z.array(z.string()), z.string()]).nullable().optional(),
    gradeSemester: z.string().nullable().optional(),
    paperLevel: z.string().nullable().optional(),
    questionText: z.string().optional(),
    answerText: z.string().optional(),
    analysis: z.string().optional(),
    subjectId: z.string().optional(),
    wrongAnswerText: z.string().nullable().optional(),
    mistakeAnalysis: z.string().nullable().optional(),
    mistakeStatus: z.string().nullable().optional(),
    /** 人工审核：true=标记已审核（记时间），false=撤销审核 */
    reviewed: z.boolean().optional(),
    geogebraCommands: z.string().nullable().optional(),
    difficultyStars: z.number().int().min(1).max(5).nullable().optional(),
    questionType: z.string().max(200).nullable().optional(),
    figureScale: z.number().optional().refine(
        (value) => value === undefined || isValidFigureScale(value),
        { message: "figureScale must be an integer from 10 to 200" },
    ),
    /** 多配图 JSON（[{imageUrl?,svg?,scale,align}]）；null 表示清空 */
    figuresJson: z.string().nullable().optional(),
    /** 第一张配图（多配图时回写，供仍按单图渲染的页面使用） */
    figureImageUrl: z.string().max(20 * 1024 * 1024).nullable().optional(),
    /**
     * AI 重绘的 SVG 配图。删空配图时前端会提交 null，必须能收下并清库，
     * 否则旧 figureSvg 残留在库里，resolveFigures 在 figuresJson 为空时会回落到它，
     * 导致「删掉的配图又自己回来了」（2026-11-16 用户报 RkgQhM）。
     */
    figureSvg: z.string().max(MAX_FIGURE_SVG_LENGTH).nullable().optional(),
    figureAlign: z.string().optional().refine(
        (value) => value === undefined || isValidFigureAlign(value),
        { message: "figureAlign must be left, center, or right" },
    ),
});

/** PATCH /api/error-items/:id/notes 请求体 */
export const updateNotesSchema = z.object({
    userNotes: z.string().nullable(),
});

/** POST /api/error-items/batch-delete 请求体 */
export const batchDeleteSchema = z.object({
    ids: z.array(z.string().min(1)).min(1).max(100),
});

/** POST /api/error-items/:id/geogebra 请求体（所有字段可选，后端从 DB fallback） */
export const geogebraAnalyzeSchema = z.object({
    questionText: z.string().optional(),
    answerText: z.string().optional(),
    previousErrors: z.string().optional(),
});

/** POST /api/error-items/:id/reanswer 请求体 */
export const reanswerSchema = z.object({
    language: z.enum(["zh", "en"]).optional(),
});

/** POST /api/error-items/:id/retag 请求体 */
export const retagSchema = z.object({
    preview: z.boolean().optional(),
});

/** POST /api/error-items/:id/svg-animation 请求体 */
export const svgAnimationSchema = z.object({
    language: z.enum(["zh", "en"]).optional(),
});

