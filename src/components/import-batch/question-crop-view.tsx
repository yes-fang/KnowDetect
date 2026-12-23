"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { cropImageRegions } from "@/lib/image-crop";
import type { ImageRegion } from "@/lib/image-crop";
import { frontendLogger } from "@/lib/frontend-logger";

interface QuestionCropViewProps {
    /** 整页图来源（接口地址或 blob/data URL） */
    sourceUrl: string;
    /** 这道题在整页图上的归一化区域（0~1），可能有多段 */
    regions: ImageRegion[];
    alt: string;
    hint: string;
    loadingText: string;
    failedText: string;
}

/** Blob → data URL */
function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error("read failed"));
        reader.readAsDataURL(blob);
    });
}

/** 题目跨栏/跨行时会有多段区域：纵向拼成一张，避免只看到半道题 */
async function joinVertically(blobs: Blob[]): Promise<string> {
    const bitmaps = await Promise.all(blobs.map((blob) => createImageBitmap(blob)));
    const width = Math.max(...bitmaps.map((bitmap) => bitmap.width));
    const height = bitmaps.reduce((sum, bitmap) => sum + bitmap.height, 0);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas unavailable");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    let offset = 0;
    for (const bitmap of bitmaps) {
        context.drawImage(bitmap, 0, offset);
        offset += bitmap.height;
        bitmap.close?.();
    }
    return canvas.toDataURL("image/jpeg", 0.9);
}

/**
 * 录入时的「整题切图」：按草稿里的区域从整页图现场裁出这道题，点击可放大。
 * 用途是核对"这题切得对不对"——切偏了、串题了、漏了下一题开头，一眼能看出来。
 */
export function QuestionCropView({ sourceUrl, regions, alt, hint, loadingText, failedText }: QuestionCropViewProps) {
    const [dataUrl, setDataUrl] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    const [enlarged, setEnlarged] = useState(false);
    /** 区域序列化成 key 传入 effect，避免把数组引用当依赖（每次渲染都是新数组） */
    const regionKey = JSON.stringify(regions);

    useEffect(() => {
        let cancelled = false;
        let objectUrl: string | null = null;
        (async () => {
            setDataUrl(null);
            setFailed(false);
            try {
                const area = JSON.parse(regionKey) as ImageRegion[];
                if (area.length === 0) throw new Error("no region");
                const response = await fetch(sourceUrl);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                objectUrl = URL.createObjectURL(await response.blob());
                const image = new Image();
                image.src = objectUrl;
                await image.decode();
                const blobs = await cropImageRegions(image, area);
                if (blobs.length === 0) throw new Error("empty crop");
                const result = blobs.length > 1 ? await joinVertically(blobs) : await blobToDataUrl(blobs[0]);
                if (!cancelled) setDataUrl(result);
            } catch (error) {
                frontendLogger.error("[QuestionCropView]", "整题切图失败", { error });
                if (!cancelled) setFailed(true);
            } finally {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
            }
        })();
        return () => { cancelled = true; };
    }, [sourceUrl, regionKey]);

    if (failed) {
        return <p className="text-xs text-destructive">{failedText}</p>;
    }
    if (!dataUrl) {
        return (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />{loadingText}
            </p>
        );
    }

    return (
        <div className="space-y-1">
            <button type="button" className="block w-full text-left" onClick={() => setEnlarged(true)} aria-label={alt}>
                <img src={dataUrl} alt={alt} className="max-h-[520px] w-auto cursor-zoom-in rounded-md border bg-white object-contain" />
            </button>
            <p className="text-xs text-muted-foreground">{hint}</p>
            {enlarged && (
                <button
                    type="button"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
                    onClick={() => setEnlarged(false)}
                    aria-label={alt}
                >
                    <img src={dataUrl} alt={alt} className="max-h-full max-w-full object-contain" />
                </button>
            )}
        </div>
    );
}