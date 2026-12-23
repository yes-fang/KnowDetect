import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:homework");

export const dynamic = "force-dynamic";

/** GET /api/homework — 作业批次列表（按时间倒序） */
export const GET = withUser(async (_req, { user }) => {
    try {
        const batches = await prisma.homeworkBatch.findMany({
            where: { userId: user.id },
            orderBy: { createdAt: "desc" },
            take: 50,
            select: {
                id: true,
                status: true,
                subjectKey: true,
                gradeSemester: true,
                imageCount: true,
                totalCount: true,
                correctCount: true,
                wrongCount: true,
                pendingCount: true,
                createdAt: true,
            },
        });
        return NextResponse.json({ batches });
    } catch (error) {
        logger.error({ error }, "Error listing homework batches");
        return internalError("Failed to list homework batches");
    }
});

/** 单页上限：前端已压缩，这里兜住异常大图 */
const MAX_PAGE_LENGTH = 12 * 1024 * 1024;
const PAGE_URL = z
    .string()
    .max(MAX_PAGE_LENGTH)
    .regex(/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/]+={0,2}$/);

const createSchema = z.object({
    images: z.array(PAGE_URL).min(1).max(20),
});

/** POST /api/homework — 创建批次（只存页图，批改由 /page 逐页触发） */
export const POST = withUser(async (req, { user }) => {
    try {
        const parsed = createSchema.safeParse(await req.json());
        if (!parsed.success) return badRequest("INVALID_IMAGES");

        // 同一批里重复的照片直接跳过：按内容哈希去重（同一张图传两次只批一次）
        const { createHash } = await import("node:crypto");
        const seen = new Set<string>();
        const unique: string[] = [];
        const pageHashes: string[] = [];
        for (const image of parsed.data.images) {
            const hash = createHash("sha256").update(image).digest("hex");
            if (seen.has(hash)) continue;
            seen.add(hash);
            pageHashes.push(hash);
            unique.push(image);
        }
        const duplicates = parsed.data.images.length - unique.length;

        /**
         * 跨批次同页检测：同一张照片再传一次时回一个「这页你什么时候传过」。
         * 只提示、不阻断——用户可能就是想重批一页。哈希直接对已存的 data URL 现算，
         * 不新增字段也不做迁移；只看最近 10 个批次，成本约几十毫秒。
         */
        const repeatedPages: { index: number; batchId: string; createdAt: number }[] = [];
        try {
            const recent = await prisma.homeworkBatch.findMany({
                where: { userId: user.id },
                orderBy: { createdAt: "desc" },
                take: 10,
                select: { id: true, imagesJson: true, createdAt: true },
            });
            const knownPages = new Map<string, { batchId: string; createdAt: number }>();
            for (const row of recent) {
                let pages: string[] = [];
                try {
                    pages = JSON.parse(row.imagesJson ?? "[]") as string[];
                } catch {
                    continue;
                }
                for (const page of pages) {
                    const hash = createHash("sha256").update(page).digest("hex");
                    if (!knownPages.has(hash)) {
                        knownPages.set(hash, { batchId: row.id, createdAt: row.createdAt.getTime() });
                    }
                }
            }
            pageHashes.forEach((hash, index) => {
                const hit = knownPages.get(hash);
                if (hit) repeatedPages.push({ index, ...hit });
            });
        } catch (error) {
            logger.warn({ error }, "重复页检测失败（不影响建批次）");
        }

        const batch = await prisma.homeworkBatch.create({
            data: {
                userId: user.id,
                status: "grading",
                imageCount: unique.length,
                imagesJson: JSON.stringify(unique),
            },
            select: { id: true, imageCount: true },
        });

        logger.info({ batchId: batch.id, pages: batch.imageCount, duplicates, repeatedPages: repeatedPages.length }, "Homework batch created");
        return NextResponse.json({ ...batch, duplicates, repeatedPages });
    } catch (error) {
        logger.error({ error }, "Error creating homework batch");
        return internalError("Failed to create homework batch");
    }
});