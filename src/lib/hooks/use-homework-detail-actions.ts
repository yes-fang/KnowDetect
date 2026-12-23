"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiClient, ApiError } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { VERDICT_META } from "@/lib/homework/verdict-meta";
import type { ImportOverrideInput } from "@/lib/homework/import-overrides";
import type { HomeworkDetailActions, HomeworkEditDraft, HomeworkItem, HomeworkVerdict } from "@/lib/homework/types";

export interface UseHomeworkDetailActionsOptions {
    /** 批改批次 id（路由参数） */
    batchId: string;
    /** 当前打开的题；列表为空时为 null */
    active: HomeworkItem | null;
    /** 还没批的页序号（页面按 regionJson 与 imageCount 算好） */
    missingPages: number[];
    /** 重新拉取批次与题目（页面里的 load） */
    reload: () => void | Promise<void>;
}

/**
 * 批改结果页所有「会改数据」的动作：一键判定、单题解析、继续批改、入库/取消入库、纠错保存、取消批订。
 * 状态只包含动作自己的忙碌态，批次与题目数据仍由页面持有，动作成功后回调 reload 刷新。
 */
export function useHomeworkDetailActions({ batchId, active, missingPages, reload }: UseHomeworkDetailActionsOptions): HomeworkDetailActions {
    const router = useRouter();
    const [continuing, setContinuing] = useState(false);
    const [regrading, setRegrading] = useState(false);
    const [switchingVerdict, setSwitchingVerdict] = useState(false);
    const [generatingAnalysis, setGeneratingAnalysis] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draft, setDraft] = useState<HomeworkEditDraft>({ verdict: "unknown", questionText: "", studentAnswer: "", answerText: "" });
    const [savingEdit, setSavingEdit] = useState(false);

    // 题干上方的一键判定：不改文本，只改 verdict（已入库的题走错题本改）
    const quickVerdict = async (verdict: HomeworkVerdict) => {
        if (!active || active.verdict === verdict) return;
        setSwitchingVerdict(true);
        try {
            await apiClient.patch(`/api/homework/${batchId}/items/${active.id}`, { verdict });
            await reload();
            toast.success(`已标记为「${VERDICT_META[verdict].label}」`);
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "一键判定失败", { itemId: active.id, verdict, error });
            // 题目已被「重新批改」删除（页面还持着旧 id）→ 提示刷新，别让用户以为判定系统坏了（2026-12-16 实况：用户连点 4 次 404）
            if (error instanceof ApiError && error.status === 404) {
                toast.warning("这题已被重新批改替换，请刷新页面后再试");
            } else {
                toast.error("标记失败，请重试");
            }
        } finally {
            setSwitchingVerdict(false);
        }
    };

    // 单题解析：只对判错/存疑的题生成，判对的题服务端会直接跳过
    const generateAnalysis = async (itemId: string) => {
        setGeneratingAnalysis(true);
        try {
            const result = await apiClient.post<{ analysis?: string | null; skipped?: boolean }>(
                `/api/homework/${batchId}/items/${itemId}/analysis`, {}, { timeout: 120000 },
            );
            if (result.skipped) toast.info("这题判的是「对」，不需要解析");
            else toast.success("解析已生成");
            await reload();
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "生成解析失败", { itemId, error });
            toast.error("生成失败，请重试");
        } finally {
            setGeneratingAnalysis(false);
        }
    };

    /** AI 助手：把「这题解析错了…」原话发给解析接口，强制重算一次解析 */
    const reanalyze = async (itemId: string, hint: string) => {
        setGeneratingAnalysis(true);
        try {
            await apiClient.post(
                `/api/homework/${batchId}/items/${itemId}/analysis`,
                { force: true, hint },
                { timeout: 180000 },
            );
            toast.success("已按你的反馈重新解析");
            await reload();
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "重新解析失败", { itemId, error });
            toast.error("重新解析失败，请重试");
        } finally {
            setGeneratingAnalysis(false);
        }
    };

    // AI 助手「答案错了」：让 AI 重新解这道题 → 写回新正确答案 + 自动重判对错
    const resolveAnswer = async (itemId: string, hint: string) => {
        setGeneratingAnalysis(true);
        try {
            await apiClient.post(`/api/homework/${batchId}/items/${itemId}/resolve`, { hint }, { timeout: 180000 });
            toast.success("已重算正确答案并重新判定");
            await reload();
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "重算正确答案失败", { itemId, error });
            toast.error("重算正确答案失败，请重试");
        } finally {
            setGeneratingAnalysis(false);
        }
    };

    /** 逐页调单页批改接口再收尾；返回没批成功的页码（1 起）。finish 失败向上抛，由调用方提示 */
    const gradePages = async (pages: number[], setBusy: (busy: boolean) => void, verb: string): Promise<number[]> => {
        setBusy(true);
        const failed: number[] = [];
        try {
            for (let position = 0; position < pages.length; position += 1) {
                const index = pages[position];
                toast.info(`${verb}第 ${index + 1} 页（${position + 1}/${pages.length}），单页约 1~2 分钟…`);
                try {
                    await apiClient.post(`/api/homework/${batchId}/page`, { index }, { timeout: 600000, recoverable: true });
                } catch (error) {
                    frontendLogger.error("[HomeworkDetail]", `${verb}失败`, { index, error });
                    failed.push(index + 1);
                }
            }
            await apiClient.post(`/api/homework/${batchId}/finish`, {});
            await reload();
            return failed;
        } finally {
            setBusy(false);
        }
    };

    const continuePages = async () => {
        if (missingPages.length === 0) return;
        try {
            const failed = await gradePages(missingPages, setContinuing, "正在批改");
            if (failed.length > 0) {
                toast.error(`第 ${failed.join("、")} 页没批成功（模型超时或服务繁忙），可再点一次重试`);
            } else {
                toast.success(`已补批 ${missingPages.length} 页`);
            }
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "继续批改收尾失败", { error });
            toast.error("收尾失败，请刷新页面看看结果");
        }
    };

    // 重新批改：用原图整页重跑 AI（未确认的题会被新结果替换，已入库的错题不动）
    // 二次确认由页头的重批弹窗负责（选项里写明影响面），这里不再弹 confirm
    const regradePages = async (pages: number[]) => {
        const targets = Array.from(new Set(pages)).sort((a, b) => a - b);
        if (targets.length === 0) return;
        try {
            const failed = await gradePages(targets, setRegrading, "正在重新批改");
            if (failed.length > 0) {
                toast.error(`第 ${failed.join("、")} 页没批成功（模型超时或服务繁忙），可再点一次重试`);
            } else {
                toast.success(
                    targets.length === 1 ? `第 ${targets[0] + 1} 页已重新批改` : `已重新批改 ${targets.length} 页`,
                );
            }
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "重新批改收尾失败", { error });
            toast.error("收尾失败，请刷新页面看看结果");
        }
    };

    // 取消入库：把批改时入库的题退回待确认（已入库也能改，避免锁死）
    const unconfirm = async () => {
        if (!active) return;
        setConfirming(true);
        try {
            const result = await apiClient.post<{ kept?: boolean }>(`/api/homework/${batchId}/items/${active.id}/unconfirm`, {});
            toast.success(result?.kept ? "已解除关联（该题有练习记录，错题保留）" : "已取消入库");
            reload();
        } catch {
            toast.error("取消入库失败，请重试");
        } finally {
            setConfirming(false);
        }
    };

    const confirmAll = async (overrides?: ImportOverrideInput[]) => {
        setConfirming(true);
        try {
            const result = await apiClient.post<{
                created: number;
                skipped?: number;
                remaining: number;
                similarWarnings?: { existingShortId: string | null; similarity: number }[];
            }>(`/api/homework/${batchId}/confirm`, overrides && overrides.length > 0 ? { overrides } : {});
            if (result.skipped && result.skipped > 0) {
                toast.success(`已入库 ${result.created} 条；${result.skipped} 条错题本里已有，已跳过`);
            } else {
                toast.success(`已入库 ${result.created} 条错题`);
            }
            // 疑似重复：只提示，让用户用「比较相似度」自己确认（自动删会误伤只差一个数字的数学题）
            if (result.similarWarnings && result.similarWarnings.length > 0) {
                const ids = result.similarWarnings
                    .map((w) => w.existingShortId)
                    .filter(Boolean)
                    .slice(0, 5)
                    .join("、");
                toast.warning(
                    `有 ${result.similarWarnings.length} 条与错题本里已有题目很像${ids ? `（如 ${ids}）` : ""}，如怀疑重复可用「比较相似度」核对`
                );
            }
            reload();
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "确认错题失败", { error });
            toast.error("确认失败，请重试");
        } finally {
            setConfirming(false);
        }
    };

    // 取消批订：删掉这次批改的所有记录（已入库的错题不受影响），成功后回列表
    const cancelBatch = async () => {
        if (!window.confirm("取消批订会删除这次批改的所有记录（已入库的错题不受影响），确定吗？")) return;
        try {
            await apiClient.delete(`/api/homework/${batchId}`);
            toast.success("已取消批订");
            router.push("/homework");
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "取消批订失败", { error });
            toast.error("取消失败，请重试");
        }
    };

    const startEdit = (item: HomeworkItem) => {
        setEditingId(item.id);
        setDraft({
            verdict: item.verdict,
            questionText: item.questionText ?? "",
            studentAnswer: item.studentAnswer ?? "",
            answerText: item.answerText ?? "",
        });
    };

    const cancelEdit = () => setEditingId(null);

    const saveEdit = async () => {
        if (!editingId) return;
        setSavingEdit(true);
        try {
            await apiClient.patch(`/api/homework/${batchId}/items/${editingId}`, {
                verdict: draft.verdict,
                questionText: draft.questionText,
                studentAnswer: draft.studentAnswer,
                answerText: draft.answerText,
            });
            setEditingId(null);
            reload();
            toast.success("已更新本题");
        } catch (error) {
            frontendLogger.error("[HomeworkDetail]", "纠错保存失败", { error });
            toast.error("保存失败，请重试");
        } finally {
            setSavingEdit(false);
        }
    };

    return {
        continuing,
        regrading,
        switchingVerdict,
        generatingAnalysis,
        confirming,
        editingId,
        draft,
        savingEdit,
        startEdit,
        cancelEdit,
        saveEdit,
        quickVerdict,
        generateAnalysis,
        reanalyze,
        resolveAnswer,
        continuePages,
        regradePages,
        unconfirm,
        confirmAll,
        cancelBatch,
        updateDraft: setDraft,
    };
}