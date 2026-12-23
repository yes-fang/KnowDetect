import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound } from "@/lib/api-errors";
import { promises as fs } from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; index: string }> };

/** GET /api/bank/import-jobs/:id/pages/:index/image —— 待确认时「看原页」 */
export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id, index } = await params;
    const job = await prisma.bankImportJob.findFirst({ where: { id, userId: user.id }, select: { id: true } });
    if (!job) return notFound("Job not found");

    const base = process.env.BANK_IMPORT_DIR || path.resolve(process.cwd(), "..", "data", "bank-import");
    const file = path.join(base, id, `p${String(Number(index) + 1).padStart(3, "0")}.jpg`);
    try {
        const buf = await fs.readFile(file);
        return new NextResponse(new Uint8Array(buf), {
            headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" },
        });
    } catch {
        return notFound("Page image missing");
    }
});