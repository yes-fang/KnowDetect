/**
 * 知识点复习页（/review）与服务端接口共用的数据结构。
 * 仅类型定义，无运行时代码。
 */

export interface KnowledgeExample {
    id: string;
    shortId: string | null;
    questionText: string | null;
    answerText: string | null;
    wrongAnswerText: string | null;
}

export interface TodayItem {
    knowledgePoint: string;
    subjectKey: string | null;
    errorCount: number;
    selfOkStreak: number;
    lastReviewedAt: string | null;
    explainText: string | null;
    examples: KnowledgeExample[];
}

export interface AllItem {
    knowledgePoint: string;
    subjectKey: string | null;
    errorCount: number;
    selfOkStreak: number;
    mastered: boolean;
    hasExplain: boolean;
    /** 两轮闭环阶段：variant 待变式 | delayed 待延迟测 | drill 待加练 | original 回原题 | prereq 补前置 | mastered 已掌握 */
    stage?: string | null;
    stageDueAt?: string | null;
    score?: number | null;
    level?: string | null;
}

export interface Overview {
    dailyQuota: number;
    stats: { total: number; mastered: number; pending: number };
    today: TodayItem[];
    all: AllItem[];
}

export interface GradedQuestion {
    label: string;
    knowledgePoint: string;
    questionText: string;
    studentAnswer: string;
    answerText: string;
    correct: boolean;
    uncertain: boolean;
}

export interface SheetSummary {
    id: string;
    pointsCount: number;
    totalCount: number;
    correctCount: number;
    missingCount: number;
    status: string;
    createdAt: string;
}

export interface GradeResult {
    ok: boolean;
    /** 服务端记录 id：一次选多张时后续几页追加到同一条记录 */
    sheetId?: string | null;
    results: GradedQuestion[];
    updated: { knowledgePoint: string; ok: boolean; mastered: boolean; remaining: number }[];
    message?: string;
    unread?: boolean;
}
