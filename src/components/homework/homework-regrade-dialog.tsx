"use client";

import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface HomeworkRegradeDialogProps {
    open: boolean;
    /** 当前正在看的页（0 起） */
    currentPage: number;
    /** 批次总页数 */
    pageCount: number;
    regrading: boolean;
    onClose: () => void;
    /** 传页序号数组：单页 [n] 或全部 [0..pageCount-1] */
    onRegrade: (pages: number[]) => void;
}

/**
 * 「重新批改」选择弹窗：当前页 / 全部页两个入口。
 * 影响面写在弹窗里（未确认的题会被新结果替换，已确认入库的错题不动），选项本身就是二次确认。
 */
export function HomeworkRegradeDialog({ open, currentPage, pageCount, regrading, onClose, onRegrade }: HomeworkRegradeDialogProps) {
    const safePage = Math.min(Math.max(currentPage, 0), Math.max(pageCount - 1, 0));
    const allPages = Array.from({ length: pageCount }, (_, index) => index);

    return (
        <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
            <DialogContent className="max-w-md" data-testid="regrade-dialog">
                <DialogHeader>
                    <DialogTitle>重新批改</DialogTitle>
                    <DialogDescription>
                        用原图再把这一页（或全部页）交给 AI 重新识别、重新判对错。
                        没确认的题会被新结果替换——你在这页手动改过的题干/答案也会被覆盖；已确认入库的错题不受影响。
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-2">
                    <Button
                        type="button"
                        variant="outline"
                        className="h-auto w-full flex-col items-start gap-0.5 px-3 py-2.5 text-left"
                        disabled={regrading || pageCount === 0}
                        onClick={() => onRegrade([safePage])}
                        data-testid="regrade-current-page"
                    >
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                            {regrading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                            当前页（第 {safePage + 1} 页）
                        </span>
                        <span className="text-[11px] font-normal text-muted-foreground">只重跑这一页，约 1~2 分钟</span>
                    </Button>

                    {pageCount > 1 && (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-auto w-full flex-col items-start gap-0.5 px-3 py-2.5 text-left"
                            disabled={regrading || pageCount === 0}
                            onClick={() => onRegrade(allPages)}
                            data-testid="regrade-all-pages"
                        >
                            <span className="flex items-center gap-1.5 text-sm font-medium">
                                {regrading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                                全部 {pageCount} 页
                            </span>
                            <span className="text-[11px] font-normal text-muted-foreground">逐页重跑，约 {pageCount}~{pageCount * 2} 分钟，期间可关掉弹窗等待</span>
                        </Button>
                    )}

                    <Button type="button" variant="ghost" className="w-full" onClick={onClose}>
                        {regrading ? "关闭（会在后台继续）" : "取消"}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
