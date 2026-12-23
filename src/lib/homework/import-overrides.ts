/**
 * 错题入库核对弹窗的「人工校正 overrides」解析（纯函数，便于单测）。
 *
 * 用户在【错题入库核对】弹窗里做的改动随 confirm POST 的 overrides[] 一起提交：
 * - overrideRegionJson：手工重框的原题区域（已换算成纸面千分比）
 * - forceFallback：整页直入（原图 = 整页 + cropStatus=FALLBACK）
 * - hasFigure=false：确认无图
 * - figureBoxes：手工框选的配图框（整图 0-1，≤4 个）
 *
 * 人工做过决定 → 对应字段打锁（humanRegionLocked / humanFigureLocked），
 * 后台异步检测回写前要查锁，不能覆盖人工结果（字段级，互不影响）。
 */

import { parseRegion, regionToRect } from "@/lib/homework/paper-overlay";

export interface ImportOverrideInput {
    itemId: string;
    overrideRegionJson?: string;
    forceFallback?: boolean;
    figureBoxes?: Array<{ x: number; y: number; w: number; h: number }>;
    hasFigure?: boolean;
}

export interface ResolvedImportOverride {
    /** 裁图使用的 regionJson（原值或人工重框后的） */
    cropRegionJson: string | null;
    forceFallback: boolean;
    humanRegionLocked: boolean;
    /** 人工配图决定：none=确认无图 / boxes=手工框选 / null=未决定（走自动检测） */
    figureDecision: "none" | "boxes" | null;
    figureBoxes: Array<{ x: number; y: number; w: number; h: number }>;
    humanFigureLocked: boolean;
}

function isValidRegionJson(raw: string | undefined | null): raw is string {
    if (!raw) return false;
    try {
        const parsed = JSON.parse(raw) as { top?: unknown; bottom?: unknown };
        return (
            typeof parsed?.top === "number" &&
            typeof parsed?.bottom === "number" &&
            Number.isFinite(parsed.top) &&
            Number.isFinite(parsed.bottom) &&
            parsed.bottom > parsed.top
        );
    } catch {
        return false;
    }
}

export function resolveImportOverride(
    item: { id: string; regionJson: string | null },
    override?: ImportOverrideInput | null,
): ResolvedImportOverride {
    const result: ResolvedImportOverride = {
        cropRegionJson: item.regionJson,
        forceFallback: false,
        humanRegionLocked: false,
        figureDecision: null,
        figureBoxes: [],
        humanFigureLocked: false,
    };
    if (!override) return result;

    if (isValidRegionJson(override.overrideRegionJson)) {
        result.cropRegionJson = override.overrideRegionJson;
        result.humanRegionLocked = true;
    }
    if (override.forceFallback === true) {
        result.forceFallback = true;
        result.humanRegionLocked = true;
    }
    if (override.hasFigure === false) {
        result.figureDecision = "none";
        result.humanFigureLocked = true;
    } else if (Array.isArray(override.figureBoxes) && override.figureBoxes.length > 0) {
        result.figureDecision = "boxes";
        result.figureBoxes = override.figureBoxes;
        result.humanFigureLocked = true;
    }
    return result;
}

export interface PageBoxLike {
    paperTop: number;
    paperBottom: number;
    paperLeft?: number;
    paperRight?: number;
}

export interface DraftRegionLike {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** regionJson（纸面千分比）→ 编辑器用的整图 0-1 区域 */
export function regionJsonToDraftRegions(
    regionJson: string | null | undefined,
    box: PageBoxLike | undefined,
): DraftRegionLike[] {
    if (!box) return [];
    const region = parseRegion(regionJson ?? null);
    const rect = regionToRect(region, box.paperTop, box.paperBottom, box.paperLeft ?? 0, box.paperRight ?? 1);
    if (!rect) return [];
    return [{ x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top }];
}

/** 编辑器用的整图 0-1 区域 → regionJson（纸面千分比，横向 left/right 一并写入） */
export function draftRegionToRegionJson(
    pageIndex: number,
    region: DraftRegionLike,
    box: PageBoxLike | undefined,
): string {
    const paperTop = box?.paperTop ?? 0;
    const paperBottom = box?.paperBottom ?? 1;
    const paperLeft = box?.paperLeft ?? 0;
    const paperRight = box?.paperRight ?? 1;
    const spanV = Math.max(0.001, paperBottom - paperTop);
    const spanH = Math.max(0.001, paperRight - paperLeft);
    const clamp = (value: number) => Math.max(0, Math.min(1000, Math.round(value)));
    const top = clamp(((region.y - paperTop) / spanV) * 1000);
    const bottom = clamp(((region.y + region.height - paperTop) / spanV) * 1000);
    const left = clamp(((region.x - paperLeft) / spanH) * 1000);
    const right = clamp(((region.x + region.width - paperLeft) / spanH) * 1000);
    return JSON.stringify({ page: pageIndex, top, bottom, left, right });
}
