"use client";

import { boundingRegion } from "@/lib/question-split/draft";
import type { DraftRegion } from "@/lib/question-split/draft";
import { cn } from "@/lib/utils";

interface RegionThumbnailProps {
    imageUrl: string;
    /** 整页图片的宽高（像素），用来算区域的真实宽高比 */
    imageSize: { width: number; height: number };
    regions: DraftRegion[];
    className?: string;
    /** @deprecated 保留兼容；高度改由区域宽高比决定，否则会显示到框外的内容 */
    heightPx?: number;
}

/**
 * 题目区域缩略图：必须和「题目区域」弹窗里画的框**完全一致**。
 *
 * 踩过的坑（2026-11-16 用户反馈"框里只有第2题，卡片里却是第2、3、4题"）：
 * 旧实现用 `backgroundSize: 100/宽% auto` 横向铺满容器，但容器高度是写死的
 * 140px。横向铺满后，这块区域在屏幕上的真实高度往往不到 140px，
 * 多出来的高度就露出了框外的上下内容 —— 显示区域比框大，看着像"裁错了"。
 *
 * 现在用 aspect-ratio 把容器高度锁成区域的真实宽高比，再按比例铺背景，
 * 框住什么就只显示什么，一个像素都不外溢。
 */
export function RegionThumbnail({ imageUrl, imageSize, regions, className }: RegionThumbnailProps) {
    const box = boundingRegion(regions);
    if (!box) return null;

    const safeWidth = Math.min(1, Math.max(0.01, box.width));
    const safeHeight = Math.min(1, Math.max(0.01, box.height));

    // 区域在图上的实际像素尺寸 → 宽高比
    const pixelWidth = Math.max(1, safeWidth * Math.max(1, imageSize.width));
    const pixelHeight = Math.max(1, safeHeight * Math.max(1, imageSize.height));
    const aspectRatio = pixelWidth / pixelHeight;

    const positionX = safeWidth >= 0.995 ? 0 : (Math.max(0, box.x) / (1 - safeWidth)) * 100;
    const positionY = safeHeight >= 0.995 ? 0 : (Math.max(0, box.y) / (1 - safeHeight)) * 100;

    return (
        <div
            className={cn("relative w-full overflow-hidden rounded-md border bg-white", className)}
            style={{
                aspectRatio: `${aspectRatio}`,
                // 区域特别高时（整页/长阅读题）限一下高度，避免卡片被撑爆；
                // 这时超出部分靠 overflow 裁掉，但宽度方向仍是完整的题目宽度。
                maxHeight: aspectRatio < 0.55 ? "240px" : undefined,
                backgroundImage: `url(${imageUrl})`,
                backgroundSize: `${100 / safeWidth}% auto`,
                backgroundPosition: `${positionX}% ${positionY}%`,
                backgroundRepeat: "no-repeat",
            }}
            aria-hidden
        />
    );
}