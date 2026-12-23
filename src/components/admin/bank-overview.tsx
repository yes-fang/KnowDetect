"use client";

import Link from "next/link";
import { Library, FileStack, Tags, Target } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AdminDashboardData } from "@/types/api";

/** 工作台里的题库概览：题量 / 导入批次 / 考点 / 标签，全部可点进对应页面 */
export function BankOverview({ data }: { data: AdminDashboardData }) {
    const bank = data.bank;
    const cards = [
        { title: "题库题量", value: bank.questions, icon: Library, href: "/bank", color: "text-blue-500", bg: "bg-blue-50 dark:bg-blue-950/30" },
        { title: "导入批次", value: bank.importJobs, icon: FileStack, href: "/bank", color: "text-orange-500", bg: "bg-orange-50 dark:bg-orange-950/30" },
        { title: "考点条目", value: bank.taxons, icon: Target, href: "/kp", color: "text-emerald-500", bg: "bg-emerald-50 dark:bg-emerald-950/30", hint: "题型/考点字典的条目数，不是题目数" },
        { title: "标签关联", value: bank.tagLinks, icon: Tags, href: "/bank", color: "text-purple-500", bg: "bg-purple-50 dark:bg-purple-950/30", hint: "题目×标签的挂载总次数（每题可有多个标签）" },
    ];
    const total = bank.gradeDistribution.reduce((sum, g) => sum + g.count, 0);

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {cards.map((card) => (
                    <Link
                        key={card.title}
                        href={card.href}
                        title={"hint" in card ? (card as { hint?: string }).hint : undefined}
                        className="group block rounded-xl transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                        <Card className="h-full border-0 shadow-sm transition-colors group-hover:bg-accent/40">
                            <CardContent className="flex items-center gap-4 p-4">
                                <div className={`rounded-xl p-3 ${card.bg}`}>
                                    <card.icon className={`h-6 w-6 ${card.color}`} />
                                </div>
                                <div className="min-w-0">
                                    <p className="truncate text-sm text-muted-foreground">{card.title}</p>
                                    <p className="text-2xl font-bold tabular-nums">{card.value.toLocaleString()}</p>
                                </div>
                            </CardContent>
                        </Card>
                    </Link>
                ))}
            </div>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Library className="h-4 w-4 text-blue-500" />
                        题库年级分布
                        <span className="ml-auto text-xs font-normal text-muted-foreground">共 {total.toLocaleString()} 题</span>
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    {bank.gradeDistribution.length === 0 ? (
                        <p className="py-6 text-center text-sm text-muted-foreground">题库还没有按年级归档的题目</p>
                    ) : (
                        <div className={`grid gap-3 ${bank.gradeDistribution.length > 2 ? "md:grid-cols-2" : ""}`}>
                            {bank.gradeDistribution.map((g) => {
                                const pct = total > 0 ? Math.round((g.count / total) * 100) : 0;
                                return (
                                    <Link
                                        key={g.name}
                                        href={`/bank?grade=${encodeURIComponent(g.name)}`}
                                        className="block space-y-1 rounded-md px-1 py-0.5 transition-colors hover:bg-accent/40"
                                    >
                                        <div className="flex justify-between text-sm">
                                            <span className="truncate font-medium">{g.name}</span>
                                            <span className="shrink-0 text-muted-foreground">{g.count} ({pct}%)</span>
                                        </div>
                                        <div className="h-2.5 w-full rounded-full bg-muted">
                                            <div className="h-2.5 rounded-full bg-blue-500" style={{ width: `${pct}%` }} />
                                        </div>
                                    </Link>
                                );
                            })}
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
