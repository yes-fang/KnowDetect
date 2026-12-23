export { getItemTags } from "@/lib/tags/item-tags";

export interface KnowledgeTag {
    id: string;
    name: string;
}

/** 错题详情页使用的错题数据（GET /api/error-items/[id]） */
export interface ErrorItemDetail {
    id: string;
    shortId?: string | null;
    /** 归因结果（12 类行为 + E 编号），来自 ErrorAttribution 表 */
    attribution?: { behavior: string | null; ecode: string | null; confidence: number | null; evidence?: string | null } | null;
    questionText: string;
    /** 大题前提：同组小题共享的题干要求（如「一 选出与画线单词同类的一项。」），渲染时拼在题干前 */
    groupStem?: string | null;
    answerText: string;
    analysis: string;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    mistakeStatus?: string | null;
    knowledgePoints: string; // 保留兼容旧数据
    tags: KnowledgeTag[]; // 新的标签关联
    masteryLevel: number;
    originalImageUrl: string;
    referenceImageUrl?: string | null;
    wrongAnswerImageUrl?: string | null;
    userNotes: string | null;
    subjectId?: string | null;
    subject?: {
        id: string;
        name: string;
    } | null;
    gradeSemester?: string | null;
    paperLevel?: string | null;
    difficultyStars?: number | null;
    hasFigure?: boolean;
    figureSvg?: string | null;
    /** 从原图裁切的配图（data URL），有值时优先显示 */
    figureImageUrl?: string | null;
    figureScale?: number;
    figureAlign?: 'left' | 'center' | 'right' | string;
    /** 多配图：[{imageUrl?,svg?,scale,align}]；有值时按顺序渲染 */
    figuresJson?: string | null;
    questionType?: string | null;   // 题型，取值来自 question-type.ts
    geogebraCommands?: string | null;
    svgAnimation?: string | null;    // 中文版动画讲解
    svgAnimationEn?: string | null;  // 英文版动画讲解
}

/** 局部更新错题，同时合并到页面状态 */
export type UpdateErrorItem = (fields: Partial<ErrorItemDetail>) => void;
