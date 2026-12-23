"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getAnalysisErrorMessage } from "@/lib/question/analysis-error";
import { getErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { createImportBatch } from "@/lib/import/import-batch-client";
import { createImportTask } from "@/lib/import/import-task-client";
import { ImageDecodeError, prepareImage, rotatePreparedImage } from "@/lib/image-pipeline";
import type { PreparedImage } from "@/lib/image-pipeline";
import type { ImageRegion } from "@/lib/image-crop";
import { stackQuestionImages } from "@/lib/import/batch-crop";
import {
    buildCreateTaskParams,
    buildImageBatchParams,
    buildStageList,
    MAX_QUESTION_PARTS,
    renderRegions,
    toStackedBatchImage,
} from "@/lib/import/question-import-flow";
import type { BatchImage } from "@/lib/import/question-import-flow";
import type { ProgressStatus } from "@/components/ui/progress-feedback";
import type { ImportTaskDetail } from "@/lib/import/import-task-types";
import type { Translations } from "@/lib/translations";

/** 手工框选的最小边长（相对坐标）；服务端要求 >= 0.01 */
const MIN_BOX_SIZE = 0.01;

export interface ImageFlowDeps {
    logPrefix: string;
    t: Translations;
    language: "zh" | "en";
    analyzeSubjectId?: string | null;
    fixedSubjectId?: string;
    confirmBeforeImport: boolean;
    importSubjectId?: string | null;
    setAnalysisStep: (step: ProgressStatus) => void;
    setTask: (task: ImportTaskDetail) => void;
    setPendingTaskId: (id: string) => void;
    clearLastImported: () => void;
    clearSaveError: () => void;
}

/**
 * 图片导入流程：选择照片 → 裁剪 → 上传创建识别任务 / 批量导入 / 自动分题。
 * 管理裁剪器状态、分段暂存、批量图片与已完成阶段列表。
 */
export function useImageImportFlow(deps: ImageFlowDeps) {
    const { logPrefix, t, language, analyzeSubjectId, fixedSubjectId, confirmBeforeImport, importSubjectId } = deps;
    const router = useRouter();
    const [croppingImage, setCroppingImage] = useState<string | null>(null);
    const [isCropperOpen, setIsCropperOpen] = useState(false);
    const [batchImages, setBatchImages] = useState<BatchImage[] | null>(null);
    const [parts, setParts] = useState<BatchImage[]>([]);
    const [completedStages, setCompletedStages] = useState<ReturnType<typeof buildStageList>>([]);
    const preparedRef = useRef<PreparedImage | null>(null);

    // 离开页面时释放解码后的原图与预览图；只在卸载时执行，重新渲染不能释放（裁剪还要用原图）
    useEffect(() => () => preparedRef.current?.dispose(), []);

    const targetCtx = { fixedSubjectId, confirmBeforeImport, importSubjectId };
    /** 手工框选的框 → 服务端草稿区域：夹到 0～1 且保证最小边，避免浮点越界被判非法 */
    const toBox = (region: ImageRegion) => {
        const x = Math.min(0.999, Math.max(0, region.x));
        const y = Math.min(0.999, Math.max(0, region.y));
        return {
            x, y,
            width: Math.min(1 - x, Math.max(MIN_BOX_SIZE, region.width)),
            height: Math.min(1 - y, Math.max(MIN_BOX_SIZE, region.height)),
        };
    };

    const decodeErrorMessage = (error: ImageDecodeError) =>
        t.upload.decodeErrors[error.code].replace("{format}", error.format.toUpperCase());

    /** 选择照片：读取并解码（HEIC/HEIF 在此转换为 JPEG 并校正方向），生成缩略图后打开裁剪 */
    const selectImage = async (file: File) => {
        deps.clearLastImported();
        deps.clearSaveError();
        setCompletedStages([]);
        deps.setAnalysisStep('reading');
        try {
            const prepared = await prepareImage(file, () => deps.setAnalysisStep('converting'));
            preparedRef.current?.dispose();
            preparedRef.current = prepared;
            frontendLogger.info(logPrefix, 'Image decoded', {
                format: prepared.format, sourceType: prepared.sourceType, sourceBytes: prepared.sourceBytes,
                width: prepared.width, height: prepared.height, decoder: prepared.decoder, ...prepared.timings,
            });
            setCroppingImage(prepared.previewUrl);
            setIsCropperOpen(true);
        } catch (error) {
            const message = error instanceof ImageDecodeError ? decodeErrorMessage(error) : getErrorMessage(error);
            frontendLogger.warn(logPrefix, 'Image decode failed', {
                code: error instanceof ImageDecodeError ? error.code : 'UNKNOWN',
                format: error instanceof ImageDecodeError ? error.format : 'unknown',
                sourceType: file.type, sourceBytes: file.size,
            });
            toast.error(message);
        } finally {
            deps.setAnalysisStep('idle');
        }
    };

    /**
     * 一次选多张照片：每张整图各算一条，直接进「多题录入」批量面板（不走单张裁剪）。
     * 以前文件选择只取 files[0]，后面几张被静默丢掉，用户以为只传了一张。
     */
    const queueRef = useRef<File[]>([]);
    /** 排队中的下一张（手工逐张框选用）：当前这张处理完自动弹下一张 */
    const advanceQueue = () => {
        const next = queueRef.current.shift();
        if (next) void selectImage(next);
    };

    const selectImages = async (files: File[], mode: "auto" | "manual" = "auto") => {
        if (files.length === 0) return;
        if (files.length === 1) return selectImage(files[0]);
        if (mode === "manual") {
            // 手工分题：逐张弹框选，处理完一张自动弹下一张
            queueRef.current = files.slice(1);
            toast.info(`逐张框选：共 ${files.length} 张，第 1 张`);
            return selectImage(files[0]);
        }
        deps.clearLastImported();
        deps.clearSaveError();
        setCompletedStages([]);
        deps.setAnalysisStep('reading');
        const list: BatchImage[] = [];
        try {
            for (const file of files) {
                const prepared = await prepareImage(file, () => deps.setAnalysisStep('converting'));
                const [whole] = await renderRegions(prepared, [{ x: 0, y: 0, width: 1, height: 1 }]);
                if (whole) list.push(whole);
                prepared.dispose();
            }
            setBatchImages(list);
        } catch (error) {
            const message = error instanceof ImageDecodeError ? decodeErrorMessage(error) : getErrorMessage(error);
            toast.error(message);
        } finally {
            deps.setAnalysisStep('idle');
        }
    };

    /** 上传已处理好的图片，创建服务端识别任务；上传完成即关闭遮罩 */
    const uploadImage = async (image: BatchImage): Promise<boolean> => {
        const startTime = Date.now();
        setCompletedStages(buildStageList(image.timings, t));
        try {
            deps.setAnalysisStep('uploading');
            const task = await createImportTask(buildCreateTaskParams(image, { ...targetCtx, language, analyzeSubjectId }));
            const uploadMs = Date.now() - startTime;
            frontendLogger.info(logPrefix, 'Import task created', { taskId: task.id, ...image.info, ...image.timings, uploadMs });
            deps.setPendingTaskId(task.id);
            deps.setTask(task);
            return true;
        } catch (error) {
            frontendLogger.error(logPrefix, 'Upload failed', { errorDuration: Date.now() - startTime, error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
            return false;
        } finally {
            deps.setAnalysisStep('idle');
            setCompletedStages([]);
        }
    };

    /** 把各段纵向拼成一张图后上传；失败时保留已暂存的段，可重试 */
    const uploadParts = async (list: BatchImage[]) => {
        deps.setAnalysisStep('compressing');
        let image: BatchImage;
        try {
            const rendered = await stackQuestionImages(list.map((part) => part.dataUrl));
            image = toStackedBatchImage(list, rendered);
        } catch (error) {
            frontendLogger.error(logPrefix, 'Stack parts failed', { parts: list.length, error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
            deps.setAnalysisStep('idle');
            return;
        }
        frontendLogger.info(logPrefix, 'Question parts stacked', { parts: list.length, width: image.info.outputWidth, height: image.info.outputHeight });
        // 先别清空：上传失败时用户拍的几段要留着重试（以前先清后传，网络一抖三张白拍）
        // 上传成功才清空暂存段；失败保留，用户可以直接重试
        const uploaded = await uploadImage(image);
        if (uploaded) setParts([]);
    };

    /** 「下一段在另一张」：框选的这一段暂存起来，回到选图继续拍下一张 */
    const addPart = async (region: ImageRegion) => {
        const prepared = preparedRef.current;
        if (!prepared || parts.length >= MAX_QUESTION_PARTS - 1) return;
        setIsCropperOpen(false);
        deps.setAnalysisStep('compressing');
        try {
            const [image] = await renderRegions(prepared, [region]);
            setParts((current) => [...current, image]);
            toast.info(t.upload.parts.added.replace("{n}", String(parts.length + 1)));
        } catch (error) {
            frontendLogger.error(logPrefix, 'Crop part failed', { error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
        } finally {
            deps.setAnalysisStep('idle');
        }
    };

    /** 裁剪完成：单题直接上传（有暂存的段时与其拼成一题）；多题建批次，一页核对 */
    const cropRegions = async (regions: ImageRegion[], multi: boolean) => {
        const prepared = preparedRef.current;
        if (!prepared || regions.length === 0) return;
        setIsCropperOpen(false);
        setCompletedStages(buildStageList(prepared.timings, t));
        deps.setAnalysisStep('compressing');
        let images: BatchImage[] = [];
        // 多题走批次：只需要整图（框交给服务端），不必先把每框裁一遍
        if (!multi) {
            try {
                images = await renderRegions(prepared, regions);
            } catch (error) {
                frontendLogger.error(logPrefix, 'Crop failed', { error: getErrorMessage(error) });
                toast.error(getAnalysisErrorMessage(error, t));
                deps.setAnalysisStep('idle');
                return;
            }
        }
        if (multi) {
            deps.setAnalysisStep('idle');
            setCompletedStages([]);
            deps.clearLastImported();
            deps.clearSaveError();
            // 手工框选：用户已经把每道题的框画好了。
            // 以前这里把每张裁片各自上传成一条识别任务，N 题就在「识别任务」里变成 N 条记录、
            // 要开 N 次页面校对。现在改成直接把框交给服务端建**一个批次**（不调 AI、不计额度），
            // 落到「多题录入」页，一页核对全部、可一次确认。
            let batchId: string | null = null;
            try {
                const [whole] = await renderRegions(prepared, [{ x: 0, y: 0, width: 1, height: 1 }]);
                if (!whole) throw new Error('WHOLE_IMAGE_FAILED');
                const batch = await createImportBatch({
                    ...buildImageBatchParams(whole, { ...targetCtx, language, analyzeSubjectId }),
                    boxes: regions.map(toBox),
                });
                batchId = batch.id;
            } catch (error) {
                frontendLogger.error(logPrefix, 'Manual box batch failed', { boxes: regions.length, error: getErrorMessage(error) });
                toast.error(getAnalysisErrorMessage(error, t));
                return;
            }
            const rest = queueRef.current.length;
            if (rest > 0) {
                // 多张照片排队：每张照片各成一个批次；最后一张处理完时再跳转
                toast.info(`已生成批次，还剩 ${rest} 张`);
                advanceQueue();
                return;
            }
            if (batchId) router.push(`/import-batches/${batchId}`);
            return;
        }
        if (parts.length > 0) {
            await uploadParts([...parts, images[0]]);
            advanceQueue();
            return;
        }
        await uploadImage(images[0]);
        advanceQueue();
    };

    /** 把已解码原图顺时针旋转 90°（照片丢失 EXIF 方向、横拍被显示成竖时手动转正）。
     *  旋转后宽高互换，preparedRef 指向新原图，裁剪框重置为整图；后续裁剪/批量上传从旋转后的原图出。 */
    const rotateImage = async () => {
        const prepared = preparedRef.current;
        if (!prepared) return;
        setIsCropperOpen(false);
        deps.setAnalysisStep('converting');
        try {
            const rotated = await rotatePreparedImage(prepared, 1, () => deps.setAnalysisStep('converting'));
            preparedRef.current?.dispose();
            preparedRef.current = rotated;
            frontendLogger.info(logPrefix, 'Image rotated', { from: `${prepared.width}x${prepared.height}`, to: `${rotated.width}x${rotated.height}` });
            // 换新预览地址：ImageCropper 的 useEffect([imageSrc]) 会自动重置缩放与裁剪框
            setCroppingImage(rotated.previewUrl);
            setIsCropperOpen(true);
        } catch (error) {
            frontendLogger.error(logPrefix, 'Image rotate failed', { error: getErrorMessage(error) });
            toast.error(getErrorMessage(error));
            setIsCropperOpen(true);
        } finally {
            deps.setAnalysisStep('idle');
        }
    };

    /** 照片自动分题：按所选区域从原图裁剪压缩，上传整页图并在后台由模型分题，进入批次页等待结果 */
    const autoSplitImage = async (region: ImageRegion) => {
        const prepared = preparedRef.current;
        if (!prepared) return;
        setIsCropperOpen(false);
        setCompletedStages(buildStageList(prepared.timings, t));
        deps.setAnalysisStep('compressing');
        try {
            const [image] = await renderRegions(prepared, [region]);
            setCompletedStages(buildStageList(image.timings, t));
            deps.setAnalysisStep('uploading');
            // 走「模型分题 + OCR 题号纠偏」：分题条数按小题来（错题要一题一条），
            // 区域则由服务端用 OCR 的题号行位置纠正（见 import-batches.ts 的 draftFromSplit）
            const batch = await createImportBatch(buildImageBatchParams(image, { ...targetCtx, language, analyzeSubjectId }));
            frontendLogger.info(logPrefix, 'Image batch created', { batchId: batch.id, ...image.info });
            router.push(`/import-batches/${batch.id}`);
        } catch (error) {
            frontendLogger.error(logPrefix, 'Image batch failed', { error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
        } finally {
            deps.setAnalysisStep('idle');
            setCompletedStages([]);
        }
    };

    return {
        croppingImage, isCropperOpen, setIsCropperOpen,
        batchImages, setBatchImages,
        parts, setParts,
        completedStages,
        preparedRef,
        selectImage, selectImages, cropRegions, addPart,
        uploadImage, uploadParts, autoSplitImage, rotateImage,
        finishParts: () => uploadParts(parts),
        discardParts: () => setParts([]),
        closeBatch: () => setBatchImages(null),
        closeCropper: () => setIsCropperOpen(false),
    };
}
