"use client";

import Link from "next/link";
import { BookOpen, CalendarCheck, ListChecks } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";

interface HomeStatsBarProps {
    notebookCount: number;
    itemCount: number;
    dueCount: number | null;
}

type Tone = "sky" | "violet" | "amber";

interface StatBlockProps {
    href: string;
    icon: LucideIcon;
    label: string;
    value: number | null;
    tone: Tone;
}

/** 三项各自一个色块：底色 + 图标徽标 + 放大数字，替代原来三行灰字 */
const TONE_STYLES: Record<Tone, { box: string; badge: string; value: string }> = {
    sky: {
        box: "border-sky-200/70 bg-sky-50 hover:bg-sky-100/80 dark:border-sky-900/60 dark:bg-sky-950/40 dark:hover:bg-sky-900/40",
        badge: "bg-sky-500/15 text-sky-600 dark:text-sky-300",
        value: "text-sky-900 dark:text-sky-100",
    },
    violet: {
        box: "border-violet-200/70 bg-violet-50 hover:bg-violet-100/80 dark:border-violet-900/60 dark:bg-violet-950/40 dark:hover:bg-violet-900/40",
        badge: "bg-violet-500/15 text-violet-600 dark:text-violet-300",
        value: "text-violet-900 dark:text-violet-100",
    },
    amber: {
        box: "border-amber-200/70 bg-amber-50 hover:bg-amber-100/80 dark:border-amber-900/60 dark:bg-amber-950/40 dark:hover:bg-amber-900/40",
        badge: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
        value: "text-amber-900 dark:text-amber-100",
    },
};

function StatBlock({ href, icon: Icon, label, value, tone }: StatBlockProps) {
    const style = TONE_STYLES[tone];
    return (
        <Link
            href={href}
            className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors ${style.box}`}
        >
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${style.badge}`}>
                <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] leading-tight text-muted-foreground">{label}</span>
                <span className={`block text-xl font-semibold leading-tight tabular-nums ${style.value}`}>
                    {value ?? "–"}
                </span>
            </span>
        </Link>
    );
}

/**
 * 录入错题页顶部的固定横栏：错题本 / 错题数 / 今日待复习。
 * 2026-11-13 改版：三项各做独立色块（蓝/紫/橙），数字放大，整条加底色，滚动时更醒目。
 */
export function HomeStatsBar({ notebookCount, itemCount, dueCount }: HomeStatsBarProps) {
    const { t } = useLanguage();
    return (
        <div className="flex flex-wrap items-stretch gap-2">
            <StatBlock href="/notebooks" icon={BookOpen} label={t.home.notebookCount} value={notebookCount} tone="sky" />
            <StatBlock href="/notebooks" icon={ListChecks} label={t.home.itemCount} value={itemCount} tone="violet" />
            <StatBlock href="/review" icon={CalendarCheck} label={t.home.dueCount} value={dueCount} tone="amber" />
        </div>
    );
}
