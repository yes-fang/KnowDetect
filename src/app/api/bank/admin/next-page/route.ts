import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { processBankPage } from "@/lib/bank/process-page";

export const dynamic = "force-dynamic";
export const maxDuration = 240;

/**
 * POST /api/bank/admin/next-page
 * 服务端夜间执行器专用入口：取该任务下一张 pending/failed 页并处理，一次一页。
 *
 * 鉴权：请求头 `x-admin-token`，值来自环境变量 BANK_ADMIN_TOKEN，
 * 或 `data/.bank-admin.token` 文件（本机生成，仅本机可读）。
 * 该路径已在 src/proxy.ts 放行（不走登录跳转），靠 token 兜底。
 */
async function expectedToken(): Promise<string> {
    if (process.env.BANK_ADMIN_TOKEN) return process.env.BANK_ADMIN_TOKEN;
    const base = process.env.BANK_IMPORT_DIR || path.resolve(process.cwd(), "..", "data", "bank-import");
    const tokenFile = path.join(path.resolve(base, ".."), ".bank-admin.token");
    try {
        return (await fs.readFile(tokenFile, "utf8")).trim();
    } catch {
        return "";
    }
}

export async function POST(req: Request) {
    const expected = await expectedToken();
    const provided = req.headers.get("x-admin-token") ?? "";
    if (!expected || provided !== expected) {
        return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as { jobId?: string; userId?: string } | null;
    if (!body?.jobId || !body?.userId) {
        return NextResponse.json({ error: "jobId and userId required" }, { status: 400 });
    }

    const next = await prisma.bankImportPage.findFirst({
        where: { jobId: body.jobId, status: { in: ["pending", "failed"] } },
        orderBy: { pageIndex: "asc" },
        select: { pageIndex: true },
    });
    if (!next) return NextResponse.json({ done: true, pageIndex: null });

    try {
        const result = await processBankPage({ userId: body.userId, jobId: body.jobId, pageIndex: next.pageIndex });
        return NextResponse.json({ done: false, ...result });
    } catch (error) {
        return NextResponse.json(
            { done: false, pageIndex: next.pageIndex, error: String(error).slice(0, 300) },
            { status: 500 },
        );
    }
}
