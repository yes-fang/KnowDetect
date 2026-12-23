/**
 * 多配图：一道题可挂多张配图（原图裁切 / AI 重绘 SVG），按数组顺序纵向依次显示与打印。
 *
 * 存储：ErrorItem.figuresJson / ExamQuestion.figuresJson，形如
 *   [{ "imageUrl": "data:...", "svg": null, "scale": 100, "align": "center" }]
 * 兼容：旧数据没有 figuresJson，只有单图字段（figureImageUrl/figureSvg/figureScale/figureAlign），
 *       由 resolveFigures 视为「第 1 张」，无需迁移。
 */
import { normalizeFigureAlign, normalizeFigureLayout, normalizeFigureScale } from "@/lib/figure-scale";
import type { FigureAlign, FigureLayout } from "@/lib/figure-scale";

export interface FigureItem {
    /** 原图裁切的配图（data URL / 接口地址） */
    imageUrl?: string | null;
    /** AI 重绘的 SVG 源码（已净化） */
    svg?: string | null;
    scale: number;
    align: FigureAlign;
    /** 相对题干的方位：下方 / 右侧 / 左侧（默认下方；旧数据可能没有此字段） */
    layout?: FigureLayout;
}

/** 一道题最多几张配图 */
export const MAX_FIGURES = 6;

/** 把任意项规范成合法 FigureItem；无图源返回 null */
function normalizeItem(raw: unknown): FigureItem | null {
    if (!raw || typeof raw !== "object") return null;
    const entry = raw as Record<string, unknown>;
    const imageUrl = typeof entry.imageUrl === "string" && entry.imageUrl ? entry.imageUrl : null;
    const svg = typeof entry.svg === "string" && entry.svg ? entry.svg : null;
    if (!imageUrl && !svg) return null;
    return {
        imageUrl,
        svg,
        scale: normalizeFigureScale(typeof entry.scale === "number" ? entry.scale : Number(entry.scale ?? 100)),
        align: normalizeFigureAlign(typeof entry.align === "string" ? entry.align : "center"),
        layout: normalizeFigureLayout(entry.layout),
    };
}

/** 解析 figuresJson；坏数据返回空数组 */
export function parseFiguresJson(raw: string | null | undefined): FigureItem[] {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        if (!Array.isArray(value)) return [];
        return value
            .map(normalizeItem)
            .filter((item): item is FigureItem => item !== null)
            .slice(0, MAX_FIGURES);
    } catch {
        return [];
    }
}

/** 序列化为 figuresJson；空数组返回 null */
export function serializeFigures(items: FigureItem[]): string | null {
    const valid = items
        .map((item) => normalizeItem(item))
        .filter((item): item is FigureItem => item !== null)
        .slice(0, MAX_FIGURES);
    if (valid.length === 0) return null;
    return JSON.stringify(valid);
}

/** 落库需要的配图列值（ErrorItem / ExamQuestion 同构） */
export interface FigureColumns {
    figuresJson: string | null;
    figureImageUrl: string | null;
    figureSvg: string | null;
    figureScale: number;
    figureAlign: FigureAlign;
    hasFigure: boolean;
}

/**
 * 配图落库的**唯一出口**：多图 JSON + 第一张回写单图字段 + hasFigure 一起算。
 *
 * 为什么必须收口：同一张图会同时存在于 figuresJson[0] 和 figureSvg/figureImageUrl，
 * 任何一条写路径只清其中一处，图就会"复活"（用户 2026-11-16 报 RkgQhM、2026-11-20 再次复现）。
 */
export function figureColumnsFrom(items: FigureItem[]): FigureColumns {
    const valid = items
        .map((item) => normalizeItem(item))
        .filter((item): item is FigureItem => item !== null)
        .slice(0, MAX_FIGURES);
    const first = valid[0];
    return {
        figuresJson: valid.length > 0 ? JSON.stringify(valid) : null,
        figureImageUrl: first?.imageUrl ?? null,
        figureSvg: first?.svg ?? null,
        figureScale: first?.scale ?? 100,
        figureAlign: first?.align ?? "center",
        hasFigure: valid.length > 0,
    };
}

/**
 * 「AI 重新生成配图」的写入规则（用户 2026-11-20 拍板）：
 * **只替换原来 AI 绘制的那张（带 svg 的条目），裁切图原样保留**；原来没有 AI 图就追加一张。
 * AI 判定"没有配图"时（svg 为 null）只移除旧的 AI 图，不动裁切图。
 *
 * 为什么不能整组清空：早先的实现会把 figuresJson 置空再只写 figureSvg，
 * 结果是 AI 图不在列表里（不可删、不可调比例），而删掉裁切图后它又"浮现"。
 */
export function replaceAiFigures(items: FigureItem[], svg: string | null): FigureItem[] {
    const valid = items
        .map((item) => normalizeItem(item))
        .filter((item): item is FigureItem => item !== null)
        .slice(0, MAX_FIGURES);
    const aiIndex = valid.findIndex((item) => Boolean(item.svg));
    const kept = valid.filter((item) => !item.svg);
    if (!svg) return kept;
    const template = aiIndex >= 0 ? valid[aiIndex] : null;
    const aiItem = normalizeItem({
        imageUrl: null,
        svg,
        scale: template?.scale ?? 100,
        align: template?.align ?? "center",
        layout: template?.layout ?? "below",
    });
    if (!aiItem) return kept;
    const insertAt = aiIndex >= 0 ? Math.min(aiIndex, kept.length) : kept.length;
    const next = [...kept];
    next.splice(insertAt, 0, aiItem);
    return next.slice(0, MAX_FIGURES);
}

interface SingleFigureInput {
    figuresJson?: string | null;
    figureImageUrl?: string | null;
    figureSvg?: string | null;
    figureScale?: number | null;
    figureAlign?: string | null;
    figureLayout?: string | null;
}

/**
 * 得到这道题最终要渲染的配图列表：有 figuresJson 用多图，否则把旧单图字段当成唯一一张。
 * 都没有图时返回空数组。
 */
export function resolveFigures(input: SingleFigureInput): FigureItem[] {
    const multi = parseFiguresJson(input.figuresJson);
    if (multi.length > 0) return multi;
    const single = normalizeItem({
        imageUrl: input.figureImageUrl ?? null,
        svg: input.figureSvg ?? null,
        scale: input.figureScale ?? 100,
        align: input.figureAlign ?? "center",
    });
    return single ? [single] : [];
}