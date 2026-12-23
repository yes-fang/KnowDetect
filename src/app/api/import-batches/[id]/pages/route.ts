import "server-only";
import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";

/**
 * GET /api/import-batches/:id/pages
 *
 * 返回该批次原始 PDF 的真实页数（多题录入页的翻页上限）。
 * 没有原始 PDF 时返回 count: 0，前端回退到「草稿里出现的最大页码」。
 */
const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

function pdfDir(): string {
    return process.env.BATCH_PDF_DIR || path.resolve(process.cwd(), "..", "data", "batch-pdfs");
}

export const GET = withUser(async (_req: Request, { user, params }: { params: Promise<{ id: string }> } & AuthenticatedContext) => {
    const { id } = await params;
    // 只允许查自己的批次
    const batch = await prisma.importBatch.findFirst({ where: { id, userId: user.id }, select: { id: true } });
    if (!batch) return NextResponse.json({ count: 0 });
    const pdfPath = path.join(pdfDir(), `${id}.pdf`);
    try {
        await fs.access(pdfPath);
    } catch {
        return NextResponse.json({ count: 0 });
    }
    try {
        // 实测可用写法：把路径写进 PostScript 字符串再 runpdfbegin（-sFile= 在该版本 gs 会报错）
        const escaped = pdfPath.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
        const { stdout } = await execFileAsync("gs", [
            "-q", "-dNODISPLAY", "-dNOSAFER",
            "-c", `(${escaped}) (r) file runpdfbegin pdfpagecount = quit`,
        ], { timeout: 20_000 });
        const count = Number(stdout.trim());
        return NextResponse.json({ count: Number.isFinite(count) ? count : 0 });
    } catch {
        return NextResponse.json({ count: 0 });
    }
});