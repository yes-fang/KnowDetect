import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, notFound } from "@/lib/api-errors";
import { BankProcessError, processBankPage } from "@/lib/bank/process-page";

export const dynamic = "force-dynamic";
export const maxDuration = 240;

type RouteContext = { params: Promise<{ id: string; index: string }> };

/**
 * POST /api/bank/import-jobs/:id/pages/:index
 * 处理一页（薄封装）。核心逻辑在 src/lib/bank/process-page.ts，
 * 服务端夜间执行器（/api/bank/admin/next-page）复用同一个函数，保证两条路径行为一致。
 */
export const POST = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id, index } = await params;
    try {
        const result = await processBankPage({ userId: user.id, jobId: id, pageIndex: Number(index) });
        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof BankProcessError) {
            if (error.status === 404) return notFound(error.message);
            return internalError(error.message);
        }
        return internalError("Page extraction failed");
    }
});
