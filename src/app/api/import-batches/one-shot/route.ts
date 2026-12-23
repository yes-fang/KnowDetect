import { NextResponse } from "next/server";
import sharp from "sharp";
import { badRequest, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { createImportBatch } from "@/lib/import/import-batches";
import { locateBandsByLabel } from "@/lib/import/label-bands";
import { ocrImage } from "@/lib/import/ocr-client";

import { randomUUID } from "node:crypto";

/**
 * POST /api/import-batches/one-shot
 * 整页一次识别：模型一次读出每题的题干/答案/解析/知识点（不再先切后读），
 * 再用 OCR 反查题号所在的真实行，按题号区间裁图回填。
 * 与 /api/import-batches 的区别：那条链路靠模型估算区域，这条靠文字反查。
 */

/** 与 import-batches 路由保持一致的图片上限（15MB data URL） */
const MAX_IMAGE_DATA_LENGTH = 15 * 1024 * 1024;
const IMAGE_DATA_PATTERN = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

const SUBJECT_NAME: Record<string, string> = {
    chinese: "语文", math: "数学", english: "英语", science: "科学",
};

interface Body {
    clientRequestId?: string;
    subjectId?: string;
    targetSubjectId?: string;
    mode?: string;
    gradeSemester?: string;
    imageBase64?: string;
}

async function handlePost(req: Request, { user }: AuthenticatedContext) {
    let body: Body;
    try {
        body = await req.json() as Body;
    } catch {
        return badRequest("IMPORT_BATCH_INVALID_INPUT");
    }

    const clientRequestId = body.clientRequestId ?? randomUUID().replace(/-/g, "").slice(0, 24);
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(clientRequestId)) return badRequest("IMPORT_BATCH_INVALID_INPUT");

    const image = body.imageBase64 ?? "";
    if (!IMAGE_DATA_PATTERN.test(image) || image.length > MAX_IMAGE_DATA_LENGTH) return badRequest("IMAGE_REQUIRED");

    const subjectId = body.subjectId ?? null;
    if (!subjectId) return badRequest("IMPORT_TASK_INVALID_NOTEBOOK");

    const subject = await prisma.subject.findFirst({
        where: { id: subjectId, userId: user.id },
        select: { id: true, subjectKey: true, name: true },
    });
    if (!subject) return badRequest("IMPORT_TASK_INVALID_NOTEBOOK");

    const subjectKey = subject.subjectKey ?? "";
    const gradeSemester = body.gradeSemester ?? "四年级上册";

    // 只用四年级上册的知识点，避免标签乱挂
    const tags = await prisma.knowledgeTag.findMany({
        where: { code: { contains: "-4A-" }, ...(subjectKey ? { subject: subjectKey } : {}) },
        select: { code: true, name: true },
        orderBy: { code: "asc" },
    });
    const tagList = tags
        .filter((tag) => Boolean(tag.code))
        .map((tag) => ({ code: tag.code as string, name: tag.name }));

    const mimeType = image.slice(5, image.indexOf(";")) || "image/jpeg";
    const base64 = image.slice(image.indexOf(",") + 1);

    const started = Date.now();
    let pageItems;
    try {
        const ai = await getAIService({ userId: user.id, kind: "analyze" });
        if (!ai.extractBankPage) return internalError("EXTRACTOR_UNAVAILABLE");
        pageItems = await ai.extractBankPage(
            base64,
            mimeType,
            tagList,
            SUBJECT_NAME[subjectKey] ?? subject.name,
            gradeSemester,
            null,
        );
    } catch (error) {
        console.error("[one-shot] 整页识别失败", error);
        return internalError("ONE_SHOT_EXTRACT_FAILED");
    }
    if (pageItems.length === 0) return badRequest("IMPORT_BATCH_EMPTY");

    // 题号反查：拿 OCR 行里的真实位置，不信模型估算的百分比
    const ocr = await ocrImage(image);
    const bands = ocr
        ? locateBandsByLabel(pageItems.map((item) => item.label), ocr.lines)
        : pageItems.map(() => null);
    const located = bands.filter(Boolean).length;

    // 按区间裁图（拿不到区间的不裁，整体原图留给用户手动框）
    const buffer = Buffer.from(base64, "base64");
    const meta = await sharp(buffer).metadata();
    const pageWidth = meta.width ?? 0;
    const pageHeight = meta.height ?? 0;
    const cropped: (string | null)[] = [];
    for (const band of bands) {
        if (!band || !pageWidth || !pageHeight) {
            cropped.push(null);
            continue;
        }
        try {
            const top = Math.max(0, Math.round(band.y * pageHeight));
            const height = Math.min(pageHeight - top, Math.round(band.height * pageHeight));
            if (height < 10) {
                cropped.push(null);
                continue;
            }
            const out = await sharp(buffer)
                .extract({ left: 0, top, width: pageWidth, height })
                .jpeg({ quality: 90 })
                .toBuffer();
            cropped.push(`data:image/jpeg;base64,${out.toString("base64")}`);
        } catch {
            cropped.push(null);
        }
    }

    const items = pageItems.map((item, index) => {
        const band = bands[index];
        const knowledge = [item.tagsPrimary, ...item.tagsSecondary].filter((value): value is string => Boolean(value));
        return {
            text: item.questionText,
            label: item.label || null,
            answer: item.answerText || null,
            analysis: item.analysis || null,
            knowledgePoints: knowledge,
            difficultyStars: item.difficulty ?? null,
            questionType: null,
            image: cropped[index] ?? null,
            regions: band ? [{ x: 0, y: band.y, width: 1, height: band.height }] : [],
        };
    });

    const result = await createImportBatch(user, {
        clientRequestId,
        source: "text",
        items,
        origin: { fileName: "整页一次识别", format: "image-oneshot" },
        subjectId,
        targetSubjectId: body.targetSubjectId ?? subjectId,
        mode: body.mode,
        language: "zh",
    });
    if ("response" in result) return result.response;

    return NextResponse.json({
        batch: result.batch,
        oneShot: {
            questionCount: pageItems.length,
            located,
            ocrLines: ocr?.lines.length ?? 0,
            elapsedMs: Date.now() - started,
        },
    }, { status: result.created ? 201 : 200 });
}

export const POST = withUser(handlePost);