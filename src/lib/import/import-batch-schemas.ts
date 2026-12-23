/**
 * 多题录入批次的请求 schema 与图片校验常量（从 import-batches.ts 拆出）。
 */
import { z } from "zod";
import { batchDraftSchema, draftImageSchema, draftRegionSchema, MAX_DRAFT_TEXT_LENGTH, MAX_ITEM_KNOWLEDGE_POINTS, MAX_ITEM_REGIONS } from "@/lib/question-split/draft";
import { MAX_SPLIT_QUESTIONS } from "@/lib/question-split/text";

/** 整页图片与每题裁片 data URL 的最大长度（与单题上传一致） */
const MAX_IMAGE_DATA_LENGTH = 15 * 1024 * 1024;
const IMAGE_DATA_PATTERN = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
/** 列表中最多返回的已完成批次 */
export const MAX_LISTED_DONE = 10;


const imageInfoSchema = z.object({
    sourceType: z.string().max(100).optional(),
    sourceBytes: z.number().nonnegative().max(1e9).optional(),
    sourceWidth: z.number().int().nonnegative().max(100_000).optional(),
    sourceHeight: z.number().int().nonnegative().max(100_000).optional(),
    outputWidth: z.number().int().nonnegative().max(100_000).optional(),
    outputHeight: z.number().int().nonnegative().max(100_000).optional(),
    outputBytes: z.number().nonnegative().max(1e9).optional(),
    decoder: z.enum(['native', 'heic']).optional(),
    quality: z.number().min(0).max(1).optional(),
}).strip();

/** 结构化题目条目（浏览器端解析题库文件后按草稿字段提交；宽松接受 null 与空串） */
const structuredItemSchema = z.object({
    text: z.string().max(MAX_DRAFT_TEXT_LENGTH),
    material: z.string().max(MAX_DRAFT_TEXT_LENGTH).nullish(),
    section: z.string().max(500).nullish(),
    label: z.string().max(20).nullish(),
    answer: z.string().max(MAX_DRAFT_TEXT_LENGTH).nullish(),
    analysis: z.string().max(MAX_DRAFT_TEXT_LENGTH).nullish(),
    knowledgePoints: z.array(z.string().max(200)).max(MAX_ITEM_KNOWLEDGE_POINTS).nullish(),
    difficultyStars: z.number().int().min(1).max(5).nullish(),
    wrongAnswer: z.string().max(MAX_DRAFT_TEXT_LENGTH).nullish(),
    questionType: z.string().max(100).nullish(),
    /** 题目原图 data URL（Word 内嵌图片或 JSON images 合成）；由草稿 schema 校验 */
    image: draftImageSchema.nullish(),
    /** 配图本体（整页 AI 判图裁出）；与整题截图 image 分开 */
    figureImage: draftImageSchema.nullish(),
    /** 本题所在页（1 起）与涉及的页（跨页题多页） */
    page: z.number().int().min(1).max(2000).nullish(),
    pages: z.array(z.number().int().min(1).max(2000)).max(40).nullish(),
    /** 原图上的框选区域（整页一次识别时由题号反查得出，相对坐标 0～1） */
    regions: z.array(draftRegionSchema).max(MAX_ITEM_REGIONS).nullish(),
}).strip();

export const createImportBatchSchema = z.object({
    clientRequestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    source: z.enum(['text', 'image']),
    /** 文字批次：local 本地规则（不调用 AI）| ai 模型分题；图片批次始终由模型分题 */
    splitter: z.enum(['local', 'ai']).default('local'),
    /** 编号像小问时，用户明确选择仍按编号分题 */
    forceNumbered: z.boolean().optional(),
    text: z.string().optional(),
    /**
     * 结构化题目列表：与 text 互斥；条目按草稿字段校验。
     * 服务端直接构造草稿（不调用 AI、不计额度），供题库文件导入使用
     */
    items: z.array(structuredItemSchema).min(1).max(MAX_SPLIT_QUESTIONS).optional(),
    /**
     * 原始 PDF（base64，可含 data: 前缀）。存盘后用于「多题录入页」逐页预览：
     * 按需用 Ghostscript 渲染单页，避免把每页图片都塞进浏览器。
     */
    pdfBase64: z.string().max(40 * 1024 * 1024).optional(),
    /** 结构化批次来源说明（文件名与格式） */
    origin: z.object({
        fileName: z.string().max(300).optional(),
        format: z.string().max(30).optional(),
    }).strip().optional(),
    imageBase64: z.string().max(MAX_IMAGE_DATA_LENGTH).regex(IMAGE_DATA_PATTERN).optional(),
    imageInfo: imageInfoSchema.optional(),
    /**
     * 手工框选：每个框一道题（相对坐标 0～1）。
     * 给了 boxes 就直接用这些框建草稿，不调用 AI、不计额度——用户已经告诉我们要哪几块。
     */
    boxes: z.array(draftRegionSchema).min(1).max(MAX_SPLIT_QUESTIONS).optional(),
    language: z.enum(['zh', 'en']).default('zh'),
    subjectId: z.string().max(100).nullish(),
    targetSubjectId: z.string().max(100).nullish(),
    paperLevel: z.string().max(30).nullish(),
}).superRefine((input, context) => {
    if (input.source === 'text' && !input.text?.trim() && !input.items?.length) context.addIssue({ code: 'custom', path: ['text'], message: 'TEXT_REQUIRED' });
    if (input.source === 'text' && input.text?.trim() && input.items?.length) {
        context.addIssue({ code: 'custom', path: ['items'], message: 'ITEMS_TEXT_EXCLUSIVE' });
    }
    if (input.source === 'image' && !input.imageBase64) context.addIssue({ code: 'custom', path: ['imageBase64'], message: 'IMAGE_REQUIRED' });
    if (input.origin && !input.items?.length) context.addIssue({ code: 'custom', path: ['origin'], message: 'ORIGIN_REQUIRES_ITEMS' });
});

export const updateDraftSchema = z.object({ version: z.number().int().min(1), draft: batchDraftSchema });

export const startSchema = z.object({
    version: z.number().int().min(1),
    /** 图片批次：浏览器按各题区域从整页图裁剪出的图片 */
    images: z.array(z.object({
        key: z.string().max(40),
        imageBase64: z.string().max(MAX_IMAGE_DATA_LENGTH).regex(IMAGE_DATA_PATTERN),
        imageInfo: imageInfoSchema.optional(),
    })).max(60).optional(),
    /** 逐题解析方式：ai 调用 AI 识别（默认，行为与之前一致）；tags 保留草稿答案解析、AI 只补知识点/难度/题型；none 按原样入库（不调用 AI、不计额度）。仅文字批次可用 tags/none */
    analysis: z.enum(['ai', 'tags', 'none']).default('ai'),
});
