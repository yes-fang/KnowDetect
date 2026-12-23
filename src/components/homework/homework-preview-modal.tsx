"use client";

import { Button } from "@/components/ui/button";

export interface HomeworkPreviewModalProps {
    batchId: string;
    /** 要看的题 id；null 时整个弹层不渲染 */
    previewId: string | null;
    showFullPage: boolean;
    onToggleFullPage: () => void;
    onClose: () => void;
}

/** 原图弹层：默认裁到该题附近，可切整页看学生当时的笔迹 */
export function HomeworkPreviewModal({ batchId, previewId, showFullPage, onToggleFullPage, onClose }: HomeworkPreviewModalProps) {
    if (!previewId) return null;
    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            onClick={onClose}
            role="presentation"
        >
            <div
                className="max-h-full w-full max-w-3xl overflow-auto rounded-lg bg-background p-2 shadow-xl"
                onClick={(event) => event.stopPropagation()}
                role="presentation"
            >
                <img
                    src={`/api/homework/${batchId}/items/${previewId}/crop${showFullPage ? "?full=1" : ""}`}
                    alt="原题与答题情况"
                    className="mx-auto max-h-[75vh] w-auto rounded"
                />
                <div className="mt-2 flex items-center justify-between px-1">
                    <span className="text-xs text-muted-foreground">
                        原图：含题目与学生当时的笔迹{showFullPage ? "（整页）" : "（裁到该题附近）"}
                    </span>
                    <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={onToggleFullPage}>
                            {showFullPage ? "只看这题" : "看整页"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={onClose}>关闭</Button>
                    </div>
                </div>
            </div>
        </div>
    );
}