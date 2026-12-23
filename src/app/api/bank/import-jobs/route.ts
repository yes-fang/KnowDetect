import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const logger = createLogger("api:bank:import-jobs");
const run = promisify(execFile);

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_PAGES = 200;
const DPI = 150;

const BODY = z.object({
    pdf: z.string().min(100),
    fileName: z.string().min(1).max(200),
    subjectKey: z.string().min(1),
    gradeSemester: z.string().min(1).default("四年级上册"),
});

/** 页图落盘目录：wn-app/data/bank-import/<jobId>/ */
export function importDir(jobId: string): string {
    const base = process.env.BANK_IMPORT_DIR || path.resolve(process.cwd(), "..", "data", "bank-import");
    return path.join(base, jobId);
}

/**
 * POST /api/bank/import-jobs
 * 上传教辅 PDF → 拆页落盘 + 抽文字层 → 建导入任务（每页待处理）。
 * 识别由 /api/bank/import-jobs/:id/pages/:index 逐页触发，前端驱动、可断点续跑。
 */
export const POST = withUser(async (req, { user }: AuthenticatedContext) => {
    try {
        const parsed = BODY.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return badRequest("INVALID_BODY");

        const match = /^data:application\/pdf(?:;charset=[^;]+)?;base64,(.+)$/i.exec(parsed.data.pdf);
        if (!match) return badRequest("INVALID_PDF");

        const job = await prisma.bankImportJob.create({
            data: {
                userId: user.id,
                fileName: parsed.data.fileName,
                fileType: "scan",
                totalPages: 0,
                status: "running",
                subjectKey: parsed.data.subjectKey,
                gradeSemester: parsed.data.gradeSemester,
            },
        });

        const dir = importDir(job.id);
        await fs.mkdir(dir, { recursive: true });
        const pdfPath = path.join(dir, "in.pdf");
        await fs.writeFile(pdfPath, Buffer.from(match[1], "base64"));

        await run(
            process.env.GS_PATH || "gs",
            [
                "-dNOPAUSE", "-dBATCH", "-dSAFER",
                "-sDEVICE=jpeg", `-r${DPI}`, "-dJPEGQ=90",
                `-dFirstPage=1`, `-dLastPage=${MAX_PAGES}`,
                `-sOutputFile=${path.join(dir, "p%03d.jpg")}`,
                pdfPath,
            ],
            { timeout: 240_000, maxBuffer: 8 * 1024 * 1024 },
        );

        // 文字层（扫描版会是空文件），失败不影响主流程
        try {
            await run(
                process.env.GS_PATH || "gs",
                ["-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=txtwrite",
                 `-dFirstPage=1`, `-dLastPage=${MAX_PAGES}`,
                 `-sOutputFile=${path.join(dir, "t%03d.txt")}`, pdfPath],
                { timeout: 240_000, maxBuffer: 8 * 1024 * 1024 },
            );
        } catch (error) {
            logger.warn({ error }, "text layer extraction failed");
        }

        const files = (await fs.readdir(dir)).filter((name) => /^p\d{3}\.jpg$/.test(name)).sort();
        if (files.length === 0) return badRequest("PDF_RENDER_EMPTY");

        let withText = 0;
        for (let i = 0; i < files.length; i += 1) {
            const txtName = `t${String(i + 1).padStart(3, "0")}.txt`;
            let textLayer: string | null = null;
            try {
                const raw = await fs.readFile(path.join(dir, txtName), "utf8");
                const cleaned = raw.replace(/\s+\n/g, "\n").trim();
                if (cleaned.length >= 40) {
                    textLayer = cleaned.slice(0, 8000);
                    withText += 1;
                }
            } catch {
                textLayer = null;
            }
            await prisma.bankImportPage.create({
                data: { jobId: job.id, pageIndex: i, status: "pending", textLayer },
            });
        }

        const updated = await prisma.bankImportJob.update({
            where: { id: job.id },
            data: { totalPages: files.length, fileType: withText > files.length / 2 ? "text" : "scan" },
        });

        logger.info({ jobId: job.id, pages: files.length, withText }, "bank import job created");
        return NextResponse.json({ id: updated.id, totalPages: updated.totalPages, fileType: updated.fileType });
    } catch (error) {
        logger.error({ error }, "Error creating bank import job");
        return internalError("Failed to create import job");
    }
});