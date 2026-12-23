import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:bank:import-job");

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/bank/import-jobs/:id —— 任务进度与每页状态（断点续跑依据） */
export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const job = await prisma.bankImportJob.findFirst({ where: { id, userId: user.id } });
        if (!job) return notFound("Job not found");
        const pages = await prisma.bankImportPage.findMany({
            where: { jobId: id },
            orderBy: { pageIndex: "asc" },
            select: { pageIndex: true, status: true, itemsCount: true, error: true },
        });
        const pending = pages.filter((p) => p.status === "pending").map((p) => p.pageIndex);
        return NextResponse.json({ job, pages, pending });
    } catch (error) {
        logger.error({ error }, "Error loading import job");
        return internalError("Failed to load job");
    }
});