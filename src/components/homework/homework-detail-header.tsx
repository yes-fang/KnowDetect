"use client";

import Link from "next/link";
import { FileText, Loader2, RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import type { HomeworkBatchDetail } from "@/lib/homework/types";

export interface HomeworkDetailHeaderProps {
    /** 批改批次 id（拼「分析表」链接用） */
    batchId: string;
    batch: HomeworkBatchDetail | null;
    /** 还没批的页数，>0 才显示「继续批改」 */
    missingPageCount: number;
    continuing: boolean;
    confirming: boolean;
    /** 待入库的题数，>0 才显示「确认并入库」 */
    pendingCount: number;
    /** 重新批改（整页重跑 AI）进行中 */
    regrading: boolean;
    onOpenRegrade: () => void;
    onContinue: () => void;
    onCancelBatch: () => void;
    onConfirmAll: () => void;
}

/** 批改结果的页头：横向统计条 + 继续批改 / 重新批改 / 分析表 / 取消批订 / 确认入库 */
export function HomeworkDetailHeader({
    batchId,
    batch,
    missingPageCount,
    continuing,
    confirming,
    pendingCount,
    regrading,
    onOpenRegrade,
    onContinue,
    onCancelBatch,
    onConfirmAll,
}: HomeworkDetailHeaderProps) {
    return (
        <PageHeader
            title="批改结果"
            backHref="/homework"
            description={
                batch ? (
                    // 计数只保留在下方「全部 / 错 / 存疑 / 对」筛选条上（那里可点），页头不再重复一遍
                    <p className="text-xs text-muted-foreground">
                        共 {batch.totalCount} 题，用下方筛选切换；点原卷上的框或题号可跳到该题，详情里「纠错」可改题干与答案
                    </p>
                ) : undefined
            }
            actions={
                <>
                    {missingPageCount > 0 && (
                        <Button size="sm" variant="secondary" className="whitespace-nowrap" disabled={continuing} onClick={onContinue}>
                            {continuing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                            继续批改（{missingPageCount} 页）
                        </Button>
                    )}
                    <Button
                        size="sm"
                        variant="outline"
                        className="whitespace-nowrap"
                        disabled={regrading || confirming || (batch?.imageCount ?? 0) === 0}
                        onClick={onOpenRegrade}
                        data-testid="open-regrade-dialog"
                    >
                        {regrading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-1.5 h-4 w-4" />}
                        {regrading ? "重新批改中…" : "重新批改"}
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                        <Link href={`/homework/${batchId}/analysis`}>
                            <FileText className="mr-1.5 h-4 w-4" />
                            分析表
                        </Link>
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        disabled={confirming}
                        onClick={onCancelBatch}
                    >
                        取消批订
                    </Button>
                    {pendingCount > 0 ? (
                        <Button size="sm" disabled={confirming} onClick={onConfirmAll}>
                            {confirming && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                            确认并入库（{pendingCount}）
                        </Button>
                    ) : (
                        <Button size="sm" variant="outline" asChild>
                            <Link href="/homework">返回列表</Link>
                        </Button>
                    )}
                </>
            }
        />
    );
}