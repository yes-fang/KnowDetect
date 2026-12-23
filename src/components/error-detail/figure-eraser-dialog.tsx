"use client";

/**
 * 配图修图弹窗：手写铅笔字橡皮擦。
 *
 * 为什么不用自动：铅笔/圆珠笔与印刷线条同色，自动判定必然误伤图形线，
 * 所以提供“涂哪擦哪”的确定性工具，用纸面色覆盖，再交还用户判断。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Eraser, Loader2, RotateCcw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface FigureEraserDialogProps {
    open: boolean;
    imageSrc: string | null;
    title?: string;
    onCancel: () => void;
    onConfirm: (dataUrl: string) => void | Promise<void>;
    saving?: boolean;
}

const BRUSH_RATIOS = [
    { label: "细", ratio: 0.012 },
    { label: "中", ratio: 0.022 },
    { label: "粗", ratio: 0.038 },
] as const;

/** 取纸面色：亮像素的中位色，避免擦完出现白斑 */
function samplePaperColor(ctx: CanvasRenderingContext2D, width: number, height: number): string {
    const sampleW = Math.min(width, 200);
    const sampleH = Math.min(height, 200);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
        const luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (luminance < 200) continue;
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        count++;
    }
    if (count === 0) return "rgb(252 252 250)";
    return `rgb(${Math.round(r / count)} ${Math.round(g / count)} ${Math.round(b / count)})`;
}

export function FigureEraserDialog({
    open,
    imageSrc,
    title = "修图：擦掉多余手写",
    onCancel,
    onConfirm,
    saving = false,
}: FigureEraserDialogProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const brushRatio = useRef<number>(BRUSH_RATIOS[1].ratio);
    const painting = useRef(false);
    const lastPoint = useRef<{ x: number; y: number } | null>(null);
    const undoStack = useRef<string[]>([]);
    // 纸面色只算一次，避免每次擦除都重采样产生色差
    const samplePaperColorRef = useRef<string>("rgb(252 252 250)");
    const [brushIndex, setBrushIndex] = useState(1);
    const [ready, setReady] = useState(false);
    const [dirty, setDirty] = useState(false);

    // 打开时把图片铺到画布。
    // 注意：Dialog 的内容由 Radix 在 Portal 里挂载，effect 执行时 canvas 可能还没进 DOM，
    // 因此每帧重试直到拿到节点，不能一次性取引用。
    useEffect(() => {
        if (!open || !imageSrc) return;
        let cancelled = false;
        let tries = 0;
        const image = new Image();
        image.src = imageSrc;

        const draw = () => {
            if (cancelled) return;
            const canvas = canvasRef.current;
            if (!canvas) {
                if (tries++ < 120) requestAnimationFrame(draw);
                return;
            }
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            canvas.width = image.naturalWidth || image.width;
            canvas.height = image.naturalHeight || image.height;
            ctx.drawImage(image, 0, 0);
            undoStack.current = [];
            setDirty(false);
            setReady(true);
        };

        image
            .decode()
            .then(draw)
            .catch(() => {
                // 部分环境 decode 不可用，退回 onload
                image.onload = draw;
                image.onerror = () => {
                    if (!cancelled) setReady(false);
                };
            });

        return () => {
            cancelled = true;
        };
    }, [open, imageSrc]);

    const pushUndo = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        undoStack.current.push(canvas.toDataURL("image/png"));
        if (undoStack.current.length > 12) undoStack.current.shift();
    }, []);

    const pointFromEvent = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * canvas.width,
            y: ((event.clientY - rect.top) / rect.height) * canvas.height,
        };
    };

    const paintAt = (x: number, y: number) => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        const radius = Math.max(4, canvas.width * brushRatio.current);
        ctx.fillStyle = samplePaperColorRef.current;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    };

    useEffect(() => {
        if (!ready) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        samplePaperColorRef.current = samplePaperColor(ctx, canvas.width, canvas.height);
    }, [ready]);

    const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (!ready || saving) return;
        const point = pointFromEvent(event);
        if (!point) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pushUndo();
        painting.current = true;
        lastPoint.current = point;
        paintAt(point.x, point.y);
        setDirty(true);
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (!painting.current) return;
        const point = pointFromEvent(event);
        if (!point) return;
        const last = lastPoint.current;
        // 沿路径插值，避免快速拖动出现断点
        if (last) {
            const distance = Math.hypot(point.x - last.x, point.y - last.y);
            const radius = Math.max(4, (canvasRef.current?.width ?? 0) * brushRatio.current);
            const steps = Math.max(1, Math.ceil(distance / (radius * 0.4)));
            for (let i = 1; i <= steps; i++) {
                paintAt(last.x + ((point.x - last.x) * i) / steps, last.y + ((point.y - last.y) * i) / steps);
            }
        } else {
            paintAt(point.x, point.y);
        }
        lastPoint.current = point;
    };

    const handlePointerUp = () => {
        painting.current = false;
        lastPoint.current = null;
    };

    const undo = () => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        const snapshot = undoStack.current.pop();
        if (!canvas || !ctx || !snapshot) return;
        const image = new Image();
        image.src = snapshot;
        image.onload = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0);
        };
    };

    const reset = () => {
        if (!imageSrc) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        const image = new Image();
        image.src = imageSrc;
        image.onload = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0);
            undoStack.current = [];
            setDirty(false);
        };
    };

    const confirm = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        void onConfirm(canvas.toDataURL("image/jpeg", 0.92));
    };

    return (
        <Dialog open={open} onOpenChange={(next) => (!next ? onCancel() : undefined)}>
            <DialogContent className="max-w-3xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Eraser className="h-4 w-4" />
                        {title}
                    </DialogTitle>
                </DialogHeader>

                <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-muted-foreground">笔刷</span>
                        {BRUSH_RATIOS.map((brush, index) => (
                            <button
                                key={brush.label}
                                type="button"
                                onClick={() => {
                                    setBrushIndex(index);
                                    brushRatio.current = brush.ratio;
                                }}
                                className={cn(
                                    "rounded-md border px-2.5 py-1 transition-colors",
                                    brushIndex === index
                                        ? "border-primary bg-primary/10 font-medium text-primary"
                                        : "border-border text-muted-foreground hover:bg-accent"
                                )}
                            >
                                {brush.label}
                            </button>
                        ))}
                        <span className="ml-auto flex items-center gap-1.5">
                            <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={undo}>
                                <Undo2 className="mr-1 h-3.5 w-3.5" />
                                撤销
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={reset}>
                                <RotateCcw className="mr-1 h-3.5 w-3.5" />
                                还原
                            </Button>
                        </span>
                    </div>

                    <div className="relative rounded-lg border bg-white p-2">
                        {!ready && (
                            <p className="absolute inset-0 z-10 flex items-center justify-center text-xs text-muted-foreground">
                                图片加载中…
                            </p>
                        )}
                        <canvas
                            ref={canvasRef}
                            className="mx-auto block h-auto max-h-[55vh] w-auto max-w-full cursor-crosshair touch-none select-none"
                            onPointerDown={handlePointerDown}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerUp}
                            onPointerCancel={handlePointerUp}
                        />
                    </div>

                    <p className="text-xs text-muted-foreground">
                        在图上按住拖动，把铅笔/黑笔的手写痕迹擦掉；擦的是纸面色，不会影响图形线条。擦完点「保存配图」。
                    </p>

                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
                            取消
                        </Button>
                        <Button type="button" onClick={confirm} disabled={saving || !ready}>
                            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                            {dirty ? "保存配图" : "保存（未修改）"}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}