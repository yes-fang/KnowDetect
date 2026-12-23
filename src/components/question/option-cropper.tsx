"use client";

/**
 * 手工框选选项图：在原图上拖一个框 → canvas 裁切 → 返回 dataURL。
 * 不依赖任何裁剪库（原生 pointer 事件），保证在旧浏览器也能用。
 */
import { useCallback, useEffect, useRef, useState } from "react";

interface Rect { x: number; y: number; w: number; h: number }

export function OptionCropper({
    imageUrl,
    label,
    onCancel,
    onDone,
}: {
    imageUrl: string;
    label: string;
    onCancel: () => void;
    onDone: (dataUrl: string) => void;
}) {
    const imgRef = useRef<HTMLImageElement | null>(null);
    const [rect, setRect] = useState<Rect | null>(null);
    const drag = useRef<{ x: number; y: number } | null>(null);

    const toLocal = useCallback((e: { clientX: number; clientY: number }) => {
        const img = imgRef.current;
        if (!img) return { x: 0, y: 0 };
        const r = img.getBoundingClientRect();
        return {
            x: Math.min(Math.max(0, e.clientX - r.left), r.width),
            y: Math.min(Math.max(0, e.clientY - r.top), r.height),
        };
    }, []);

    const onDown = (e: React.PointerEvent | React.MouseEvent) => {
        e.preventDefault();
        const p = toLocal(e);
        drag.current = p;
        // 先落 rect：setPointerCapture 在某些环境（合成事件/老浏览器）会抛错，
        // 之前把它放在前面，一抛错 rect 永远是空，导致「用这个框」一直 disabled。
        setRect({ x: p.x, y: p.y, w: 0, h: 0 });
        try {
            const pe = e as React.PointerEvent;
            if (typeof pe.pointerId === "number") {
                (e.currentTarget as HTMLElement).setPointerCapture?.(pe.pointerId);
            }
        } catch {
            /* 捕获失败不影响拖拽 */
        }
    };
    const onMove = (e: React.PointerEvent | React.MouseEvent) => {
        if (!drag.current) return;
        const p = toLocal(e);
        setRect({
            x: Math.min(drag.current.x, p.x),
            y: Math.min(drag.current.y, p.y),
            w: Math.abs(p.x - drag.current.x),
            h: Math.abs(p.y - drag.current.y),
        });
    };
    const onUp = () => { drag.current = null; };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onCancel]);

    const confirm = () => {
        const img = imgRef.current;
        if (!img || !rect || rect.w < 12 || rect.h < 12) return;
        const scaleX = img.naturalWidth / img.clientWidth;
        const scaleY = img.naturalHeight / img.clientHeight;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(rect.w * scaleX);
        canvas.height = Math.round(rect.h * scaleY);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(
            img,
            Math.round(rect.x * scaleX), Math.round(rect.y * scaleY), canvas.width, canvas.height,
            0, 0, canvas.width, canvas.height,
        );
        onDone(canvas.toDataURL("image/jpeg", 0.9));
    };

    return (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/70 p-3 backdrop-blur-sm">
            <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 pb-2 text-white">
                <span className="text-sm font-medium">框选选项 {label} 的图（拖拽出方框）</span>
                <div className="flex items-center gap-2">
                    <button type="button" className="rounded-md border border-white/30 px-3 py-1 text-xs" onClick={onCancel}>取消 (Esc)</button>
                    <button
                        type="button"
                        className="rounded-md bg-white px-3 py-1 text-xs font-medium text-gray-900 disabled:opacity-40"
                        disabled={!rect || rect.w < 12 || rect.h < 12}
                        onClick={confirm}
                    >
                        用这个框
                    </button>
                </div>
            </div>
            <div className="relative mx-auto min-h-0 flex-1 overflow-auto rounded-lg bg-white p-2">
                <div className="relative inline-block select-none">
                    <img
                        ref={imgRef}
                        src={imageUrl}
                        alt="原图"
                        className="block max-h-[78vh] w-auto cursor-crosshair"
                        onPointerDown={onDown}
                        onPointerMove={onMove}
                        onPointerUp={onUp}
                        onMouseDown={onDown}
                        onMouseMove={onMove}
                        onMouseUp={onUp}
                        draggable={false}
                    />
                    {rect && rect.w > 0 && (
                        <div
                            className="pointer-events-none absolute border-2 border-primary bg-primary/15"
                            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
                        />
                    )}
                </div>
            </div>
        </div>
    );
}
