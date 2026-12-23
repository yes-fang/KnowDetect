"use client";

import { useState } from "react";
import { prepareImage, renderRegion } from "@/lib/image-pipeline";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import type { GradeResult } from "@/lib/review/types";

export interface ReviewSheetUploadDeps {
    /** 当前「每天推几个知识点」的配额，随批改请求一起提交（服务端按同一配额回写掌握度） */
    quota: number;
    /** 批改成功后重载知识点数据 */
    reload: () => Promise<unknown>;
    /** 批改成功后重载复习单记录 */
    reloadSheets: () => Promise<unknown>;
}

/**
 * 上传做完的复习单 → 服务端读手写、本地比对、回写掌握度。
 * 多张照片先逐张压缩摆正，再一次性提交成同一条记录的多页。
 */
export function useReviewSheetUpload({ quota, reload, reloadSheets }: ReviewSheetUploadDeps) {
    const [grading, setGrading] = useState(false);
    /** 多张复习单的批改进度（第几张 / 共几张） */
    const [sheetProgress, setSheetProgress] = useState<{ done: number; total: number } | null>(null);
    /** 阶段：compress=本机压图；grade=服务端识别+判分（最慢，页多时要等） */
    const [sheetPhase, setSheetPhase] = useState<"compress" | "grade" | null>(null);
    const [gradeResult, setGradeResult] = useState<GradeResult | null>(null);

    /** 上传做完的复习单 → 服务端读手写、本地比对、回写掌握度 */
    const uploadSheet = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        await uploadFiles(files);
    };

    /** 直接传一批 File（页面先让用户拍完/选完再一次性提交） */
    const uploadFiles = async (files: File[]) => {
        if (files.length === 0) return;

        setGrading(true);
        setGradeResult(null);
        setSheetProgress({ done: 0, total: files.length });
        setSheetPhase("compress");

        try {
            // 先把所有照片压缩好（按 EXIF 摆正、长边上限、统一 JPEG），再一次性提交。
            // 一次请求 = 一条记录的多页：避免「发 3 次请求」时中途失败导致页数对不上。
            const prepared: Array<{ imageBase64: string; mimeType: string }> = [];
            for (let index = 0; index < files.length; index += 1) {
                setSheetProgress({ done: index, total: files.length });
                const image = await prepareImage(files[index]);
                try {
                    prepared.push({ imageBase64: (await renderRegion(image)).dataUrl, mimeType: "image/jpeg" });
                } finally {
                    image.dispose();
                }
            }

            setSheetProgress({ done: files.length, total: files.length });
            setSheetPhase("grade");
            // 带上打印单快照 id：服务端按「打印那天的清单」批改，而不是上传当天重算
            let printSheetId: string | null = null;
            try {
                printSheetId = localStorage.getItem("review-print-sheet-id");
            } catch {
                printSheetId = null;
            }
            const result = await apiClient.post<GradeResult>(
                "/api/review/knowledge/grade-sheet",
                {
                    images: prepared,
                    imageBase64: prepared[0].imageBase64,
                    mimeType: prepared[0].mimeType,
                    quota,
                    ...(printSheetId ? { printSheetId } : {}),
                },
                { timeout: 300000, recoverable: true },
            );

            if ((result.results ?? []).length > 0) {
                // 不清 printSheetId：全部错题一张纸可能分几批上传，后续批次还要用同一份清单
                setGradeResult(result);
                const mastered = (result.updated ?? []).some((entry) => entry.mastered);
                if (mastered) toast.success("有知识点已掌握，不再推送");
                else toast.success(files.length > 1 ? `${files.length} 页已批改，请核对下面每题` : "批改完成，请核对下面每题");
                await reload();
                await reloadSheets();
            } else if (result.message) {
                toast.info(result.message);
            }
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            frontendLogger.error("[Review]", "复习单批改失败", { error: reason });
            toast.error(`批改失败：${reason}`);
        } finally {
            setGrading(false);
            setSheetProgress(null);
            setSheetPhase(null);
        }
    };

    return {
        grading,
        sheetProgress,
        sheetPhase,
        gradeResult,
        uploadSheet,
        uploadFiles,
        /** 收起批改结果卡片 */
        clearGradeResult: () => setGradeResult(null),
    };
}
