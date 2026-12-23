"use client";

import { Library, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";

interface PracticeSourceButtonsProps {
    loading: boolean;
    onFromBank: () => void;
    onFromAI: () => void;
    /** 已有题目时用紧凑样式（放在卡片标题栏里重出一题） */
    compact?: boolean;
}

/**
 * 举一反三的两个来源按钮（2026-12-09 用户要求分开）：
 *   从题库选题 —— 同知识点的题库原题，答案/解析现成，秒回
 *   AI 生成新题 —— 模型现编一道同类题
 */
export function PracticeSourceButtons({ loading, onFromBank, onFromAI, compact }: PracticeSourceButtonsProps) {
    const { t } = useLanguage();
    const size = compact ? "sm" : "lg";

    if (loading) {
        return (
            <Button disabled size={size} variant="outline">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t.practice.generating}
            </Button>
        );
    }

    return (
        <div className={`flex flex-wrap items-center gap-2 ${compact ? "" : "justify-center"}`}>
            <Button size={size} onClick={onFromBank} title={t.practice.fromBankHint}>
                <Library className="mr-2 h-4 w-4" />
                {t.practice.fromBank}
            </Button>
            <Button size={size} variant="outline" onClick={onFromAI} title={t.practice.fromAIHint}>
                <Sparkles className="mr-2 h-4 w-4" />
                {t.practice.fromAI}
            </Button>
        </div>
    );
}
