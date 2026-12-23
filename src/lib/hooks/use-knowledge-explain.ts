"use client";

import { useState } from "react";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";

export interface KnowledgeExplainDeps {
    /** 自评成功后重载知识点数据（按当前配额） */
    reload: () => Promise<unknown>;
}

/**
 * 知识点讲解与自评状态：
 * - showExplain：生成/收起某个知识点的讲解（生成结果按知识点缓存，已生成过默认优先用服务端缓存）
 * - sendFeedback：自评「懂了 / 还没懂」，连续两次「懂了」即掌握
 * - toggleExamples：展开/收起某知识点的典型错题
 */
export function useKnowledgeExplain({ reload }: KnowledgeExplainDeps) {
    const [explain, setExplain] = useState<Record<string, string>>({});
    const [explainLoading, setExplainLoading] = useState<string | null>(null);
    const [openExamples, setOpenExamples] = useState<Record<string, boolean>>({});
    const [feedbackLoading, setFeedbackLoading] = useState<string | null>(null);

    const showExplain = async (kp: string) => {
        if (explain[kp]) {
            setExplain((prev) => {
                const next = { ...prev };
                delete next[kp];
                return next;
            });
            return;
        }
        setExplainLoading(kp);
        try {
            const res = await apiClient.post<{ explainText: string; cached: boolean }>(
                "/api/review/knowledge/explain",
                { knowledgePoint: kp },
                { timeout: 120000, recoverable: true },
            );
            setExplain((prev) => ({ ...prev, [kp]: res.explainText }));
        } catch (error) {
            frontendLogger.error("[Review]", "生成讲解失败", { error, kp });
            toast.error("讲解生成失败，稍后再试");
        } finally {
            setExplainLoading(null);
        }
    };

    const sendFeedback = async (kp: string, ok: boolean) => {
        setFeedbackLoading(kp);
        try {
            const res = await apiClient.post<{ mastered: boolean; remaining: number; selfOkStreak: number }>(
                "/api/review/knowledge/feedback",
                { knowledgePoint: kp, ok },
            );
            if (res.mastered) {
                toast.success(`「${kp}」已掌握，不再推送`);
            } else if (ok) {
                toast.success(`再自评 ${res.remaining} 次「懂了」即可掌握`);
            } else {
                toast.info("已记录，明天再讲一次");
            }
            await reload();
        } catch (error) {
            frontendLogger.error("[Review]", "提交自评失败", { error, kp });
            toast.error("提交失败，请重试");
        } finally {
            setFeedbackLoading(null);
        }
    };

    /** 展开/收起某知识点的典型错题 */
    const toggleExamples = (kp: string, open: boolean) => {
        setOpenExamples((prev) => ({ ...prev, [kp]: open }));
    };

    return {
        explain,
        explainLoading,
        openExamples,
        feedbackLoading,
        showExplain,
        sendFeedback,
        toggleExamples,
    };
}
