"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { SheetSummary } from "@/lib/review/types";

export interface SheetHistoryProps {
    sheets: SheetSummary[];
}

/** 我上传的复习单：原图缩略 + 识别率提示，点进去看原图与明细 */
export function SheetHistory({ sheets }: SheetHistoryProps) {
    return (
        <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <span className="text-sm font-semibold">我上传的复习单</span>
                <span className="text-xs text-muted-foreground">
                    {sheets.length > 0 ? `共 ${sheets.length} 次 · 原图保留 90 天` : "上传后自动留档，随时可回看"}
                </span>
            </div>
            {sheets.length === 0 ? (
                <p className="px-4 py-5 text-sm text-muted-foreground">
                    还没有上传记录。拍一张做完的复习单上传，识别结果会存成记录，收起或换设备都不会丢。
                </p>
            ) : (
                <ul className="divide-y divide-border">
                    {sheets.map((sheet) => (
                        <li key={sheet.id} className="flex items-center gap-3 px-4 py-3">
                            {/* 原图缩略：一眼认出是哪张卷子；90 天清理后显示占位 */}
                            <Link href={`/review/sheets/${sheet.id}`} className="shrink-0">
                                <span className="block h-16 w-12 overflow-hidden rounded-md border border-border bg-muted">
                                    <img
                                        src={`/api/review/sheets/${sheet.id}/image`}
                                        alt="复习单原图"
                                        className="h-full w-full object-cover"
                                        onError={(event) => { (event.currentTarget as HTMLImageElement).style.visibility = "hidden"; }}
                                    />
                                </span>
                            </Link>
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-medium">
                                        {new Date(sheet.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                                    </span>
                                    {sheet.missingCount > 0 ? (
                                        <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400">
                                            {sheet.missingCount} 题没认出作答
                                        </Badge>
                                    ) : (
                                        <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                                            全部认出
                                        </Badge>
                                    )}
                                    {sheet.totalCount > 0 && sheet.missingCount / sheet.totalCount >= 0.5 && (
                                        <Badge variant="outline" className="border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400">
                                            识别率偏低，建议重拍
                                        </Badge>
                                    )}
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    共 {sheet.totalCount} 题 · {sheet.pointsCount} 个知识点 · 答对 {sheet.correctCount}/{sheet.totalCount}
                                </p>
                            </div>
                            <Link href={`/review/sheets/${sheet.id}`} className="shrink-0">
                                <Button size="sm" variant="outline" className="h-8">查看原图与明细</Button>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </Card>
    );
}
