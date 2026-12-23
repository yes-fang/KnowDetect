import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { buildReviewPlan } from "@/lib/review/plan";

/** GET /api/review/plan?days=21：按单元出复习计划（大纲 × 题库覆盖 × 掌握度 × 错题） */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const url = new URL(req.url);
        const days = Math.min(60, Math.max(5, Number(url.searchParams.get("days") ?? "21")));
        const plan = await buildReviewPlan(user.id, days);
        return NextResponse.json(plan);
    } catch (error) {
        return internalError("PLAN_FAILED");
    }
});
