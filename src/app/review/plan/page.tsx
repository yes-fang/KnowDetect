"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, FileText, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";

interface UnitPlan {
    subject: string;
    subjectLabel: string;
    unitId: string;
    unitTitle: string;
    lessons: string[];
    tagCount: number;
    bankCount: number;
    coveredCount: number;
    errorCount: number;
    levelCounts: { red: number; yellow: number; green: number; gray: number };
    score: number;
}

interface PlanSubject {
    subject: string;
    label: string;
    units: UnitPlan[];
    schedule: { day: number; date: string; unitTitle: string; subjectLabel: string }[];
}

interface Plan {
    days: number;
    examDate: string;
    subjects: PlanSubject[];
    curriculumDisabled?: boolean;
}

const LEVEL_DOT = {
    red: "bg-red-500",
    yellow: "bg-amber-400",
    green: "bg-emerald-500",
    gray: "bg-neutral-300",
} as const;

/** 复习计划：按单元统计 + 生成单元整理讲义 */
export default function ReviewPlanPage() {
    usePageTitle("复习计划");
    const [plan, setPlan] = useState<Plan | null>(null);
    const [loading, setLoading] = useState(true);
    const [days, setDays] = useState(21);
    const [generatingUnit, setGeneratingUnit] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            setPlan(await apiClient.get<Plan>(`/api/review/plan?days=${days}`));
        } catch (err) {
            frontendLogger.error("[ReviewPlan]", "加载计划失败", { error: err });
            toast.error("加载复习计划失败");
        } finally {
            setLoading(false);
        }
    }, [days]);

    useEffect(() => {
        void load();
    }, [load]);

    const generateSummary = async (unit: UnitPlan) => {
        setGeneratingUnit(unit.unitId);
        try {
            const res = await apiClient.post<{ handoutId: string }>("/api/review/unit-summary", {
                subject: unit.subject,
                unitId: unit.unitId,
            });
            window.open(`/handouts/${res.handoutId}`, "_blank");
            toast.success(`${unit.unitTitle} 整理已生成`);
        } catch (err) {
            frontendLogger.error("[ReviewPlan]", "生成单元整理失败", { error: err });
            toast.error("生成失败，请稍后重试");
        } finally {
            setGeneratingUnit(null);
        }
    };

    return (
        <main className="mx-auto max-w-5xl space-y-5 px-4 pb-24 pt-6 md:px-8">
            <PageHeader
                title="复习计划"
                description={plan ? `按单元排：距期末约 ${plan.days} 天（约 ${plan.examDate}）。优先复习「没覆盖 + 错题多 + 红标」的单元。` : "加载中…"}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1 text-sm text-neutral-500">
                            距期末
                            <select
                                className="h-9 rounded border px-2"
                                value={days}
                                onChange={(event) => setDays(Number(event.target.value))}
                            >
                                {[14, 21, 30, 45].map((d) => (
                                    <option key={d} value={d}>{d} 天</option>
                                ))}
                            </select>
                        </label>
                        <Link href="/review">
                            <Button size="sm" variant="ghost" className="h-9">
                                <ArrowLeft className="mr-1 h-4 w-4" /> 返回复习
                            </Button>
                        </Link>
                    </div>
                }
            />

            {loading && (
                <div className="flex items-center gap-2 text-sm text-neutral-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> 加载中…
                </div>
            )}

            {!loading && plan?.curriculumDisabled && (
                <div className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
                    当前账号未启用教材大纲，不按单元生成复习计划。可在首次引导或设置中选择教材范围；其他复习功能仍按知识点标签工作。
                </div>
            )}
            {!loading && plan && plan.subjects.map((subject) => (
                <section key={subject.subject} className="space-y-2">
                    <h2 className="text-lg font-semibold">{subject.label}</h2>
                    <div className="rounded-lg border p-2 text-sm text-neutral-600">
                        建议日程：
                        {subject.schedule.length === 0
                            ? "—"
                            : subject.schedule.map((day) => `第${day.day}天（${day.date}）${day.unitTitle}`).join("；")}
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[640px] text-sm">
                            <thead className="text-left text-xs text-neutral-500">
                                <tr>
                                    <th className="py-1 pr-2">单元</th>
                                    <th className="py-1 pr-2">课文/节</th>
                                    <th className="py-1 pr-2">题库</th>
                                    <th className="py-1 pr-2">覆盖</th>
                                    <th className="py-1 pr-2">错题</th>
                                    <th className="py-1 pr-2">掌握度</th>
                                    <th className="py-1 pr-2">整理</th>
                                </tr>
                            </thead>
                            <tbody>
                                {subject.units.map((unit) => (
                                    <tr key={unit.unitId} className="border-t align-top">
                                        <td className="py-1.5 pr-2 font-medium">{unit.unitTitle}</td>
                                        <td className="py-1.5 pr-2 text-neutral-600">{unit.lessons.length} 节</td>
                                        <td className="py-1.5 pr-2 text-neutral-600">{unit.bankCount} 题</td>
                                        <td className="py-1.5 pr-2 text-neutral-600">{unit.coveredCount}/{unit.tagCount}</td>
                                        <td className="py-1.5 pr-2 text-neutral-600">{unit.errorCount}</td>
                                        <td className="py-1.5 pr-2">
                                            <span className="flex items-center gap-1.5 text-xs text-neutral-600">
                                                {(["red", "yellow", "green", "gray"] as const).map((key) => (
                                                    <span key={key} className="flex items-center gap-0.5">
                                                        <span className={`inline-block h-2 w-2 rounded-full ${LEVEL_DOT[key]}`} />
                                                        {unit.levelCounts[key]}
                                                    </span>
                                                ))}
                                            </span>
                                        </td>
                                        <td className="py-1.5 pr-2">
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-8"
                                                disabled={generatingUnit !== null}
                                                onClick={() => void generateSummary(unit)}
                                            >
                                                {generatingUnit === unit.unitId ? (
                                                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                                ) : (
                                                    <FileText className="mr-1 h-3.5 w-3.5" />
                                                )}
                                                生成整理
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
            ))}

            {!loading && plan && (
                <div className="text-xs text-neutral-500">
                    统计口径：题库 = 该单元匹配到的标签题量；覆盖 = 已出过题并批改的标签；掌握度按知识点红/黄/绿/灰计数。
                    生成的整理会存到「讲义」，可打印。
                </div>
            )}
        </main>
    );
}
