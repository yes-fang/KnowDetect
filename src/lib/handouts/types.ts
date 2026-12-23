import { z } from "zod";

/**
 * 讲义（Handout）共享类型与校验。
 * 结构借鉴智能题库的「讲义 → 册 → 章」，简化为「讲义 → 章节 → 块」：
 * 块类型只有四种，够家用排版，不做富文本编辑器。
 */

export const HANDOUT_BLOCK_TYPES = ["text", "question", "image", "pagebreak"] as const;
export type HandoutBlockType = (typeof HANDOUT_BLOCK_TYPES)[number];

/** 题卡快照：插入讲义时把题干/答案/解析存下来，题库或错题被改动不影响已排好的讲义 */
export interface QuestionSnapshot {
    source: "bank" | "error";
    id: string;
    label?: string | null;
    stem: string;
    answer?: string | null;
    analysis?: string | null;
}

export interface HandoutBlockDto {
    id: string;
    type: HandoutBlockType;
    content: string;
    sortOrder: number;
}

export interface HandoutSectionDto {
    id: string;
    title: string;
    sortOrder: number;
    blocks: HandoutBlockDto[];
}

export interface HandoutDetailDto {
    id: string;
    name: string;
    subjectId: string | null;
    gradeSemester: string | null;
    coverJson: string | null;
    createdAt: string;
    updatedAt: string;
    sections: HandoutSectionDto[];
}

export interface HandoutSummaryDto {
    id: string;
    name: string;
    subjectId: string | null;
    gradeSemester: string | null;
    updatedAt: string;
    sectionCount: number;
    blockCount: number;
}

export const createHandoutSchema = z.object({
    name: z.string().trim().min(1).max(100),
    subjectId: z.string().max(40).nullish(),
    gradeSemester: z.string().max(40).nullish(),
});

export const saveHandoutSchema = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    subjectId: z.string().max(40).nullish(),
    gradeSemester: z.string().max(40).nullish(),
    coverJson: z.string().max(4000).nullish(),
    sections: z.array(z.object({
        title: z.string().trim().max(100).default("新章节"),
        blocks: z.array(z.object({
            type: z.enum(HANDOUT_BLOCK_TYPES),
            // text 块最长 2 万字；image 块是 data URL，单独放宽
            content: z.string().max(4 * 1024 * 1024).default(""),
        })).max(200).default([]),
    })).max(60).optional(),
});

export type SaveHandoutInput = z.infer<typeof saveHandoutSchema>;