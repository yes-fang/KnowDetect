/**
 * 批改结果页（/homework/[id]）用的数据类型与动作接口。
 * 页面、左栏列表、右栏详情、纠错表单都从这里取类型，避免各处分叉。
 */

export interface HomeworkItem {
    id: string;
    order: number;
    subjectKey: string | null;
    questionText: string | null;
    answerText: string | null;
    analysis: string | null;
    studentAnswer: string | null;
    verdict: "correct" | "wrong" | "unknown" | string;
    confidence: number;
    confirmed: boolean;
    errorItemId: string | null;
    regionJson?: string | null;
    answerMode?: string | null;
    /** 大题前提：同组小题共享的题干要求（如「一 选出与画线单词同类的一项。」） */
    groupStem?: string | null;
}

/** 一页原图：像素尺寸 + 纸面框（相对整图的 0-1 比例） */
export interface PageBoxRatio {
    index: number;
    width: number;
    height: number;
    /** 纸面区域；照片无桌面边（识别失败）时为整图 0-1 */
    paperTop: number;
    paperBottom: number;
    paperLeft?: number;
    paperRight?: number;
}

export interface HomeworkBatchDetail {
    id: string;
    status: string;
    subjectKey: string | null;
    totalCount: number;
    correctCount: number;
    wrongCount: number;
    pendingCount: number;
    imageCount?: number;
    /** 每页的像素尺寸 + 纸面框（比例 0-1），原卷叠题号框用（2026-12-11） */
    pageBoxes?: PageBoxRatio[];
}

/** 手改判定只允许这三档 */
export type HomeworkVerdict = "correct" | "wrong" | "unknown";

/** 判定筛选：全部 + 三档判定 */
export type HomeworkVerdictFilter = "all" | HomeworkVerdict;

/** 纠错面板里的草稿（题干/他的答案/正确答案可手改） */
export interface HomeworkEditDraft {
    verdict: string;
    questionText: string;
    studentAnswer: string;
    answerText: string;
}

import type { ImportOverrideInput } from "@/lib/homework/import-overrides";

/** 右栏详情里所有会改数据的动作与它们自己的忙碌态（数据态留在页面里） */
export interface HomeworkDetailActions {
    continuing: boolean;
    /** 重新批改（整页重跑 AI）进行中 */
    regrading: boolean;
    switchingVerdict: boolean;
    generatingAnalysis: boolean;
    confirming: boolean;
    editingId: string | null;
    draft: HomeworkEditDraft;
    savingEdit: boolean;
    startEdit: (item: HomeworkItem) => void;
    cancelEdit: () => void;
    saveEdit: () => Promise<void>;
    quickVerdict: (verdict: HomeworkVerdict) => Promise<void>;
    /** AI 助手：带用户反馈强制重算解析 */
    reanalyze: (itemId: string, hint: string) => Promise<void>;
    /** AI 助手：让 AI 重新解题 → 写回新正确答案并自动重判 */
    resolveAnswer: (itemId: string, hint: string) => Promise<void>;
    generateAnalysis: (itemId: string) => Promise<void>;
    continuePages: () => Promise<void>;
    /** 重新批改指定页（如 [当前页] 或全部页）：未确认的题会被重新识别覆盖，已入库的错题不动 */
    regradePages: (pages: number[]) => Promise<void>;
    unconfirm: () => Promise<void>;
    confirmAll: (overrides?: ImportOverrideInput[]) => Promise<void>;
    cancelBatch: () => Promise<void>;
    updateDraft: (updater: (prev: HomeworkEditDraft) => HomeworkEditDraft) => void;
}
