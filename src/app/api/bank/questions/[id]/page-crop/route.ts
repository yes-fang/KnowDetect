import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { notFound, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { cropPageToQuestion } from "@/lib/bank/page-crop";

export const dynamic = "force-dynamic";

const logger = createLogger("api:bank:page-crop");

type RouteContext = { params: Promise<{ id: string }> };

/** 页面图所在目录：与导入时一致 */
function importDir(jobId: string): string {
    const base = process.env.BANK_IMPORT_DIR || path.resolve(process.cwd(), "..", "data", "bank-import");
    return path.join(base, jobId);
}

/**
 * GET /api/bank/questions/:id/page-crop
 *
 * 从原始扫描页现场裁出「整道题」（文字 + 图 + 选项一起），用来在题库里核对原题。
 * 裁切依据是入库时记录的 bboxJson；没有 bbox 时退回整页。
 * 查询参数 `full=1` 返回整页（用于点击放大）。
 */
async function handleGet(
    req: Request,
    { user, params }: RouteContext & AuthenticatedContext
) {
    const { id } = await params;

    try {
        const question = await prisma.bankQuestion.findUnique({
            where: { id },
            select: { userId: true, importJobId: true, pageIndex: true, bboxJson: true },
        });
        if (!question || question.userId !== user.id) return notFound("题目不存在");
        if (!question.importJobId || question.pageIndex === null) {
            return NextResponse.json({ error: "该题没有原始扫描页（可能是手工录入）" }, { status: 404 });
        }

        const file = path.join(
            importDir(question.importJobId),
            `p${String(question.pageIndex + 1).padStart(3, "0")}.jpg`
        );
        let source: Buffer;
        try {
            source = await fs.readFile(file);
        } catch {
            return NextResponse.json({ error: "原始扫描页已不在（导入目录被清理）" }, { status: 404 });
        }

        const fullPage = new URL(req.url).searchParams.get("full") === "1";
        const { buffer } = await cropPageToQuestion(source, fullPage ? null : question.bboxJson, {
            maxWidth: fullPage ? 1400 : 1100,
        });

        return new NextResponse(new Uint8Array(buffer), {
            headers: {
                "Content-Type": "image/jpeg",
                "Cache-Control": "private, max-age=86400",
            },
        });
    } catch (error) {
        logger.error({ error, questionId: id }, "bank page crop failed");
        return internalError("裁切原题失败");
    }
}

export const GET = withUser(handleGet);