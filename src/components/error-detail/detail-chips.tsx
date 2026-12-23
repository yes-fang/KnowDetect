import { cn } from "@/lib/utils";

/** 错题详情页的彩色信息标签：学科 / 年级 / 题型 / 归因 / 难度，各有底色与字色 */

const TONES = {
    subject: "border-[#d3e2fd] bg-[#e8f0fe] text-[#2563eb]",
    grade: "border-[#f5e2c4] bg-[#fef4e6] text-[#b8791a]",
    type: "border-[#e6dbfb] bg-[#f2eafe] text-[#7c3aed]",
    attribution: "border-[#f9d5de] bg-[#fdeaef] text-[#e11d48]",
    difficulty: "border-[#e2e8f0] bg-[#f1f5f9] text-[#475569]",
    number: "border-[#dbe3ec] bg-[#eef2f7] text-[#334155]",
} as const;

export type ChipTone = keyof typeof TONES;

export function DetailChip({ tone, label, title, className }: { tone: ChipTone; label: string; title?: string; className?: string }) {
    return (
        <span
            title={title}
            className={cn(
                "inline-flex h-6 items-center rounded-md border px-2 text-[11px] font-medium leading-none",
                TONES[tone],
                className,
            )}
        >
            {label}
        </span>
    );
}
